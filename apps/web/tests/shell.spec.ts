import { expect, type Page, test } from '@playwright/test';
import { checkLayout, shot } from './layout';

const DESKTOP_QUERY = '(min-width: 900px) and (pointer: fine) and (hover: hover)';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const NAV = [
  { id: 'timeline', label: 'タイムライン' },
  { id: 'memos', label: 'メモ' },
  { id: 'captions', label: '字幕' },
  { id: 'conversations', label: '会話' },
  { id: 'map', label: 'マップ' },
  { id: 'events', label: 'イベント' },
  { id: 'hands-on', label: 'ハンズオン' },
  { id: 'data', label: 'データ' },
  { id: 'settings', label: '設定' },
] as const;

const PHONE_PRIMARY = ['events', 'conversations', 'memos', 'captions'];
const PHONES = [
  { name: '412x915', width: 412, height: 915 },
  { name: '360x780', width: 360, height: 780 },
] as const;
const LANDSCAPE_PHONES = [
  { name: '915x412', width: 915, height: 412 },
  { name: '740x360', width: 740, height: 360 },
] as const;

async function openPhone(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('bottom-nav')).toBeVisible();
  await expect(page.getByTestId('screen-title')).toBeVisible();
}

async function openDesktop(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('desk-shell')).toBeVisible();
  await expect(page.getByTestId('screen-title')).toBeVisible();
}

/** Opens any destination in whichever shell is mounted and asserts its heading. */
async function openNav(page: Page, id: string, label: string, desktop: boolean) {
  if (desktop || PHONE_PRIMARY.includes(id)) {
    await page.getByTestId(`nav-${id}`).click();
  } else {
    await page.getByTestId('nav-more').click();
    await expect(page.getByTestId(`nav-${id}`)).toBeVisible();
    await page.getByTestId(`nav-${id}`).click();
  }
  await expect(page.getByTestId('screen-title')).toHaveText(label);
}

for (const vp of PHONES) {
  test.describe(`phone ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('bottom bar is shown, every destination opens, and there is no overflow', async ({ page }) => {
      await openPhone(page);
      await expect(page.getByTestId('desk-shell')).toHaveCount(0);
      await expect(page.getByTestId('nav-more')).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toHaveCount(0);

      // AppShell also gives the phone layout a skip link and main landmark.
      await page.keyboard.press('Tab');
      const skip = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        const box = el?.getBoundingClientRect();
        return {
          text: el?.textContent?.trim() ?? '',
          visible: !!box && box.width > 0 && box.height > 0,
        };
      });
      expect(skip.visible).toBe(true);
      expect(skip.text).toMatch(/skip|content|コンテンツ|メイン/i);

      for (const item of NAV) {
        await openNav(page, item.id, item.label, false);
      }

      // The その他 sheet exposes the non-primary destinations.
      await page.getByTestId('nav-more').click();
      for (const id of ['timeline', 'map', 'hands-on', 'data', 'settings']) {
        await expect(page.getByTestId(`nav-${id}`)).toBeVisible();
      }
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('nav-timeline')).toBeHidden();

      await checkLayout(page, `phone-${vp.name}`);
      await shot(page, `phone-${vp.name}`);
    });
  });
}

for (const vp of LANDSCAPE_PHONES) {
  test.describe(`landscape phone ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('keeps the phone UI even when wider than 900px', async ({ page }) => {
      await openPhone(page);
      await expect(page.getByTestId('desk-shell')).toHaveCount(0);
      await expect(page.getByTestId('nav-more')).toBeVisible();
      expect(await page.evaluate((q) => matchMedia(q).matches, DESKTOP_QUERY)).toBe(false);
      await checkLayout(page, `landscape-${vp.name}`);
      await shot(page, `landscape-${vp.name}`);
    });
  });
}

test.describe('desktop 1280x800', () => {
  test.use({
    viewport: { width: 1280, height: 800 },
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
    userAgent: DESKTOP_UA,
  });

  test('sidebar is shown, bottom bar is absent, every destination opens', async ({ page }) => {
    await openDesktop(page);
    expect(await page.evaluate((q) => matchMedia(q).matches, DESKTOP_QUERY)).toBe(true);
    await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toBeVisible();
    await expect(page.getByTestId('bottom-nav')).toHaveCount(0);

    for (const item of NAV) {
      await openNav(page, item.id, item.label, true);
    }

    await page.getByTestId('nav-timeline').click();
    await checkLayout(page, 'desktop-1280x800', { tabbar: false });
    await shot(page, 'desktop-1280x800');
  });

  test('Timeline and Memos render master/detail with a working selection', async ({ page }) => {
    await openDesktop(page);

    await page.getByTestId('nav-timeline').click();
    await expect(page.getByTestId('timeline-list')).toBeVisible();
    await expect(page.getByTestId('timeline-detail')).toBeVisible();
    await expect(page.getByTestId('timeline-detail-title')).toHaveText(
      're:Invent 2026 オープニングキーノート',
    );
    await page.getByTestId('timeline-open-entry:e-memo-keynote').click();
    await expect(page.getByTestId('timeline-detail-title')).toHaveText(
      'キーノートの要点: AgentCore と Nova 2 Lite。',
    );
    await expect(page.getByTestId('timeline-list')).toBeVisible();

    await page.getByTestId('nav-memos').click();
    await expect(page.getByTestId('memo-list')).toBeVisible();
    await expect(page.getByTestId('memo-detail')).toBeVisible();
    await page.getByTestId('memo-report-r-memo-empty').click();
    await expect(page.getByTestId('memo-report-title')).toHaveText('空のレポート');
  });

  test('skip link is visible on focus and sidebar links are keyboard reachable', async ({ page }) => {
    await openDesktop(page);

    // AppShell renders the skip link as the first focusable element.
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      const box = el?.getBoundingClientRect();
      return {
        text: el?.textContent?.trim() ?? '',
        visible: !!box && box.width > 0 && box.height > 0,
      };
    });
    expect(first.visible).toBe(true);
    expect(first.text).toMatch(/skip|content|コンテンツ|メイン/i);

    // Tab through the shell until the timeline side-nav item has focus, then
    // prove it activates with the keyboard and shows a visible focus state.
    let reached = false;
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      const id = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
      if (id === 'nav-timeline') {
        reached = true;
        break;
      }
    }
    expect(reached, 'sidebar timeline item is keyboard reachable').toBe(true);
    await expect(page.getByTestId('nav-timeline')).toBeFocused();
    expect(
      await page.evaluate(() => document.activeElement?.matches(':focus-visible') ?? false),
    ).toBe(true);

    await page.keyboard.press('Enter');
    await expect(page.getByTestId('screen-title')).toHaveText('タイムライン');
  });
});
