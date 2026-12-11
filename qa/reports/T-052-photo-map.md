# T-052 — Photo map and past-day location history

## What was built and why

The Map destination now shows the owner's own location history for any local
fixture day and an opt-in photo layer. The point is R3's requirement: the
owner can review a past day's track without the 24-hour team-sharing limit.
The implementation is **fixture-only**: there is no AWS, map tile, geocoding,
geolocation permission, upload, storage write, real photo, real user
location, or deployment.

### Map implementation choice: SVG instead of MapLibre

MapLibre was allowed but not required. It was **not installed** in this app,
and adding it would introduce a WebGL/worker/style/glyph pipeline plus a
second rendering stack, with more headless-browser failure modes, while the
product requirement is an offline map from a few synthetic points. The SVG
choice keeps the same contract with a deterministic local render:

- an inline background, a generated grid, and the fixture's GeoJSON-shaped
  venue outlines (`timelineFixture.map`); no style/tile/glyph URL;
- pan and zoom buttons, a polyline, and one marker per unique fix
  coordinate (duplicate fixes remain reachable through the slider, so
  markers do not stack into an unclickable pile);
- deterministic grid clustering in `services/shared/location-history.ts`
  in place of MapLibre's GeoJSON cluster source. A cluster tap zooms; a pin
  or max-zoom cluster opens the photo panel;
- a fallback fixture map shape, so a missing optional map block cannot leave
  a blank screen.

If a future task needs real offline vector tiles, the pure day/photo/cluster
layer can be reused behind a MapLibre renderer. That decision is separate
from this task and is not needed for the synthetic product proof.

### Data and pure functions

`services/shared/location-history.ts` exports:

- `buildLocationDayIndex(fixes, { extraDays })` — Las Vegas day keys/labels,
  fix counts, first/last fix, and optional empty days;
- `fixesForDay(fixes, dayKey)` — stable oldest-first day fixes;
- `nearestFixWithin(fixes, ts, 15 * 60_000)` — nearest fix or `undefined`,
  earlier fix on a tie;
- `buildPhotoPoints(backup, { cap, maxFixDeltaMs })` — effective photo time
  (manual override > `takenAt` > `at`), nearby fix first and `takenPos`
  fallback, hidden/trash/no-position excluded, newest-first with a 500 cap
  and `total`/`capped`;
- `clusterPhotoPoints(points, cellSize)` — deterministic grid clustering.

The builders treat reader output as immutable (unit-tested with deep freeze)
and have no DOM, network, clock, or AWS dependency.

`services/shared/fixtures/make-fixtures.mjs` now has:

| Day | Fixes | Purpose |
|---|---:|---|
| 2026-12-01 | 10 | keynote/expo/hotel track and photo times |
| 2026-12-02 | 5 | session/day-2 track |
| 2026-11-20 | 4 | more than seven days old; proves owner history is not the 24-hour team view |
| 2026-12-03 | 0 | explicit empty day from `timelineFixture.days` |

Photo fixtures include a photo with only `takenPos`, a photo with neither a
nearby fix nor `takenPos` (`NO_FIX_PHOTO_MARKER`), and a hidden photo with
coordinates (`HIDDEN_TIMELINE_MARKER`). `timelineFixture.visits` now supplies
the T-050 stay/move reference rows explicitly, so the richer fixes do not
change timeline day rows. `timelineFixture.map` carries bounds, grid step,
and the GeoJSON outline.

A QA-only `?fixture=photo-cap` creates 520 in-memory photos so the 500 cap
and note are exercised without bloating the owner timeline.

### UI

- `MapScreen` starts in `自分の記録` mode; the `写真` switch is off by default.
- Own mode: day buttons for all fix days and the empty day; polyline; one
  marker per unique location; Astryx slider with Home/End/arrow keys and
  click selection; selected time/place text; empty-day message.
- Photo mode: day or `すべて`, SVG clusters/pins only (no image URL is
  created for the map layer), count/cap status, cluster tap zoom, and a
  phone BottomSheet / desktop Dialog for a pin or max-zoom cluster.
