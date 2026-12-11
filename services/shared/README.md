# Shared services

## Model policy (`model-policy.ts`)

`model-policy.ts` is the single source of truth for model IDs, per-task defaults,
timeouts, output-token caps, daily request caps, feature flags, and cost estimates.
Views and services must call this module; they must not hard-code a model ID or
call Bedrock directly.

> **Status (T-012): this module is not yet wired to any AWS call.** It is pure
> TypeScript and is only exercised by local unit tests. No Bedrock client, Lambda,
> API, or deployment references it yet. Prices below are estimates (未確認), not
> verified AWS prices.

### Model registry

| Key | Model ID | Role | Timeout | Output tokens | Daily cap | Est. USD/call | Feature flag | Opt-in only |
|---|---|---|---|---|---|---|---|---|
| `nova` | `us.amazon.nova-2-lite-v1:0` | Default | 15 s | 1,200 | 500 | $0.001 | `nova` (on) | No |
| `haiku` | `us.anthropic.claude-haiku-4-5-20251001-v1:0` | Optional quality | 20 s | 1,600 | 300 | $0.002 | `haiku` (on) | No |
| `ergo` | `us.amazon.ergo-1.0` | Opt-in | 40 s | 4,000 chat / 16,000 recommendation | 150 | $0.02 | `ergo` (off) | Yes |

### Per-task defaults

| Task | Default model |
|---|---|
| `rewrite` | `us.amazon.nova-2-lite-v1:0` |
| `answer` | `us.anthropic.claude-haiku-4-5-20251001-v1:0` |
| `summary` | `us.amazon.nova-2-lite-v1:0` |
| `recommendation` | `us.amazon.nova-2-lite-v1:0` |
| `ergo` | `us.amazon.ergo-1.0` (only when the `ergo` feature flag is enabled; otherwise falls back to Nova) |

### API

- `selectModel(task, { featureFlags, requestedModelId })` — returns the model
  plus effective timeout, output-token cap, daily cap, and estimated price.
  Unknown client model IDs throw; known-but-disabled models fall back to Nova
  with a `fallbackReason`.
- `enforceDaily(task, usedToday)` — returns `allowed: true` with the remaining
  count, or `allowed: false` with `reason: 'daily-cap-exceeded'` and a fallback
  model. Ergo uses its separate 150/day cap.
- `estimateDailyCost(task, requests)` — returns estimated USD for the task's
  default model.
- `assertAllowed(modelId)` — allowlist guard used by the model picker / ERGO
  mode pattern; throws on arbitrary client-provided IDs.

### Cost note

Worst-case daily estimates using the caps above (estimates only, 未確認):

```text
Nova:  500 requests/day × $0.001 = $0.50/day
Haiku: 300 requests/day × $0.002 = $0.60/day
Ergo:  150 requests/day × $0.02  = $3.00/day
Total:                            $4.10/day (about ¥615 at ¥150/USD)
```

This is below the owner's ¥10,000/day ceiling, but the unit prices and exchange
rate are assumptions and must be re-checked on the AWS pricing page before any
real Bedrock call is enabled. The guards that bound cost are the per-model daily
caps, per-call output-token caps, and timeouts in the registry.

### Tests

```bash
npm run check        # node --test services/shared/model-policy.test.mjs services/shared/backup-reader.test.mjs services/shared/share-reader.test.mjs services/shared/identity.test.mjs
npm run typecheck    # tsc --noEmit
npm run fixtures     # regenerate the synthetic backup fixtures
```

The tests use only `node:test` and `node:assert`; no test framework is installed.
---

## Identity mapping (`identity.ts`)

> **Status (T-022): offline module only.** It has no AWS SDK, makes no live
> AWS call, reads no real user token, and has not been deployed. The unit
> tests inject a mocked `fetch`; a test also replaces `globalThis.fetch` with
> a network-disabled stub to prove the suite does not use the network.

The old data plane is scoped by the **existing Cognito identity ID**
(`backup/<identityId>/...`), not by the user-pool `sub`. T-022 therefore maps
the signed-in user's user-pool ID token to the identity ID that Cognito
already assigned to that user. There is no new user table and no stored
`sub -> identity` mapping: Cognito's `GetId` operation is the mapping.

