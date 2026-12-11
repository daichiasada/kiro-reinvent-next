# re:Invent Companion Next — web shell (T-011)

Vite + React + TypeScript single-page shell using Astryx (`@astryxdesign/core` 0.7.22,
`@astryxdesign/theme-neutral` 0.7.22, matching CLI). This is a **placeholder shell only**:

- no backend, AWS SDK, auth, network calls, IndexedDB, microphone, or camera;
- no user data and no persistence (the selected nav item lives in React state);
- no deployment.

## Run

From `apps/web`:

```bash
npm install
npm run dev       # Vite dev server
npm run build     # tsc -p . && vite build
npm run preview   # serve the built dist/
```

## Check and test

```bash
npm run check     # node unit check for useDesktop (query, snapshot, subscribe, SSR fallback)
npm run build     # required before Playwright because the tests serve dist/
npm test          # Playwright smoke tests (starts `vite preview` automatically)
```

Playwright is pinned to 1.65.1, which uses the Chromium build already available in the
workspace. If the browser is missing, install it once with `npx playwright install chromium`.

Screenshots are written to `tests/artifacts/` (gitignored; they are not deterministic
across machines). The HTML report is written to `playwright-report/` and traces/results
to `test-results/` (both gitignored).

## Layout and breakpoints

`src/lib/useDesktop.ts` uses exactly:

```text
(min-width: 900px) and (pointer: fine) and (hover: hover)
```

- **Desktop** (`desk-shell`): left `SideNav` with all nine destinations, a header with the
  current heading, and a content frame. Timeline and Memos use a two-pane master/detail
  (`Layout` start panel + content); the other screens are simple framed panels.
- **Phone** (`bottom-nav`): bottom tab bar with the short-label primary tabs
  (イベント / 会話 / メモ / 字幕) and a その他 `BottomSheet` for
  タイムライン / マップ / ハンズオン / データ / 設定. Landscape phones at 915x412
  and 740x360 keep this mobile UI because their pointer is coarse and hover is none.
- `AppShell` provides the skip link and `<main>` landmark. Every destination has a
  `data-testid="nav-<id>"` and updates the `screen-title` heading.
- `src/theme.ts` extends the neutral theme with 44px minimum button/tab/side-nav
  targets (`var(--spacing-11)`), so no raw px values are needed.

## Astryx workflow used

There was no `apps/web/AGENTS.md` when this shell was created. Per the Astryx CLI
workflow, I ran:

1. `npx astryx docs layout` — layout regions, `AppShell`/`SideNav`/`Layout` guidance.
2. `npx astryx build "responsive app shell with sidebar and bottom navigation"` —
   recommended `shell-nav` and the `shell-side-nav` alternative. `shell-nav` needs a
   StyleX compiler, which this app intentionally does not have, so the shell follows
   the `shell-side-nav` frame (AppShell + SideNav + Layout) instead.
3. `npx astryx template shell-side-nav --type page src/pages/shell-side-nav.tsx` —
   scaffolded temporarily to read its frame; the temporary page was removed.
4. `npx astryx component <Name>` for AppShell, SideNav, Layout, TabList, BottomSheet,
   List, Section, Card, Stack, Theme, and related props.
5. `npx astryx init --features agents --agent-docs-path AGENTS.md` — generated
   `AGENTS.md` with the Astryx 0.7.22 project guidance used for follow-up work.

`reset.css` and `astryx.css` are imported exactly once in `src/main.tsx`, together with
the neutral theme CSS/fonts. Run `npx astryx doctor --built dist` after UI changes.

## What is still placeholder

Timeline (T-050), saved captions and saved conversations (both halves of
T-051), the photo map (T-052), memo reports and exports (T-053), the old
share viewer (T-021), and the owner share/AI-token UI (T-032) are implemented
locally. Events, hands-on, data, settings, real recording, backup, auth,
sharing backend, and AWS integration remain placeholders or separate tasks.
No backend, deployment, or real user data is used.
---

## Read-only old share viewer (T-021)

`share/index.html` is a second Vite input built to `dist/share/index.html`, so the
old URL shape `https://<host>/share/#<uuid>` works from the static bundle alone.
It is separate from the main app shell and has no navigation into it.

- `src/share/main.tsx` mounts `ShareApp` with the same neutral Astryx theme.
- `src/share/share-loader.ts` reads the fragment id and calls an **injected**
  fetch function: `/share-api/<id>` returns the old v1 inline envelope
  (`{ ok: true, data }`) or a v2 URL envelope (`{ ok: true, v: 2, url }`). A v2
  URL is fetched with `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`,
  then re-validated before rendering.
- `services/shared/share-reader.ts` validates both envelopes and the
  `retranslate-timeline-export` payload: schema/version, item array and caps,
  safe `image/jpeg`/`image/png`/`image/webp` photo data URLs, and unknown
  fields ignored. The returned `ShareSnapshot` contains items, photos, and
  metadata (title, description, publishedAt, period, categories, index list,
  caption summaries). It is pure: no network, DOM, AWS, or HTML execution.
- The viewer renders the title, a read-only badge, day tabs, sessions, memos,
  stays/moves, caption summaries, lazy-loaded photo thumbnails, search and
  kind filters, an Astryx `Lightbox`, and empty/error states. Every string is
  a React text node; there is no editor, AWS SDK, auth, microphone,
  analytics, third-party resource, or `dangerouslySetInnerHTML`.
