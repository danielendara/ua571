#!/usr/bin/env bash
# Shared prerequisite checks for ./scripts/verify.sh (source this file; do not run directly).
# Pins: cargo-llvm-cov 0.9.0 (measured in .github/workflows/ci.yml coverage job comment).

VERIFY_SETUP_REL="${VERIFY_SETUP_REL:-scripts/verify-setup.sh}"
CARGO_LLVM_COV_VERSION="${CARGO_LLVM_COV_VERSION:-0.9.0}"
WASM32_TARGET="${WASM32_TARGET:-wasm32-unknown-unknown}"

wasm_bindgen_version_from_lock() {
  local lock="${1:-${ROOT:-}/Cargo.lock}"
  awk '
    /^name = "wasm-bindgen"$/ { found=1; next }
    found && /^version = / {
      gsub(/"/, "", $3)
      print $3
      exit
    }
  ' "$lock"
}

llvm_tools_preview_installed() {
  # rustup names the installed component llvm-tools-<host-triple>, not llvm-tools-preview.
  rustup component list --installed 2>/dev/null | grep -q '^llvm-tools-'
}

wasm32_target_installed() {
  rustup target list --installed 2>/dev/null | grep -qx "$WASM32_TARGET"
}

cargo_llvm_cov_installed() {
  command -v cargo-llvm-cov >/dev/null 2>&1 &&
    cargo llvm-cov --version 2>/dev/null | grep -Fq "${CARGO_LLVM_COV_VERSION}"
}

wasm_bindgen_cli_installed() {
  local want
  want="$(wasm_bindgen_version_from_lock)"
  command -v wasm-bindgen >/dev/null 2>&1 &&
    wasm-bindgen --version 2>/dev/null | grep -Fq "${want}"
}

# Prints one message per missing prerequisite to stderr; returns 0 when all present.
check_verify_prerequisites() {
  local setup="./${VERIFY_SETUP_REL}"
  local missing=0

  if ! command -v rustup >/dev/null 2>&1; then
    echo "rustup missing: install Rust via https://rustup.rs then run ${setup}" >&2
    missing=1
  fi

  if ! llvm_tools_preview_installed; then
    echo "llvm-tools-preview missing: run ${setup}" >&2
    missing=1
  fi

  if ! wasm32_target_installed; then
    echo "${WASM32_TARGET} missing: run ${setup}" >&2
    missing=1
  fi

  if ! cargo_llvm_cov_installed; then
    echo "cargo-llvm-cov missing (need ${CARGO_LLVM_COV_VERSION}): run ${setup}" >&2
    missing=1
  fi

  if ! wasm_bindgen_cli_installed; then
    echo "wasm-bindgen-cli missing (need $(wasm_bindgen_version_from_lock)): run ${setup}" >&2
    missing=1
  fi

  return "$missing"
}