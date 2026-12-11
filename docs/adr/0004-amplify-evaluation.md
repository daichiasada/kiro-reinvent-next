# ADR 0004: Evaluate the new AWS Amplify for the next web shell

- Status: accepted (evaluation only; no migration implemented)
- Date: 2026-12-11
- Task: T-040
- Announcement: F1 in `docs/reinvent-2026-announcement-map.md`
- Parent: [daichiasada/kiro-reinvent#17](https://github.com/daichiasada/kiro-reinvent/issues/17)

## Context

The new app is a local-first Vite + React + Astryx PWA. Its data contract is the existing
backup/share formats, with IndexedDB on the device, S3 backups, DynamoDB share/token rows, and
Lambda/Function URL or API Gateway endpoints. Identity is the existing Cognito user pool plus
identity pool, and IAM scopes data by Cognito identity ID. The current hosting plan is S3 +
CloudFront, and infrastructure is AWS CDK.

The re:Invent 2026 Amplify relaunch combines hosting, PostgreSQL, auth, and a generated Data API in
one service. This ADR records what is publicly confirmed and whether it fits. **No AWS resources
were created and no deployment was made for this evaluation.**

## Sources checked (2026-12-11)

- AWS What's New: [Reintroducing AWS Amplify for web apps that go live in under a minute](https://aws.amazon.com/about-aws/whats-new/2026/11/reintroducing-aws-amplify-for-web-apps/)
- Amplify docs: [Amplify backend](https://docs.aws.amazon.com/amplify/latest/userguide/deploy-backend.html),
  [How the backend works](https://docs.aws.amazon.com/amplify/latest/userguide/backend-how-it-works.html),
  [Auth](https://docs.aws.amazon.com/amplify/latest/userguide/backend-auth.html),
  [Social sign-in and OAuth](https://docs.aws.amazon.com/amplify/latest/userguide/backend-auth-social.html),
  [Frameworks](https://docs.aws.amazon.com/amplify/latest/userguide/server-side-rendering-amplify.html),
  [Deploy a website](https://docs.aws.amazon.com/amplify/latest/userguide/getting-started.html),
  [Pricing and spend limits](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html)
- AWS pricing: [AWS Amplify pricing](https://aws.amazon.com/amplify/pricing/)

The docs call the CLI `aws amplifygen3`; they explicitly distinguish it from Amplify Gen 2
(`npm create amplify` / `npx ampx sandbox`). Existing Amplify apps continue to run unchanged.

## What is confirmed

| Area | Publicly confirmed behavior |
|---|---|
| Hosting | One service provides global CDN hosting, framework builds, preview environments, and one-step rollback. Vite is auto-detected; static output needs no SSR adapter. `aws amplifygen3 deploy` creates a preview URL and `--env production` promotes it. Git-based deploys build frontend and backend together. |
| PostgreSQL | Each backend branch has its own PostgreSQL 17 database, defined by SQL migrations. It sleeps after 5 minutes without traffic and wakes on request; capacity scales with load. Preview branches do not copy production rows or users. |
| Auth | Managed Better Auth supports email/password, social/OIDC providers, passkeys, two-step verification, and passwordless. **An existing Amazon Cognito user pool can be connected as a provider** using `domain`, `region`, and `userPoolId`. A new user pool is therefore not required for that sign-in path. |
| Data API | A PostgREST-compatible Data API is generated from tables. Browser requests use a publishable key and the signed-in user's token; row-level security (RLS) restricts rows. The client SDK is `@aws-amplifygen3/backend-client-js`. |
| Regions | The What's New page lists 9 Regions, including **US West (Oregon) = us-west-2**. |
| Pricing model | Basic is **USD $0/month** (25 apps, 2 backends, 100 BCU-hours per backend, 1 GB database storage per backend, 100 GB transfer, 1M CDN requests). Pro is **$20/month** and Pro Plus **$45/month**, with larger shared allowances. Overages are off by default; Pro/Pro Plus can set an overage cap. Published overage rates are $0.12/vCPU-hour, $0.016/GB-hour, $0.10/BCU-hour, and $0.125/GB-month. Plan allowances are global across Regions. |
| Cost stops | On Basic, reaching an allowance pauses that resource and Amplify never bills the plan. A free backend unused for 7 days is paused and must be resumed with `aws amplifygen3 backend resume`. On Pro/Pro Plus, compute/backend pauses at allowance unless overage is enabled; content delivery has no overage charge. |

## What is not confirmed

1. **Exact us-west-2 price (未確認).** The public pricing page and docs publish the USD plan prices
   above but do not present a separate per-Region rate card, and this evaluation did not query the
   Price List API, the console, or a bill. Region availability in Oregon is confirmed; the exact
   regional invoice amount, tax treatment, and any future regional price difference are not.
   No paid plan should be enabled until this is checked in the target account.
2. **Existing identity-pool / IAM compatibility (未確認).** Connecting the existing user pool is
   documented. Preserving the existing **Cognito identity ID** (`region:uuid`) and the current
   `cognito-identity.amazonaws.com:sub` IAM scoping is not. Amplify Auth is managed Better Auth and
   stores users per backend branch; Data API authorization uses the Amplify user ID in RLS. The
   docs do not promise a Cognito identity-pool exchange for an Amplify Auth session. Thus "existing
   sign-in" is confirmed, but "same identity ID and IAM permissions" is not.
3. **Hosting parity for this app (未確認).** The docs confirm Vite SPA hosting, but not our exact
   requirements: multiple static entry points (`/` and `/share/`), SPA fallback for share links,
   service-worker/PWA update behavior, custom cache rules, and the required
   `noindex, no-store, no-referrer` response headers on share/Markdown responses.
4. **Production fit of free/paused capacity (未確認).** Basic pauses a backend after 7 idle days
   and pauses delivery at its allowance. That is acceptable for a disposable spike, not evidence
   that Basic is suitable for a production conference shell.
5. **Data API as a replacement for the share/MCP design (未確認).** The generated API does not
   document our snapshot-token model, per-share revocation, separate personal AI tokens, or the
   exact read-only projections. No evidence supports replacing the T-021/T-030/T-031/T-032 design.

## Comparison with the current plan

| Concern | Current plan | New Amplify | Evaluation |
|---|---|---|---|
| Web shell | S3 + CloudFront static PWA | Global CDN hosting with previews and rollback | Amplify is viable for a Vite shell; share/PWA/header parity must be proven. |
| Identity | Existing Cognito user + identity pools; IAM by identity ID | Managed Better Auth; existing user pool can be an external provider | Keep the existing in-app Cognito session for the shell. Do not put Amplify Auth on the critical identity path yet. |
| Data | IndexedDB first; S3 backup; DynamoDB share/token rows | PostgreSQL per branch + RLS | Do not move the source of truth. Server-side PostgreSQL conflicts with local-first durability and the additive backup contract. |
| API | Lambda Function URLs/API Gateway; custom share/MCP tokens | Generated PostgREST Data API | Keep custom share/MCP endpoints. The generated API is not a drop-in replacement. |
| Operations | CDK, reviewable diffs, disposable stacks | `amplifygen3` CLI/Git deploys; previews own their data | Useful for a new shell. Avoid a second IaC/deploy path for the data plane. |
| Cost | Pay-per-use S3/CloudFront/Lambda/DynamoDB | Flat plan + allowances; optional capped overage | Basic is $0; Pro is $20 with overage off. Fits the daily cap; exact regional invoice is unverified. |

## Cost gate

- **Static-only spike on Basic:** worst-case Amplify charge is **$0/day** because Basic has no
  billing path and pauses at allowance. Other AWS services used by the app keep their own limits.
- **Pro shell with overages off:** **$20/month**; the service pauses at the allowance rather than
  creating an unbounded bill. This is far below ¥10,000/day.
- If overages are ever enabled, set a monthly cap of at most **$50** and treat it as a hard spend
  limit. At the planning rate of ¥160/USD, even consuming the whole cap in one day is about
  **¥8,000**, below the owner's limit. Do not enable uncapped overage. Record actual usage and
  re-check prices before any production decision.

## Recommendation

**Adopt Amplify only for a future new shell, with the existing identity kept in the app; keep CDK
+ CloudFront/S3/DynamoDB/Lambda as the data, identity, and production-fallback plane.** Do not adopt
Amplify Auth, PostgreSQL, or the generated Data API as the system of record for this app now.

In concrete terms:

1. The only candidate for a first adoption is **Amplify Hosting for a static Vite shell**, behind
   a disabled-by-default `amplifyShell` flag. The app continues to use the existing Cognito
   user-pool/identity-pool session code (T-022); Amplify Auth is not required.
2. CDK + CloudFront remains the production path for the existing shell, share links, AI Markdown,
   MCP, backups, and IAM-scoped data. This ADR does not authorize a cutover or backend migration.
3. If "Amplify adoption" is taken to mean Amplify Auth + PostgreSQL as the source of truth, the
   recommendation is **no-go**. That would weaken local-first durability and break the current
   identity/data-isolation model without demonstrated parity.
4. Re-evaluate the backend only after a separate spec proves import/restore, identity ID
   preservation, RLS isolation, share-token semantics, and a full cost model.

## Small migration spike plan (future work; not executed)

No step below was run for T-040. Any deployment or resource creation needs owner approval and
must be disposable.

1. **Local configuration only.** In a throwaway copy of `apps/web`, run
   `aws amplifygen3 local init` without deploying. Confirm the detected Vite build/output and save
   the proposed `amplify.jsonc`; ensure there is no `backend` block.
2. **Disposable hosting spike (us-west-2, Basic).** After approval, deploy only static output with
   synthetic data. Verify preview URL, rollback, asset paths, SPA fallback, `/share/`, service
   worker update, cache behavior, 404s, and the required `noindex/no-store/no-referrer` headers.
   Do not modify the production user pool, clients, callbacks, identity pool, buckets, or DNS.
3. **Identity check.** Sign in with a temporary test user through the app's existing Cognito code
   and prove the T-022 identity-ID/own-prefix behavior. Do not switch to Amplify Auth for this
   spike. Record whether the hosted shell changes any token or CORS behavior.
4. **Browser and safety checks.** Run Playwright at 412x915, 915x412, and 1280x800 with synthetic
   fixtures only. Confirm no real records, cross-user prefixes, analytics, or unexpected external
   requests are involved.
5. **Cost and cleanup.** Record build minutes, BCU/CDN usage, and the price shown in the target
   account. Delete the disposable app and verify no resources remain. Add a short report before
   deciding whether the `amplifyShell` flag may be enabled.

**Exit criteria:** adopt the hosting-only shell only if all parity checks pass, identity IDs and
data isolation remain unchanged, the us-west-2 cost is documented, and rollback is the existing
CloudFront URL. Otherwise keep CDK + CloudFront for the shell as well.

## Consequences

- The repository keeps its current local-first, CDK, and Cognito identity architecture.
- A future shell experiment is small and reversible; it is not a full migration.
- Amplify's integrated backend remains an option for a different product, but it is not a natural
  fit for this app's existing records and user-owned prefixes.
