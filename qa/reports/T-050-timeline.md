# T-050 — Timeline and photo grid

## What was built and why

The T-011 Timeline placeholder is replaced by a real day timeline rendered
from synthetic local fixtures. The implementation exercises the same
read-only compatibility path that later tasks will use for owner data, while
keeping all records and images synthetic. There is no AWS, backend, network
call, auth, storage, deployment, or real user data.

### Data and view-model

- `services/shared/timeline-view-model.ts` — pure builder from
  `BackupReadResult` to `{ timeZone, days }`. It applies manual `start` >
  `takenAt` > `at`, sorts by effective time, excludes hidden and trashed
  rows, emits session/memo/photo/caption/stay/move rows, and builds session
  photo groups and same-place bursts. `cover` overrides select the cover;
  otherwise the earliest photo wins. It never mutates reader output.
- `services/shared/fixtures/timeline.json` — deterministic synthetic backup
  plus an unknown `timelineFixture` reference block (sessions, place names,
  day range, and generated 24x24 PNGs). The reader ignores that block. The
  fixture includes three days, one intentionally empty, planned/inferred
  statuses, captions, a manual stay, fixes that produce stay/move rows,
  hidden/trash markers, a manual time edit, and several photo groups.
  `v1-minimal.json` and `current.json` are also exercised by unit tests.
- `apps/web/src/timeline/timeline-fixture.ts` — parses the fixture through
  `parseBackup` and passes only the reference supplement to the view-model.
  No reader change was needed.

### UI

- `TimelineScreen` uses the existing shell scaffold: desktop `Layout`
  start/content master-detail and a phone `BottomSheet` detail.
- Day tabs include an empty day; the empty state is explicit. Rows show
  time, kind, title, planned/inferred badges, session code/track/venue,
  place names, memo text, and caption excerpts/summary points.
- `PhotoGrid` uses Astryx `Grid` with 5 columns below 720px and 8 at 720px
  and above. Thumbnails are square, lazy-loaded via
  `IntersectionObserver` (200px margin), and use object URLs revoked on
  unmount. The cover has a `+N` badge; the group's photos are ordered cover
  first.
- `PhotoGalleryProvider` renders an Astryx `Lightbox` with the group as a
  gallery. Trigger props are on the `<img>` itself (no nested buttons).
  Prev/next, arrow keys, swipe, zoom, counter, and Escape are Astryx
  behaviour. Gallery object URLs are revoked on close.
- The existing owner share action remains in the Timeline header.

## Verification

Local only, against the built `dist/` bundle served by `vite preview`.

| Command | Result |
|---|---|
| `npm run check` | 106 tests pass (includes 8 new timeline view-model tests) |
| `npm run typecheck` | pass |
| `apps/web npm run build` | pass (Vite chunk-size warning only) |
| `apps/web npx astryx doctor --built dist` | 15 pass / 0 fail |
| `apps/web npx playwright test` | 42 tests pass (26 existing + 16 T-050) |

Playwright viewports: 412x915, 360x780, 915x412, 740x360, 1280x800, and
1920x1080. The T-050 tests assert:

- day switching, planned/inferred badges, hidden and trashed markers absent,
  empty-day state;
- 5 square thumbnails per row at phone width and 8 columns in the desktop
  two-pane layout;
- lazy loading: a below-fold photo has no `src` until scrolled near, and
  `URL.createObjectURL` / `URL.revokeObjectURL` instrumentation shows
  creation on demand and revocation when the day changes;
- Astryx Lightbox opens from a thumbnail, Next button and ArrowRight/Left
  change the gallery counter, Escape closes, and no `button button` exists;
- desktop list/detail side-by-side with selection updating the detail;
  phone detail in a dismissible BottomSheet;
- no external requests, no horizontal overflow, no tap target under 40px.

Screenshots are written to the gitignored `apps/web/tests/artifacts/`.

## What is real vs fixture-only

Real: reader mapping, effective-time precedence, sort/grouping, hidden/trash
exclusion, responsive Astryx UI, lazy object-URL lifecycle, Lightbox
navigation, and tests.

Fixture-only: every record and image. The backup schema has no session
catalog or place-name table and stores photos as blob references, so the
`timelineFixture` supplement provides those reference values and synthetic
PNGs. Session attachment is time-based against the synthetic catalog.
Stay/move derivation is a deliberately small consecutive-fix model, not the
old app's full stay inference.

## What was not verified

- No real backup, real photo, real share link, or real user data was read.
- No AWS API, IndexedDB, restore/import, migration, auth, sharing backend,
  or deployment was exercised.
- No real phone/desktop hardware, screen reader, Safari/Firefox, or large
  library was tested; only the workspace Chromium and synthetic data.
- Object-URL behaviour is verified in Chromium; browser-specific memory
  behaviour is unverified.
- The T-050 timeline does not implement caption full text, conversation
  views, manual session linking, or the old app's full location-stay
  inference.

## Data safety / cost / remaining risks

- Read-only: no writes, deletes, restore, migration, AWS SDK, credentials,
  analytics, or external resources. Hidden and trashed markers never reach
  the DOM.
- No new AWS resource or paid call, so worst-case daily cost is ¥0.
- Remaining risk: a future real-backup adapter must validate the same
  view-model against a sanitized owner backup, supply real session/place
  reference data, and resolve blob bytes through a read-only `BlobStore`.
  T-051 should build on `oplog.ops` / `oplog.texts` (already exposed as
  caption rows), the day-grouped view-model, and the reusable
  `PhotoGalleryProvider` rather than duplicating timeline logic.

## T-051 hand-off

`timelineViewModel.days` already contains caption rows with `excerpt`,
`summaryPoints`, and `summaryNotes`, plus stable `op:<id>` ids and
`sessionId`-ready grouping. T-051 can add the full captions/conversation
surface and manual session linking on top of this module, reusing
`PhotoGalleryProvider` and the fixture's caption text/summaries. Keep the
read-only fixture boundary until a separate data-loading task is approved.