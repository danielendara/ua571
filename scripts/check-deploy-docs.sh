#!/usr/bin/env bash
# Parity guard: docs/DEPLOYMENT.md emergency (local) deploy block must list every site-root
# --include and every non-pkg aws s3 cp target from .github/workflows/deploy-web.yml (Sync to S3).
# Comment lines (# as first non-space character) are ignored in both workflow and doc before compare.
# Usage: CHECK_DEPLOY_DOCS_WORKFLOW=... CHECK_DEPLOY_DOCS_DOC=... ./scripts/check-deploy-docs.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WF="${CHECK_DEPLOY_DOCS_WORKFLOW:-$ROOT/.github/workflows/deploy-web.yml}"
DOC="${CHECK_DEPLOY_DOCS_DOC:-$ROOT/docs/DEPLOYMENT.md}"

# Set to 1 to skip include parity checks (negative tests only).
CHECK_DEPLOY_DOCS_SKIP_INCLUDE="${CHECK_DEPLOY_DOCS_SKIP_INCLUDE:-0}"
# Set to 0 to keep # comment lines in blocks (negative tests only).
CHECK_DEPLOY_DOCS_STRIP_COMMENTS="${CHECK_DEPLOY_DOCS_STRIP_COMMENTS:-1}"

if [[ ! -f "$WF" ]]; then
  echo "check-deploy-docs: missing workflow: $WF" >&2
  exit 1
fi
if [[ ! -f "$DOC" ]]; then
  echo "check-deploy-docs: missing doc: $DOC" >&2
  exit 1
fi

sync_block="$(
  awk '
    /^      - name: Sync to S3$/ { in_step=1; in_run=0; next }
    in_step && /^      - name:/ { in_step=0; in_run=0 }
    in_step && /^        run: \|/ { in_run=1; next }
    in_step && in_run { print }
  ' "$WF"
)"

if [[ -z "$sync_block" ]]; then
  echo "check-deploy-docs: could not find Sync to S3 run block in $WF" >&2
  exit 1
fi

doc_block="$(
  awk '
    /^## Local deploy \(emergency\)/ { grab=1; next }
    grab && /^```bash$/ { in_fence=1; next }
    in_fence && /^```$/ { exit }
    in_fence { print }
  ' "$DOC"
)"

if [[ -z "$doc_block" ]]; then
  echo "check-deploy-docs: could not find Local deploy bash block in $DOC" >&2
  exit 1
fi

strip_comment_lines() {
  while IFS= read -r line || [[ -n "$line" ]]; do
    local trimmed="${line#"${line%%[![:space:]]*}"}"
    [[ "$trimmed" == \#* ]] && continue
    printf '%s\n' "$line"
  done
}

if [[ "$CHECK_DEPLOY_DOCS_STRIP_COMMENTS" == 1 ]]; then
  sync_block="$(strip_comment_lines <<<"$sync_block")"
  doc_block="$(strip_comment_lines <<<"$doc_block")"
fi

parse_include_pattern() {
  local line="$1" inc=""
  inc="$(sed -n 's/.*--include "\([^"]*\)".*/\1/p' <<<"$line")"
  if [[ -n "$inc" ]]; then
    printf '%s' "$inc"
    return 0
  fi
  inc="$(sed -n "s/.*--include '\\([^']*\\)'.*/\\1/p" <<<"$line")"
  if [[ -n "$inc" ]]; then
    printf '%s' "$inc"
    return 0
  fi
  return 1
}

parse_cp_web_file() {
  local line="$1" rel=""
  rel="$(sed -n 's/.*aws s3 cp web\/\([^ "'"'"']*\).*/\1/p' <<<"$line")"
  if [[ -n "$rel" ]] && [[ "$rel" =~ [A-Za-z0-9] ]]; then
    printf '%s' "$rel"
    return 0
  fi
  return 1
}

doc_has_include() {
  local pattern="$1"
  grep -Fq -- '--include "'"$pattern"'"' <<<"$doc_block" ||
    grep -Fq -- "--include '${pattern}'" <<<"$doc_block"
}

doc_has_cp() {
  local file="$1"
  grep -Fq "aws s3 cp web/${file} " <<<"$doc_block" ||
    grep -Fq "aws s3 cp web/${file}\"" <<<"$doc_block" ||
    grep -Fq "aws s3 cp web/${file}'" <<<"$doc_block"
}

fail=0

missing_include() {
  local pattern="$1"
  if doc_has_include "$pattern"; then
    return 0
  fi
  echo "check-deploy-docs: docs/DEPLOYMENT.md local deploy is missing ${pattern}; copy the --include line from deploy-web.yml" >&2
  fail=1
}

missing_cp() {
  local file="$1"
  if doc_has_cp "$file"; then
    return 0
  fi
  echo "check-deploy-docs: docs/DEPLOYMENT.md local deploy is missing ${file}; copy the cp line from deploy-web.yml" >&2
  fail=1
}

in_site=0
while IFS= read -r line || [[ -n "$line" ]]; do
  if [[ "$line" == *'aws s3 sync web/'* ]] && [[ "$line" != *'web/pkg/'* ]]; then
    in_site=1
    continue
  fi
  if [[ "$in_site" -eq 1 ]] && [[ "$line" == *'aws s3 '* ]] && [[ "$line" != *'aws s3 sync web/'* ]]; then
    break
  fi
  if [[ "$in_site" -eq 1 ]] && [[ "$line" == *'--include'* ]]; then
    if [[ "$CHECK_DEPLOY_DOCS_SKIP_INCLUDE" == 1 ]]; then
      continue
    fi
    inc="$(parse_include_pattern "$line" || true)"
    if [[ -z "$inc" ]]; then
      echo "check-deploy-docs: could not parse --include in: $line" >&2
      exit 1
    fi
    missing_include "$inc"
  fi
done <<<"$sync_block"

while IFS= read -r line || [[ -n "$line" ]]; do
  if [[ "$line" == *'aws s3 cp web/'* ]] && [[ "$line" != *'web/pkg/'* ]]; then
    rel="$(parse_cp_web_file "$line" || true)"
    if [[ -z "$rel" ]]; then
      echo "check-deploy-docs: could not parse aws s3 cp in: $line" >&2
      exit 1
    fi
    missing_cp "$rel"
  fi
done <<<"$sync_block"

if [[ "$fail" -ne 0 ]]; then
  exit 1
fi
echo "check-deploy-docs: OK"