- `share/index.html` includes `noindex, nofollow`, `no-referrer`, and
  `no-store` meta tags.

### Test/dev fixtures

`?fixture=<name>` switches the loader to a synthetic in-memory fixture map
(`src/share/fixtures.ts`). This is the only way the bundle uses local fixture
data; normal mode always goes through the injected fetch. The v2 fixture URL
points at the reserved `.invalid` host, and the fixture fetch serves both the
envelope and payload in memory, so the Playwright tests make **no network
request at all** (the test asserts that every browser request is same-origin).

Available fixtures (generated by
`node services/shared/fixtures/share/make-fixtures.mjs`):

| Name | Shape |
|---|---|
| `v1` | `{ ok: true, data: ExportFile }` with a session, memo, stay, JPEG photo, and unknown fields |
| `v2` | `{ ok: true, v: 2, url }` envelope plus `v2-snapshot.json` ExportFile with reference title, categories, index list, two days, and a caption summary |
| `corrupt` | Truncated/invalid JSON response body |
| `bad-mime` | `item.photo` is an SVG data URL (rejected) |
| `photo-original` | Valid PNG photo plus an ignored `photoOriginal` extra field |
| `empty` | Valid ExportFile with `items: []` |

Example test URLs:

```text
/share/?fixture=v1#00000000-0000-4000-8000-000000000001
/share/?fixture=v2#00000000-0000-4000-8000-000000000001
```

`tests/share.spec.ts` covers v1 and v2 at 1280x800 and 412x915: title,
read-only badge, day tabs, sessions/memos/photos, search and kind filters,
lightbox open/close, empty/error states, no same-origin-only violations, and no
horizontal overflow/tap-target regressions. It also checks the robots and
referrer meta tags.

### Astryx notes

The share page follows the shell's component set (`Layout`, `VStack`/`HStack`,
`List`/`ListItem`, `TabList`, `TextInput`, `ToggleButton`, `Badge`, `Banner`,
`Spinner`, `Center`, `Grid`, `Lightbox`) rather than raw layout elements. The
only native media element is the lazy `<img>` inside an Astryx `Button`; Astryx
`Thumbnail` does not expose `loading="lazy"`. The theme now also gives
`text-input` a 44px minimum target, matching the existing button/tab/side-nav
overrides.
---

## Owner share and AI token UI (T-032)

The Timeline screen has a `共有リンク` action that opens an owner-only share flow. It is a
**local mock**: no backend, AWS SDK, network request, real share URL, real token, real user
record, or deployment is involved. All records shown in the flow are synthetic.

### Owner flow

- `src/components/screens.tsx` adds the Timeline action; phone uses a tall `BottomSheet`
  and desktop uses a `Dialog` (`src/share/ShareOwnerSheet.tsx`). Both are modal, contain
  focus, and close on Escape. Content is mounted only while open so the one-time raw token
  does not survive closing.
- `src/share/ShareOwnerContent.tsx` contains title, description, category toggles,
  optional passcode (with a length hint), none/1/7/30-day expiry, AI Markdown/llms.txt
  toggle, preview, publish, the share list, and the AI access section.
- `src/share/SharePreview.tsx` renders the exact `SnapshotDoc` returned by the service:
  sessions, full memo text, full summary text/points/notes, photo thumbnails and captions,
  places, and (only after confirmation) caption full text and conversation history. It is
  not a count-only summary.
- `src/share/AiAccessSection.tsx` mints a per-share token with label and expiry, shows the
  raw `rts_` value once with copy and a Kiro/Claude `mcpServers` config example, lists
  tokens, and confirms revocation. The example URL uses the reserved `.invalid` domain and
  is not a real MCP endpoint.

Category defaults are sessions/photos/memos/summaries/places on. `history` and
`captionText` are off; turning either on reveals an explicit confirmation checkbox, and
preview/publish opens a confirmation dialog until it is accepted. Revoke, permanent
purge, purge-expired, and token revoke also use confirmation dialogs. Empty states cover
no shares and no tokens.

### Service boundary and privacy

`services/shared/share-service.ts` is the stable `ShareService` interface. The UI depends
on that interface only; `LocalShareService` is the local implementation, with in-memory
state mirrored to `localStorage` key `reinvent-next.share.v1`. A future backend
implementation can replace the binding in `src/share/share-service.ts` without changing
the UI.

Preview and publish both call the same `buildProjection()` helper, which projects owner
rows explicitly and then calls `buildSnapshotDoc`, `renderMarkdown`, and
`renderLlmsIndex`. The projection:

- drops hidden, share-hidden, and trashed rows before category filtering;
- copies only known safe fields, never a source spread;
- excludes `photoOriginal`, blob refs, coordinates/`takenPos`, credentials, and account
  ids (the shared sanitiser redacts common credential/account-id patterns too);
- keeps photo thumbnails as validated JPEG/PNG/WebP data URLs for the preview only;
- stores only a PBKDF2-SHA-256 passcode hash when a passcode is set.

`services/shared/share-token.ts` creates `rts_` + 32 random bytes (unpadded base64url,
43 characters). Only `SHA-256(token)` (lowercase hex) is persisted. `mintAiToken` returns
the raw value once; `listTokens` never does. Expiry and revocation fail closed, and
revoking a share blocks its tokens.

### Verification

```bash
# from repo root
npm run check        # 98 node tests, including share-token and share-service
npm run typecheck

# from apps/web
npm run build
npx astryx doctor --built dist
npx playwright test   # 26 tests, including tests/share-ui.spec.ts
```

