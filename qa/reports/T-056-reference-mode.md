# T-056 — Reference mode for colleagues

## What was built and why

T-032's owner UI could preview and publish a synthetic share, but the URL was
`https://share.example.invalid/share/<uuid>` and the only persisted state was
the owner mock. T-021's `/share/` viewer could read old `/share-api/<uuid>`
envelopes or fixtures. The pieces were therefore not connected: a published
link could not be opened, Markdown/llms.txt were not served, revoke did not
affect a viewer, and passcode shares were still offered AI documents.

T-056 connects them locally. The owner still uses synthetic data and the
local `LocalShareService`; no AWS, real user data, deployment, or live AI
client is involved.

Files added or changed:

- `apps/web/src/share/local-share-contract.ts` — read-only types/constants
  shared by owner and viewer (`LOCAL_SHARE_STORE_KEY`,
  `LOCAL_SHARE_API_PATH`, `PublishedShare`, not-available text).
- `apps/web/src/share/local-share-store.ts` — owner-only writer: converts a
  `ShareRecord` to the published shape, stores it in localStorage, generates
  `index.md` and per-day Markdown, and mirrors records to the local relay.
- `apps/web/src/share/local-share-reader.ts` — read-only validation/read
  path plus revocation/expiry/passcode availability checks. No writes.
- `apps/web/src/share/local-share-view.ts` — pure SnapshotDoc-to-viewer
  adapter (sessions/memos/photos/places/summaries) used by the existing
  read-only renderer.
- `apps/web/src/share/share-loader.ts` — `/share/<uuid>` path parsing and
  local-store → relay → legacy `/share-api` loading.
- `apps/web/src/share/ShareApp.tsx` — local published-share state, day
  `data-day`, caption/conversation extras, not-available and passcode states.
- `apps/web/src/share/share-service.ts` — browser binding uses relative
  same-origin URLs and mirrors changes through the owner store/relay.
- `apps/web/src/share/ShareOwnerContent.tsx`, `SharePreview.tsx`,
  `share-format.ts` — absolute copyable URLs, passcode passed to the
  service, AI Markdown disabled/hidden for passcode shares.
- `services/shared/share-service.ts` — `photos` on `ShareRecord`, optional
  `onChange` observer (awaited after publish/revoke/purge), passcode shares
  forced to `aiMarkdown: false`.
- `services/shared/share-service.test.mjs` — passcode/Markdown expectation
  updated to the new security rule.
- `apps/web/scripts/local-share-relay.ts` — dev/preview-only relay.
- `apps/web/scripts/share-bundle-check.mjs`, `apps/web/package.json` — build
  check wired into `npm run build`.
- `apps/web/vite.config.ts` — installs the local relay for dev and preview.
- `apps/web/tests/share-ui.spec.ts` — local absolute URL expectations.
- `apps/web/tests/reference-mode.spec.ts` — end-to-end integration spec.
- `apps/web/README.md`, `.kiro/specs/reinvent-next-foundation/tasks.md`, and
  this report.

Design notes:

- The local store key is `reinvent-next.share.published.v1`. It contains the
  exact sanitized `SnapshotDoc`, safe thumbnail data URLs, full and per-day
  Markdown, and llms.txt. It contains no raw passcode/token, owner source,
  `photoOriginal`, coordinates, hidden/share-hidden/trash rows, or AWS data.
- The viewer reads the local store first. A genuinely isolated browser
  context has no owner localStorage, so it uses the same-origin relay. The
  relay is process memory in the Vite dev/preview server and is deliberately
  absent from the production bundle; a static host cannot use it.
- Revocation/expiry are checked at read time. The relay returns HTTP 410 with
  a Japanese/English not-available body for viewer document routes, and the
  SPA viewer shows the same message. Passcode-protected records are not
  exposed through the relay.
- `LocalShareService` now passes `passcode` through the owner UI (it was
  previously collected but unused). Because a public Markdown URL would
  bypass a passcode-protected viewer, passcode shares are forced to
  `aiMarkdown: false`; the UI disables the switch and hides the Markdown
  preview/links.
- The `/share/` bundle imports only read-only modules. The build check walks
  the source import graph from `src/share/main.tsx` and the built module
  graph and rejects owner modules, AWS markers, storage writes, write HTTP
  methods, IndexedDB, service workers, cookies, and XHR.

