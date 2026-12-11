# T-021 — Old share-link compatibility

## What was built and why

A read-only compatibility path for the existing production share links
(`/share/#<uuid>`), so old v1 and v2 snapshots can be opened in the new app
without changing or contacting the production app. The old formats were read
from the reference copies in `reinvent-translator` / `kiro-reinvent/translator`:

- `web/src/lib/timeline/export.ts` (`EXPORT_SCHEMA`, `parseImport`,
  `importedToTimeline`, photo and item caps)
- `web/src/lib/share.ts`, `shareRef.ts`, `shareMarkdown.ts`
- `web/src/share/ShareApp.tsx`, `share.css`
- `infra/lambda/share/index.ts` (v1 inline envelope and v2 presigned URL)
- `REFERENCE_MODE.md`, `AI_ACCESS.md`

Files added or changed:

- `services/shared/share-reader.ts` — pure parser for both envelopes and the
  ExportFile payload. No network, DOM, AWS, or HTML execution.
- `services/shared/types.ts` — independent `ShareSnapshot`, `ShareItem`,
  `ShareMetadata`, `ShareReference`, category/summary/index types.
- `services/shared/share-reader.test.mjs` — 13 new unit tests.
- `services/shared/fixtures/share/` — deterministic synthetic fixtures and
  generator (`make-fixtures.mjs`).
- `apps/web/share/index.html` — second static Vite input, served at
  `/share/`; carries `noindex, nofollow`, `no-referrer`, and `no-store` meta.
- `apps/web/src/share/main.tsx` — share bundle entry; chooses the fixture
  fetch when `?fixture=<name>` is present, otherwise leaves the injected
  fetch to the caller.
- `apps/web/src/share/share-loader.ts` — v1/v2 envelope flow and fragment id
  parsing. v2 fetches with credentials omitted and no referrer.
- `apps/web/src/share/ShareApp.tsx` — read-only Astryx viewer: title,
  read-only badge, day tabs, sessions, memos, stays/moves, caption summaries,
  lazy photo thumbnails, search/kind filters, Astryx lightbox, empty/error
  states.
- `apps/web/src/share/fixtures.ts` — in-memory synthetic fixture fetch.
- `apps/web/src/theme.ts` — 44px minimum text-input target (same token as
  buttons/tabs/side-nav).
- `apps/web/vite.config.ts` — `main` and `share` build inputs.
- `apps/web/tests/share.spec.ts` — 8 Playwright tests.
- `apps/web/README.md`, `services/shared/README.md`,
  `.kiro/specs/reinvent-next-foundation/tasks.md` — documentation and task
  status.

## Fixture shapes

All fixtures are synthetic. They use no real user, owner, email, account id,
location, AWS resource, or production share id. The v2 URL is on the reserved
`.invalid` host.

- `v1.json`: `{ ok: true, data: ExportFile }`. The ExportFile has a session
  (`KEY001`), a memo, an inferred stay, a JPEG photo data URL, an unknown
  top-level `futureField`, and an unknown item `futureItemField`.
- `v2.json`: `{ ok: true, v: 2, url: "https://share-fixtures.invalid/v2-snapshot.json" }`.
  `v2-snapshot.json` is the larger ExportFile: six items across
  `2026-12-01` and `2026-12-02`, a reference block with title, description,
  publishedAt, seven category flags, one caption summary, an index list
  (object and string entries), and an unknown reference field.
- `corrupt.json`: truncated JSON text, returned as the response body.
- `bad-mime.json`: an item whose `photo` is `data:image/svg+xml;base64,...`.
- `photo-original.json`: a valid PNG `photo` plus an ignored
  `photoOriginal: data:image/svg+xml;base64,...` and unknown fields.
- `empty.json`: valid ExportFile with `items: []`.

Regenerate with `npm run fixtures`.

## Verification

Local only (no AWS, production resource, real share, or real user data):

- Root `npm run check`: **32 tests pass** (9 model-policy, 10 backup-reader,
  13 share-reader). The share tests cover v1, v2, corrupt input, MIME
  allow/deny, `photoOriginal`/unknown fields, item/photo/total size caps,
  text clamping, input immutability/deep-freeze, envelope errors, URL and
  schema/version strictness, summary tolerance, and synthetic-data scans.
- Root `npm run typecheck`: `tsc --noEmit` passes.
- `apps/web npm run build`: passes; emits `dist/index.html` and
  `dist/share/index.html`.
- `apps/web npx astryx doctor --built dist`: **15 pass / 0 fail**.
- `apps/web npx playwright test`: **15 tests pass** (7 shell + 8 share).
  The share tests run v1 and v2 at 1280x800 and 412x915 and assert:
  - title, read-only badge, snapshot note, day tabs, sessions, memos,
    caption summaries, period, and lazy-loaded photos;
  - search filters across days and kind filters (memo/photo/all);
  - Astryx lightbox opens from a thumbnail and closes with Escape;
  - corrupt and bad-MIME fixtures show an error, empty fixture shows an
    empty state;
  - `meta[name=robots]` is `noindex, nofollow` and
    `meta[name=referrer]` is `no-referrer`;
  - every browser request is same-origin (the fixture fetch serves the v2
    envelope and payload in memory; the `.invalid` URL is never requested);
  - no horizontal overflow and no tap target under 40px.

## What was not verified

- No real v1/v2 production share link, real owner data, or real presigned S3
  URL was read. No AWS API call was made.
- The normal (non-fixture) production path for a v2 presigned URL is wired
  through the injected fetch but was not exercised against S3. The fixture
  test's same-origin-only guarantee applies to the test/dev fixture mode;
  a production v2 presigned fetch is the data request the old format
  requires and may be cross-origin.
- Passcode, expiry, revocation, and view-count behavior belongs to the old
  Lambda. A passcode-required response is surfaced as an error message; no
  passcode UI was added in this task.
- The parsed index list is metadata only; it is not rendered or followed
  (Markdown/llms.txt publishing is T-031).
- No real devices, browsers other than the workspace Chromium, screen
  readers, or large real snapshots were tested.

## Data safety / cost / remaining risks

- Read-only: no writes, restore, migration, AWS SDK, auth, microphone,
  analytics, storage, or deployment. Fixtures are synthetic only.
- No new AWS resource and no paid call, so worst-case daily cost is ¥0.
- The viewer renders snapshot strings only as React text nodes and renders
  no external links; photo data URLs are restricted to jpeg/png/webp.
- Remaining follow-ups: validate against a sanitized real snapshot when the
  owner makes one available; decide the production same-origin proxy/CSP for
  v2 presigned content; implement passcode UI if old passcode shares must be
  opened in the new app; T-022 identity mapping remains open.