`tests/share-ui.spec.ts` covers 412x915 and 1280x800 (plus 360x780, 915x412, 740x360,
and 1920x1080): Timeline entry, defaults, explicit history confirmation, full-text
preview and loaded thumbnails, private-marker absence, publish URL/Markdown URL, revoke
state, one-time token and clipboard copy, raw token absent from `localStorage`, token
revocation, empty states, keyboard/Escape, no horizontal overflow, and no sub-40px
target. The test asserts that browser requests stay same-origin and uses synthetic
records only.

**Backend wiring is deferred.** There is no deployed share route, token verification
endpoint, rate limit, audit log, real AI client, or production data source. The local
URLs and config snippets are deliberately non-functional examples.
---

## Timeline and photo grid (T-050)

The placeholder Timeline is replaced by a fixture-driven day timeline. It is
still **local and synthetic only**: there is no IndexedDB, auth, AWS SDK,
backend, network fetch, real photo, real user record, or deployment.

### Data path

- `services/shared/timeline-view-model.ts` is a pure view-model builder. It
  takes the output of `parseBackup` (`services/shared/backup-reader.ts`) and
  applies the old app's time rule once: manual `override.start` >
  `takenAt` > `at`. Rows are sorted by that effective time, hidden and
  trashed entries are excluded, and photo groups are built from session
  attachments plus same-place bursts (10 minute gap, 60 minute span, one Las
  Vegas day). A `cover` override chooses the group cover; otherwise the
  earliest photo is used.
- `services/shared/fixtures/timeline.json` is deterministic synthetic data:
  three days (the third is session-only, with no personal records), sessions
  with code/track/venue, memos, captions, a manual stay, location fixes
  (stay and move), hidden and trashed markers, and photo groups. Its unknown
  `timelineFixture` block supplies the reference data the backup schema does
  not have: session catalog, place display names, day range, and tiny
  generated PNG data URLs. The backup reader ignores that block.
- `src/timeline/timeline-fixture.ts` parses the backup through the shared
  reader and passes the reference block to the view-model. No reader change
  was needed.

### UI and photos

- `TimelineScreen` keeps the existing shell scaffold: desktop `Layout` with
  the list in the start panel and detail in the content pane; phone shows
  the list and opens a `BottomSheet` detail. Day tabs include the third
  session-only day.
- Rows show time, kind, title, planned/inferred badges, session
  code/track/venue, place names, memo text, and caption excerpts/summary
  points. A day with no records shows an empty state.
- `PhotoGrid` uses Astryx `Grid` with exactly 5 columns below 720px and 8 at
  720px and above. Thumbnails are square, lazy-loaded through
  `IntersectionObserver`, and use real object URLs that are revoked on
  unmount. The cover thumbnail carries a `+N` badge for the remaining group
  photos.
- `PhotoGalleryProvider` builds an Astryx `Lightbox` media array for the
  group and supplies its own object URLs, also revoked on close. Trigger
  props are spread on the `<img>` itself (role/button/keyboard), so there is
  no button nested inside another button. Prev/next buttons, counter, arrow
  keys, swipe, zoom, and Escape come from Astryx.

### Tests

`services/shared/timeline-view-model.test.mjs` covers v1/current fixture
compatibility, precedence and sort, hidden/trash exclusion, burst/session
grouping and cover selection, empty days, and input immutability.

`tests/timeline.spec.ts` runs at 412x915, 360x780, 915x412, 740x360,
1280x800, and 1920x1080. It checks day switching, badges, hidden/trash
absence, session-only third day, 5 square thumbnails per phone row, lazy loading and
object-URL revocation, Astryx Lightbox button/arrow navigation, desktop
two-pane selection, phone bottom-sheet dismissal, no external requests, no
horizontal overflow, and 40px tap targets. Screenshots are written to the
gitignored `tests/artifacts/` directory.

---

## Saved captions (T-051 captions half)

The Captions placeholder is now a saved-run list and a synchronized
photo/transcript detail. It is **fixture-only**: there is no microphone, live
Transcribe, AI summary generation, AWS SDK, backend, network fetch, storage
write, deployment, or real user data. The conversation half is implemented
separately below.

### Data path

- `services/shared/captions-view-model.ts` is a pure builder from the same
  `BackupReadResult` used by the timeline. It joins `oplog.ops` caption rows to
  `oplog.texts`, resolves `data.photoIds` to visible photo entries (hidden and
  trashed photos excluded), reads the optional `summary`, and resolves the
  explicit `timeline.overrides[].linkEvent` fixture link to a session title.
  Runs are sorted newest first and keep the timeline's stable `op:<id>` ids.
- `services/shared/fixtures/timeline.json` now has two rich caption runs on
  different days. Each has eight English/Japanese lines, an
  overview/key-points/notes summary, and two `photoIds` whose photo entries
  have synthetic captions. A third short run intentionally has no summary and
  no photos to exercise the disabled `要約を作る` placeholder and the photo
  empty state. All text is invented; no real conference speech or account id
  is present.
- `src/timeline/timeline-fixture.ts` parses the fixture once and builds both
  `timelineViewModel` and `captionsViewModel`, so a timeline caption row and
  the Captions list refer to the same saved run.

### UI and time sync

