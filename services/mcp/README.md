# Read-only MCP server (`services/mcp`)

> **Status (T-030): local, read-only, not deployed.** This package contains a
> pure Streamable HTTP MCP handler and a loopback-only Node adapter for tests.
> It makes no AWS calls, reads no S3/DynamoDB data, uses no real user data, and
> has no public URL. Deployment and live MCP-client checks are deferred.

## Purpose

Let the owner's AI assistant (Kiro, Claude, or another MCP client) read the
owner's own re:Invent records and write a report. The server is read-only:
there is no write tool, no mutation of backup data, and no owner id in any
tool argument. Ownership comes only from the personal access token record.

## Files

| File | Role |
|---|---|
| `types.ts` | `McpStore` token/data interfaces and safe view types. |
| `tokens.ts` | `rtm_` token generation, SHA-256 hashing, token-record authentication. |
| `store.ts` | `MemoryMcpStore` with synthetic two-owner seed data and safe projections. |
| `tools.ts` | Eight read-only tool definitions, argument validation, pagination, size caps. |
| `prompts.ts` | `write_trip_report` prompt. |
| `server.ts` | Pure JSON-RPC/MCP handler; no Node HTTP or AWS import. |
| `node-adapter.ts` | Loopback-only Node HTTP adapter with token-bucket rate limit and safe logs. |
| `node-http.d.ts` | Minimal `node:http` declaration (this repo has no `@types/node`). |
| `mcp.test.mjs` | Unit/protocol/security tests. |
| `mcp-http.test.mjs` | Local HTTP integration tests on `127.0.0.1:0`. |

## Tools

All tools are read-only (`readOnlyHint: true`), use JSON Schema draft-07
`inputSchema` with a `required` array and `additionalProperties: false`, and
return a JSON envelope containing `backupCreatedAt` and global `counts`
(`days`, `reports`, `entries`, `photos`, `captionRuns`, `conversations`).

| Tool | Required args | Optional args | Returns |
|---|---|---|---|
| `get_backup_status` | — | — | Backup timestamp and global counts. |
| `list_days` | — | `cursor` | Days newest-first with per-day counts. |
| `get_day` | `day` | `cursor` | Safe memo/photo/caption/conversation rows for one day. |
| `search` | `query` | `kinds`, `from`, `to`, `cursor` | Hits from safe returned-view fields only. |
| `get_memo_report` | `id` | `cursor` | Report metadata, generated output, and paged entries. |
| `get_caption_run` | `id` | `cursor` | Caption summary and paged `en`/`ja` lines. |
| `get_conversation` | `id` | `cursor` | Conversation metadata and paged items. |
| `get_markdown_summary` | — | `from`, `to`, `cursor` | Japanese Markdown with source ids, paged by character. |

`get_day`, `search`, `list_days`, and the per-record tools return
`nextCursor` when a page is truncated. Pass it back as `cursor` to continue.
Cursors are opaque and bound to the tool and argument set.

### Privacy projection

- `photoOriginal`, blob keys/URLs, credentials, API keys, `takenPos`, and
  precise location trails are never returned.
- Unknown storage fields are dropped because every response is built from an
  explicit safe projection, not by spreading storage rows.
- Hidden records are included because the owner selected all of their own
  data, but they are marked `hidden: true` (Markdown uses `[非表示]`).
- `search` searches only fields that appear in a returned view. It does not
  search hidden storage fields, EXIF/location values, or secrets.
- `get_markdown_summary` includes memo text and caption summaries with source
  ids, but not conversation full text or caption full text by default.

## Protocol

`server.ts` implements the Streamable HTTP subset:

