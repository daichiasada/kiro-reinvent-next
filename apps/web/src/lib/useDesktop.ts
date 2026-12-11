import { useSyncExternalStore } from 'react';

/**
 * Desktop UI is a wide viewport driven by a mouse or trackpad. Landscape phones
 * (915x412, 740x360) have coarse pointers and no hover, so they keep the phone
 * UI. A narrow desktop window (< 900px) also keeps the phone UI.
 *
 * Keep this query in sync with .kiro/steering/tech.md and the Playwright
 * breakpoint checks in tests/shell.spec.ts.
 */
export const DESKTOP_QUERY = '(min-width: 900px) and (pointer: fine) and (hover: hover)';

export const subscribe = (cb: () => void) => {
  const mq = matchMedia(DESKTOP_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};

/** Current match state; also exported so the node unit check can exercise it. */
export const isDesktopNow = () => matchMedia(DESKTOP_QUERY).matches;

/** True while the desktop layout applies; follows window resizes and pointer changes. */
export function useDesktop(): boolean {
  return useSyncExternalStore(subscribe, isDesktopNow, () => false);
}