- `CaptionsScreen` shows a run list with date, duration, line count, photo
  count, summary status, and the first Japanese line. Desktop uses a
  two-pane `Layout` (list in the start panel, detail in the content pane);
  phone shows the list first and opens the detail with a `字幕一覧` back
  button. The phone bottom bar remains visible in both states.
- The detail shows the linked session title (when present), a large centered
  photo or a no-photo placeholder, previous/next controls, the run time, a
  summary panel, and the English/Japanese transcript.
- `nearestIndexByTime`, `captionLineWindowAtTime`, and
  `nearestPhotoIndexAtTime` are pure shared helpers. Moving to a photo
  highlights the nearest line plus its immediate neighbours and scrolls that
  window into the transcript viewport. Scrolling the transcript selects the
  photo nearest the line at the viewport centre.
- The large photo opens the same `PhotoGalleryProvider` / Astryx `Lightbox`
  used by T-050; its prev/next buttons, arrow keys, counter, zoom, and Escape
  are Astryx behaviour. Object URLs are revoked on photo change/unmount.
- A run without a summary shows a disabled `要約を作る` button and the text
  `AI 要約はまだ利用できません。`; there is no AI client or request.
- Timeline caption rows now navigate through `App`'s small in-app state to
  the same `CaptionsScreen` detail (`op:<id>`), on both phone and desktop.

### Tests

`services/shared/captions-view-model.test.mjs` covers run ordering, line and
summary mapping, `photoIds` resolution, hidden/trashed photo exclusion, no
summary/photo placeholders, input immutability, and the time-matching
functions.

`tests/captions.spec.ts` runs at 412x915, 360x780, 915x412, 740x360,
1280x800, and 1920x1080. It checks newest-first list metadata, phone
list/detail/back, desktop two-pane, transcript lines, photo empty state,
summary present/absent, linked session titles, photo selection highlight and
scroll, transcript-scroll photo switching, Astryx Lightbox arrow keys, the
timeline caption link, no AI/external requests, no nested buttons, no
horizontal overflow, and 40px targets.

---

## Saved conversations (T-051 conversation half)

The Conversations placeholder is now a read-only, fixture-backed history
screen. Together with Saved captions it completes T-051. There is **no**
microphone, speech synthesis, AWS SDK, backend, network fetch, storage write,
edit/rename/delete, deployment, or real user data.

### Data path

