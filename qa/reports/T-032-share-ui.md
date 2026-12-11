# T-032 — Owner share and AI token UI (local mock)

## What was built and why

T-032 gives the owner a local-only way to review exactly what a read-only share will
contain, publish a synthetic share, revoke/purge it, and issue per-share AI tokens.
It completes the owner UI on top of T-030 (`rtm_` MCP tokens) and T-031
(`SnapshotDoc` / Markdown / llms.txt). It uses a **local mock service only**.

Files added or changed:

- `services/shared/share-token.ts` — `rts_` + 32 random bytes as unpadded
  base64url (43 chars), shape/hash guards, SHA-256 lowercase-hex hashing,
  active/expired/revoked lifecycle, and `isShareTokenUsable`.
- `services/shared/share-token.test.mjs` — 5 tests.
- `services/shared/share-service.ts` — `ShareService` interface and
  `LocalShareService` (in-memory state mirrored to `localStorage`). Publish
  options include `title`, `description`, `categories`, `passcode`,
  `expiresAt`, and `markdown` (with `aiMarkdown` as a compatibility alias).
  Includes `preview`, `publish`, `listShares`, `getShare`, `revoke`, `purge`,
  `delete`, `purgeExpired`, `mintAiToken`, `listTokens`, `revokeToken`, and a
  `verifyAiToken` parity helper. Also provides synthetic seed data and
  PBKDF2-SHA-256 passcode hashing.
- `services/shared/share-service.test.mjs` — 14 tests.
- `apps/web/src/share/share-service.ts` — browser binding to the local mock;
  the UI is typed against `ShareService` so a backend implementation can
  replace it later.
- `apps/web/src/share/share-format.ts`, `CopyButton.tsx` — labels, expiry
  values, date formatting, passcode hint, clipboard affordance.
- `apps/web/src/share/ShareOwnerSheet.tsx` — phone `BottomSheet` / desktop
  `Dialog`; content is mounted only while open.
- `apps/web/src/share/ShareOwnerContent.tsx` — options, category
  confirmation, publish, share list, revoke/purge confirmation, empty states.
- `apps/web/src/share/SharePreview.tsx` — exact item-level preview: full
  memo/summary text, captions, photo thumbnails, places, and explicitly
  confirmed caption/history text, plus the generated AI Markdown.
- `apps/web/src/share/AiAccessSection.tsx` — mint label/expiry, one-time raw
  reveal with copy and Kiro/Claude `mcpServers` JSON, token list, revoke.
- `apps/web/src/components/screens.tsx` — Timeline `共有リンク` action.
- `apps/web/src/theme.ts` — 44px minimum targets for selector, checkbox,
  switch, and textarea.
- `apps/web/tests/share-ui.spec.ts`, `apps/web/tests/layout.ts` — 11 new
  Playwright tests and a switch-target measurement fix.
- `apps/web/tsconfig.json` — `allowImportingTsExtensions` for the shared
  `.ts` imports.
- `package.json` — root `npm run check` includes the two new suites.
- `.kiro/specs/reinvent-next-foundation/tasks.md` — T-032 marked `[x]` with
  backend wiring explicitly deferred.
- `apps/web/README.md`, `qa/reports/T-032-share-ui.md` — this documentation.

Design notes:

- Preview and publish both call the same `buildProjection()` helper, which
  filters owner rows, projects an explicit safe field list, and calls
  `buildSnapshotDoc` / `renderMarkdown` / `renderLlmsIndex`. The UI never
  receives the raw owner source.
- Defaults are sessions/photos/memos/summaries/places on; history and
  caption full text are off and require both a category request and
  `confirmExtra: true` (surfaced as an explicit checkbox and dialog).
- Share states are active / expired / purge-pending / revoked. Expired
  shares become purge-pending after a 7-day grace period. Revoking a share
  blocks its tokens; purging removes the share and its token hashes.
- AI tokens are `rts_` + 32 random bytes; only SHA-256 is stored. The raw
  token is returned once and held only in component state while the sheet
  is open. `localStorage` contains only the hash.
- Optional passcodes are stored only as PBKDF2-SHA-256 (120,000 iterations),
  never as plaintext.
- The share URL, llms.txt URL, and MCP config use the reserved
  `https://share.example.invalid` host. They are examples, not live routes.

## Verification

Target: **local only**. No AWS endpoint, deployed URL, real share, real
account/user/token/passcode, live AI client, or network call was used.

