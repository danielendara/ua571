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
source "$ROOT/scripts/verify-prereqs.sh"

wasm32_target_installed() { return 1; }
expect_missing wasm32-unknown-unknown
source "$ROOT/scripts/verify-prereqs.sh"

path_without() {
  local tool=$1 p
  local -a out=()
  IFS=':' read -ra parts <<<"$PATH"
  for p in "${parts[@]}"; do
    [[ -z "$p" ]] && continue
    [[ -x "$p/$tool" ]] && continue
    out+=("$p")
  done
  (IFS=':'; echo "${out[*]}")
}

PATH="$(path_without cargo-llvm-cov)" expect_missing cargo-llvm-cov
PATH="$(path_without wasm-bindgen)" expect_missing wasm-bindgen-cli
source "$ROOT/scripts/verify-prereqs.sh"

# Exact wasm-bindgen version match (no substring false positives).
want=0.2.100
for reject in 0.2.1001 10.2.100 0.2.100-rc.1 0.9.01; do
  if wasm_bindgen_version_exact_match "$reject" "$want"; then
    echo "FAIL: must reject version '$reject' vs want '$want'" >&2
    bad=1
  fi
done
if ! wasm_bindgen_version_exact_match "0.2.100" "$want"; then
  echo "FAIL: must accept exact version 0.2.100" >&2
  bad=1
fi

# CRLF Cargo.lock reads the expected version token.
lock_crlf="$(mktemp)"
printf 'name = "wasm-bindgen"\r\nversion = "0.2.100"\r\n' >"$lock_crlf"
got="$(wasm_bindgen_version_from_lock "$lock_crlf")"
rm -f "$lock_crlf"
[[ "$got" == "0.2.100" ]] || {
  echo "FAIL: CRLF lock read got '$got'" >&2
  bad=1
}

# Missing wasm-bindgen in lock fails prerequisite check.
lock_empty="$(mktemp)"
printf '# no wasm-bindgen\n' >"$lock_empty"
out=$(VERIFY_PREREQS_LOCK="$lock_empty" ROOT="$ROOT" bash -c '
  source "'"$ROOT"'/scripts/verify-prereqs.sh"
  check_verify_prerequisites 2>&1
') || rc=$?
rc=${rc:-0}
rm -f "$lock_empty"
if [[ "$rc" -eq 0 ]] || ! grep -Fq 'unreadable from Cargo.lock' <<<"$out"; then
  echo "FAIL: lock without wasm-bindgen should fail unreadable (rc=$rc): $out" >&2
  bad=1
fi
lock_bad="$(mktemp)"
printf 'name = "wasm-bindgen"\nversion = ""\n' >"$lock_bad"
got_bad="$(wasm_bindgen_version_from_lock "$lock_bad")"
rm -f "$lock_bad"
if [[ -n "$got_bad" ]]; then
  echo "FAIL: empty version in lock should read empty" >&2
  bad=1
fi

# verify-setup exits non-zero when cargo install fails (stub cargo).
test_setup_cargo_install_failure() {
  local stub rc=0
  stub=$(mktemp -d)
  cat >"$stub/cargo" <<'STUB'
#!/usr/bin/env bash
if [[ "${1:-}" == "install" ]]; then exit 42; fi
exec /usr/local/cargo/bin/cargo "$@"
STUB
  chmod +x "$stub/cargo"
  ln -sf /usr/local/cargo/bin/rustup "$stub/rustup"
  if [[ -x /usr/local/cargo/bin/wasm-bindgen ]]; then
    ln -sf /usr/local/cargo/bin/wasm-bindgen "$stub/wasm-bindgen"
  fi
  local test_path="$stub:/usr/bin:/bin"
  PATH="$test_path" ROOT="$ROOT" "$ROOT/scripts/verify-setup.sh" >/dev/null 2>&1 || rc=$?
  installed=0
  PATH="$test_path" bash -c "ROOT='$ROOT'; source '$ROOT/scripts/verify-prereqs.sh'; cargo_llvm_cov_installed" &&
    installed=1
  rm -rf "$stub"
  if [[ "$rc" -eq 0 && "$installed" -eq 0 ]]; then
    echo "FAIL: verify-setup exited 0 without installing cargo-llvm-cov (install failure swallowed)" >&2
    bad=1
  elif [[ "$rc" -ne 0 && "$installed" -eq 0 ]]; then
  :
  else
    echo "FAIL: unexpected setup/install state rc=$rc installed=$installed" >&2
    bad=1
  fi
}
test_setup_cargo_install_failure

# verify.sh must not reach step 1 when a prerequisite is missing.
strip_path_without_tools() {
  local p tool out=()
  IFS=':' read -ra parts <<<"$PATH"
  for p in "${parts[@]}"; do
    [[ -z "$p" ]] && continue
    for tool in wasm-bindgen cargo-llvm-cov; do
      [[ -x "$p/$tool" ]] && continue 2
    done
    out+=("$p")
  done
  (IFS=':'; echo "${out[*]}")
}
verify_out=$(PATH="$(strip_path_without_tools)" "$ROOT/scripts/verify.sh" 2>&1) || verify_rc=$?
verify_rc=${verify_rc:-0}
if [[ "$verify_rc" -eq 0 ]]; then
  echo "FAIL: verify.sh should fail with stripped PATH (missing tools)" >&2
  bad=1
elif grep -Fq '==> [1/8]' <<<"$verify_out"; then
  echo "FAIL: verify.sh reached step 1 with missing prereqs" >&2
  bad=1
fi

# Prevention: prereq check stays before step 1 in verify.sh.
prereq_line=$(grep -n '^check_verify_prerequisites$' "$ROOT/scripts/verify.sh" | head -1 | cut -d: -f1)
step1_line=$(grep -n 'step 1/8' "$ROOT/scripts/verify.sh" | head -1 | cut -d: -f1)
if [[ -z "$prereq_line" || -z "$step1_line" || "$prereq_line" -ge "$step1_line" ]]; then
  echo "FAIL: check_verify_prerequisites must run before step 1/8 in verify.sh" >&2
  bad=1
fi

if ! check_verify_prerequisites; then
  echo "FAIL: expected prerequisites satisfied on this runner (run ./scripts/verify-setup.sh)" >&2
  bad=1
fi

[[ "$bad" -eq 0 ]] && echo "verify-prereqs.test: OK"
exit "$bad"