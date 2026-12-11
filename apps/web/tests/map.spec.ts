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

async function gotoMap(page: Page, layout: LayoutKind) {
  if (layout === 'desktop') {
    await expect(page.getByTestId('desk-shell')).toBeVisible();
    await page.getByTestId('nav-map').click();
  } else {
    await expect(page.getByTestId('bottom-nav')).toBeVisible();
    await page.getByTestId('nav-more').click();
    await page.getByTestId('nav-map').click();
  }
  await expect(page.getByTestId('screen-title')).toHaveText('マップ');
  await expect(page.getByTestId('map-screen')).toBeVisible();
}

async function openMap(page: Page, layout: LayoutKind) {
  await page.goto('/');
  await gotoMap(page, layout);
}

async function enablePhotos(page: Page) {
  const toggle = page.getByTestId('map-photo-toggle').locator('input[role="switch"]');
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-mode', 'photos');
}

async function openLargestClusterSheet(page: Page) {
  // A cluster tap zooms; at the maximum zoom the same cluster opens its sheet.
  const first = page.locator('[data-testid="map-cluster"][data-count="17"]');
  await expect(first).toBeVisible();
  await first.click();
  await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-zoom', '2');
  await page.getByTestId('map-zoom-in').click();
  await page.getByTestId('map-zoom-in').click();
  await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-zoom', '8');
  const maxZoomCluster = page.locator('[data-testid="map-cluster"][data-count="16"]');
  await expect(maxZoomCluster).toBeVisible();
  await maxZoomCluster.click();
  await expect(page.getByTestId('map-photo-sheet')).toBeVisible();
}