- `services/shared/conversation-view.ts` is a pure view-model over the
  reader's `convSessions`. It sorts sessions newest first (id tie-break),
  copies turns, computes duration/turn count/last line, exposes client-side
  case-insensitive search over title, original text and translated text, and
  builds title/speaker/language summaries. AI titles are labelled
  `自動タイトル`; untitled sessions use the deterministic conference-timezone
  fallback `会話 HH:mm` (the fixture's long session is `会話 15:02`).
- `services/shared/fixtures/timeline.json` adds three synthetic conversations:
  an AI-titled session, a user-titled session, and an untitled 250-turn
  mixed Japanese/English session used to exercise the 200-turn page size.
  Times and text are generated by `make-fixtures.mjs`; no real names, emails,
  account ids, audio, or conference transcripts are present.
- `src/conversations/conversation-fixture.ts` shares the timeline's parsed
  reader result. `?fixture=conversations-empty` selects the empty synthetic
  state for QA; no other fixture/data source exists.

### UI and read-only boundaries

- `ConversationsScreen` shows date/time, real title when present, duration,
  turn count, and last line. Search filters entirely in memory and has a
  clear button, Enter-to-open-first-result, ArrowDown into the list, and
  arrow/Home/End row focus. Phone opens list -> detail with a `会話一覧`
  back button; desktop uses the existing `Layout` two-pane pattern.
- Detail shows start/end/duration, turn count, session languages, and every
  turn with speaker (`相手`/`自分`), original and translated text, and
  Japanese/English labels. The first 200 turns render initially; `もっと表示`
  reveals the remaining 50. No-conversation and no-search-result states are
  distinct.
- T-051 is display only. `読み上げ` is deliberately absent rather than calling
  Web Speech/Amazon Polly, and edit, rename, and delete controls are hidden.
  Empty-state QA uses the synthetic query fixture, not a storage mutation.

### Tests

`services/shared/conversation-view.test.mjs` covers newest-first ordering,
last-line/turn summaries, AI-title and `会話 HH:mm` fallbacks, title/original/
translation filtering, speaker/language labels for short and locale values,
empty backups, pagination remainder, and input immutability.

`tests/conversations.spec.ts` runs at 412x915, 360x780, 915x412, 740x360,
1280x800, and 1920x1080. It checks list order/titles/counts/last lines,
search narrowing and empty search results, keyboard search/list navigation,
detail time/duration/speaker/language/original/translated content, absence
of read-aloud/edit/rename/delete controls, phone back, desktop two-pane,
200-turn pagination plus `もっと表示` and the final turn, the synthetic empty
state, no external requests, no horizontal overflow, and 40px targets.
---

## Photo map and location history (T-052)

The Map destination is now a fixture-backed owner map. It is **offline and
synthetic only**: there is no MapLibre/tile request, geocoding, AWS SDK,
network fetch, geolocation permission, upload, IndexedDB, real photo,
real user location, or deployment.

### Map implementation choice: SVG, not MapLibre

The task allowed MapLibre with an inline style, or an SVG map when MapLibre is
too heavy or flaky. This implementation chooses **SVG** because MapLibre is
not a dependency of this app, and adding WebGL, workers, glyph/style handling,
and a second rendering stack would make the offline guarantee and Playwright
runs less deterministic. The SVG map keeps the same data and interaction
contract:

- a background plus a generated grid and the fixture's GeoJSON-shaped venue
  outlines (`timelineFixture.map`) — no external style/tile/glyph URL;
- a polyline and one marker per unique fix coordinate for the owner's track
  (duplicates at one venue stay reachable through the slider, so markers
  never stack into an unclickable pile);
- deterministic grid clustering in `services/shared/location-history.ts`,
  which plays the role of MapLibre's GeoJSON cluster source. Tapping a
  cluster zooms; a pin or a max-zoom cluster opens the photo panel;
- explicit zoom in/out, four pan buttons, and a reset button. The map always
  renders its local background and never depends on a tile response.

### Data path

- `services/shared/location-history.ts` is pure and unit-tested:
  `buildLocationDayIndex` (including extra empty days), `fixesForDay`,
  `nearestFixWithin` (15 minutes, earlier fix wins a tie), and
  `buildPhotoPoints`. Photo points use the same effective time as the
  timeline (manual override > `takenAt` > `at`). A nearby fix wins; otherwise
  EXIF `takenPos` is used. Photos with neither are omitted, as are hidden and
  trashed photos. The result is newest-first with a hard cap of 500 and
  `total`/`capped` metadata for the UI note.
- `make-fixtures.mjs` now has fixes for 2026-12-01 (10), 2026-12-02 (5), and
  2026-11-20 (4). The November day is more than seven days older than the
  fixture's current day, proving the map is owner history rather than the
  24-hour team-sharing view. The fixture also adds a photo with only
  `takenPos`, a photo with neither a nearby fix nor `takenPos`, and a hidden
  photo with coordinates.
- `timelineFixture.visits` supplies the T-050 reference stay/move rows
  explicitly, so richer map fixes do not add timeline rows or extra days.
  `timelineFixture.map` carries the offline bounds, grid step, and GeoJSON
  outline.
- `?fixture=photo-cap` is a QA-only in-memory 520-photo fixture. It proves
  the 500-point cap and its `新しい順に500件` note without bloating the real
  synthetic timeline.

### UI and photo behavior

- The mode starts as `自分の記録`. Day buttons include every fix day plus the
  explicit empty day. The Astryx time slider supports Home/End/arrow keys;
  clicking a marker also selects it. The selected time and place name are
  shown, and an empty day shows `この日の位置情報はありません`.
- The `写真` switch is off by default. Turning it on shows the chosen day or
  `すべて`; the map layer is SVG only, so no image URL is created for pins or
  clusters. Clusters show counts and zoom on tap. A pin or max-zoom cluster
  opens a phone BottomSheet / desktop Dialog.
- The photo panel shows 12 thumbnails per page with `もっと見る`.
  Thumbnails are lazy-loaded through `IntersectionObserver` and a bounded LRU
  object-URL cache (`src/map/map-thumbnail-cache.ts`), not full-size pin
  images. Tapping a thumbnail opens the same Astryx Lightbox used by T-050.
- Each thumbnail has `タイムラインで見る`. It closes the panel and uses App's
  existing in-app navigation state to select the timeline day and the exact
  photo row (including a grouped photo row), opening the phone detail sheet
  or desktop detail pane.

### Tests

`services/shared/location-history.test.mjs` covers day grouping/empty days,
day filtering, the 15-minute nearest-fix rule, effective-time precedence,
hidden/trash/no-position exclusion, the 500-newest cap, deterministic
clustering, and input immutability.

`tests/map.spec.ts` runs at 412x915, 360x780, 915x412, 740x360, 1280x800,
and 1920x1080. It checks the old and empty day, slider keyboard selection,
time/place display, default-off photo mode, the 520-photo cap fixture and
note, cluster zoom, 12-at-a-time paging, lightbox open/close, timeline
selection, hidden/no-fix absence, day/all-day filtering, no external
requests, no horizontal overflow, and 40px targets. Screenshots are
gitignored under `tests/artifacts/`.

## Memo reports and exports (T-053)

The Memos destination is now a read-only memo report list/detail backed by
the synthetic backup fixture. It has no add/edit/delete, AI call, AWS,
network, storage, real photo, or real user data.

### Data path

- `services/shared/fixtures/make-fixtures.mjs` writes a **separate**
  `services/shared/fixtures/memos.json`. Keeping it separate from
  `timeline.json` means memo entries cannot change the T-050/T-051/T-052
  timeline, caption, or map results. It contains two reports: `r-memo-day1`
  (two text entries and two photo entries, plus hidden/trash rows that must
  stay out of the UI) and `r-memo-empty` (no entries). Photo bytes are
  generated 64x64 PNGs in the unknown `memoFixture` block. The source photo
  row also carries `photoOriginal`, EXIF `takenPos`, and a hash so the
  privacy exclusions are exercised.
- `services/shared/memo-view.ts` reads only `BackupReadResult` from
  `parseBackup`. It excludes trashed and owner-hidden entries, sorts entries
  oldest-first with an id tie-break, counts entries/photos, and projects
  only public fields. `photoOriginal`, coordinates, hashes, and unknown
  fields are not in the projection.
- `src/memos/memo-fixture.ts` binds the fixture and registers its synthetic
  photo images with the same object-URL resolver used by the timeline. The
  report list and detail therefore use the T-050 `PhotoGrid` and Astryx
  Lightbox rather than a second photo implementation.

### UI and read-only boundary

- Phone: report list → detail with a `メモ一覧` back button. Desktop:
  two-pane `Layout` in the existing shell. Reports show title, created and
  updated time, entry count, and photo count. Entries are chronological
  with text, photo thumbnails, captions, and timestamps. The lightbox
  gallery contains the report's visible photos in entry order.
- The detail says `読み取り専用です。メモの追加・編集・削除は今後のタスクで実装します。`
  and has a disabled `AIレポート` button with the exact message
  `AIレポートはまだ使えません`.
- `src/memos/memo-download.ts` uses Blob/object URLs and a temporary anchor
  for local downloads, revoking each URL after 1 second. The filenames are
  `memo-r-memo-day1.md`, `.json`, and `.html`.

### Export formats

- **Markdown** (`text/markdown;charset=utf-8`): YAML front matter
  (`reportId`, title, created/updated, `entryCount`, `photoCount`), escaped
  text and photo captions, and no image bytes, coordinates, hidden flags,
  or `photoOriginal`.
- **JSON** (`application/json;charset=utf-8`): a small
  `retranslate-backup` document with `main.reports` and `main.entries`, so
  `parseBackup` can read it again. Rows keep the backup shape and photo
  blob references; `photoOriginal`, coordinates, hash, and other internal
  fields are omitted. Photo bytes are not embedded.
- **HTML** (`text/html;charset=utf-8`): self-contained with inline CSS,
  escaped user text, no scripts or external URLs, data-URL images, and
  print CSS. The UI downscales photos to a 48px longest edge and embeds
  JPEG data URLs; already-small images are kept, and a canvas failure falls
  back to the original data URL (still self-contained, without a size
  guarantee). Only the report is present in the document, so print media
  shows only the report.

### Tests

`services/shared/memo-view.test.mjs` covers report counts, chronological
entry order, hidden/trash/private-field exclusion, empty reports, and input
immutability. `services/shared/memo-export.test.mjs` covers Markdown front
matter/counts and escaping, JSON backup re-import and field exclusion,
HTML escaping/self-containment/print CSS, rejection of non-raster data
URLs, filenames, and MIME types.

`tests/memos.spec.ts` runs at 412x915, 360x780, 915x412, 740x360,
1280x800, and 1920x1080. It checks list/detail/back, the empty report,
entry order, lightbox navigation, each download's filename/MIME/content,
object-URL revocation, print media showing only the report, no external
requests, no horizontal overflow, and no under-40px targets. Screenshots
are gitignored under `tests/artifacts/`.
---

## Next sessions from keynote captions (T-054)

The Captions detail can now recommend sessions from a saved captions run.
Everything is **local, deterministic, and rule-only**: there is no Bedrock,
AWS SDK, AI call, network request, real user data, or fixture write.

### Fixture catalog and clock

`services/shared/fixtures/timeline.json` (`timelineFixture.sessions`) is the
synthetic catalog. It has 12 rows across 2026-12-01..03: `KEY001` with the
opening-keynote title, the remaining session rows with distinct
topics/tracks/levels/formats/venues/times (including an already-started
session), one resident all-day expo row (`EXPO00`, `resident: true`), one
duplicate code (`AIM402` twice), and one already-planned session (`SVS301`,
`status: "planned"`). The third timeline day has catalog sessions but no
personal records.
The day-1 captions run is linked to `session:keynote` through the existing
`op:op-captions-day1` `linkEvent` override, so the recommendation source is
the saved keynote captions. The resident expo is catalog metadata only: the
timeline skips it as a row and as a photo-attachment target.

`src/captions/next-sessions-fixture.ts` binds that catalog and a fixed
fixture clock, `2026-12-01T18:05:00Z`. The clock is a function argument, not
a global `Date.now()`; tests can also open the app with `?now=<epoch|ISO>`
to reach states such as "no upcoming sessions".

### Pure rule engine

`services/shared/next-sessions.ts` is a pure module with no DOM, storage,
clock, network, or AWS dependency:

- `extractInformativeTerms` tokenizes only the run's English lines, removes
  stop-words/generic verbs, normalizes simple variants (`agents` → `agent`,
  `runtimes` → `runtime`), and returns frequency-ordered unique terms.
- `hasEnoughCaptionText` gates the UI: at least 3 non-empty English lines
  and 80 characters. Japanese lines do not count.
- `recommendNextSessions` considers sessions that start in the next three
  days and have not started. It excludes keynotes, expo/resident rows,
  social/party rows, `status: "planned"` rows, sessions already in the
  local plan, and skipped ids/codes. It scores the remaining sessions by
  weighted matches against title, topics, track, format, code,
  level/venue/room, then collapses duplicate codes.
- A greedy diversity pass adds a bonus for a track not yet represented,
  then returns at most six picks. Each pick has a reason and a quote copied
  verbatim from an actual English line (`quoteLineIndex` points at it); a
  candidate without a real matching line is never returned. Picks that
  overlap the current plan stay in the list with
  `計画と時間が重なっています`.
- Already-planned sessions are returned separately and are never sent to
  the scorer. The result also carries `upcomingSessions`, so the UI can
  distinguish "nothing in the next three days" from "no keyword match".
- The rule-only label is `ルールベース（AI・AWS 不使用）`; the data notice
  is `英語の字幕だけを端末内で解析します`.

`NextSessionPlanStore` keeps an in-memory plan and mirrors it to an
injected key/value storage. The browser passes `localStorage`; the key is
`reinvent-next:next-session-plan:v1:synthetic-user-001`. It supports
add/remove/skip, ignores malformed/mismatched stored state, and never
writes the fixture or parsed backup. Storage failures fall back to memory.

### UI

- The Captions detail has `次のセッションを探す`. It is disabled with an
  explanation (`英語の字幕が3行・80文字以上…`) for short runs such as
  `op-captions-day2-nosummary`.
- Phone opens a tall Astryx `BottomSheet`; desktop opens an Astryx
  `Dialog`. Both show the keynote name, the local-analysis notice, the
  rule-only label, up to six picks, and the `すでに計画済み` list.
- Each pick shows date/time, venue/room, track, level, format, reason, the
  real English quote, and an overlap warning when applicable. `計画に追加`
  moves it to the local plan; the plan list shows `追加済み` and `外す`
  (for locally added rows). `スキップ` hides a pick for this synthetic user.
- With `?now=` past the catalog, the panel shows
  `これから3日間に、開始前のセッションはありません。`.
- All controls are Astryx buttons (44px minimum via the theme), focusable
  by keyboard; the sheet/dialog closes with Escape. No external request is
  made while opening, adding, removing, or skipping.

### Tests

`services/shared/next-sessions.test.mjs` covers keyword extraction and the
English-text gate, keynote/resident/party/past/planned/duplicate filtering,
quote validity against the input lines, overlap warnings, track diversity,
the no-upcoming state, and plan add/remove/skip persistence keyed by the
synthetic user with fixture immutability.

`tests/next-sessions.spec.ts` runs at 412x915, 360x780, and 1280x800. It
checks the button/disabled explanation, keynote/data-notice/rule label,
six picks with time/venue/track/level/format/reason/quote, duplicate/keynote/
expo/past exclusion, the overlap warning, the already-planned fixture row,
add-to-plan and remove through `localStorage`, the no-upcoming message,
keyboard open/close, no external requests, no horizontal overflow, and
40px targets (including a dedicated 360px layout check).

## T-055 Hands-on captures and mocked Navigator

### Fixture and local data

`services/shared/fixtures/handson.json` is generated by
`services/shared/fixtures/make-fixtures.mjs`. It contains one synthetic lab
(`lab-001`) and three captures (`shot-001`..`shot-003`) in the old app's
`handson` key shape, so `parseBackup` reads it without a reader change. The
captures' images are tiny generated PNG data URLs in the reader-unknown
`handsonFixture.images` block (the same fixture-only pattern as
`timelineFixture` / `memoFixture`). `handsonFixture.mockAnswer` is the
deterministic answer returned by `MockNavigator`.

`shot-001` has the AWS-documented example access key
`AKIAIOSFODNN7EXAMPLE`, documentation account id `123456789012`, and
`user@example.com`; `shot-002` has an IAM ARN with that account id and the
saved Navigator answer; `shot-003` has a bare S3 ARN to prove it is not
masked. No real credential, account, email, capture, or user data is present.
The only identity is `synthetic-user-001`.

`src/handson/handson-fixture.ts` binds the parsed lab/shots, images, and mock
answer. `src/handson/handson-store.ts` keeps the fixture immutable and stores
only editable OCR text, notes, and the saved Navigator field in memory plus
injected `localStorage` (`reinvent-next:handson:v1:synthetic-user-001`).
Storage failures stay in memory. Saving an answer never writes the note;
`メモに追加` appends it once per answer only when tapped.

### Pure Navigator logic and the backend boundary

`src/lib/handson/navigator.ts` is pure (no DOM, storage, network, or AWS):

- `maskSecrets` mirrors the old app: 100+ character tokens, ARN account ids,
  emails, AWS access key ids, 40-character secret-like strings with at least
  three character classes, and standalone 12-digit account ids. It returns
  per-kind counts. Bare S3 ARNs, times, room numbers, and session codes are
  not masked.
- `keyLines` keeps the first six meaningful, de-duplicated OCR lines.
- `buildQuestion(kind, ocrText, userQuestion?)` uses the fixed Japanese
  prompt, masks before cutting, limits key screen text to 380 UTF-16 units,
  and caps the result at 500 UTF-16 units without splitting a surrogate pair.
- `AskNavigator` is the integration boundary. `MockNavigator` returns the
  deterministic fixture answer and never fetches. `StrandsAgentCoreNavigator`
  documents the future owner-scoped backend contract and intentionally
  fails before any network access. `askNavigator` masks and caps the exact
  outgoing question again, filters sources to HTTPS
  `docs.aws.amazon.com` URLs, and marks answers without a safe citation as
  ungrounded.

### UI

The `ハンズオン` destination now renders `HandsOnScreen`:

- Phone: lab list → lab detail/back. PC: sidebar plus master/detail.
- Each capture shows a generated-PNG thumbnail, editable OCR text, an
  editable note, `次にやること`, and `エラーの原因`.
- The inline panel shows masked counts, editable masked screen text, an
  optional question, a `送信文 N / 500 文字` counter, and the exact outgoing
  preview. `送信` uses `MockNavigator`; `キャンセル` keeps the panel text.
- The answer shows official source links (`rel="noopener noreferrer"`) and a
  grounded/warning note. The answer is saved to the capture's `navigator`
  field and survives reload through the local store. `メモに追加` is a
  separate explicit action. Errors are shown in Japanese and keep all text.
- A persistent notice says answers are a local mock until the backend is
  connected. All controls are Astryx components with 40px-minimum targets;
  keyboard activation was tested.

### Tests

- `services/shared/handson-navigator.test.mjs` (16 tests): fixture key
  shape/data URLs, every masking rule, times/room/session/S3-ARN false
  positives, 40-character and long-token masking, key lines, the 380/500
  caps, emoji surrogate safety, no raw secrets, safe source URLs, the
  deterministic mock, the outgoing re-mask, ungrounded fallback, and the
  no-network AgentCore stub.
- `tests/handson.spec.ts` (9 tests) at 412x915 and 1280x800 plus a desktop
  keyboard test: lab/detail, thumbnails, saved answer, mock notice, masked
  counts, no raw secrets and <=500 characters, cited answer/sources with
  safe rel tokens, persistence after reload, note append only on tap,
  cancel/error retention, loading, layout/40px targets, and no external
  requests.
## T-056 Reference mode for colleagues

### What was connected

T-032 could publish only into the owner mock (`reinvent-next.share.v1`) with
`https://share.example.invalid` URLs, while T-021's `/share/` viewer could
read only old `/share-api/<uuid>` envelopes or `?fixture=` data. T-056 joins
those pieces without AWS:

- `src/share/local-share-contract.ts` defines the read-only published-share
  shape and constants. It is types/constants only, so the `/share/` bundle
  has no owner dependency.
- `src/share/local-share-store.ts` is owner-only. `LocalShareService`'s new
  `onChange` observer writes the exact sanitized SnapshotDoc, safe photo
  thumbnails, full/day Markdown, and llms.txt to
  `localStorage["reinvent-next.share.published.v1"]`. It also mirrors the
  same records to the local relay.
- `scripts/local-share-relay.ts` is a Vite dev/`vite preview` plugin. It
  keeps synthetic records in process memory and provides
  `POST /__local-share/sync`, `GET /__local-share/<id>`, and same-origin
  `/share/<uuid>`, `/share/<uuid>/llms.txt`, `index.md`, `<day>.md`, and
  `index.json`. The relay is why a truly isolated Playwright browser context
  (no shared localStorage) can open a locally published URL. It is not in
  the app bundle and does not exist on a plain static/production host.
- `src/share/share-loader.ts` reads the local store first, then the relay,
  then falls back to the old `/share-api/<uuid>` envelope path. New URLs use
  the `/share/<uuid>` path; old `/share/#<uuid>` and `?fixture=` links keep
  working.
- `src/share/local-share-view.ts` is a read-only adapter to the existing
  viewer model. The viewer also renders caption full text/conversations
  from the published doc. It has no app-state, DB, AWS, owner-service, or
  storage-write imports.

### Sharing behavior

- Publish uses the same `buildProjection()` as the exact preview; the local
  store receives the same doc/photos. The owner UI shows and copies absolute
  same-origin URLs (`http://127.0.0.1:4173/share/<uuid>` under Playwright).
- Revoking updates the local store and relay. The viewer, `index.md`,
  `llms.txt`, and day Markdown return/show
  `この共有は利用できません` / `This share is not available`.
- A passcode is passed to `LocalShareService`, stored only as a PBKDF2 hash,
  and forces `aiMarkdown: false`. The owner UI disables the AI Markdown
  switch and hides its Markdown preview; the published row has no llms.txt
  or Markdown link. The relay does not expose a passcode-protected snapshot.
- The viewer supports title/days/sessions/memos/photos/summaries/places and
  the explicitly confirmed history/caption text. Photo bytes are only the
  validated thumbnail data URLs; `photoOriginal`, coordinates,
  hidden/share-hidden/trash rows, and raw owner source never enter the
  published record.

### Build check

`npm run build` runs `scripts/share-bundle-check.mjs` after Vite. The check
walks the source import graph from `src/share/main.tsx` and the built
`/share/` module graph, failing on:

- owner app modules (`App`, shell/timeline/captions/handson/etc.), the owner
  `share-service`/`local-share-store`, or write-capable shared modules;
- `localStorage`/`sessionStorage` writes, IndexedDB, service worker
  registration, cookie writes, XHR, or `POST`/`PUT`/`PATCH`/`DELETE` fetch
  calls in the share bundle;
- AWS SDK markers or owner-service identifiers.

### Tests

`tests/reference-mode.spec.ts` runs the whole flow at 412x915 and 1280x800:

1. default categories, exact preview (day/memo/photo), publish URL;
2. same-context page reads the local store;
3. a fresh isolated browser context reads the relay and matches the preview
   title/days/photos/memo, with private markers absent;
4. `index.md` contains the selected content; `llms.txt` links are fetched
   and return Markdown, and `index.json` resolves;
5. revoke can be cancelled with Escape, then blocks viewer/Markdown/llms;
6. re-publish with history + caption text requires the confirmation dialog
   and the AI Markdown then contains both;
7. a passcode share has no Markdown preview/link and the viewer shows the
   passcode-protected state;
8. old T-021 `?fixture=v1#<uuid>` links still open;
9. no external requests, no horizontal overflow, and keyboard dialog
   closure.

Local only: no AWS, real user data, deployment, real passcode verification
UI, or production CDN route is exercised. The relay and local store are a
local reference-mode harness; the production backend remains T-060.