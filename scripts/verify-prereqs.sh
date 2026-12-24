#!/usr/bin/env bash
# Shared prerequisite checks for ./scripts/verify.sh (source this file; do not run directly).

VERIFY_SETUP_REL="${VERIFY_SETUP_REL:-scripts/verify-setup.sh}"
WASM32_TARGET="${WASM32_TARGET:-wasm32-unknown-unknown}"

wasm_bindgen_version_from_lock() {
  local lock="${1:-${VERIFY_PREREQS_LOCK:-${ROOT:-}/Cargo.lock}}"
  awk '
    /^name = "wasm-bindgen"\r?$/ { found=1; next }
    found && /^version = / {
      gsub(/"/, "", $3)
      gsub(/\r$/, "", $3)
      print $3
      exit
    }
  ' "$lock" | tr -d '\r'
}

# Parses the version token from `wasm-bindgen --version` (last field); prints it or returns 1.
wasm_bindgen_cli_version_token() {
  local token
  command -v wasm-bindgen >/dev/null 2>&1 || return 1
  token=$(wasm-bindgen --version 2>/dev/null | awk '{print $NF}' | tr -d '\r')
  [[ -n "$token" ]] || return 1
  printf '%s' "$token"
}

wasm_bindgen_version_exact_match() {
  local have=$1 want=$2
  [[ -n "$want" && "$have" == "$want" ]]
}

llvm_tools_preview_installed() {
  # rustup names the installed component llvm-tools-<host-triple>, not llvm-tools-preview.
  rustup component list --installed 2>/dev/null | grep -q '^llvm-tools-'
}

wasm32_target_installed() {
  rustup target list --installed 2>/dev/null | grep -qx "$WASM32_TARGET"
}

cargo_llvm_cov_installed() {
  command -v cargo-llvm-cov >/dev/null 2>&1
}

wasm_bindgen_cli_installed() {
  local want have
  want="$(wasm_bindgen_version_from_lock)"
  [[ -n "$want" ]] || return 2
  have=$(wasm_bindgen_cli_version_token) || return 1
  wasm_bindgen_version_exact_match "$have" "$want"
}

# Prints one message per missing prerequisite to stderr; returns 0 when all present.
check_verify_prerequisites() {
  local setup="./${VERIFY_SETUP_REL}"
  local missing=0 want have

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
    echo "cargo-llvm-cov missing: run ${setup}" >&2
    missing=1
  fi

  want="$(wasm_bindgen_version_from_lock)"
  if [[ -z "$want" ]]; then
    echo "wasm-bindgen version unreadable from Cargo.lock: fix Cargo.lock or run ${setup}" >&2
    missing=1
  elif ! command -v wasm-bindgen >/dev/null 2>&1; then
    echo "wasm-bindgen-cli missing (need ${want}): run ${setup}" >&2
    missing=1
  else
    have=$(wasm_bindgen_cli_version_token) || have="unknown"
    if ! wasm_bindgen_version_exact_match "$have" "$want"; then
      echo "wasm-bindgen-cli wrong version (have ${have}, need ${want}): run ${setup}" >&2
      missing=1
    fi
  fi

  return "$missing"
}