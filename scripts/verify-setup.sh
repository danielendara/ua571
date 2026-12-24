#!/usr/bin/env bash
# Idempotent install of tools ./scripts/verify.sh expects. Safe to run repeatedly.
# Usage: ./scripts/verify-setup.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# shellcheck source=scripts/verify-prereqs.sh
source "$(dirname "$0")/verify-prereqs.sh"

if ! command -v rustup >/dev/null 2>&1; then
  echo "rustup required: https://rustup.rs" >&2
  exit 1
fi

WASM_BINDGEN_WANT="$(wasm_bindgen_version_from_lock)"
if [[ -z "$WASM_BINDGEN_WANT" ]]; then
  echo "could not read wasm-bindgen version from Cargo.lock" >&2
  exit 1
fi

ensure_llvm_tools_preview() {
  if llvm_tools_preview_installed; then
    echo "llvm-tools-preview: ok"
    return 0
  fi
  echo "llvm-tools-preview: installing..."
  rustup component add llvm-tools-preview
}

ensure_wasm32_target() {
  if wasm32_target_installed; then
    echo "${WASM32_TARGET}: ok"
    return 0
  fi
  echo "${WASM32_TARGET}: installing..."
  rustup target add "${WASM32_TARGET}"
}

ensure_cargo_llvm_cov() {
  if cargo_llvm_cov_installed; then
    echo "cargo-llvm-cov ${CARGO_LLVM_COV_VERSION}: ok"
    return 0
  fi
  if command -v cargo-llvm-cov >/dev/null 2>&1; then
    echo "cargo-llvm-cov: wrong version; reinstalling ${CARGO_LLVM_COV_VERSION}..."
    cargo install cargo-llvm-cov --version "${CARGO_LLVM_COV_VERSION}" --locked --force
  else
    echo "cargo-llvm-cov ${CARGO_LLVM_COV_VERSION}: installing..."
    cargo install cargo-llvm-cov --version "${CARGO_LLVM_COV_VERSION}" --locked
  fi
}

ensure_wasm_bindgen_cli() {
  if wasm_bindgen_cli_installed; then
    echo "wasm-bindgen-cli ${WASM_BINDGEN_WANT}: ok"
    return 0
  fi
  if command -v wasm-bindgen >/dev/null 2>&1; then
    echo "wasm-bindgen-cli: wrong version; reinstalling ${WASM_BINDGEN_WANT}..."
    cargo install wasm-bindgen-cli --version "${WASM_BINDGEN_WANT}" --locked --force
  else
    echo "wasm-bindgen-cli ${WASM_BINDGEN_WANT}: installing..."
    cargo install wasm-bindgen-cli --version "${WASM_BINDGEN_WANT}" --locked
  fi
}

ensure_llvm_tools_preview
ensure_wasm32_target
ensure_cargo_llvm_cov
ensure_wasm_bindgen_cli

printf '\nverify-setup: done\n'