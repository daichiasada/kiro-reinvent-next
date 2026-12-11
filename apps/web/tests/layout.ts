import { expect, type Page, test } from '@playwright/test';

export const ARTIFACTS = 'tests/artifacts';

/**
 * Local recreation of the existing project's checkLayout helper.
 *
 * Checks the things a shell must never regress:
 * - no horizontal scroll,
 * - the bottom tab bar is on screen (unless opts.tabbar is false),
 * - every visible button/input/nav link has an effective target of at least
 *   40x40 CSS pixels (measured by hit-testing, not just the painted box).
 */
export async function checkLayout(page: Page, label: string, opts: { tabbar?: boolean } = {}) {
  const r = await page.evaluate(() => {
    // Measuring scrolls elements into view; remember every scroll position and put it back afterwards.
    const saved = [...document.querySelectorAll<HTMLElement>('*')]
      .map((e) => [e, e.scrollTop, e.scrollLeft] as const)
      .filter(([, t, l]) => t || l);

    const hitSize = (el: HTMLElement) => {
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const b = el.getBoundingClientRect();
      const cx = b.left + b.width / 2;
      const cy = b.top + b.height / 2;
      const hits = (x: number, y: number) => {
        const t = document.elementFromPoint(x, y);
        return !!t && (t === el || el.contains(t));
      };
      const extent = (dx: number, dy: number, limit: number) => {
        let n = 0;
        while (n < limit && hits(cx + dx * (n + 1), cy + dy * (n + 1))) n++;
        return n;
      };
      const h = 1 + extent(0, -1, 30) + extent(0, 1, 30);
      const w = 1 + extent(-1, 0, 30) + extent(1, 0, 30);
      return { w: Math.max(w, b.width), h: Math.max(h, b.height) };
    };

    const textLike = (el: Element) =>
      el.getAttribute('role') === 'combobox' ||
      (el instanceof HTMLInputElement &&
        !['checkbox', 'radio', 'range', 'file'].includes(el.type) &&
        el.getAttribute('role') !== 'switch');

    const small = [
      ...document.querySelectorAll<HTMLElement>(
        'button:not(.ar-label), input, a[data-testid^="nav-"]',
      ),
    ]
      .filter((el) => el.offsetParent !== null || getComputedStyle(el).position === 'fixed')
      .map((el) => {
        const own = el.getBoundingClientRect();
        if (own.width === 0 && own.height === 0) return { el, w: 0, h: 0 };
        if (el.getAttribute('role') === 'switch') {
          const f = (el.closest('.switch-row') ?? el.closest('.astryx-switch-field') ?? el).getBoundingClientRect();
          return { el, w: f.width, h: f.height };
        }
        if (textLike(el) && el.parentElement) {
          const f = el.parentElement.getBoundingClientRect();
          return { el, w: f.width, h: f.height };
        }
        const { w, h } = hitSize(el);
        return { el, w, h };
      })
      .filter(({ w, h }) => w > 0 && (h < 40 || w < 40))
      .map(
        ({ el, w, h }) =>
          `${el.tagName.toLowerCase()}「${(
            el.textContent ||
            el.getAttribute('aria-label') ||
            el.getAttribute('placeholder') ||
            ''
          )
            .trim()
            .slice(0, 18)}」${Math.round(w)}x${Math.round(h)}`,
      );

    const bar = document.querySelector<HTMLElement>('[data-testid="bottom-nav"]')?.getBoundingClientRect();
    for (const [e, t, l] of saved) {
      e.scrollTop = t;
      e.scrollLeft = l;
    }
    window.scrollTo(0, 0);
    return {
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      small,
      tabsVisible: !!bar && bar.bottom <= window.innerHeight + 1 && bar.height > 0,
    };
  });

  test.info().annotations.push({ type: `layout:${label}`, description: JSON.stringify(r) });
  console.log(`[layout:${label}]`, JSON.stringify(r));
  expect.soft(r.overflowX, `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
  if (opts.tabbar !== false) expect.soft(r.tabsVisible, `${label}: bottom tab bar visible`).toBe(true);
  expect.soft(r.small, `${label}: tap targets under 40px`).toEqual([]);
}

export async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${ARTIFACTS}/${name}.png` });
}