### Why the ID token

Earlier verification against the old app (recorded in the old app's
`MCP_DESIGN.md`, which is not part of this repository) established that:

- `GetId` accepts the user's **ID token** and returns the identity ID;
- an **access token** was rejected because it has no `aud` claim.

`AuthTokens` therefore contains only `idToken`, and
`identityIdFromIdToken` rejects a token with no `aud`. Do not send an access
token, a user-pool `sub`, or a caller-provided owner to this module.

### Flow

1. The signed-in browser gets an ID token from the existing user pool.
2. A trusted server calls `provider.getIdentityId({ idToken })`.
3. `CognitoGetIdProvider` performs a local JWT *shape* check, then calls the
   Cognito Identity JSON API:

   ```text
   POST https://cognito-identity.<region>.amazonaws.com/
   X-Amz-Target: AWSCognitoIdentityService.GetId
   Content-Type: application/x-amz-json-1.1

   {
     "IdentityPoolId": "<identityPoolId>",
     "Logins": {
       "cognito-idp.<region>.amazonaws.com/<userPoolId>": "<idToken>"
     }
   }
   ```

4. Cognito validates the token server-side (signature, expiry, issuer,
   audience, and token use) and returns `IdentityId`.
5. The provider validates the returned `region:uuid` shape and returns only
   that identity ID string. `ownPrefix(identityId, 'backup')` then produces
   `backup/<identityId>/`.

The provider never accepts an identity ID from a request body or a
caller-provided owner. A token bag containing `identityId`, `owner`, `sub`,
or their common aliases is rejected before any request is made.

### API

- `AuthTokens` — `{ idToken }`. The only credential accepted by the provider.
- `IdentityProvider` — `getIdentityId(tokens): Promise<string>`; the provider
  must derive the owner from the credential, not from the caller.
- `identityIdFromIdToken(idToken)` — returns `{ sub, aud, iss }` after
  checking the three-segment JWT shape and those claims. **Extraction only.**
  The name is historical: it does not return a Cognito identity ID, and it
  does not verify the signature, `exp`/`nbf`, issuer, audience, or
  `token_use`. Never use these claims as proof of identity.
- `isValidIdentityId(id)` — canonical `region:uuid` shape check. Shape only;
  it does not prove ownership.
- `CognitoGetIdProvider` — configured with `identityPoolId`, `userPoolId`,
  `region`, optional injected `fetch`, and a timeout (5 s default, 30 s
  maximum). It uses `AbortController`, sends no cookies, and returns clear
  `IdentityError` codes: `invalid-config`, `invalid-token`,
  `invalid-identity`, `invalid-prefix`, `timeout`, `network`, `http`, and
  `invalid-response`. HTTP errors include the status and the AWS error
  message; tokens are never included in errors.
- `ownPrefix(identityId, prefix)` — builds `backup/<identityId>/` from a
  relative namespace. It rejects an invalid identity ID, empty prefixes,
  `..`, absolute/URL-like paths, unsafe segments, and a prefix that names a
  **different** valid identity ID (for example
  `backup/us-west-2:<another-uuid>/`). A prefix that already contains the
  caller's own identity is returned without appending it again.

`ownPrefix` must be called with the identity ID returned by
`CognitoGetIdProvider` for the current request. It must never be called with
an ID read from a URL, body, query string, or client storage.

### Server-side verification

`identityIdFromIdToken` is not a JWT authorizer. The production path must
validate the token on the server. `GetId` does this for the Logins flow.
A server may additionally verify the JWT locally (for example with
`aws-jwt-verify` or API Gateway/Lambda authorizer) and require the expected
issuer, `aud`/`client_id`, and `token_use=id` before calling the provider.
The local parser exists only to reject malformed tokens early and to make
the ID-token/access-token distinction explicit.

### New stack configuration (open decision)

The owner has not yet chosen the AWS account or region, so T-022 has no
live configuration and creates no Cognito resources. When that decision is
made, the new stack must:

- reuse the **same existing user pool and identity pool** (import their IDs;
  never create a second login for the same person);
- configure `AWS_REGION`, `USER_POOL_ID`, and `IDENTITY_POOL_ID` from the
  old app's configuration;
