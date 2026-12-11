# T-053 — Memo reports and local exports

## What was built and why

The Memos destination is no longer the T-011 placeholder. It is a read-only
report list/detail over a synthetic backup so the owner can review a memo
and take it out of the app as Markdown, backup-compatible JSON, or a
self-contained HTML file. The implementation is **fixture-only**: no AWS,
AI, auth, upload, IndexedDB, network request, deployment, real photo, or
real user data.

### Data path and visibility

`services/shared/fixtures/make-fixtures.mjs` now writes a separate
`services/shared/fixtures/memos.json`. It is deliberately separate from
`timeline.json`: memo entries must not change the T-050 timeline, T-051
caption/conversation, or T-052 map results. It contains:

- `r-memo-day1`: four visible entries (two text, two photo) plus an
  owner-hidden entry (`MEMO_HIDDEN_MARKER`) and a trashed photo
  (`MEMO_TRASH_MARKER`). The source photo row includes `photoOriginal`,
  EXIF coordinates, and a hash so the export exclusions are exercised.
- `r-memo-empty`: a report with no entries.

Reports and entries are read through `parseBackup` from
`services/shared/backup-reader.ts`. `services/shared/memo-view.ts` then:

- excludes trashed entries and entries with a `timeline.overrides` hidden
  flag before counting or displaying;
- sorts entries oldest-first with a stable id tie-break, so the deliberately
  out-of-order fixture proves the order;
- projects only `id`, `reportId`, `at`, `kind`, `text`, `caption`, `photo`,
  `rev`, `rotation`, and `takenAt`. `photoOriginal`, `takenPos`, `hash`, and
  unknown fields are absent.

The builders do not mutate reader output; unit tests deep-freeze it.

### UI

- Phone: report list → detail with `メモ一覧` back. Desktop: two-pane
  `Layout` inside the existing shell, including landscape-phone sizes.
- List/detail show title, created/updated time, entry count, and photo
  count. Entries show text, timestamp, photo captions, and thumbnails.
- Thumbnails reuse the T-050 `PhotoGrid` and Astryx Lightbox. A memo
  photo opens the whole report's visible photo gallery in entry order.
- A read-only note states that add/edit/delete are future tasks. The
  disabled AI button is accompanied by `AIレポートはまだ使えません`; no
  model or report-generation call exists.

### Local exports

`services/shared/memo-export.ts` is a pure builder layer:

| Format | MIME | Content |
|---|---|---|
| Markdown | `text/markdown;charset=utf-8` | YAML front matter with `entryCount`/`photoCount`, escaped text and captions, no image bytes, coordinates, hidden flags, or `photoOriginal` |
| JSON | `application/json;charset=utf-8` | `retranslate-backup` document with `main.reports` and `main.entries`; re-import tested through `parseBackup`; no `photoOriginal`, coordinates, hash, or internal keys |
| HTML | `text/html;charset=utf-8` | Self-contained inline CSS, escaped user text, data-URL thumbnails, print CSS, no scripts/external URLs |

The UI downloads through Blob/object URLs and temporary anchors named
`memo-<report-id>.md/.json/.html`, and revokes each URL after one second.
Playwright records object-URL creation/revocation and reads every
downloaded file.

HTML photos are downscaled to a 48px longest edge and encoded as JPEG in a
canvas before embedding. The fixture PNGs are 64px, so the test proves the
64→48 path. Already-small images are kept as-is. If canvas decoding/encoding
fails, the original data URL is used instead: the file is still
self-contained, but that fallback has no size guarantee. No external image
URL is ever used.

## Verification

| Check | Result |
|---|---|
| root `npm run check` | pass — 135 tests (9 new memo view/export tests) |
| root `npm run typecheck` | pass |
| `apps/web npm run build` | pass — Vite chunk-size warning only |
| `apps/web npx astryx doctor --built dist` | pass — 15 pass / 0 fail / 13 info |
| `apps/web npx playwright test` | pass — 144 tests (24 new memo tests) |

Playwright target: local `vite preview` static bundle, Chromium. Viewports:
412x915, 360x780, 915x412, 740x360, 1280x800, 1920x1080. The memo tests
assert:

- report list metadata, phone list→detail/back, desktop two-pane
  selection, and the empty report;
- chronological entry order and absence of hidden/trash/photoOriginal
  markers;
- the Astryx Lightbox opening the report's two-photo gallery;
- each download's filename, MIME type, and content, including Markdown
  front matter/counts, JSON re-importable shape, HTML escaping and
  `data:image/jpeg` thumbnails;
- object URLs are revoked;
- print media shows the report while shell/navigation/controls are hidden;
- no external requests, no horizontal overflow, and no target under 40px.

`tests/shell.spec.ts` was updated to the new memo test ids/empty-report
selection; the rest of the 120 pre-existing tests pass unchanged. Layout
annotations reported `overflowX: 0` and no under-40px targets. Screenshots
are gitignored under `apps/web/tests/artifacts/`.

## What was not verified

- No real backup, photo, account, restore, import, migration, or deletion
  was touched. JSON re-import is verified only through the reader in unit
  tests, not through a product import UI.
- No AWS API, AI model, auth, billing, upload, IndexedDB, or deployment
  was exercised. Production/CloudFront behavior is unverified.
- No physical phone/desktop, Safari/Firefox, screen reader, real print
  dialog, or real large photo library was tested.
- HTML size behavior is proven only on the tiny synthetic images. Real
  photo decode cost, canvas memory, and large-report export time were not
  measured; the 48px limit and original-data-URL fallback are the current
  bounds.
- The HTML export is a standalone file, not a share link. No server
  publishing, access control, or expiry is implied.

## Data safety / cost / remaining risks

- The UI is read-only and does not write storage or mutate reader output.
  Trashed and owner-hidden entries are excluded before display/export.
  `photoOriginal`, coordinates, hashes, and unknown internal fields are
  excluded from all export formats; JSON keeps only the visible row
  projection and photo blob references, so exported JSON is metadata, not
  a restorable photo bundle.
- Markdown, JSON, and HTML user text is escaped at render time. The HTML
  builder accepts only raster `data:image/...;base64` URLs, rejects SVG
  data URLs, and contains no script or external URL.
- No new AWS service, model call, paid resource, or external request is
  used, so worst-case daily cost is ¥0 and no pricing/region check is
  needed.
- A future real-data/import task must keep the same projection boundary,
  preserve originals, and decide separately whether exported JSON should
  bundle blobs (it currently does not).