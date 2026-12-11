# T-022 — Cognito identity mapping

## What was built and why

A pure TypeScript identity-mapping module that maps the signed-in user-pool
ID token to the **existing** Cognito identity ID. The old data plane is keyed
by identity ID (`backup/<identityId>/...`), so using the user-pool `sub` or a
client-supplied owner would either miss the owner's records or cross the
user boundary.

Files added or changed:

- `services/shared/identity.ts` — new module:
  - `AuthTokens` (`idToken` only) and `IdentityProvider`.
  - `identityIdFromIdToken(idToken)` — validates the three-segment JWT shape
    and returns `{ sub, aud, iss }`. It does **not** verify the signature,
    `exp`/`nbf`, issuer, audience, or `token_use`; that validation belongs to
    Cognito GetId or a server-side JWT authorizer. Despite its name it does
    not return a Cognito identity ID.
  - `isValidIdentityId(id)` — canonical `region:uuid` shape check.
  - `CognitoGetIdProvider` — calls the Cognito Identity JSON API `GetId` at
    `https://cognito-identity.<region>.amazonaws.com/` with `IdentityPoolId`
    and the Logins key
    `cognito-idp.<region>.amazonaws.com/<userPoolId>`, using `fetch`, an
    `AbortController` timeout (5 s default, 30 s maximum), `cache: no-store`,
    `credentials: omit`, and `no-referrer`. It returns only the validated
    identity ID string. Errors are `IdentityError` values with stable codes
    (`invalid-config`, `invalid-token`, `invalid-identity`, `invalid-prefix`,
    `timeout`, `network`, `http`, `invalid-response`) and never contain the
    token.
  - `ownPrefix(identityId, prefix)` — builds `.../<identityId>/` after
    validating the ID; rejects empty prefixes, `..`, absolute/URL-like paths,
    unsafe segments, and prefixes naming a different valid identity ID.
  - The provider rejects token bags carrying `identityId`, `owner`, `sub`, or
    common aliases, and no API accepts an identity ID from a request body.
- `services/shared/identity.test.mjs` — 15 unit tests (list below).
- `services/shared/README.md` — T-022 section covering the flow, why the ID
  token is used, the server-side verification boundary, the future stack
  configuration, and cost status.
- `.kiro/specs/reinvent-next-foundation/tasks.md` — T-022 marked `[x]` with
  the completion note.
- `package.json` — `npm run check` includes `identity.test.mjs`.

Why the ID token: the earlier old-app verification (recorded in the old
app's `MCP_DESIGN.md`, not in this repository) showed that `GetId` accepts
the user's ID token and returns the identity ID, while an access token was
rejected for missing an `aud` claim. The module therefore accepts only
`AuthTokens.idToken` and rejects access-token-shaped JWTs locally.

## Verification

Target: **local only**. No AWS endpoint, real user pool, real identity pool,
real token, real user, or deployment was used.

- Root `npm run check`: **47 tests pass** (9 model-policy, 10 backup-reader,
  13 share-reader, 15 identity). The identity tests are:
  1. `identityIdFromIdToken extracts sub/aud/iss without verifying the signature`
  2. `identityIdFromIdToken rejects malformed JWT shapes and missing claims`
  3. `an access-token-shaped JWT is rejected for missing aud`
  4. `isValidIdentityId accepts only canonical region:uuid values`
  5. `CognitoGetIdProvider calls GetId with the ID token and returns only the identity id`
     — asserts the URL, `X-Amz-Target`, content type, exact body
     (`IdentityPoolId` and the user-pool Logins key), omitted credentials,
     `no-store`, and the returned ID.
  6. `a malformed identity id returned by GetId is rejected`
  7. `a non-ok GetId response throws a clear HTTP error`
  8. `invalid JSON, missing IdentityId, and network failures are clear errors`
  9. `GetId enforces its timeout`
  10. `invalid provider configuration is rejected before any request`
  11. `caller-supplied identity, owner, or sub cannot be passed to the provider`
  12. `ownPrefix builds owner-scoped prefixes without duplicating the identity`
  13. `ownPrefix rejects empty, traversal, malformed, and cross-user prefixes`
  14. `a caller-supplied identity cannot select another user prefix`
  15. `the test suite uses a mocked fetch and never the network`
- Root `npm run typecheck`: `tsc --noEmit` passes.
- All pool IDs, identity IDs, tokens, and JWTs in the tests are synthetic.
  The test file replaces `globalThis.fetch` with a throwing stub in test 15
  and every provider test injects its own mock, so no network is used.

## What was not verified

- No live Cognito `GetId` call was made. The API behavior is taken from the
  old app's documented verification, not re-tested here.
- No real user-pool ID token, access token, signature, expiry, issuer,
  audience, or `token_use` was checked. The local JWT parser deliberately
  does not authenticate tokens.
- No real identity ID, S3 prefix, IAM policy, or cross-user access test was
  run against AWS. The prefix tests use synthetic IDs only.
- The new stack has no account/region or imported pool configuration yet;
  that decision remains with the owner.
- No browser, Lambda, API Gateway authorizer, or deployed runtime was
  exercised. The module is not wired into any app or infrastructure.

## Data safety / cost / remaining risks

- Read-only/offline: no writes, storage, AWS SDK, deployment, or production
  configuration changes. No real user data or secrets are in the tests.
- No new AWS resource and no paid call, so the observed worst-case daily
  cost for this task is ¥0. Cognito pricing and a request cap must be
  verified (未確認) before deployment; GetId itself needs no new IAM
  permission.
- The main security risk is misuse of the helper: `identityIdFromIdToken`
  must never be treated as authentication, and `ownPrefix` must receive the
  provider-resolved identity ID, never a request-body/query/URL value. Both
  constraints are documented in `identity.ts` and
  `services/shared/README.md`.
- `ownPrefix` compares complete canonical identity IDs. Future prefix
  formats (for example a different region partition or additional path
  layers) must be reviewed rather than bypassing the helper.
- Follow-up after the owner picks account/region: import the existing user
  pool and identity pool, configure `AWS_REGION`/`USER_POOL_ID`/
  `IDENTITY_POOL_ID`, and validate the GetId flow in a disposable test stack
  with a temporary `example.com` user before any production use.