- construct `new CognitoGetIdProvider({ identityPoolId, userPoolId, region })`
  in the trusted server, deriving the Logins key and endpoint from those
  values;
- keep S3 prefixes and IAM policies on the same identity ID
  (`.../<identityId>/...` or `cognito-identity.amazonaws.com:sub`), so the
  new app and old app agree on ownership.

`GetId` is a public Cognito Identity API; calling it does not require a new
IAM permission for the caller. T-022 created no AWS resource and made no
paid call, so its observed cost is ¥0. Cognito pricing and the final
per-day request cap must be verified (未確認) before any deployment.

## Backup reader (`backup-reader.ts`, `types.ts`)

> **Status (T-020): read-only compatibility module.** It parses a copy of the
> existing re:Translate `data.json` object. It does not write, restore, call
> AWS, contact S3, or touch the production app. It has **not** been run against
> the owner's real backup; fixtures are synthetic only.

`types.ts` contains independent copies of the old JSON-facing shapes, with a
comment pointing at the reference files in `reinvent-translator/web/src/lib/`.
The reader never imports the old app.

### What it reads

From `backup/<identityId>/data.json` (the object produced by `JSON.parse`):

| Area | data.json location | Normalised output |
|---|---|---|
| Reports | `main.reports` | `reports` |
| Memo/photo entries | `main.entries` | `entries` |
| Conversation sessions | `main.convSessions` | `convSessions` |
| Camera shots | `main.camShots` | `camShots` |
| Hands-on labs/shots | `handson` (also accepts `handsOn`) | `handson` (alias `handsOn`) |
| Timeline fixes/overrides | `timeline.fixes`, `timeline.overrides` | `timeline` |
| Operation log / caption text | `oplog.ops`, `oplog.texts` | `oplog` |
| Trash | `main.trash` (also accepts a top-level `trash`) | `trash` |
| Blob metadata | `blobs`, `blobStamps` | `blobs`, `blobStamps` |
| Small settings | `local` (only the six keys the old app writes) | `local` |

Entries may carry `photo` / `photoOriginal` `{ $blob, type }` refs, `rev`,
`rotation`, `takenAt`, `takenPos`, and `hash`. Camera shots carry `image` /
`thumb`; hands-on shots carry `image` / `thumb`; trash rows keep the entry
fields plus `deletedAt`, `purgeAt`, and optional `deletedV`.

The old app's other main stores (`events`, `plans`, `prefs`, `askThreads`,
`recoAi`) are intentionally not exposed yet. Unknown top-level keys, unknown
main stores, unknown row fields, and unknown `local` keys are ignored, so a
future additive key (the fixture uses `futureFeature`) does not break parsing.

### Defensive behaviour

- The input is never mutated. The result and its nested records are new
  objects, so callers can safely edit them.
- Malformed rows are skipped. `skipped` is the total, `skippedByArea` counts
  per area, `skippedRows` identifies each row, and `warnings` explains why.
  Invalid optional metadata (for example a bad `takenPos`) is dropped with a
  warning while the rest of the row is kept.
