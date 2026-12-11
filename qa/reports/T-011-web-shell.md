# T-011 web app shell — QA report

## What was built and why

`apps/web` is a Vite + React + TypeScript placeholder shell for re:Invent Companion Next.
It proves the responsive shell before any data, backend, or AWS work: a desktop sidebar
with every destination, a phone bottom tab bar with a その他 sheet, and a two-pane
master/detail for Timeline and Memos. Astryx 0.7.22 supplies components, tokens, the
skip link, and the app theme. No network, IndexedDB, media device, auth, or AWS API is
used, so this change cannot affect user records.

## Verified

- `npm run build` (`tsc -p . && vite build`) — pass.
- `npm run check` (`scripts/use-desktop-check.mjs`) — exact media query, snapshot,
  subscribe/unsubscribe, and server fallback pass.
- `npx astryx doctor --built dist` — 16 pass, 0 warn, 0 fail.
- `npx playwright test` (local `vite preview`, Chromium, Playwright 1.65.1) — 7 pass:
  - phone 412x915 and 360x780: bottom bar, no desktop shell, every nav id opens with a
    heading, その他 sheet entries, no horizontal overflow, tap targets >= 40px.
  - landscape phone 915x412 and 740x360: mobile UI stays, desktop media query false,
    no overflow, tap targets pass.
  - desktop 1280x800 with a fine/hover pointer: sidebar visible, bottom bar absent,
    all nav ids open; Timeline/Memos list + detail and selection work; skip link is
    visible on focus and the sidebar timeline item is keyboard reachable/activates.
- Screenshots: `apps/web/tests/artifacts/` (gitignored, not committed).

## Not verified

Real phones/PCs, Safari/Firefox, screen readers, production hosting, network behavior,
AWS, auth, and any user data. Only Chromium emulation was used. The desktop pointer
query is emulated with Playwright's `isMobile/hasTouch/userAgent` settings.

## Remaining risks and questions

- The two-pane layout is intentionally limited to Timeline and Memos; other screens
  remain simple framed panels.
- Tap-target enforcement uses the local `checkLayout` helper (40px minimum), matching
  the existing app; this is not a full WCAG audit.
- No deployment or backend work is part of T-011. Later tasks must add phone and PC
  tests against the real data flows.
