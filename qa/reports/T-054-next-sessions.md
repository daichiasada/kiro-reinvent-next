# T-054 — Next-session recommendations from keynote captions

## What was built and why

The saved Captions detail now has a `次のセッションを探す` action that turns a
saved keynote captions run into a small, explainable list of sessions to
consider next. It answers "the keynote mentioned topics I care about; what
should I attend?" without sending the transcript anywhere.

This is deliberately **rule-only and local**. There is no Bedrock, AWS SDK,
AI model, network request, account, real user data, or deployment. Cost is
¥0. The source text is the synthetic fixture's English caption lines, the
catalog is synthetic, and the plan is a synthetic-user local store.

### Fixture catalog

`services/shared/fixtures/make-fixtures.mjs` regenerates
`services/shared/fixtures/timeline.json` with 12 catalog rows over
2026-12-01..03:

- `KEY001`, `re:Invent 2026 Opening Keynote`, with the existing
  `op:op-captions-day1` captions run linked through the `linkEvent`
  override.
- Distinct topics/tracks/levels/formats/venues/times, including
  `AIM402` twice (duplicate code), `SVS301` (`status: "planned"`), a
  session that has already started at the fixture clock, and `EXPO00`
  (`resident: true`, spanning all three days).
- A fixed recommendation clock, `2026-12-01T18:05:00Z`, in
  `apps/web/src/captions/next-sessions-fixture.ts`. `?now=<epoch|ISO>`
  overrides it for tests; production code uses the same fixed clock rather
  than `Date.now()`.

The resident expo is catalog metadata only. `timeline-view-model.ts` skips
resident rows when building timeline rows and when choosing a
photo-attachment target, so the all-day expo cannot swallow every photo
group. The third timeline day now contains catalog sessions but no
personal records; T-050's synthetic empty-day case remains covered at the
unit level with a custom supplement.

All names are synthetic. There are no speaker names, email addresses, real
account ids, or real user records.

### Pure rule engine

`services/shared/next-sessions.ts` has no DOM, storage, clock, network, AWS,
or fixture-write dependency. Its main pieces are:

- `extractInformativeTerms`: English-line tokenization only, stop-word and
  generic-verb removal, simple singular/variant normalization
  (`agents` → `agent`, `runtimes` → `runtime`), frequency order, and a
  12-term cap. Japanese lines are ignored.
- `hasEnoughCaptionText` / `captionTextStats`: the UI gate requires at
  least 3 non-empty English lines and 80 characters.
- `recommendNextSessions`: considers only sessions that start in the next
  three days and have not started. It excludes keynotes, expo/resident
  rows, social/party rows, `status: "planned"` rows, sessions already in
  the local plan, and skipped ids/codes. It scores title/topics/track/
  format/code/level/venue/room matches, collapses duplicate codes, and
  applies a track-diversity bonus while selecting at most six picks.
- Quotes: `findQuoteForTerms` returns the exact `en` string of the best
  matching input line. A candidate with a score but no real matching line
  is not returned, so there is no generated-quote path.
- Already-planned sessions are returned in `alreadyPlanned` before
  scoring. Candidates overlapping any planned interval stay in `picks`
  with `overlapsPlan` and `計画と時間が重なっています`.
- The result carries `upcomingSessions`, `candidateCount`, `terms`, the
  keynote metadata, `ルールベース（AI・AWS 不使用）`, and
  `英語の字幕だけを端末内で解析します`.

### Local plan state

`NextSessionPlanStore` is in-memory plus an injected key/value storage. The
browser passes `window.localStorage`; the key is
`reinvent-next:next-session-plan:v1:synthetic-user-001`. It supports
add/remove/skip, restores on reload, ignores malformed or wrong-user
state, and keeps working in memory if storage throws. It never writes the
fixture JSON or the parsed backup.

### UI

- `CaptionsScreen` shows the button only in the run detail. It is disabled
  with `英語の字幕が3行・80文字以上あると、次のセッションを探せます。` for
  short runs such as `op-captions-day2-nosummary`.
- Phone uses a tall Astryx `BottomSheet`; desktop uses an Astryx `Dialog`.
  Both show the keynote name, local-analysis notice, rule-only label, up
  to six picks, and the `すでに計画済み` list.
- Pick rows show date/time, venue/room, track, level, format, reason,
  quote, and the overlap warning. `計画に追加` moves a row to the local
  plan; plan rows show `追加済み` and `外す`. `スキップ` hides a pick for
  the synthetic user.
- With `?now=2026-12-05T00:00:00Z`, the panel shows
  `これから3日間に、開始前のセッションはありません。`.
- Buttons use the existing 44px theme target, focus is keyboard reachable,
  and Escape closes the sheet/dialog. No request is made while opening,
  adding, removing, or skipping.

## Verification

| Check | Result |
|---|---|
| root `npm run check` | pass — 143 tests (8 new next-session tests) |
| root `npm run typecheck` | pass |
| `apps/web npm run build` | pass — Vite chunk-size warning only |
| `apps/web npx astryx doctor --built dist` | pass — 15 pass / 0 fail / 13 info |
| `apps/web npx playwright test` | pass — 158 tests (14 new next-session tests) |

The Playwright coverage runs at 412x915, 360x780, and 1280x800, including
a dedicated 360px layout check and a desktop keyboard check. It covers the
button and disabled explanation, keynote/data-notice/rule label, six picks
with time/venue/track/level/format/reason/quote, keynote/resident/party/
past/duplicate exclusion, the overlap warning, the already-planned
fixture row, add-to-plan and remove through `localStorage`, the
no-upcoming message, Enter/Escape, no external requests, no horizontal
overflow, and 40px targets.

The unit tests cover keyword extraction and the English-text gate,
candidate filtering, quote validity against the input lines, overlap
marking, track diversity, the no-upcoming state, and plan add/remove/skip
persistence keyed by the synthetic user with fixture immutability.

## What was not verified

- No deployed app, real AWS service, real keynote audio, real captions,
  real session catalog, or real user plan was used.
- Only the pinned Chromium Playwright project was run. Real phones,
  Safari/Firefox, screen readers, offline install, and storage-quota
  behavior were not exercised.
- The fixture clock is deterministic by design; behavior across a real
  multi-day conference, timezone travel, and catalog updates was not
  tested.

## Remaining risks and questions

- The keyword list and scoring weights are intentionally simple and
  English-only. They will miss synonyms, product names absent from the
  caption, and non-English runs. This is a rule-engine limitation, not an
  AI fallback.
- Three days and six picks are fixed product choices for this task. A
  larger catalog may need pagination or a wider window.
- The plan is per browser/profile and keyed only by the synthetic user.
  It is not synced, exported, or merged with the old app's `events` store.
- Adding a session removes it from the scored picks and shows it in
  `すでに計画済み`; this follows the requirement not to score planned
  sessions. If the product later wants planned rows visible in the main
  list, that is a presentation change, not a scoring change.
- Duplicate codes keep one deterministic candidate (highest score, then
  earliest start). If the catalog later treats repeats as separate
  bookable inventory, the dedupe key will need to change.