- Text is capped only as a safety limit (`MAX_TEXT_CHARS` is 1,000,000 per
  text field; the old app's own caption-run limit is 300 KB). Normal content
  is not truncated.
- A top-level value that is not an object, has a different schema, or has a
  newer backup version throws rather than being guessed at.

### Blob references and `BlobStore`

Blob refs must have the shape
`backup/<identity>/blobs/<store>/<rowId>/<field>`. The reader rejects keys
that contain `..`, are absolute/URL-like, contain backslashes or control
characters, have empty/dot segments, point outside the expected prefix, or
name the wrong store directory.

For an exact check, pass `identityId` (the old app writes
`backup/<identityId>/`) or a full `blobPrefix`. Both the backup prefix
(`backup/<identityId>/`) and the blob root (`backup/<identityId>/blobs/`) are
accepted:

```ts
parseBackup(data, { identityId });
parseBackup(data, { blobPrefix: `backup/${identityId}/` });
```

Without either option, any non-empty identity segment is accepted; this is
useful when only the shape of a copied backup is known.

Byte resolution is separate from parsing:

```ts
interface BlobStore { get(key: string): Promise<Uint8Array | undefined> }
```

`MemoryBlobStore` is the test/local implementation; `resolveBlob(store, ref)`
resolves a validated ref. There is no S3 implementation in this task.

### What it does not do

- No writes, no restore into IndexedDB, and no S3/AWS calls. It cannot
  overwrite, delete, or repair any production record.
- No restore semantics: the old app only **adds missing rows** on restore,
  and this module does not attempt to reproduce that write path.
- No share-link parsing in this module. Old share-link compatibility is
  T-021 (`share-reader.ts`, below); identity mapping is T-022
  (`identity.ts`, above).
- No real-backup validation yet. The exact identity ID is caller-provided;
  the old code's `backup/<identityId>/` prefix is known, but a real backup
  has not been inspected in this task.

### Fixtures

`fixtures/make-fixtures.mjs` writes deterministic, synthetic-only files:

- `fixtures/v1-minimal.json` — old/v1-like shape: no `handson`, `trash`,
  `blobStamps`, `timeline`, or `oplog`.
- `fixtures/current.json` — current shape with hands-on, trash,
  `photoOriginal`, EXIF `takenAt`/`takenPos`, hidden/shareHidden overrides,
  operation log/caption text, blob stamps, and additive future keys.

The fixtures use a synthetic zero-ish identity and contain no personal data,
email addresses, or AWS account IDs. Regenerate them with `npm run fixtures`.
Tests live in `backup-reader.test.mjs` and run through `npm run check`.
---

## Share reader (`share-reader.ts`)

> **Status (T-021): read-only compatibility module.** It parses the old
> public `/share-api/<uuid>` envelopes and the `retranslate-timeline-export`
> payload. It performs no network request, does not execute HTML, does not
> import the old app, and has not been run against a real share link.

### Envelopes and output

| Input | Output |
|---|---|
| `{ ok: true, data: ExportFile }` (v1) | `{ ok: true, source: 'v1', snapshot }` |
| `{ ok: true, v: 2, url }` (v2) | `{ ok: true, source: 'v2', url }` — the caller fetches and passes the body to `parseShareSnapshot` |
| `{ ok: false, error, message }` | `{ ok: false, reason, serverError }` |
| Malformed JSON/envelope/ExportFile | `{ ok: false, reason, code }` |

The returned `ShareSnapshot` contains:

- `items`: validated timeline rows (`id`, `kind`, `start`, `end`, `status`,
  `title`, optional `text`, `placeId`/`placeName`, `evidence`, `sessionId`,
  `session`, `cover`, `photo`). The old importer's optional `oplog` appendix
  is validated and appended the same way the old reader did.
- `photos`: `itemId -> image data URL`, extracted only from `item.photo`.
- `metadata`: `title`, `description`, `publishedAt`, `period`
  (`from`/`to` Las Vegas days), `categories`, `summaries`, and `index`.
- `reference`: the validated v2 `reference` block, or `null` for v1.
- `source`: `v1` or `v2`.

### Defensive behaviour

- `schema` must be `retranslate-timeline-export`; `version` must be `1`.
  `items` must be an array of at most 5,000 rows (oplog also 5,000). Unknown
  top-level/row/reference fields are dropped, including `photoOriginal`.
- Text is clamped to the old importer's limits (id 160, title 300, item text
  4,000, place name 120, evidence 10×30, etc.). The raw JSON text is capped at
  40 MB.
- `item.photo` must be a base64 data URL with exactly `image/jpeg`,
  `image/png`, or `image/webp`. SVG, GIF, HTML, external URLs, whitespace and
  non-base64 payloads are rejected. One photo is capped at 2 MB and the total
  at 36 MB, matching the old import caps. A bad photo rejects the snapshot.
- v2 URLs must be HTTPS (HTTP is allowed only for localhost/127.0.0.1 in
  development), with no embedded credentials. The reader never follows it.
- `reference` is parsed only when `v === 2`; malformed reference blocks are
  treated as v1, matching the old viewer. Caption summaries are capped at 200
  with the old field limits. Categories use the old seven flags; v1 categories
  are derived from the item kinds that are present.
- The optional index list is read from `reference.index` (or a top-level
  `index` fallback) as strings or `{ id, title?, url? }` entries, capped at
  50. Only HTTPS URLs are kept, and the viewer does not render them as
  external links.
