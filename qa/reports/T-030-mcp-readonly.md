# T-030 — Read-only personal-token MCP server

## What was built and why

A local-only read-only MCP service so the owner's AI assistant can read the
owner's own re:Invent records without any write path and without trusting a
client-supplied owner. It implements the T-030 scope: Streamable HTTP
semantics, personal token hashing, owner isolation, safe read projections,
rate limiting, and no content logs. It is deliberately not deployed and has
no AWS data source.

Files added or changed:

- `services/mcp/types.ts` — `McpStore` split into `McpTokenStore` and
  `McpReadOnlyDataStore`; token record (`tokenHash`, `identityId`,
  `createdAt`, `expiresAt`, `revoked`, `lastUsedAt`, optional label), global
  counts, day/search/report/caption/conversation/Markdown view types.
- `services/mcp/tokens.ts` — `rtm_` + 32 random bytes base64url (43 chars);
  SHA-256 lowercase-hex hash; `authenticateToken` validates token shape,
  record, canonical `region:uuid` identity, expiry, and revocation, then
  updates `lastUsedAt`. Raw tokens are never stored or logged.
- `services/mcp/store.ts` — `MemoryMcpStore` with two synthetic owners and
  deterministic seed data. Safe projections explicitly omit
  `photoOriginal`, blob keys, credentials, API keys, `takenPos`, precise
  location trails, and unknown fields. Search documents are built from the
  same safe fields that tools return. Includes `issueToken` (hash only) and
  `revokeToken` helpers for the future owner UI.
- `services/mcp/tools.ts` — eight read-only tools with draft-07
  `inputSchema` (`required` arrays, `additionalProperties: false`),
  `readOnlyHint: true`, owner-scoped calls, `backupCreatedAt` + `counts` in
  every success envelope, cursor pagination, and a byte cap measured on the
  emitted pretty-printed JSON.
- `services/mcp/prompts.ts` — `write_trip_report`, instructing the client to
  use the read-only tools and write a Japanese Markdown report with source
  ids and timestamps.
- `services/mcp/server.ts` — pure request handler (no Node HTTP/AWS import):
  initialize/version negotiation, notifications/initialized (202),
  ping, tools/list, tools/call, prompts/list, prompts/get; POST JSON only;
  GET/other methods 405; no CORS; JSON-RPC errors for parse/auth/method/tool/
  params/internal failures; auth required before parsing.
- `services/mcp/node-adapter.ts` — loopback-only Node adapter (default
  `127.0.0.1`, random port; refuses `0.0.0.0`), token-bucket rate limit per
  token hash/IP, and logs only timestamp/method/status/duration.
- `services/mcp/node-http.d.ts` — minimal `node:http` declaration because the
  repo has no `@types/node`.
- `services/mcp/mcp.test.mjs` — 12 unit/protocol/security tests.
- `services/mcp/mcp-http.test.mjs` — 3 local HTTP integration tests.
- `services/mcp/README.md` — tool list, limits, auth, Lambda wiring plan, and
  the open URL/identity-pool decisions.
- `package.json` — `npm run check` now includes both MCP test files.
- `tsconfig.json` — `allowImportingTsExtensions` so the Node type-stripped
  tests can resolve the MCP modules' runtime `.ts` imports.
- `.kiro/specs/reinvent-next-foundation/tasks.md` — T-030 marked `[x]` with
  the completion/deferred note.

Why this shape: the old data plane is keyed by the existing Cognito identity
id (`backup/<identityId>/...`). A token row is the only place MCP ownership
comes from, so a caller cannot select another user by body, path, or tool
argument. The pure handler can be wrapped by a Lambda Function URL later
without changing tool semantics.

## Verification

Target: **local only**. No AWS endpoint, S3 object, DynamoDB table, real
backup, real token, real user, deployed URL, or live MCP client was used.

- Root `npm run check`: **62 tests pass** (47 existing shared tests + 15 new
  MCP tests).
