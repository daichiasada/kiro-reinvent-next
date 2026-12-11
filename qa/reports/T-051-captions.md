# T-051 — Saved captions (captions half)

## What was built and why

The Captions placeholder is replaced with a saved-run list and a synchronized
photo/transcript detail, using the same synthetic backup fixture as the
Timeline. This exercises the read path the later owner-data loader will use
without introducing a microphone, live Transcribe, AI summary generation,
AWS, backend, storage, deployment, or real user data. The conversation half
of T-051 is intentionally not implemented and T-051 remains unchecked.

### Data and view-model

- `services/shared/captions-view-model.ts` — pure builder from
  `BackupReadResult`. It joins `oplog.ops` caption runs to `oplog.texts`,
  resolves `data.photoIds` to visible photo entries, excludes hidden/trashed
  photos, copies the optional overview/points/notes summary, and resolves
  the explicit `timeline.overrides[].linkEvent` fixture link to a session
  title. Runs are sorted newest first and use the timeline's stable `op:<id>`
  ids. It never mutates reader output.
- Pure time-matching helpers: `nearestIndexByTime`,
  `captionLineWindowAtTime` (nearest line plus clamped neighbours), and
  `nearestPhotoIndexAtTime`.
- `services/shared/fixtures/make-fixtures.mjs` /
  `services/shared/fixtures/timeline.json` — two rich runs on different days.
  Each has eight English/Japanese lines, an overview/key-points/notes
  summary, and two `photoIds` pointing at synthetic photo entries with
  captions. A third run deliberately has no summary and no photos to
  exercise the disabled `要約を作る` placeholder and the photo empty state.
  All speech is invented and there are no account ids.
- `apps/web/src/timeline/timeline-fixture.ts` — parses the fixture once and
  builds both `timelineViewModel` and `captionsViewModel`, so Timeline and
  Captions share the same runs.

### UI and navigation

- `CaptionsScreen` run list: date, duration, line count, photo count, summary
  status, first Japanese line, newest first.
- Phone: list → detail with a `字幕一覧` back button; bottom tab bar remains
  visible. Desktop: two-pane `Layout` inside the existing sidebar shell.
- Detail: linked session title when present, large centered photo or
  no-photo placeholder, prev/next controls, run time, summary panel, and
  English/Japanese transcript.
- Time sync: moving to a photo highlights the nearest line plus its
  immediate neighbours and scrolls that window inside the transcript;
  scrolling the transcript selects the photo nearest the line at the
  viewport centre.
- The large photo opens the T-050 `PhotoGalleryProvider` / Astryx
  `Lightbox`; prev/next, arrow keys, counter, zoom, and Escape are Astryx
  behaviour. Object URLs are revoked on photo change/unmount.
- A run without a summary shows a disabled `要約を作る` button and
  `AI 要約はまだ利用できません。`; there is no AI client or request.
- Timeline caption rows navigate through `App`'s small in-app state to the
  same `CaptionsScreen` detail (`op:<id>`) on phone and desktop.

## Verification

Local only, against the built `dist/` bundle served by `vite preview`.

| Command | Result |
|---|---|
| `npm run check` | 113 tests pass (includes 7 new captions view-model tests) |
| `npm run typecheck` | pass |
| `apps/web npm run check` | pass (`useDesktop` query/snapshot/subscribe/fallback) |
| `apps/web npm run build` | pass (Vite chunk-size warning only) |
| `apps/web npx astryx doctor --built dist` | 15 pass / 0 fail |
| `apps/web npx playwright test` | 70 tests pass (42 existing + 28 T-051) |

Playwright viewports: 412x915, 360x780, 915x412, 740x360, 1280x800, and
1920x1080. The T-051 tests assert:

- newest-first list order with date, duration, line/photo counts, summary
  status, and first line;
- phone list → detail → back, bottom bar still visible; desktop list and
  detail side-by-side with the sidebar and no bottom bar;
- transcript lines in both languages, linked session title, summary
  present/absent, disabled no-AI placeholder, photo and no-photo states;
- selecting the next photo highlights lines 2–4 around its time and scrolls
  the transcript to that window; scrolling the transcript to top/bottom
  switches the nearest photo;
- Astryx Lightbox opens from the large photo, ArrowRight/ArrowLeft change
  the counter, Escape closes;
- a Timeline caption row opens the same `op:<id>` detail;
- no external requests (no AI/network), no `button button`, no horizontal
  overflow, and no tap target under 40px.

Screenshots are written to the gitignored `apps/web/tests/artifacts/`.

## What is real vs fixture-only

Real: reader mapping, caption/photo joins, summary/session linkage, pure
time matching, responsive Astryx UI, photo selection/scroll sync, Lightbox
navigation, and tests.

Fixture-only: every record, line, summary, and image. The backup schema has
no session catalog, so the `timelineFixture` supplement supplies sessions
and generated PNG bytes. `linkEvent` is the explicit fixture session link;
no time-based or AI inference is performed.

## What was not verified

- No real backup, real caption audio, real photo, real share link, or real
  user data was read.
- No AWS API, microphone, Transcribe, Bedrock, IndexedDB, restore/import,
  migration, auth, sharing backend, or deployment was exercised.
- No real phone/desktop hardware, screen reader, Safari/Firefox, or large
  library was tested; only workspace Chromium and synthetic data.
- Object-URL and scroll behaviour is verified in Chromium; browser-specific
  memory/scroll behaviour is unverified.
- Conversation views (the other half of T-051) are not implemented.

## Data safety / cost / remaining risks

- Read-only: no writes, deletes, restore, migration, AWS SDK, credentials,
  analytics, or external resources. Hidden/trashed photo markers never
  reach the captions DOM.
- No new AWS resource or paid call, so worst-case daily cost is ¥0.
- Remaining risk: a future owner-data loader must validate this view-model
  against a sanitized backup, resolve real photo blobs through a read-only
  `BlobStore`, and preserve the no-AI/no-microphone defaults until a
  separately approved recording/summary task.

## Remaining work

- T-051 conversation half: saved conversation list/detail from
  `convSessions`, language/transcript rendering, and any approved summary
  integration. Keep T-051 unchecked until that half is done.
- T-052: photo map and location history.