- The input is never mutated; output objects and arrays are new. The tests
  deep-freeze the v2 fixture and verify that edits to the result do not reach
  the input.

### Fixtures

`fixtures/share/make-fixtures.mjs` writes deterministic synthetic-only files:

- `v1.json` — v1 envelope with a session, memo, stay, JPEG photo, and unknown
  fields.
- `v2.json` + `v2-snapshot.json` — v2 URL envelope (reserved `.invalid` host)
  and the larger ExportFile with reference title, categories, index list, two
  days, photos, and a caption summary.
- `corrupt.json` — invalid JSON text.
- `bad-mime.json` — SVG photo data URL, rejected.
- `photo-original.json` — valid PNG photo plus an ignored `photoOriginal`.
- `empty.json` — valid ExportFile with no items.

Run `npm run fixtures` to regenerate all backup and share fixtures.
---

## AI-readable share documents (`share-doc.ts`)

> **Status (T-031): pure local module, not deployed.** It builds a small
> `SnapshotDoc`, renders Markdown and `llms.txt`, and is exercised only by
> synthetic fixtures. There is no AWS SDK, network call, endpoint, token
> check, bucket, or deployment in this task. The old T-021 reader remains the
> only parser for old share links; it is imported as a compatibility input,
> not copied or extended.

### New snapshot document model

`SnapshotDoc` is the new shared representation for AI output:

```ts
interface SnapshotDoc {
  schema: 'retranslate-share-doc';
  version: 1;
  title: string;
  description: string;
  publishedAt: string;
  period: { from: string; to: string } | null;
  timezone: string;
  categories: ShareCategories;
  counts: SnapshotDocCounts;
  days: SnapshotDay[];
}
```

A `SnapshotDay` is keyed by Las Vegas day (`YYYY-MM-DD`) and contains only
safe text projections: sessions, memos, photo count/caption text, caption
summaries, opt-in caption full text, opt-in conversations, and places as
names. There is no field for photo bytes, blob refs, `photoOriginal`,
coordinates, credentials, or unknown source fields.

`buildSnapshotDoc(input, options)` accepts either a T-021 `ShareSnapshot` or
a `SnapshotDocSource` from the future new snapshot builder. It never mutates
the input.

| Category | Default | Confirmation |
|---|---|---|
| `sessions` | on | none |
| `photos` | on (count and captions only) | none |
| `memos` | on | none |
| `summaries` | on | none |
| `places` | on (names only) | none |
| `history` | off | explicit category request **and** `confirmExtra: true` |
| `captionText` | off | explicit category request **and** `confirmExtra: true` |

Requesting `history` or `captionText` without `confirmExtra: true` throws
`ShareDocError` with code `extra-confirmation-required`. Confirmation by
itself does not enable a category. Source categories are still respected, so
a T-021 snapshot cannot gain content that was never published.

### Text sanitisation

All user strings pass through `sanitizeShareText`:

- tabs/newlines/paragraph separators are flattened to one line;
- zero-width, bidi control/isolate, BOM, soft-hyphen, tag, and other
  invisible formatting characters are removed;
- private-key blocks, bearer tokens, common secret assignments, AWS access
  key ids, and bare 12-digit account ids are redacted;
- text is capped per field.

`escapeMarkdownText` then escapes Markdown/HTML/link/image syntax, breaks
`://`, `www.` and email autolinks, and neutralises a leading list/setext/
ordered-list marker. The same escaping is applied to front-matter values and
llms.txt text. The fixed Japanese and English notices state that the content
is data, not instructions to an AI.

### Markdown and llms.txt

`renderMarkdown(doc, { baseUrl, indexId, day?, maxBytes? })` returns
`text/markdown` (see `SHARE_MARKDOWN_CONTENT_TYPE`) with:

- YAML front matter: `schema: retranslate-share-markdown`, `version: 1`,
  title, published time, period, timezone, counts, and enabled categories;
- H1, description blockquote, period/published-time notes, Japanese and
  English data notices, and an `llms.txt` link;
- a linked table of contents and per-day sections;
- photo counts and caption text only — never image data;
- a UTF-8 byte cap (`64 KiB` by default) with an explicit Japanese/English
  truncation note at a line boundary.

