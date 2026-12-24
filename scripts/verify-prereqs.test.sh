#!/usr/bin/env bash
# Behavior test for check_verify_prerequisites (scripts/verify-prereqs.sh).
# Usage: ./scripts/verify-prereqs.test.sh
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# shellcheck source=scripts/verify-prereqs.sh
source "$ROOT/scripts/verify-prereqs.sh"

bad=0

expect_missing() {
  local needle=$1
  local out rc=0
  out=$(check_verify_prerequisites 2>&1) || rc=$?
  if [[ "$rc" -eq 0 ]]; then
    echo "FAIL: expected non-zero when $needle absent" >&2
    bad=1
    return
  fi
  if ! grep -Fq "$needle" <<<"$out"; then
    echo "FAIL: stderr missing '$needle': $out" >&2
    bad=1
  fi
}

llvm_tools_preview_installed() { return 1; }
expect_missing llvm-tools-preview
# shellcheck source=scripts/verify-prereqs.sh
source "$ROOT/scripts/verify-prereqs.sh"

wasm32_target_installed() { return 1; }
expect_missing wasm32-unknown-unknown
source "$ROOT/scripts/verify-prereqs.sh"

cargo_llvm_cov_installed() { return 1; }
expect_missing cargo-llvm-cov
source "$ROOT/scripts/verify-prereqs.sh"

wasm_bindgen_cli_installed() { return 1; }
expect_missing wasm-bindgen-cli
source "$ROOT/scripts/verify-prereqs.sh"

if ! check_verify_prerequisites; then
  echo "FAIL: expected prerequisites satisfied on this runner (run ./scripts/verify-setup.sh)" >&2
  bad=1
fi

[[ "$bad" -eq 0 ]] && echo "verify-prereqs.test: OK (4 simulated missing + satisfied runner)"
exit "$bad"