for (const vp of VIEWPORTS) {
  test.describe(`map at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('own track works for a past day, slider keys select points, and empty days explain themselves', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openMap(page, vp.layout);

      await expect(page.getByTestId('map-mode-label')).toHaveText('自分の記録');
      await expect(page.getByTestId('map-photo-toggle').locator('input[role="switch"]')).not.toBeChecked();
      await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-mode', 'own');
      await expect(page.getByTestId('map-track')).toHaveCount(1);
      await expect(page.getByTestId('map-fix-point')).toHaveCount(2);
      await expect(page.getByTestId('map-selected-fix')).toHaveAttribute('data-fix-index', '0');
      await expect(page.getByTestId('map-selected-time')).toHaveText('09:10');
      await expect(page.getByTestId('map-selected-place')).toHaveText('The Venetian');

      // An old day (more than seven days earlier) is local owner data, not the
      // 24-hour team-sharing view.
      await page.getByTestId('map-day-2026-11-20').click();
      await expect(page.getByTestId('map-canvas')).toHaveAttribute('data-day', '2026-11-20');
      await expect(page.getByTestId('map-fix-point')).toHaveCount(2);
      await expect(page.getByTestId('map-track')).toHaveCount(1);
      await expect(page.getByTestId('map-selected-time')).toHaveText('08:00');
      await expect(page.getByTestId('map-selected-place')).toHaveText('Example Hotel');

      // Day 1 has ten fixes. Home/End/arrow keys drive the time slider.
      await page.getByTestId('map-day-2026-12-01').click();
      await expect(page.getByTestId('map-fix-point')).toHaveCount(3);
      const thumb = page.getByTestId('map-time-slider').locator('[role="slider"]');
      await thumb.focus();
      await page.keyboard.press('End');
      await expect(page.getByTestId('map-selected-fix')).toHaveAttribute('data-fix-index', '9');
      await expect(page.getByTestId('map-selected-time')).toHaveText('13:50');
      await expect(page.getByTestId('map-selected-place')).toHaveText('The Venetian');
      await page.keyboard.press('Home');
      await expect(page.getByTestId('map-selected-fix')).toHaveAttribute('data-fix-index', '0');
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('map-selected-fix')).toHaveAttribute('data-fix-index', '1');
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByTestId('map-selected-fix')).toHaveAttribute('data-fix-index', '0');

      // Clicking a point selects the same index without a pointer-only path.
      await page.locator('[data-testid="map-fix-point"][data-fix-index="3"]').click();
      await expect(page.getByTestId('map-selected-fix')).toHaveAttribute('data-fix-index', '3');
      await expect(page.getByTestId('map-selected-time')).toHaveText('11:35');
      await expect(page.getByTestId('map-selected-place')).toHaveText('Example Expo Hall');

      // The explicit extra day has no fixes.
      await page.getByTestId('map-day-2026-12-03').click();
      await expect(page.getByTestId('map-empty')).toBeVisible();
      await expect(page.getByTestId('map-fix-point')).toHaveCount(0);
      await expect(page.getByTestId('map-track')).toHaveCount(0);

      await checkLayout(page, `map-own-${vp.name}`, { tabbar: vp.layout === 'phone' });
      await shot(page, `map-own-${vp.name}`);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('photo toggle is opt-in, clusters cap at 500, and the sheet pages 12 at a time', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await page.addInitScript(() => {
        const stats = { created: 0 };
        (window as unknown as { __mapUrlStats: typeof stats }).__mapUrlStats = stats;
        const create = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (value: Blob | MediaSource) => {
          stats.created += 1;
          return create(value);
        };
      });
      await openMap(page, vp.layout);
      await page.evaluate(() => {
        (window as unknown as { __mapUrlStats: { created: number } }).__mapUrlStats.created = 0;
      });
      await enablePhotos(page);

      const canvas = page.getByTestId('map-canvas');
      const photoCount = Number(await canvas.getAttribute('data-photo-count'));
      expect(photoCount).toBeGreaterThan(0);
      expect(photoCount).toBeLessThanOrEqual(500);
      expect(Number(await canvas.getAttribute('data-cluster-count'))).toBeGreaterThan(0);
      const ids = (await canvas.getAttribute('data-photo-ids'))?.split(',') ?? [];
      expect(ids).toContain('e-photo-takenpos');
      expect(ids).not.toContain('e-photo-nofix');
      expect(ids).not.toContain('e-hidden-photo');
      expect(ids).not.toContain('e-trash-photo');
      // Pins and clusters are SVG shapes: no image/object URL is created for
      // the map layer itself.
      expect(
        await page.evaluate(
          () => (window as unknown as { __mapUrlStats: { created: number } }).__mapUrlStats.created,
        ),
      ).toBe(0);

      await openLargestClusterSheet(page);
      await expect(page.getByTestId('map-sheet-photo')).toHaveCount(12);
      await expect(page.getByTestId('map-photo-more')).toBeVisible();
      await expect
        .poll(async () =>
          page.evaluate(
            () => (window as unknown as { __mapUrlStats: { created: number } }).__mapUrlStats.created,
          ),
        )
        .toBeGreaterThan(0);

      await page.getByTestId('map-photo-more').click();
      await expect(page.getByTestId('map-sheet-photo')).toHaveCount(16);
      await expect(page.getByTestId('map-photo-more')).toHaveCount(0);

      // The first sheet item opens the Astryx Lightbox, not a full-size pin.
      const firstId = await page.getByTestId('map-sheet-photo').first().getAttribute('data-photo-id');
      expect(firstId).toBe('e-photo-day2-single');
      await page.getByTestId('map-sheet-photo').first().click();
      const lightbox = page.locator('dialog.astryx-lightbox');
      await expect(lightbox).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(lightbox).toHaveCount(0);
      await expect(page.getByTestId('map-photo-sheet')).toBeVisible();

      // Photo -> timeline deep link selects the row on the right day.
      await page.getByTestId(`map-photo-timeline-${firstId}`).click();
      await expect(page.getByTestId('screen-title')).toHaveText('タイムライン');
      await expect(page.getByTestId('timeline-day-2026-12-02')).toBeVisible();
      await expect(page.locator('[data-selected="true"]').first()).toBeVisible();
      if (vp.layout === 'desktop') {
        await expect(page.getByTestId('timeline-detail')).toContainText('会場の外');
        await expect(page.getByTestId('timeline-detail')).toContainText('The Venetian');
      } else {
        await expect(page.getByTestId('timeline-detail-sheet')).toBeVisible();
        await expect(page.getByTestId('timeline-detail-sheet')).toContainText('会場の外');
      }

      await checkLayout(page, `map-photo-${vp.name}`, { tabbar: vp.layout === 'phone' });
      await shot(page, `map-photo-${vp.name}`);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('photo mode can filter to a day and shows an empty-day message', async ({ page }) => {
      const external = externalRequests(page);
      await openMap(page, vp.layout);
      await enablePhotos(page);
      const canvas = page.getByTestId('map-canvas');
      const allCount = Number(await canvas.getAttribute('data-photo-count'));

      await page.getByTestId('map-day-2026-12-01').click();
      await expect(canvas).toHaveAttribute('data-day', '2026-12-01');
      const day1Count = Number(await canvas.getAttribute('data-photo-count'));
      expect(day1Count).toBeGreaterThan(0);
      expect(day1Count).toBeLessThan(allCount);
      expect(day1Count).toBeLessThanOrEqual(500);

      await page.getByTestId('map-day-2026-11-20').click();
      await expect(canvas).toHaveAttribute('data-photo-count', '0');
      await expect(page.getByTestId('map-photo-empty')).toBeVisible();

      await page.getByTestId('map-day-all').click();
      await expect(canvas).toHaveAttribute('data-day', 'all');
      await expect(canvas).toHaveAttribute('data-photo-count', String(allCount));
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('the synthetic 520-photo fixture is capped at 500 newest first with a note', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await page.goto('/?fixture=photo-cap');
      await gotoMap(page, vp.layout);
      await enablePhotos(page);

      const canvas = page.getByTestId('map-canvas');
      await expect(canvas).toHaveAttribute('data-photo-count', '500');
      const ids = (await canvas.getAttribute('data-photo-ids'))?.split(',') ?? [];
      expect(ids).toHaveLength(500);
      expect(ids[0]).toBe('cap-519');
      expect(ids[499]).toBe('cap-20');
      await expect(page.getByTestId('map-photo-cap-note')).toBeVisible();
      await expect(page.getByTestId('map-photo-cap-note')).toContainText('500');
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });
  });
}