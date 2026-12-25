# Agent / AI coding rules (ua571)

This repository is **public**; production hosting stays in the maintainer’s **private AWS account**. Report anything security-sensitive privately (see `SECURITY.md`), never in an issue, PR, commit or comment.

## Purpose and proof (required)

Every agent-filed issue and every PR must start with the Purpose block from the `.github` templates. Apply labels `priority:P1` | `priority:P2` | `priority:P3` and `value:high` | `value:medium` | `value:low`. A missing or vague Purpose block is a Gabriel HOLD. Dependabot and one-line chores are exempt.

## Hard prohibitions

1. **Never commit or `git add -f`:**
   - `infra/cdk.context.json` (contains AWS account ID + hosted zone ID)
   - `infra/cdk.out/**`
   - `.env`, `.env.*` (except `*.example`)
   - AWS credentials files, `*.pem`, private keys
   - `web/pkg/**`, `web/build-id.js`, `target/**` (build outputs)

2. **Never paste into source or docs:**
   - Real AWS account IDs, access keys, secret keys, session tokens
   - Live role ARNs / bucket names / distribution IDs as “defaults” in code  
     (those belong in GitHub Environment variables only)

3. **Never disable security guards** without an explicit human request:
   - Do not delete `scripts/check-secrets.sh`, denylists, or the CI `secret-guard` job
   - Do not set `core.hooksPath` away from `.githooks` without asking

4. **Before any commit**, run:

   ```bash
   ./scripts/check-secrets.sh staged
   ```

   If it fails, fix the staging set — do not force-add denied files.

## Preferred deploy / infra edits

- Edit `infra/lib/web-stack.ts`, `infra/cdk.json` (public templates only)
- Use placeholders in docs: `ACCOUNT`, `BUCKET`, `DISTRIBUTION_ID`
- Leave `cdk deploy` outputs in the human’s AWS/GitHub settings, not in git

## If you need AWS context for local synth

`cdk.context.json` may exist **locally** after deploy. It is **gitignored**.  
Do not stage it. Do not “fix” ignore rules to track it.

## Quick verification

```bash
./scripts/install-git-hooks.sh   # once per clone
./scripts/check-secrets.sh all
git ls-files infra/cdk.context.json   # must print nothing
```

## Verification (local script mirrors CI; GitHub Actions CI is live)

- CI (`.github/workflows/ci.yml`) runs on PRs to `main` and pushes to `main`, and must be green on the exact head SHA before merge; check with `gh pr checks`.
- **Prerequisites:** On a fresh clone, run `./scripts/verify-setup.sh` once before `./scripts/verify.sh`. It installs into `~/.cargo/bin` (that directory must be on `PATH`, as with a normal Rustup install — see `scripts/verify-setup.sh`). It adds `rustup` component `llvm-tools-preview`, target `wasm32-unknown-unknown`, `cargo-llvm-cov` (any version; only installed when absent — matches CI, which installs latest via `taiki-e/install-action` in `.github/workflows/ci.yml`), and `wasm-bindgen-cli` at the exact `wasm-bindgen` version in `Cargo.lock` (`scripts/verify-prereqs.sh`). Idempotent: a second run prints `ok` for each item.
- Entrypoint (run locally first): `./scripts/verify.sh` — fails fast via `scripts/verify-prereqs.sh` when a prerequisite is missing; then secret guard + docs self-check, fmt, clippy, `cargo test`, coverage gate, wasm build + artifact check, web chrome tests, infra typecheck + CDK tests. CI additionally runs a release build, the macOS/Windows test matrix, and a few inline guard checks, and must also be green. Fails fast. There is no e2e suite in this repo.
- `.githooks/pre-push` runs `cargo fmt --check`, clippy, and workspace tests before push (install via `./scripts/install-git-hooks.sh`; see [CONTRIBUTING.md](CONTRIBUTING.md)).
- Driving the real app: `.cursor/skills/verify-ua571/SKILL.md` (TUI via tmux, web via static server + headless Chrome).
- **Proof rule:** every PR body includes the `./scripts/verify.sh` output (tail with pass/fail counts) and one mutation proof (break the behavior on purpose, show the check fails, revert, show it passes).

## Gotchas

- `verify.sh` needs the tools installed by `./scripts/verify-setup.sh` plus Node/npm for `web/` and `infra/` (see Prerequisites above). `build-web.sh` can still install the wasm target and `wasm-bindgen-cli` when invoked alone, but verify checks them up front.
- `scripts/build-web.sh` reads the wasm from a relative `target/`, so do not set `CARGO_TARGET_DIR` when running it or verify.
- The git hooks are opt-in: a fresh clone has no pre-commit secret check until `./scripts/install-git-hooks.sh` runs. Run `./scripts/check-secrets.sh staged` yourself before committing.
- `scripts/check-docs.sh` fails verify if `AGENTS.md`, `CLAUDE.md`, `docs/`, `scripts/verify.sh` or the verify skill describe CI as unavailable.
- `scripts/check-deploy-docs.sh` fails verify if `docs/DEPLOYMENT.md` emergency deploy omits a site-root `--include` or `aws s3 cp` target from `.github/workflows/deploy-web.yml` (comment lines starting with `#` are ignored; active includes/cps must match the workflow).
- Changes to `infra/lib/web-stack.ts` (CloudFront, IAM, the deploy role) only take effect after the maintainer runs `npx cdk deploy`; the deploy workflow only syncs files.

