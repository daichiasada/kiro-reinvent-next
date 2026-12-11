import { expect, type Page, test } from '@playwright/test';
import { checkLayout, shot } from './layout';

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

type LayoutKind = 'phone' | 'desktop';
const VIEWPORTS: readonly { name: string; width: number; height: number; layout: LayoutKind }[] = [
  { name: 'phone-412x915', width: 412, height: 915, layout: 'phone' },
  { name: 'phone-360x780', width: 360, height: 780, layout: 'phone' },
  { name: 'landscape-915x412', width: 915, height: 412, layout: 'phone' },
  { name: 'landscape-740x360', width: 740, height: 360, layout: 'phone' },
  { name: 'desktop-1280x800', width: 1280, height: 800, layout: 'desktop' },
  { name: 'desktop-1920x1080', width: 1920, height: 1080, layout: 'desktop' },
];

function useViewport(vp: (typeof VIEWPORTS)[number]) {
  return {
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.layout === 'phone',
    hasTouch: vp.layout === 'phone',
    deviceScaleFactor: vp.layout === 'phone' ? 2.625 : 1,
    ...(vp.layout === 'desktop' ? { userAgent: DESKTOP_UA } : {}),
  };
}

function externalRequests(page: Page): string[] {
  const external: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (new URL(url).origin !== 'http://127.0.0.1:4173') external.push(url);
  });
  return external;
}

async function openTimeline(page: Page, layout: LayoutKind) {
  await page.goto('/');
  if (layout === 'desktop') {
    await expect(page.getByTestId('desk-shell')).toBeVisible();
    await page.getByTestId('nav-timeline').click();
  } else {
    await expect(page.getByTestId('bottom-nav')).toBeVisible();
    await page.getByTestId('nav-more').click();
    await page.getByTestId('nav-timeline').click();
  }
  await expect(page.getByTestId('screen-title')).toHaveText('タイムライン');
  await expect(page.getByTestId('timeline-list')).toBeVisible();
}

