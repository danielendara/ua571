#!/usr/bin/env bash
# Temp-tree tests for check-deploy-docs.sh (workflow source of truth vs emergency deploy doc).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WF="$ROOT/.github/workflows/deploy-web.yml"
GUARD="$ROOT/scripts/check-deploy-docs.sh"
DOC="$ROOT/docs/DEPLOYMENT.md"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

run_guard() {
  CHECK_DEPLOY_DOCS_WORKFLOW="$1" CHECK_DEPLOY_DOCS_DOC="$2" "$GUARD"
}

expect_fail() {
  local label=$1 wf=$2 doc=$3
  if run_guard "$wf" "$doc" >/dev/null 2>&1; then
    echo "FAIL: guard should reject: $label" >&2
    return 1
  fi
  return 0
}

expect_pass() {
  if ! run_guard "$WF" "$DOC" >/dev/null 2>&1; then
    echo "FAIL: real workflow + DEPLOYMENT.md should pass" >&2
    return 1
  fi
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

# Missing --include entry (favicon.svg stripped from doc copy).
printf '%s\n' "$base_doc" | grep -Fv 'favicon.svg' >"$tmp/doc-no-favicon-include.md"
{
  echo '## Local deploy (emergency)'
  echo
  echo '```bash'
  cat "$tmp/doc-no-favicon-include.md"
  echo '```'
} >"$tmp/doc-no-favicon.md"
expect_fail "missing root --include favicon.svg" "$WF" "$tmp/doc-no-favicon.md" || bad=1

# Missing extra cp target (manifest cp removed).
printf '%s\n' "$base_doc" | grep -Fv 'manifest.webmanifest' >"$tmp/doc-no-manifest-body.md"
{
  echo '## Local deploy (emergency)'
  echo
  echo '```bash'
  cat "$tmp/doc-no-manifest-body.md"
  echo '```'
} >"$tmp/doc-no-manifest.md"
expect_fail "missing manifest cp" "$WF" "$tmp/doc-no-manifest.md" || bad=1

# Doc with everything from workflow (current block) passes.
{
  echo '## Local deploy (emergency)'
  echo
  echo '```bash'
  printf '%s\n' "$base_doc"
  echo '```'
} >"$tmp/doc-full.md"
run_guard "$WF" "$tmp/doc-full.md" >/dev/null || bad=1

# Extra doc-only comment line is allowed (does not weaken parity).
{
  echo '## Local deploy (emergency)'
  echo
  echo '```bash'
  printf '%s\n' "$base_doc" | sed '1a# maintainer note: run from repo root'
  echo '```'
} >"$tmp/doc-comment.md"
run_guard "$WF" "$tmp/doc-comment.md" >/dev/null || {
  echo "FAIL: doc-only comment line should still pass" >&2
  bad=1
}

if [[ "$bad" -eq 0 ]]; then
  echo "check-deploy-docs.test: OK (real tree + 4 cases)"
fi
exit "$bad"