- Root `npm run typecheck`: `tsc --noEmit` passes.
- MCP unit/protocol tests (`mcp.test.mjs`, 12):
  1. `token format is rtm_ + 32 random bytes base64url and only SHA-256 is stored`
  2. `token authentication validates owner, expiry, revocation, and lastUsedAt`
  3. `tool definitions are read-only draft-07 schemas with required arrays`
  4. `every tool returns backupCreatedAt/counts and only safe fields`
  5. `search only covers fields in the returned view and never crosses owners`
  6. `tool responses respect a small byte cap and paginate with nextCursor`
  7. `initialize negotiates protocol versions and notifications/ping work`
  8. `authentication failures are JSON-RPC errors and never echo the token`
  9. `JSON-RPC errors cover parse, method, tool, argument, and size failures`
  10. `write_trip_report prompt is listed and instructs Japanese cited reporting`
  11. `prompts/list and prompts/get work over the protocol`
  12. `the tool list is exactly the read-only T-030 surface`
- MCP HTTP integration tests (`mcp-http.test.mjs`, 3):
  1. `local HTTP adapter serves initialize, tools, and prompts on 127.0.0.1`
     — random port, bearer `fetch`, initialize, notifications, tools/list,
     tools/call, prompts/list, GET/OPTIONS 405, no CORS, log redaction.
  2. `adapter rate limit is a small in-memory token bucket` — third request
     gets 429 and `Retry-After`; token is absent from logs.
  3. `adapter refuses to bind a public address` — `0.0.0.0` is rejected.
- Security cases covered: missing token, malformed Authorization header,
  unknown token, expired token, revoked token, invalid JSON, unknown tool,
  invalid/oversized arguments, unknown owner-like arguments, invalid cursor,
  wrong content type, oversized body, owner A reading owner B's report/search
  results, and private markers (`photoOriginal`, credentials, API keys,
  location coordinates) absent from every tool response.
- Pagination tests use a 900-byte cap and a 500-byte cap and verify that the
  emitted content stays under the cap and that Markdown pages concatenate to
  the full text.
- No external network is used. The adapter binds only loopback and the tests
  use only synthetic data/tokens.

## What was not verified

- **Deployment is deferred.** No Lambda Function URL, API Gateway,
  CloudFront, IAM role, DynamoDB table, S3 policy, or `cdk diff` exists.
- **Live client checks are deferred.** No Kiro/Claude/MCP Inspector session,
  real client protocol negotiation, SSE behavior, or real bearer token was
  exercised. Protocol behavior is covered by local handler tests only.
- No production `McpStore` implementation, real backup/S3 read, real
  Cognito identity id, or real cross-user AWS IAM/prefix test was run.
- No global rate limit, WAF rule, daily counter, CloudWatch log review,
  billing alarm, or cost measurement was run. The adapter's token bucket is
  per process and is not a production global limit.
- No browser, phone, PC UI, accessibility, or load test was run (this task has
  no UI).
- No real large backup was used; the 64 KiB cap was exercised with small
  synthetic pages, not with production-sized records.

## Data safety / cost / remaining risks

- Read-only/offline: no writes to user records, no S3/DynamoDB/AWS SDK calls,
  no real user data, no secrets, and no deployment. Synthetic fixtures include
  deliberately planted private fields to prove they do not leak.
- No new AWS resource and no paid call, so observed worst-case daily cost for
  this task is ¥0. Production Lambda/DynamoDB/S3/WAF prices and request caps
  are **未確認** and must be checked before deployment.
- Main residual risks for the production wrapper:
  - treating the in-memory limiter as global; it must be replaced/augmented
    with a global limit and daily cap;
  - accidentally logging Authorization headers or bodies in Lambda;
  - broadening safe projections so private fields or unknown storage fields
    enter a response;
  - allowing a caller-supplied owner to reach storage; the wrapper must keep
    passing only the token-derived identity id;
  - reading the real backup without the owner's decision on bucket access and
    the existing identity pool.
- Open owner decisions are recorded in `services/mcp/README.md`: endpoint URL
  and Function URL auth mode, existing user/identity pool ids and region, and
  whether MCP reads the existing backup bucket or a separate snapshot.
- Follow-up: T-031 Markdown/`llms.txt` should reuse the same safe snapshot
  builder, and T-032 should add the owner token issue/revoke/expiry UI.