- Root `npm run check`: **98 tests pass** (79 existing + 19 new).
- Root `npm run typecheck`: `tsc --noEmit` passes.
- `apps/web npm run build`: `tsc -p . && vite build` passes.
- `npx astryx doctor --built dist`: **15 pass / 0 fail** (info only).
- Playwright `npx playwright test`: **26 tests pass** (15 existing + 11
  `share-ui.spec.ts`).

New `share-token.test.mjs` (5):

1. `share token shape is rts_ plus 32 random bytes as unpadded base64url`
2. `base64url encoding is unpadded and URL-safe`
3. `token generation rejects an injected wrong-sized secret`
4. `hashing is deterministic SHA-256 hex and never returns the raw token`
5. `expiry and revocation state fail closed`

New `share-service.test.mjs` (14):

1. `status reports the local mock and injected storage`
2. `preview defaults to sessions/photos/memos/summaries/places and uses the shared builder`
3. `hidden, shareHidden, trash, coordinates, photoOriginal, and secrets never enter the projection`
4. `category filtering applies to both preview and published Markdown`
5. `credential-like text is redacted from preview and published Markdown`
6. `history and captionText require explicit confirmation`
7. `publish stores a share, optional index URLs, and only a passcode hash`
8. `passcode hashes verify without keeping the original value`
9. `mint returns the raw token once, stores only its hash, and revoke blocks it`
10. `token expiry is enforced by both listing and verification`
11. `purge and delete remove the share and its token hashes`
12. `expired shares become purge-pending and purgeExpired removes them`
13. `reloading the service keeps shares and hashes but never a raw token`
14. `service errors are explicit for unknown shares and invalid tokens`

`share-ui.spec.ts` (11):

- phone 412x915 and desktop 1280x800:
  - `opens from the timeline, shows category defaults, confirms extras, and previews exact safe content`
    — defaults, history confirmation, full memo/history text, loaded photo
    thumbnail, private markers absent from the DOM, account id redacted in
    Markdown, Escape closes, no external requests.
  - `publishes URLs, mints a one-time token, copies config, and revoking the share blocks the token`
    — publish URL/llms URL, token shape, config copy, clipboard copy, raw
    token absent from `localStorage`, token record survives reopening while
    the raw value does not, share revoke blocks token, token revoke dialog
    Escape and confirm.
- phone empty states: shares and AI access empty, purge-expired disabled.
- responsive phone 360x780 / 412x915 / 915x412 / 740x360 and desktop
  1280x800 / 1920x1080: phone/desktop shells, focus containment, Escape,
  zero horizontal overflow, no visible target under 40px.

The private marker list covers hidden/share-hidden/trash records,
`photoOriginal`, `takenPos`, coordinates, and a 12-digit account id. The
service credential test builds a fake access-key-like value and secret at
runtime and proves redaction. No literal real account id or credential is
committed.

## What was not verified

- **Backend wiring is deferred.** No deployed share/Markdown/llms route,
  token verification endpoint, rate limit, audit log, backup/S3 read,
  Cognito owner mapping, IAM condition, CloudFront behavior, or `cdk diff`
  exists or was exercised.
- No live Kiro/Claude/MCP client fetched a config, URL, or token. The
  `.invalid` URL and `mcpServers` JSON are non-functional examples.
- No real device, Safari/Firefox, screen reader, network throttling, or
  large real-world share was tested. Browser coverage is Chromium via
  Playwright at the listed viewport sizes.
- No production persistence, multi-device sync, quota, eviction, or
  localStorage migration was tested. The mock is per-browser-profile.
- No actual passcode-protected public read path exists; only the local
  PBKDF2 hash/verify helpers are unit-tested.

## Data safety / cost / remaining risks

- Data safety: synthetic records only. Private owner fields are excluded by
  construction before the preview/publish builder runs. No user records are
  read, written, deleted, or restored. No AWS resource or paid call exists,
  so observed worst-case daily cost for this task is **¥0**. Production
  backend pricing and limits remain **未確認**.
- The mock stores sanitized share docs, Markdown, llms.txt, PBKDF2 passcode
  hashes, and AI token hashes in `localStorage`. It deliberately does not
  store raw tokens, passcodes, `photoOriginal`, coordinates, or hidden/trash
  rows. Browser storage is not a production security boundary.
- The one-time raw token can be copied by any script running in the page
  while the sheet is open. Production must keep the same short reveal
  lifetime and avoid analytics/logging of the value.
- Redaction is pattern-based for free-form prose; structured private fields
  are excluded by construction. Backend projections must preserve this
  boundary and re-check it rather than trusting the UI.
- Production token verification must use a server-side hash lookup,
  constant-time comparison where appropriate, global rate limits, expiry /
  revocation checks, and share ownership derived from the verified identity.