for (const vp of VIEWPORTS) {
  test.describe(`timeline at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('day switch, status badges, hidden/trash exclusion, empty day, and layout', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openTimeline(page, vp.layout);

      await expect(page.getByTestId('timeline-day-2026-12-01')).toBeVisible();
      await expect(page.getByTestId('timeline-day-2026-12-03')).toBeVisible();
      await expect(page.getByTestId('timeline-row-session:keynote')).toBeVisible();
      await expect(page.getByTestId('timeline-row-entry:e-memo-keynote')).toBeVisible();
      await expect(page.getByTestId('timeline-row-op:op-captions-day1')).toBeVisible();
      await expect(page.getByTestId('timeline-status-planned').first()).toBeVisible();
      await expect(page.getByTestId('timeline-photo-count').first()).toHaveText('+6');

      const day1 = await page.locator('body').innerText();
      expect(day1).not.toContain('HIDDEN_TIMELINE_MARKER');
      expect(day1).not.toContain('TRASH_TIMELINE_MARKER');

      await page.getByTestId('timeline-day-2026-12-02').click();
      await expect(page.getByTestId('timeline-row-entry:e-memo-day2')).toBeVisible();
      await expect(page.getByTestId('timeline-status-inferred').first()).toBeVisible();
      await expect(page.getByTestId('timeline-row-manual:stay-expo')).toBeVisible();
      await expect(page.getByTestId('timeline-row-manual:stay-expo')).toContainText(
        'Example Expo Hall',
      );

      await page.getByTestId('timeline-day-2026-12-03').click();
      await expect(page.getByTestId('timeline-row-session:serverless-scale')).toBeVisible();
      await expect(page.getByTestId('timeline-empty')).toHaveCount(0);
      await expect(page.getByTestId('timeline-row-entry:e-memo-keynote')).toHaveCount(0);

      await checkLayout(page, `timeline-${vp.name}`, { tabbar: vp.layout === 'phone' });
      await shot(page, `timeline-${vp.name}`);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });
  });
}

for (const vp of VIEWPORTS.filter((entry) => entry.layout === 'phone' && entry.width <= 412)) {
  test.describe(`photo grid at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('uses five square thumbnails per row and shows the cover +N', async ({ page }) => {
      await openTimeline(page, 'phone');
      const grid = page.getByTestId('timeline-photo-grid').first();
      await expect(grid).toHaveAttribute('data-columns', '5');
      const photos = grid.locator('[data-testid="timeline-photo"]');
      await expect(photos).toHaveCount(7);
      await expect(grid.getByTestId('timeline-photo-count')).toHaveText('+6');

      const boxes = await photos.evaluateAll((elements) =>
        elements.map((element) => {
          const rect = element.getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        }),
      );
      const firstRow = boxes.filter((box) => Math.abs(box.y - boxes[0].y) <= 2);
      expect(firstRow).toHaveLength(5);
      expect(boxes[5].y).toBeGreaterThan(boxes[0].y + 2);
      for (const box of boxes) {
        expect(box.width).toBeGreaterThanOrEqual(40);
        expect(box.height).toBeGreaterThanOrEqual(40);
        expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(2);
      }
    });

    test('lazy-loads only near-viewport photos and revokes object URLs on unmount', async ({
      page,
    }) => {
      await page.addInitScript(() => {
        const stats = { created: 0, revoked: 0, live: new Set<string>() };
        (window as unknown as { __urlStats: typeof stats }).__urlStats = stats;
        const create = URL.createObjectURL.bind(URL);
        const revoke = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = (value: Blob | MediaSource) => {
          const url = create(value);
          stats.created += 1;
          stats.live.add(url);
          return url;
        };
        URL.revokeObjectURL = (url: string) => {
          stats.revoked += 1;
          stats.live.delete(url);
          revoke(url);
        };
      });
      await openTimeline(page, 'phone');
      const target = page.locator('[data-photo-id="e-photo-late14"]');
      await expect(target).toHaveAttribute('data-loaded', 'false');
      const initial = await page.evaluate(
        () => (window as unknown as { __urlStats: { created: number } }).__urlStats.created,
      );
      expect(initial).toBeLessThan(26);

      await target.scrollIntoViewIfNeeded();
      await expect(target).toHaveAttribute('data-loaded', 'true');
      const afterScroll = await page.evaluate(
        () => (window as unknown as { __urlStats: { created: number } }).__urlStats.created,
      );
      expect(afterScroll).toBeGreaterThan(initial);

      // Switching the day unmounts the old grid and must revoke its URLs.
      await page.getByTestId('timeline-day-2026-12-02').click();
      await expect(page.getByTestId('timeline-row-entry:e-memo-day2')).toBeVisible();
      await expect
        .poll(async () =>
          page.evaluate(
            () => (window as unknown as { __urlStats: { revoked: number } }).__urlStats.revoked,
          ),
        )
        .toBeGreaterThan(0);
    });

    test('opens the Astryx Lightbox and navigates with buttons and arrow keys', async ({ page }) => {
      await openTimeline(page, 'phone');
      const first = page.locator('[data-testid="timeline-photo"]').first();
      await first.click();
      const dialog = page.locator('dialog[open]');
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute('aria-label', /写真|キーノート|photo|image/i);

      const buttons = dialog.locator('button');
      const next = dialog.getByRole('button', { name: /next|次/i });
      await expect(next).toBeVisible();
      await next.click();
      await expect(dialog).toContainText('2 / 7');

      await page.keyboard.press('ArrowRight');
      await expect(dialog).toContainText('3 / 7');
      await page.keyboard.press('ArrowLeft');
      await expect(dialog).toContainText('2 / 7');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      // The thumbnail is the trigger itself; no button-inside-button.
      expect(await page.locator('button button').count()).toBe(0);
    });

    test('phone detail opens in a bottom sheet and is keyboard dismissible', async ({ page }) => {
      await openTimeline(page, 'phone');
      await page.getByTestId('timeline-open-entry:e-memo-keynote').click();
      await expect(page.getByTestId('timeline-detail-sheet')).toBeVisible();
      await expect(page.getByTestId('timeline-detail-title')).toHaveText(
        'キーノートの要点: AgentCore と Nova 2 Lite。',
      );
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('timeline-detail-sheet')).toBeHidden();
    });
  });
}

for (const vp of VIEWPORTS.filter((entry) => entry.layout === 'desktop')) {
  test.describe(`timeline two-pane at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('list and detail sit side by side and selection updates the detail', async ({ page }) => {
      await openTimeline(page, 'desktop');
      await expect(page.getByTestId('timeline-photo-grid').first()).toHaveAttribute(
        'data-columns',
        '8',
      );
      const list = await page.getByTestId('timeline-list').boundingBox();
      const detail = await page.getByTestId('timeline-detail').boundingBox();
      expect(list).not.toBeNull();
      expect(detail).not.toBeNull();
      expect(detail!.x).toBeGreaterThan(list!.x + list!.width * 0.5);

      await page.getByTestId('timeline-open-entry:e-memo-keynote').click();
      await expect(page.getByTestId('timeline-detail-title')).toHaveText(
        'キーノートの要点: AgentCore と Nova 2 Lite。',
      );
      await expect(page.getByTestId('timeline-detail')).toContainText(
        '後で共有メモにまとめる。',
      );
      await expect(page.getByTestId('timeline-list')).toBeVisible();
      await expect(page.getByTestId('bottom-nav')).toHaveCount(0);
    });
  });
}