- `POST` with `Content-Type: application/json` and JSON-RPC 2.0.
- Methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`,
  `tools/call`, `prompts/list`, `prompts/get`.
- Protocol versions: `2025-06-18`, `2025-03-26`, `2024-11-05`. The requested
  supported version is echoed; an unknown version gets the latest supported
  version.
- `notifications/initialized` returns HTTP 202 with no body.
- `GET` (and `OPTIONS`, `DELETE`, etc.) returns 405 with `Allow: POST`.
- No SSE stream, no CORS headers, no `Access-Control-Allow-Origin`, no
  preflight support.
- Security headers: `Cache-Control: no-store`, `X-Content-Type-Options:
  nosniff`, `Referrer-Policy: no-referrer`.
- Errors are JSON-RPC errors: parse `-32700`, invalid request `-32600`,
  method not found `-32601`, invalid params/unknown tool `-32602`, internal
  `-32603`, unauthorized `-32001` (HTTP 401), rate limited `-32029` (HTTP
  429). Invalid JSON is HTTP 400, oversized body HTTP 413, wrong media type
  HTTP 415.

## Authentication and owner isolation

- Header: `Authorization: Bearer rtm_<43 base64url chars>`.
- Token body: 32 random bytes from Web Crypto, base64url-encoded (43 chars).
- Storage: only `SHA-256(token)` as lowercase hex. The raw token is returned
  once to the caller that creates it and is never stored.
- Token row: `tokenHash`, `identityId` (Cognito `region:uuid`), `createdAt`,
  `expiresAt` (nullable), `revoked`, `lastUsedAt` (nullable), optional label.
- `authenticateToken` validates the identity-id shape, expiry, and revocation,
  updates `lastUsedAt`, and returns the identity id from the row. The server
  passes that id to every data method. No tool accepts an owner/identity
  argument, and the request body/path are never used for ownership.
- A token for owner A cannot read owner B's records: data methods are keyed by
  the authenticated identity id, and a B record id returns "not found" for A.
- Token creation/revocation UI belongs to T-032; `MemoryMcpStore.issueToken`
  and `revokeToken` exist so that path can be wired later.

## Limits

| Limit | Default | Notes |
|---|---|---|
| Tool response | 64 KiB | Measured on the emitted pretty-printed JSON; `nextCursor` pages. |
| HTTP request body | 128 KiB | HTTP 413 above this. |
| Search query | 500 chars | Blank queries rejected. |
| Record id / tool name | 200 chars | Unknown keys rejected. |
| Cursor | 4,096 chars | Opaque, validated and bound to args. |
| Rate limit | 60 burst, 1/s refill | Per token hash (or IP when no token), in the adapter only. |
| Request log | method/status/duration | No URL, headers, token, body, arguments, or content. |

The rate limiter is intentionally simple and **per process/container**. Lambda
instance limits are per container too, so this is not a global production
limit. Production must add a global guard (WAF/API Gateway throttling and/or a
DynamoDB daily counter) and a documented per-day request cap before launch.

## Local adapter

`startMcpNodeAdapter({ store })` binds `127.0.0.1` on a random port by default
and refuses non-loopback hosts. It is for tests and local development only.

```ts
const { url, close } = await startMcpNodeAdapter({
  store,
  rateLimit: { capacity: 60, refillPerSecond: 1 },
  logger: (line) => console.log(line),
});
// fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`,
//   'content-type': 'application/json' }, body: JSON.stringify(request) })
await close();
```

The adapter never logs tokens, Authorization headers, request bodies, tool
arguments, or response content.

## How this will be wired to Lambda later

1. Wrap `createMcpRequestHandler({ store })` in a Lambda Function URL handler.
   Translate the Function URL event into `{ method, headers, body }` and return
   `{ statusCode, headers, body }`. Keep the pure handler unchanged.
2. Implement a production `McpStore`:
   - token rows in DynamoDB keyed by `tokenHash`, with `identityId`,
     `createdAt`, `expiresAt`, `revoked`, and `lastUsedAt`;
   - read-only backup projections from the owner's existing S3 backup prefix
     (`backup/<identityId>/...`), scoped by the token-derived identity id.
3. Put the owner-facing token issue/revoke/expiry UI in T-032. Show the raw
   token once, store only its hash, and never log it.
4. Add a global rate/daily-cap guard and Lambda timeout/memory/concurrency
   limits. Verify prices and region availability before deployment (currently
   未確認; this task creates no paid resource).
5. Add CloudWatch log scrubbing/verification so token and content logging
   remains impossible, and run disposable-stack cross-user tests.

### Open decisions for the owner

- **Endpoint URL:** no MCP URL exists. Whether to use a Lambda Function URL,
  API Gateway, or a CloudFront path is undecided. Function URL auth mode is
  also open: MCP clients typically send a bearer token, while `AWS_IAM` would
  require SigV4; the app-level token must remain the ownership authority.
- **Identity pool:** the production store must reuse the *existing* Cognito
  identity pool/user pool selected by the owner. Account, region, and pool ids
  are not configured in this repository yet. The token row's `identityId` must
  be the same `region:uuid` used by `backup/<identityId>/...`.
- **Data source:** whether the MCP reader may read the existing backup bucket
  read-only or needs a separately published snapshot is still an owner
  decision.

## Tests

```bash
npm run check        # all shared + MCP unit/protocol/HTTP tests
npm run typecheck    # tsc --noEmit
node --test services/mcp/mcp.test.mjs services/mcp/mcp-http.test.mjs
```

The HTTP tests start the adapter on `127.0.0.1` with a random port and use
`fetch` with a bearer token. They exercise initialize, notifications,
tools/list, tools/call, prompts/list, GET 405, no CORS, rate limiting, and
log redaction. No external network is used. All data and tokens are synthetic.

## Deferred

- Lambda/API/CloudFront deployment and `cdk diff`.
- Real S3/DynamoDB implementations and real backup validation.
- Live MCP client checks (Kiro/Claude), real tokens, and real users.
- Global rate/daily limits, billing alarms, and production log/metric review.
- T-032 owner token/share UI.