## Verification

Target: **local only** (Vite `vite preview` on `http://127.0.0.1:4173`). No
AWS, deployed URL, real account/user/token/passcode, real share, or live AI
client was used. All data is the existing synthetic seed/fixtures.

- Root `npm run check`: **159 tests pass**.
- Root `npm run typecheck`: `tsc --noEmit` passes.
- `apps/web npm run build`: `tsc -p .`, Vite build, and
  `share-bundle-check` pass (19 source modules; built share graph clean).
- `npx astryx doctor --built dist`: **15 pass / 0 fail** (info only).
- Full Playwright suite: **169 tests pass** (167 existing + 2 new T-056
  viewport tests). The new spec is `tests/reference-mode.spec.ts` at
  412x915 and 1280x800.

`reference-mode.spec.ts` covers, for each viewport:

1. default categories on; preview shows the seeded memo/day/photo;
2. publish returns an absolute local `/share/<uuid>` URL;
3. a same-context page reads localStorage and renders title/memo/photo;
4. an isolated browser context reads the relay and matches the preview
   title, day, session, memo, and photo count; private markers are absent;
5. `index.md` contains the selected title/memo and excludes unselected
   history/caption text;
6. `llms.txt` links (`index.md` and `2026-12-01.md`) return Markdown, and
   `index.json` resolves;
7. revoke is keyboard-cancellable, then viewer, Markdown, and llms.txt all
   show the not-available message;
8. re-publishing with history + captionText requires the confirmation
   dialog, and the new Markdown contains both synthetic texts;
9. passcode share has no Markdown preview/link, and its viewer shows the
   passcode-protected state;
10. old T-021 `?fixture=v1#<uuid>` links still open;
11. owner and viewer make no external requests; no horizontal overflow or
    sub-40px targets; dialog/sheet closes with Escape.

## What was not verified

- No production backend, cross-device/cross-browser-profile link, deployed
  CloudFront/S3 route, HTTP header, cache behavior, rate limit, or live AI
  client. The relay is process-local and the local store is per profile.
- No real owner timeline/IndexedDB rows were published; the owner service
  still uses its synthetic seed. The adapter/build check prove the viewer
  boundary, not a production data migration.
- The passcode UI is not a real unlock flow: local reference mode shows a
  protected state, and production server-side verification/rate limiting
  remains backend work.
- No real device, Safari/Firefox, screen reader, network throttling, large
  share, or localStorage eviction/quota behavior.

## Remaining backend work for T-060

- Replace `LocalShareService` with the owner-scoped backend implementation:
  Cognito identity-derived ownership, DDB share rows, S3 snapshot/thumbnail
  storage, publish/revoke/purge APIs, server-side passcode verification and
  rate limits, and AI token verification.
- Add CloudFront/S3 routing for `/share/<uuid>` to the separate share bundle
  and for `llms.txt`, `index.md`, `<day>.md`, `index.json` (including
  `noindex`, `no-store`, `no-referrer` headers). The Vite relay is local only.
- Build the published SnapshotDoc from real owner records with the same
  field exclusions and safe thumbnail pipeline, then run the integration
  spec against a deployed disposable stack with cleanup and cost/limit
  checks. Confirm a live AI client can follow the llms.txt links.
- Decide whether passcode shares need a production unlock UI; until then
  they intentionally have no Markdown/llms.txt.

## Data safety / cost / remaining risks

- Data safety: synthetic records only. The published record is the same
  sanitized projection used by preview; private markers, raw passcodes, raw
  AI tokens, coordinates, `photoOriginal`, and hidden/trash rows are absent
  from the store, relay, DOM, and Markdown. Old fixtures are unchanged.
- Cost: no AWS resource or paid call exists, so observed worst-case daily
  cost is **¥0**. The relay is local Node/Vite. Production pricing/limits
  remain **未確認** until T-060.
- Local storage is not a production security boundary. The relay is
  unauthenticated and must never be enabled on a public deployment.
- The local store is per browser profile; the relay is per server process.
  Restarting the dev/preview server forgets relayed shares, although the
  owner's localStorage copy remains and is re-mirrored on the next change.
- Markdown is rendered from the same SnapshotDoc, but the production
  backend must re-check the projection rather than trust the client.