- The sheet shows 12 thumbnails per page with `もっと見る`. Thumbnails lazy
  load through `IntersectionObserver` and the bounded LRU object-URL cache
  (`map-thumbnail-cache.ts`); the Astryx Lightbox opens a photo.
- `タイムラインで見る` closes the panel and uses App's in-app navigation
  state to select the timeline day and the exact photo row (including a
  grouped row), opening the phone detail sheet or desktop detail pane.

## Verification

| Check | Result |
|---|---|
| root `npm run check` | pass — 126 tests (7 new location-history tests) |
| root `npm run typecheck` | pass |
| `apps/web npm run build` | pass — Vite chunk-size warning only |
| `apps/web npx astryx doctor --built dist` | pass — 15 pass / 0 fail / 13 info |
| `apps/web npx playwright test` | pass — 120 tests (96 existing + 24 map) |

Playwright target: local `vite preview` static bundle (not deployed),
Chromium. Map viewports: 412x915, 360x780, 915x412, 740x360, 1280x800,
and 1920x1080. The 24 map tests assert:

- default `自分の記録` mode, default-off photo switch, polyline and
  markers, selected time/place;
- the 2026-11-20 old-day track, and the 2026-12-03 empty message;
- slider Home/End/ArrowRight/ArrowLeft selection and marker click;
- photo mode opt-in, day/all-day filtering, the empty-photo-day message;
- the 520-photo synthetic fixture capped at 500 newest-first with the note;
- no `e-hidden-photo`, `e-photo-nofix`, or `e-trash-photo` in the map data;
- cluster tap zoom, 12 thumbnails then `もっと見る` to 16, lightbox
  open/close, and `タイムラインで見る` selecting the expected row;
- no object URL created for the pin/cluster layer (only lazy thumbnails);
- no external requests, no horizontal overflow, and no target under 40px.

Layout annotations reported `overflowX: 0`, no under-40px targets, and the
expected tab-bar state for each viewport. Screenshots are gitignored under
`apps/web/tests/artifacts/`.

## Performance notes (synthetic)

- Fixture scale is tiny (19 fixes, about 30 positioned photos), so the map
  is effectively instant. The 520-photo QA fixture is clustered into one
  circle at the default zoom; clustering and rendering remain synchronous
  and bounded by the 500 cap.
- Pins/clusters are SVG shapes and create no object URLs. Only visible sheet
  thumbnails create object URLs, through a 48-entry LRU; unreferenced URLs
  are revoked on eviction and `clear()`. No full-size image is loaded for a
  pin. (The generated fixture PNGs are 24x24, so the byte cost is synthetic
  and not representative of real photos.)
- Real large-library behavior (thousands of photos, real image decode
  memory, real GPS tracks) was not measured. The cap and LRU are the
  intended bounds; a future real-data loader should be profiled separately.

## What was not verified

- No real backup, photo, GPS track, user location, account/identity data,
  restore, import, migration, or deletion was touched. No real map tiles or
  external style/glyph resources were loaded.
- No AWS API, geocoding, geolocation, upload, IndexedDB, auth, billing, or
  deployment was exercised. Production/CloudFront behavior is unverified.
- No physical phone/desktop, screen reader, Safari/Firefox, real touch
  gesture, or high-density real dataset was tested. Tests use the workspace
  Chromium and synthetic data.
- MapLibre-specific behavior was not exercised because the documented SVG
  option was chosen.

## Data safety / cost / remaining risks

- The map is read-only. It does not call `navigator.geolocation`, upload
  coordinates/photos, write storage, or mutate reader output. Hidden and
  trashed photos are excluded before position resolution; no share payload
  includes map coordinates.
- No new AWS service, model call, tile service, or paid resource is used, so
  worst-case daily cost is ¥0 and no pricing/region check is needed.
- A future owner-data loader must keep the same privacy boundary: local
  fixes remain owner-only, the 500 cap and thumbnail bound must be
  preserved, and real-photo decode cost should be measured before enabling
  large libraries.
- The SVG map is intentionally not a real street map. Place names come from
  the synthetic reference data; no geocoding is implied.