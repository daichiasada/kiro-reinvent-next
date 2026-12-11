import { expect, type Page, test } from '@playwright/test';
import { checkLayout, shot } from './layout';

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const UUID = '00000000-0000-4000-8000-000000000001';
const ORIGIN = 'http://127.0.0.1:4173';

const FIXTURES = [
  {
    name: 'v1',
    title: '共有されたタイムライン',
    memoTitle: 'キーノートのメモ',
    secondDay: '',
  },
  {
    name: 'v2',
    title: 'Example re:Invent 2026 共有',
    memoTitle: '1日目のメモ',
    secondDay: 'AgentCore Deep Dive (synthetic)',
  },
] as const;

const VIEWPORTS = [
  {
    name: 'desktop 1280x800',
    viewport: { width: 1280, height: 800 },
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
    userAgent: DESKTOP_UA,
  },
  {
    name: 'phone 412x915',
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2.625,
    userAgent: undefined,
  },
] as const;

function externalRequests(page: Page): string[] {
  const external: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (new URL(url).origin !== ORIGIN) external.push(url);
  });
  return external;
}

async function openShare(page: Page, fixture: string) {
  await page.goto(`/share/?fixture=${fixture}#${UUID}`);
  await expect(page.getByTestId('share-title')).toBeVisible();
}

async function expectPhotoVisible(page: Page) {
  const photo = page.getByTestId('share-photo').first();
  await expect(photo).toBeVisible();
  const image = photo.locator('img');
  await expect(image).toHaveAttribute('loading', 'lazy');
  await expect(image).toHaveAttribute('decoding', 'async');
  await expect
    .poll(async () => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
}

for (const fixture of FIXTURES) {
  for (const vp of VIEWPORTS) {
    test.describe(`${fixture.name} share at ${vp.name}`, () => {
      test.use({
        viewport: vp.viewport,
        isMobile: vp.isMobile,
        hasTouch: vp.hasTouch,
        deviceScaleFactor: vp.deviceScaleFactor,
        ...(vp.userAgent ? { userAgent: vp.userAgent } : {}),
      });

      test('renders title, read-only badge, days, items, photos, search/filter, lightbox, and no external requests', async ({
        page,
      }) => {
        const external = externalRequests(page);
        await openShare(page, fixture.name);

        await expect(page.getByTestId('share-title')).toHaveText(fixture.title);
        await expect(page.getByTestId('share-readonly-badge')).toContainText('読み取り専用');
        await expect(page.getByTestId('share-snapshot-note')).toContainText(
          '読み取り専用のスナップショット',
        );
        await expect(page.getByTestId('share-days').getByRole('button').first()).toBeVisible();

        // Sessions, memos and photos are rendered by the read-only viewer.
        await expect(page.getByTestId('share-item-session').first()).toBeVisible();
        await expect(page.getByTestId('share-item-memo').first()).toContainText(fixture.memoTitle);
        await expectPhotoVisible(page);

        if (fixture.name === 'v2') {
          await expect(page.getByTestId('share-summaries')).toBeVisible();
          await expect(page.getByTestId('share-summary')).toContainText('基調講演の合成要約です。');
          await expect(page.getByTestId('share-period')).toContainText('2026-12-01');
          await expect(page.getByTestId('share-period')).toContainText('2026-12-02');
        }

        // Search filters across days.
        await page.getByTestId('share-search').fill(fixture.memoTitle);
        await expect(page.getByTestId('share-search-result')).toBeVisible();
        await expect(page.getByTestId('share-item-memo')).toHaveCount(1);
        await expect(page.getByTestId('share-item-session')).toHaveCount(0);
        await page.getByTestId('share-search').fill('');
        await expect(page.getByTestId('share-item-session').first()).toBeVisible();

        // Kind filters work without any edit affordance.
        await page.getByTestId('share-filter-memo').click();
        await expect(page.getByTestId('share-item-memo')).toHaveCount(1);
        await expect(page.getByTestId('share-item-session')).toHaveCount(0);
        await page.getByTestId('share-filter-photo').click();
        await expect(page.getByTestId('share-item-photo')).toHaveCount(1);
        await expect(page.getByTestId('share-item-memo')).toHaveCount(0);
        await expectPhotoVisible(page);
        await page.getByTestId('share-filter-all').click();
        await expect(page.getByTestId('share-item-session').first()).toBeVisible();

        // The Astryx lightbox opens from a thumbnail and closes with Escape.
        await page.getByTestId('share-photo').first().click();
        const dialog = page.locator('dialog[open]');
        await expect(dialog).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('dialog[open]')).toHaveCount(0);

        // The second day of the v2 fixture is reachable through the day tabs.
        if (fixture.secondDay) {
          await page.getByTestId('share-days').getByRole('button', { name: /12月2日/ }).click();
          await expect(page.getByText(fixture.secondDay)).toBeVisible();
          await expectPhotoVisible(page);
        }

        expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
        await checkLayout(page, `share-${fixture.name}-${vp.name}`, { tabbar: false });
        await shot(page, `share-${fixture.name}-${vp.name}`);
      });
    });
  }
}

test.describe('share error and empty states', () => {
  test.use({
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2.625,
  });

  test('the corrupt fixture shows an error message', async ({ page }) => {
    const external = externalRequests(page);
    await page.goto(`/share/?fixture=corrupt#${UUID}`);
    await expect(page.getByTestId('share-error')).toBeVisible();
    await expect(page.getByTestId('share-error')).toContainText('開けませんでした');
    await expect(page.getByTestId('share-error')).toContainText('共有データ');
    expect(external).toEqual([]);
  });

  test('the bad MIME fixture is rejected with a reason', async ({ page }) => {
    await page.goto(`/share/?fixture=bad-mime#${UUID}`);
    await expect(page.getByTestId('share-error')).toBeVisible();
    await expect(page.getByTestId('share-error')).toContainText('写真');
  });

  test('the empty fixture shows an empty state', async ({ page }) => {
    await openShare(page, 'empty');
    await expect(page.getByTestId('share-empty')).toBeVisible();
    await expect(page.getByTestId('share-empty')).toContainText('表示できる記録がありません');
    await expect(page.getByTestId('share-item-session')).toHaveCount(0);
  });
});

test('share page has noindex and no-referrer meta tags', async ({ page }) => {
  await openShare(page, 'v1');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex, nofollow',
  );
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
});
