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

async function openCaptions(page: Page, layout: LayoutKind) {
  await page.goto('/');
  await page.getByTestId('nav-captions').click();
  await expect(page.getByTestId('screen-title')).toHaveText('字幕');
  await expect(page.getByTestId('captions-list')).toBeVisible();
  if (layout === 'desktop') {
    await expect(page.getByTestId('desk-shell')).toBeVisible();
  } else {
    await expect(page.getByTestId('bottom-nav')).toBeVisible();
  }
}

async function openRun(page: Page, id: string) {
  await page.getByTestId(`captions-run-${id}`).click();
  await expect(page.getByTestId('captions-detail')).toHaveAttribute('data-run-id', id);
}

async function openTimeline(page: Page, layout: LayoutKind) {
  await page.goto('/');
  if (layout === 'desktop') {
    await page.getByTestId('nav-timeline').click();
  } else {
    await page.getByTestId('nav-more').click();
    await page.getByTestId('nav-timeline').click();
  }
  await expect(page.getByTestId('timeline-list')).toBeVisible();
}

for (const vp of VIEWPORTS) {
  test.describe(`saved captions at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('lists runs newest first with date, duration, counts, summary and first line', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openCaptions(page, vp.layout);

      const runs = page
        .getByTestId('captions-list')
        .locator('[data-testid^="captions-run-"]');
      await expect(runs).toHaveCount(3);
      await expect(runs.nth(0)).toHaveAttribute(
        'data-testid',
        'captions-run-op:op-captions-day2-nosummary',
      );
      await expect(runs.nth(1)).toHaveAttribute(
        'data-testid',
        'captions-run-op:op-captions-day2',
      );
      await expect(runs.nth(2)).toHaveAttribute(
        'data-testid',
        'captions-run-op:op-captions-day1',
      );

      const newest = page.getByTestId('captions-run-op:op-captions-day2-nosummary');
      await expect(newest).toContainText('12月2日');
      await expect(newest).toContainText('10:20');
      await expect(newest).toContainText('15分');
      await expect(newest).toContainText('2行');
      await expect(newest).toContainText('写真0枚');
      await expect(newest).toContainText('要約なし');
      await expect(newest).toContainText('これは短い保存字幕です。');

      const day1 = page.getByTestId('captions-run-op:op-captions-day1');
      await expect(day1).toContainText('20分');
      await expect(day1).toContainText('8行');
      await expect(day1).toContainText('写真2枚');
      await expect(day1).toContainText('要約あり');
      await expect(day1).toContainText('セッションへようこそ。');

      await checkLayout(page, `captions-list-${vp.name}`, { tabbar: vp.layout === 'phone' });
      await shot(page, `captions-list-${vp.name}`);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('opens a run, shows transcript/photo/summary, and returns to the list on phone', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openCaptions(page, vp.layout);
      await openRun(page, 'op:op-captions-day2-nosummary');

      await expect(page.getByTestId('captions-line-0')).toContainText('これは短い保存字幕です。');
      await expect(page.getByTestId('captions-line-0')).toContainText(
        'This is a short saved caption.',
      );
      await expect(page.getByTestId('captions-photo-empty')).toBeVisible();
      await expect(page.getByTestId('captions-photo-stage')).toHaveCount(0);
      await expect(page.getByTestId('captions-summary-empty')).toBeVisible();
      await expect(page.getByTestId('captions-summary-make')).toBeDisabled();
      await expect(page.getByTestId('captions-summary')).toHaveCount(0);
      await expect(page.getByTestId('captions-session-title')).toHaveCount(0);

      if (vp.layout === 'phone') {
        await expect(page.getByTestId('captions-back')).toBeVisible();
        await page.getByTestId('captions-back').click();
        await expect(page.getByTestId('captions-list')).toBeVisible();
        await expect(page.getByTestId('captions-detail')).toHaveCount(0);
        await expect(page.getByTestId('bottom-nav')).toBeVisible();
      } else {
        await expect(page.getByTestId('captions-back')).toHaveCount(0);
      }

      await checkLayout(page, `captions-nosummary-${vp.name}`, {
        tabbar: vp.layout === 'phone',
      });
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('photo selection highlights nearby lines and transcript scrolling switches photo', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openCaptions(page, vp.layout);
      await openRun(page, 'op:op-captions-day2');

      await expect(page.getByTestId('captions-summary')).toContainText('AgentCore の深掘り');
      await expect(page.getByTestId('captions-summary-points')).toContainText('Gateway');
      await expect(page.getByTestId('captions-session-title')).toContainText(
        'AgentCore 深掘り',
      );
      await expect(page.getByTestId('captions-photo-stage')).toHaveAttribute(
        'data-photo-id',
        'e-photo-day2-1',
      );

      // Photo 2 is at 17:15; the nearest line is 17:14 (index 3), so the
      // window is indices 2..4 and the transcript scrolls to that window.
      await page.getByTestId('captions-photo-next').click();
      await expect(page.getByTestId('captions-photo-stage')).toHaveAttribute(
        'data-photo-id',
        'e-photo-day2-2',
      );
      await expect(page.getByTestId('captions-photo-counter')).toHaveText('2 / 2');
      for (const index of [2, 3, 4]) {
        await expect(page.getByTestId(`captions-line-${index}`)).toHaveAttribute(
          'data-active',
          'true',
        );
      }
      await expect(page.getByTestId('captions-line-0')).toHaveAttribute('data-active', 'false');
      await expect
        .poll(async () =>
          page.getByTestId('captions-line-3').evaluate((line) => {
            const container = line.closest('[data-testid="captions-transcript-scroll"]');
            if (!container) return false;
            const l = line.getBoundingClientRect();
            const c = container.getBoundingClientRect();
            return l.top >= c.top - 1 && l.bottom <= c.bottom + 1;
          }),
        )
        .toBe(true);

      // Scrolling the transcript to the top (17:11 is near the centre of the
      // first viewport) selects the 17:12 photo; scrolling to the bottom
      // selects the 17:15 photo.
      await page
        .getByTestId('captions-transcript-scroll')
        .evaluate((element) => {
          element.scrollTop = 0;
        });
      await expect(page.getByTestId('captions-photo-stage')).toHaveAttribute(
        'data-photo-id',
        'e-photo-day2-1',
      );
      await page
        .getByTestId('captions-transcript-scroll')
        .evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
      await expect(page.getByTestId('captions-photo-stage')).toHaveAttribute(
        'data-photo-id',
        'e-photo-day2-2',
      );

      await checkLayout(page, `captions-detail-${vp.name}`, {
        tabbar: vp.layout === 'phone',
      });
      await shot(page, `captions-detail-${vp.name}`);
      expect(await page.locator('button button').count()).toBe(0);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('opens the Astryx Lightbox from the large photo and supports arrow keys', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openCaptions(page, vp.layout);
      await openRun(page, 'op:op-captions-day2');
      await page.getByTestId('captions-photo').click();

      const dialog = page.locator('dialog[open]');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('1 / 2');
      await page.keyboard.press('ArrowRight');
      await expect(dialog).toContainText('2 / 2');
      await page.keyboard.press('ArrowLeft');
      await expect(dialog).toContainText('1 / 2');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });
  });
}

for (const vp of VIEWPORTS.filter((entry) => entry.layout === 'desktop')) {
  test.describe(`saved captions two-pane at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('keeps the run list beside the detail inside the desktop shell', async ({ page }) => {
      await openCaptions(page, 'desktop');
      const list = await page.getByTestId('captions-list').boundingBox();
      const detail = await page.getByTestId('captions-detail').boundingBox();
      expect(list).not.toBeNull();
      expect(detail).not.toBeNull();
      expect(detail!.x).toBeGreaterThan(list!.x + list!.width * 0.5);
      await expect(page.getByTestId('bottom-nav')).toHaveCount(0);
    });
  });
}

for (const vp of [VIEWPORTS[0], VIEWPORTS[4]]) {
  test.describe(`timeline caption link at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('opens the same saved run detail from the timeline caption row', async ({ page }) => {
      await openTimeline(page, vp.layout);
      await page.getByTestId('timeline-open-op:op-captions-day1').click();
      await expect(page.getByTestId('screen-title')).toHaveText('字幕');
      await expect(page.getByTestId('captions-detail')).toHaveAttribute(
        'data-run-id',
        'op:op-captions-day1',
      );
      await expect(page.getByTestId('captions-session-title')).toContainText(
        're:Invent 2026 オープニングキーノート',
      );
      await expect(page.getByTestId('captions-line-0')).toContainText(
        'Welcome to the session.',
      );
    });
  });
}