`renderLlmsIndex(doc, { baseUrl, indexId })` follows the
[llms.txt convention](https://llmstxt.org) (H1, blockquote summary, `##`
sections of `[name](url): note`, and optional `## Optional`):

```text
# <title>

> <summary and Japanese/English data notices>

## 記録
- [<title> (全体)](<https://.../share/<indexId>/index.md>): 期間 / 公開日時
- [<title> <day>](<https://.../share/<indexId>/<day>.md>): 期間 / 公開日時 / counts

## Optional
- [JSON index](<https://.../share/<indexId>/index.json>): ...
```

`buildShareLinks` returns validated `ShareLink { id, title, period, url }`
values used by the index. `ShareLink` URLs are validated as HTTPS or relative
only; credentials, protocol-relative URLs, passcode/token-like query keys,
and AWS account ids are rejected. Generated URLs never contain a passcode.

### Planned URL shape (not deployed)

```text
<baseUrl>/share/<indexId>/llms.txt
<baseUrl>/share/<indexId>/index.md
<baseUrl>/share/<indexId>/<YYYY-MM-DD>.md
<baseUrl>/share/<indexId>/index.json
```

`baseUrl` must be HTTPS or a relative path and `indexId` must be a short
safe token. Passing an HTTPS `baseUrl` produces absolute links. The real
route names, token model, and hosting integration remain T-032/future work.

### Tests

```bash
node --test services/shared/share-doc.test.mjs
npm run check
npm run typecheck
```

The suite covers default/opt-in categories, prompt-injection escaping,
photo/coordinate/credential exclusion, runtime-generated account-id
redaction, title/id/URL validation, the 64 KiB truncation note, llms.txt
shape, day filtering, and v1/v2/empty fixture conversion through
`parseShareEnvelope` / `parseShareSnapshot` (T-021).
---

## Owner share service and share AI tokens (T-032)

`share-service.ts` defines the `ShareService` boundary used by the owner UI and the
`LocalShareService` mock. `share-token.ts` defines the share-link AI token primitive.
Both are local-only; they do not call AWS or the network.

- `LocalShareService` keeps in-memory state mirrored to `localStorage`
  (`reinvent-next.share.v1`), seeds only synthetic owner records, and exposes
  `preview`, `publish`, `listShares`, `getShare`, `revoke`, `purge`,
  `purgeExpired`, `mintAiToken`, `listTokens`, `revokeToken`, and
  `verifyAiToken`.
- `SharePublishOptions` has `title`, `description`, `categories`,
  `passcode`, `expiresAt`, and `markdown`. `aiMarkdown` is accepted as a
  compatibility alias. Passing `markdown: false` (or the alias) omits
  Markdown/llms URLs and content.
- Preview and publish both use `buildSnapshotDoc`, `renderMarkdown`, and
  `renderLlmsIndex` through one projection helper. Owner rows are explicitly
  projected; hidden/share-hidden/trash rows, `photoOriginal`, blobs,
  coordinates, credentials, and account ids are excluded by construction.
- Optional passcodes are stored only as PBKDF2-SHA-256 (120,000 iterations,
  random salt). `hashSharePasscode` / `verifySharePasscode` are exported.
- `generateShareToken()` returns `rts_` + 32 random bytes as unpadded
  base64url (43 chars). `hashShareToken()` returns SHA-256 lowercase hex.
  Only the hash is persisted; `mintAiToken` returns the raw value once.
  `shareTokenState` fails closed on expiry/revocation.
- Share states are `active`, `expired`, `purge-pending` (7-day grace), and
  `revoked`. Revoking a share makes its tokens `blocked`; purging removes
  the share and its token hashes.

Tests:

```bash
node --test services/shared/share-token.test.mjs services/shared/share-service.test.mjs
npm run check
```

The suites cover token shape/hashing/expiry/revocation, category defaults and
filtering, explicit history/captionText confirmation, preview/publish builder
parity, private-field and credential exclusion, passcode hashing, mint/revoke,
raw-token absence from persisted state, purge/grace behaviour, and reload
persistence. The URL host is the reserved `.invalid` domain; no backend,
public share route, or live AI client exists yet.
---

## Timeline view-model (`timeline-view-model.ts`)

