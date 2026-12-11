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
npm run check        # node --test services/shared/model-policy.test.mjs services/shared/backup-reader.test.mjs
npm run typecheck    # tsc --noEmit
npm run fixtures     # regenerate the synthetic backup fixtures
```

The tests use only `node:test` and `node:assert`; no test framework is installed.
---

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
  T-021 (`share-reader.ts`, below); identity mapping (T-022) remains open.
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
