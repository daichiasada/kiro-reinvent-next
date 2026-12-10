---
inclusion: always
---

# QA and data safety

## The owner's first rule

The app can be rebuilt. The records cannot. Any change that could destroy records must be:

1. Additive or recoverable.
2. Verified with a restore test.
3. Blocked from running automatically.

## Required verification

For every task:

- `npm run build` and the relevant `scripts/*-check.mjs` checks pass.
- TypeScript checks pass (`tsc --noEmit`).
- Astryx UI changes pass `npx astryx doctor --built dist`.
- A Playwright test is added or updated for user-visible behavior.
- The test runs against the deployed app for code that touches production behavior.
- The test user and any data created by the test are deleted afterwards.

For data changes:

- Old fixtures still load and produce the same result.
- A restore or import test proves no data is lost.
- A test proves one user cannot read another user's data.
- Photos keep their original bytes unless the owner explicitly replaces them.
- Any new optional field is ignored safely by old code.

## Test environments

- Prefer a disposable CDK test stack for new backend resources.
- For web-only changes, a local static server is acceptable, except for features that need the
  CloudFront origin (S3 CORS) or a deployed Lambda. Those must run against production.
- Use temporary Cognito users with `example.com` addresses and `email_verified=true`. Never use or
  modify the owner's real account.

## Baselines to track

Known unrelated failures in the original repository include:

- `ja.ui` US34
- `ja.oplog` US105
- `ja.timelinemap` US146 and US147 (depend on the device date)
- `ja.photogroup` US149
- Several `voice.*` and `team.*` specs

When a run fails, compare against a clean build of the previous commit before calling it a
regression. Record the baseline in the QA report.

## Report format

For each task, record in `qa/reports/`:

- What was built and why.
- What was verified, with test names and target (local or production).
- What was not verified (real devices, real audio, billing, large data, other browsers).
- Remaining risks and questions.