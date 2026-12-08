#!/usr/bin/env bash
# Temp-tree tests for check-deploy-docs.sh (workflow source of truth vs emergency deploy doc).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WF="$ROOT/.github/workflows/deploy-web.yml"
GUARD="$ROOT/scripts/check-deploy-docs.sh"
DOC="$ROOT/docs/DEPLOYMENT.md"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

wrap_doc() {
  local body_file=$1 dest=$2
  {
    echo '## Local deploy (emergency)'
    echo
    echo '```bash'
    cat "$body_file"
    echo '```'
  } >"$dest"
}

run_guard() {
  CHECK_DEPLOY_DOCS_WORKFLOW="$1" CHECK_DEPLOY_DOCS_DOC="$2" "$GUARD"
}

expect_fail_contains() {
  local label=$1 want=$2 wf=$3 doc=$4
  local out rc
  set +e
  out="$(run_guard "$wf" "$doc" 2>&1)"
  rc=$?
  set -e
  if [[ "$rc" -eq 0 ]]; then
    echo "FAIL: guard should reject: $label" >&2
    return 1
  fi
  if [[ "$out" != *"$want"* ]]; then
    echo "FAIL: $label expected substring: $want" >&2
    echo "got: $out" >&2
    return 1
  fi
  echo "ok: $label"
  return 0
}

expect_pass() {
  if ! run_guard "$WF" "$DOC" >/dev/null 2>&1; then
    echo "FAIL: real workflow + DEPLOYMENT.md should pass" >&2
    return 1
  fi
  echo "ok: clean real tree passes"
  return 0
}

bad=0
expect_pass || bad=1

base_doc="$(
  awk '
    /^## Local deploy \(emergency\)/ { grab=1; next }
    grab && /^```bash$/ { in_fence=1; next }
    in_fence && /^```$/ { exit }
    in_fence { print }
  ' "$DOC"
)"

# include-only missing (cp kept).
printf '%s\n' "$base_doc" | sed '/--include "favicon.svg"/d' >"$tmp/doc-body-no-inc.md"
wrap_doc "$tmp/doc-body-no-inc.md" "$tmp/doc-no-inc.md"
expect_fail_contains \
  "include-only missing" \
  'missing favicon.svg; copy the --include line from deploy-web.yml' \
  "$WF" "$tmp/doc-no-inc.md" || bad=1

# cp-only missing (include kept).
printf '%s\n' "$base_doc" | grep -Fv 'aws s3 cp web/favicon.svg' | grep -Fv 'image/svg+xml' >"$tmp/doc-body-no-cp.md"
wrap_doc "$tmp/doc-body-no-cp.md" "$tmp/doc-no-cp.md"
expect_fail_contains \
  "cp-only missing" \
  'missing favicon.svg; copy the cp line from deploy-web.yml' \
  "$WF" "$tmp/doc-no-cp.md" || bad=1

# commented-out include in doc.
printf '%s\n' "$base_doc" | sed 's/^\([[:space:]]*--include "favicon.svg".*\)$/# \1/' >"$tmp/doc-body-cmt-inc.md"
wrap_doc "$tmp/doc-body-cmt-inc.md" "$tmp/doc-cmt-inc.md"
expect_fail_contains \
  "commented-out include" \
  'missing favicon.svg; copy the --include line from deploy-web.yml' \
  "$WF" "$tmp/doc-cmt-inc.md" || bad=1

# commented-out cp in doc.
printf '%s\n' "$base_doc" | sed 's/^\([[:space:]]*aws s3 cp web\/favicon.svg\)/# \1/' >"$tmp/doc-body-cmt-cp.md"
wrap_doc "$tmp/doc-body-cmt-cp.md" "$tmp/doc-cmt-cp.md"
expect_fail_contains \
  "commented-out cp" \
  'missing favicon.svg; copy the cp line from deploy-web.yml' \
  "$WF" "$tmp/doc-cmt-cp.md" || bad=1

# single-quoted --include in workflow, missing from doc.
cp "$WF" "$tmp/wf-squote.yml"
perl -pi -e 's/--include "favicon.svg"/--include '\''favicon.svg'\''/ if /favicon\.svg/' "$tmp/wf-squote.yml"
wrap_doc "$tmp/doc-body-no-inc.md" "$tmp/doc-for-squote.md"
expect_fail_contains \
  "single-quoted include in workflow" \
  'missing favicon.svg; copy the --include line from deploy-web.yml' \
  "$tmp/wf-squote.yml" "$tmp/doc-for-squote.md" || bad=1

# unparseable --include in workflow.
cp "$WF" "$tmp/wf-bad-inc.yml"
perl -pi -e 's/--include "favicon.svg"/--include favicon.svg/ if /favicon\.svg/' "$tmp/wf-bad-inc.yml"
expect_fail_contains \
  "unparseable --include" \
  'could not parse --include in:' \
  "$tmp/wf-bad-inc.yml" "$DOC" || bad=1

# unparseable cp in workflow.
cp "$WF" "$tmp/wf-bad-cp.yml"
perl -pi -e 's/aws s3 cp web\/favicon.svg/aws s3 cp web\/:/ if /favicon\.svg/ && /aws s3 cp/' "$tmp/wf-bad-cp.yml"
expect_fail_contains \
  "unparseable cp" \
  'could not parse aws s3 cp in:' \
  "$tmp/wf-bad-cp.yml" "$DOC" || bad=1

# real past instance (doc @ cd0309a5).
git show cd0309a5:docs/DEPLOYMENT.md >"$tmp/doc-cd0309a5.md"
expect_fail_contains \
  "historical doc cd0309a5" \
  'missing favicon.svg; copy the --include line from deploy-web.yml' \
  "$WF" "$tmp/doc-cd0309a5.md" || bad=1

# Neutral comment line in doc still allowed (does not carry an active --include/cp).
{
  echo '# maintainer note: run from repo root'
  printf '%s\n' "$base_doc"
} >"$tmp/doc-body-neutral-comment.md"
wrap_doc "$tmp/doc-body-neutral-comment.md" "$tmp/doc-neutral-comment.md"
run_guard "$WF" "$tmp/doc-neutral-comment.md" >/dev/null || {
  echo "FAIL: neutral # comment line should still pass" >&2
  bad=1
}

if [[ "$bad" -eq 0 ]]; then
  echo "check-deploy-docs.test: OK (real tree + 9 cases)"
fi
exit "$bad"