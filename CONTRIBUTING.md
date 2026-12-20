# Contributing to ua571

Thanks for your interest. This is an unofficial fan recreation of a movie prop UI.

## Development

On Linux, native fire SFX needs ALSA headers (Debian/Ubuntu: `sudo apt-get install libasound2-dev pkg-config`). macOS and Windows do not.

**Canonical gate before a PR:** `./scripts/verify.sh` (secret guard + docs self-check, fmt, clippy, tests, coverage floor, wasm build, web chrome tests, infra typecheck + CDK tests). CI additionally runs a release build, the macOS/Windows test matrix, and a few inline guard checks, and must also be green. See [AGENTS.md](AGENTS.md).

```bash
# Once per clone — repo hooks (secret pre-commit + Rust pre-push)
git config core.hooksPath .githooks
# or: ./scripts/install-git-hooks.sh  (same hooksPath + chmod helper scripts)

./scripts/verify.sh

cargo test --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo fmt --all
# Coverage (CI job `coverage`; fails under 65% workspace lines)
# needs cargo-llvm-cov + rustup component llvm-tools-preview
cargo llvm-cov --workspace --locked --fail-under-lines 65
cargo run -p ua571-tui
cargo run -p ua571-pixel -- --no-boot

# Before committing (also runs automatically via pre-commit)
./scripts/check-secrets.sh staged
```

**Never commit** `infra/cdk.context.json`, AWS credentials, or `.env` files.  
See [docs/SECURITY_GUARDS.md](docs/SECURITY_GUARDS.md) and [AGENTS.md](AGENTS.md).

Web frontend:

```bash
./scripts/build-web.sh
python3 -m http.server 8080 --directory web

# Web chrome tests (Node; CI job `web`, verify step 7). Not run by `cargo test`.
npm --prefix web test
```

Optional UI fuzzing (on demand, local only; not part of verify or CI). Needs Chrome or Chromium (set `CHROME` to override the path):

```bash
npm --prefix web ci
npm --prefix web run fuzz            # 60s; pass a duration: npm --prefix web run fuzz -- 2m
```

It builds the wasm bundle, serves `web/` on a free `127.0.0.1` port, and runs [Bombadil](https://github.com/antithesishq/bombadil) with the page properties in `web/fuzz/properties.ts`. Chrome is blocked from every non-loopback host, and traces land in the gitignored `fuzz-out/`.

## Project layout

| Crate | Role |
|-------|------|
| `ua571-core` | Domain / simulation only (no UI) |
| `ua571-render` | Shared monochrome GRiD-style drawing |
| `ua571-audio` | Native fire SFX (TUI + pixel) |
| `ua571-tui` | Terminal UI |
| `ua571-pixel` | Desktop window UI |
| `ua571-web` | WASM bindings for the browser |

## Guidelines

- Keep simulation and UI separated: domain logic belongs in `ua571-core`.
- Prefer pure functions and unit tests for fire rules and navigation.
- Do **not** add real weapon-control interfaces, targeting of real people, or non-simulated hardware arming.
- Respect film IP: no official logos/assets; keep the fan-work disclaimer in the README and NOTICE.
- Credit upstream inspiration ([tschak909/UA571C](https://github.com/tschak909/UA571C)) when relevant.
- Do not commit `web/pkg/` or `target/` (build artifacts).

## Pull requests

`main` is protected once the repository is public: **changes go through a PR** and CI must pass.

1. Fork and branch from `main`.
2. Keep commits focused.
3. Ensure CI passes (`secret-guard`, matrix `check` on Linux/macOS/Windows, `coverage`, `wasm32`, `web`, `infra`).
4. Maintainer squash-merges. Do not expect direct push access.

Maintainer GitHub settings: [docs/GITHUB.md](docs/GITHUB.md).
