# Deploying ua571.danielendara.com

This project is designed so the **source can be public** while production hosting stays in the maintainer’s AWS account. Contributors never need AWS credentials.

## Architecture

```
GitHub Actions (main only, canonical repo)
        │  OIDC → IAM role ua571-github-deploy
        ▼
     S3 (private)  ←── OAC ──→  CloudFront
                                   │
                    ACM (us-east-1) + Route53
                                   │
                      https://ua571.danielendara.com
```

| Piece | Purpose |
|-------|---------|
| `infra/` | AWS CDK stack: bucket, cert, distribution, DNS, deploy role |
| `.github/workflows/deploy-web.yml` | Build WASM (artifact) + production sync + invalidate |
| `web/` | Static host + `pkg/` (build artifact, not committed) |

## Deploy workflow concurrency

`deploy-web.yml` splits **build** and **production sync** into two jobs so concurrency can differ before and after S3/CloudFront writes ([GitHub: control workflow concurrency](https://docs.github.com/en/actions/using-jobs/using-concurrency), [deployments + concurrency](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments)):

| Job | `environment` | Concurrency group | `cancel-in-progress` | Effect |
|-----|---------------|-------------------|----------------------|--------|
| `build` | (none) | `deploy-web-build-${{ github.ref }}` | `true` | A newer push to `main` cancels in-flight or queued builds from older pushes so stale commits do not reach the sync/approval gate. |
| `sync` | `production` | `deploy-web-sync-${{ github.ref }}` | `false` | At most one upload run per branch; default `queue: single` replaces a *concurrency-pending* sync with a newer one, but an active S3/CloudFront sync is never cancelled mid-way. |

With required reviewers on `production`, the **sync** job shows status **Waiting** until someone approves ([required reviews](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments#using-required-reviews-in-workflows)). Concurrency **pending** (waiting on the group) and environment **Waiting** (waiting on approval) are separate gates; splits + `cancel-in-progress: true` on **build** ensure only the latest built commit queues sync, but if several sync jobs are already **Waiting** for approval, approve the run whose commit matches the newest `main` push (there is no GitHub knob that auto-dismisses older approval prompts when a newer push lands).

## Open-source safety model

| Actor | Can deploy to production? |
|-------|---------------------------|
| Maintainer push to `main` on `danielendara/ua571` | Yes (OIDC role) |
| Pull requests / forks | **No** — workflow `if:` blocks; OIDC `sub` won’t match |
| Random clone / self-host | Build locally; host anywhere static |

- **No long-lived AWS access keys** in the repository.
- Deploy uses **GitHub OIDC** + IAM role trust limited to this repository's `production` Environment (exact match, no wildcards):
  - classic: `repo:danielendara/ua571:environment:production`
  - immutable id form (GitHub default on some accounts): `repo:danielendara@293949/ua571@1315671999:environment:production`
- The workflow also restricts to `main` + Environment `production`, so Environment protection rules (for example required reviewers or a `main`-only deployment branch rule) apply to every deploy.
- GitHub **Environment** `production` holds variables (and optional required reviewers).

## One-time AWS setup (maintainer)

Prerequisites: AWS CLI + CDK bootstrap in **us-east-1**, Route53 zone for `danielendara.com`.

### 1. GitHub OIDC provider (once per account)

If you already use GitHub Actions → AWS OIDC (common), reuse it:

```bash
# Find existing provider ARN
aws iam list-open-id-connect-providers
```

If none exists, the CDK stack can create one. If create fails with “already exists”, redeploy with:

```bash
cd infra
npx cdk deploy -c githubOidcProviderArn=arn:aws:iam::ACCOUNT:oidc-provider/token.actions.githubusercontent.com
```

### 2. Deploy infrastructure

```bash
cd infra
npm install
npx cdk bootstrap aws://ACCOUNT/us-east-1   # if not already
npx cdk deploy
```

Stack outputs:

| Output | GitHub variable |
|--------|-----------------|
| `DeployRoleArn` | `AWS_ROLE_ARN` |
| `BucketName` | `UA571_S3_BUCKET` |
| `DistributionId` | `UA571_CLOUDFRONT_DISTRIBUTION_ID` |

Site URL: **https://ua571.danielendara.com**

### 3. GitHub configuration

1. Repo → **Settings → Environments → New environment: `production`**
2. Add **Environment variables** (not secrets — these are not confidential identifiers):

   | Name | Value |
   |------|--------|
   | `AWS_ROLE_ARN` | from stack output `DeployRoleArn` |
   | `UA571_S3_BUCKET` | from `BucketName` |
   | `UA571_CLOUDFRONT_DISTRIBUTION_ID` | from `DistributionId` |

3. Optional: enable **required reviewers** on `production` so deploys need approval even on `main`.  
   Launch default: **no extra approval** — `main` deploys automatically. See [GITHUB.md](GITHUB.md).

Repo/org variables also work if you prefer; the workflow reads `vars.*`.

### 4. First deploy

- **Actions → Deploy web → Run workflow**, or  
- Push to `main` with changes under any of: `crates/ua571-core/`, `crates/ua571-render/`, `crates/ua571-web/`, `web/`, `scripts/build-web.sh`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, or `.github/workflows/deploy-web.yml`.

## Local deploy (emergency)

```bash
./scripts/build-web.sh
# Upload pkg/ first. Do not `aws s3 sync web/ … --delete` — excluding pkg/*
# plus --delete wipes destination pkg/ (WASM 404 until re-upload).
# pkg/ URLs use ?v=BUILD_ID — long-lived immutable cache; site chrome stays short.
PKG_CACHE="public,max-age=31536000,immutable"
CACHE="public,max-age=60,must-revalidate"
aws s3 sync web/pkg/ s3://$UA571_S3_BUCKET/pkg/ --delete \
  --exclude "*" --include "*.js" --include "*.wasm" \
  --cache-control "${PKG_CACHE}"
aws s3 cp web/pkg/ua571_web_bg.wasm s3://$UA571_S3_BUCKET/pkg/ua571_web_bg.wasm \
  --content-type "application/wasm" \
  --cache-control "${PKG_CACHE}"
aws s3 sync web/ s3://$UA571_S3_BUCKET/ \
  --exclude "*" \
  --include "index.html" --include "main.js" --include "prefs.js" \
  --include "sentry-row.js" --include "sentry-row.css" \
  --include "build-id.js" --include "style.css" --include "*.png" \
  --include "favicon.svg" \
  --cache-control "${CACHE}"
aws s3 cp web/favicon.svg s3://$UA571_S3_BUCKET/favicon.svg \
  --content-type "image/svg+xml" \
  --cache-control "${CACHE}"
aws s3 cp web/manifest.webmanifest s3://$UA571_S3_BUCKET/manifest.webmanifest \
  --content-type "application/manifest+json" \
  --cache-control "${CACHE}"
aws cloudfront create-invalidation \
  --distribution-id $UA571_CLOUDFRONT_DISTRIBUTION_ID \
  --paths "/*"
```

Requires IAM permissions equivalent to the deploy role (your personal admin user is fine).

## Self-hosting (anyone)

No AWS required:

```bash
./scripts/build-web.sh
# Serve the web/ directory over HTTPS (any static host)
python3 -m http.server 8080 --directory web   # local only
```

Suitable hosts: Cloudflare Pages, Netlify, GitHub Pages, nginx, S3+CloudFront, etc.  
Upload the **contents** of `web/` including `web/pkg/`.

## Troubleshooting

### WASM fails to instantiate / wrong MIME after deploy

`pkg/*` is **not** rewritten to `index.html`. A missing `ua571_web_bg.wasm` is a real **404**.

1. Confirm `web/pkg/ua571_web_bg.wasm` exists after `./scripts/build-web.sh`.
2. Confirm the workflow's “Sync to S3” step uploaded `pkg/` (the earlier “Verify package artifacts” step only checks the local build, before anything is uploaded).
3. Invalidate CloudFront and hard-refresh.

SPA-style paths without a file extension (`/foo`) are rewritten to `/index.html` by a CloudFront Function on the default behavior. That change lives in `infra/lib/web-stack.ts` and takes effect only after **`npx cdk deploy`** (the static `deploy-web` workflow does not update CloudFront config).

## Stack context knobs

Set with `-c key=value` on `cdk deploy`, or in `infra/cdk.json` (which sets the first three). The others fall back to the defaults in `infra/lib/web-stack.ts`.

| Context key | Default |
|-------------|---------|
| `domainName` | `ua571.danielendara.com` |
| `hostedZoneName` | `danielendara.com` |
| `githubRepo` | `danielendara/ua571` |
| `githubOwnerId` | `293949` (GitHub numeric owner id for OIDC `sub` immutable form) |
| `githubRepoId` | `1315671999` (GitHub numeric repo id; same) |
| `githubOidcProviderArn` | (optional) existing OIDC provider |

## Cost notes

- S3 + CloudFront PriceClass 100, no access logs: typically **cents/month** at demo traffic.
- ACM cert and Route53 alias records: standard Route53 query fees only (zone already exists).

## Making the repo public

No infrastructure change required. When you flip GitHub visibility to public:

1. Confirm Environment `production` variables still set.
2. Confirm OIDC trust still lists `danielendara/ua571` with `:environment:production` (forks still cannot deploy).
3. Update README demo link if needed (already points at the custom domain).
