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

All screen content is static sample data. Timeline/Memos list-detail selection is local
state only. Real data, recording, captions, maps, events, hands-on captures, backup,
settings, auth, sharing, and AWS integration are left to their own tasks.