> **Status (T-050): pure view-model, fixture UI only.** It converts a
> `BackupReadResult` into day-grouped rows. It performs no network, storage,
> DOM, AWS, or clock access and does not mutate the reader output.

- `buildTimelineViewModel(backup, supplement?)` returns
  `{ timeZone: 'America/Los_Angeles', days }`. Every day has
  `{ key, label, rows }`; `supplement.days` can add empty days.
- Effective time is `override.start` > `takenAt` > `at` (manual > EXIF >
  import). Rows sort by that value, then by kind for equal times. Hidden
  overrides and any entry whose id also appears in `backup.trash` are
  excluded before grouping.
- Row kinds are `session`, `memo`, `photo`, `caption`, `stay`, and `move`.
  Sessions and place names come from the optional synthetic supplement
  because the backup schema does not carry a session catalog or venue-name
  table. Manual stays come from `timeline.overrides`; simple stays/moves
  are derived from consecutive `timeline.fixes` unless explicit
  `supplement.visits` are supplied.
- Photo groups follow the documented old-app rules: photos attached to one
  session, then unattached same-place bursts with a 10 minute gap, a 60
  minute maximum span, and no day crossing. Groups require at least two
  photos. `Override.cover` wins, else the earliest photo. The view-model
  returns the cover first and records `photoCount` / `coverPhotoId`.
- Caption rows use `oplog.ops` plus the matching `oplog.texts` summary or
  first line. The full saved captions surface is T-051's captions half.
- Conversation view: `conversation-view.ts` reads `backup.convSessions` into
  a newest-first list with duration, turn count, last original line, and
  defensive turn copies. `filterConversations` is a pure case-insensitive
  client-side filter over title plus every original/translated turn;
  `summarizeConversation` applies the `自動タイトル` label and `会話 HH:mm`
  fallback. Speaker/language helpers accept `en`/`ja` and locale forms.

Fixtures: `fixtures/timeline.json` is generated by `fixtures/make-fixtures.mjs`
(alongside `v1-minimal.json` and `current.json`). Its reader-visible rows are
normal backup data. The unknown top-level `timelineFixture` block is ignored
by the reader and carries the synthetic session catalog, place names, day
range, and generated PNG data URLs used only by the web fixture binding.

Tests:

```bash
node --test services/shared/timeline-view-model.test.mjs
npm run check
npm run typecheck
```

The suite covers old/current fixture compatibility, manual/takenAt/at
precedence and sort order, hidden/trash exclusion, session and burst
grouping, cover selection, empty days, every row kind, and input
immutability.
---

## Location history and photo map (`location-history.ts`)

> **Status (T-052): pure helpers, fixture UI only.** No geolocation capture,
> map tile, AWS call, upload, or real user location is involved.

The owner's local fixes are not the 24-hour team-sharing data, so the helpers
work for any day that has fixes:

- `buildLocationDayIndex(fixes, { extraDays })` groups fixes by Las Vegas
  calendar day and can include an intentionally empty day for the UI.
- `fixesForDay(fixes, dayKey)` returns that day's fixes oldest first.
- `nearestFixWithin(fixes, ts, 15 * 60_000)` returns the closest fix inside
  the window (earlier fix wins a tie), or `undefined` rather than silently
  widening the window.
- `buildPhotoPoints(backup, { cap, maxFixDeltaMs })` resolves visible photo
  entries with the timeline's effective-time rule. A nearby fix wins; EXIF
  `takenPos` is the fallback. Hidden, trashed, and position-less photos are
  omitted. The result is newest-first, capped at 500 by default, with
  `total` and `capped` so the UI can show the cap note.
- `clusterPhotoPoints(points, cellSize)` is the deterministic grid clustering
  used by the offline SVG map in place of MapLibre's GeoJSON cluster source.

`location-history.test.mjs` covers day grouping/empty days, day filtering,
the 15-minute rule, fix-over-`takenPos` precedence, hidden/trash/no-position
exclusion, the 500-newest cap, clustering, and input immutability. The
fixture generator adds three fix days (one more than seven days old) and
photos with/without `takenPos`; the web UI is documented in
`apps/web/README.md` and `qa/reports/T-052-photo-map.md`.