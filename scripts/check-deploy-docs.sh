#!/usr/bin/env bash
# Parity guard: docs/DEPLOYMENT.md emergency (local) deploy block must list every site-root
# --include and every non-pkg aws s3 cp target from .github/workflows/deploy-web.yml (Sync to S3).
# One-way: workflow is source of truth; extra comment-only lines in the doc block are allowed.
# Usage: CHECK_DEPLOY_DOCS_WORKFLOW=... CHECK_DEPLOY_DOCS_DOC=... ./scripts/check-deploy-docs.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WF="${CHECK_DEPLOY_DOCS_WORKFLOW:-$ROOT/.github/workflows/deploy-web.yml}"
DOC="${CHECK_DEPLOY_DOCS_DOC:-$ROOT/docs/DEPLOYMENT.md}"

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

fail=0

missing_include() {
  local pattern="$1"
  if ! grep -Fq -- '--include "'"$pattern"'"' <<<"$doc_block"; then
    echo "check-deploy-docs: docs/DEPLOYMENT.md local deploy is missing ${pattern}; copy the --include line from deploy-web.yml" >&2
    fail=1
  fi
}

missing_cp() {
  local file="$1"
  if ! grep -Eq "aws s3 cp web/${file}([ \"']|$)" <<<"$doc_block"; then
    echo "check-deploy-docs: docs/DEPLOYMENT.md local deploy is missing ${file}; copy the cp line from deploy-web.yml" >&2
    fail=1
  fi
}

in_site=0
while IFS= read -r line; do
  if [[ "$line" == *'aws s3 sync web/'* ]] && [[ "$line" != *'web/pkg/'* ]]; then
    in_site=1
    continue
  fi
  if [[ "$in_site" -eq 1 ]] && [[ "$line" == *'aws s3 '* ]] && [[ "$line" != *'aws s3 sync web/'* ]]; then
    break
  fi
  if [[ "$in_site" -eq 1 ]] && [[ "$line" == *'--include'* ]]; then
    inc="$(sed -n 's/.*--include "\([^"]*\)".*/\1/p' <<<"$line")"
    if [[ -n "$inc" ]]; then
      missing_include "$inc"
    fi
  fi
done <<<"$sync_block"

while IFS= read -r line; do
  if [[ "$line" =~ aws[[:space:]]+s3[[:space:]]+cp[[:space:]]+web/ ]] && [[ "$line" != *'web/pkg/'* ]]; then
    rel="$(sed -n 's/.*aws s3 cp web\/\([^ "]*\).*/\1/p' <<<"$line")"
    if [[ -n "$rel" ]]; then
      missing_cp "$rel"
    fi
  fi
done <<<"$sync_block"

if [[ "$fail" -ne 0 ]]; then
  exit 1
fi
echo "check-deploy-docs: OK"