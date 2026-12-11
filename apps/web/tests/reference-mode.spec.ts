import { expect, type Browser, type Page, test } from '@playwright/test';
import { checkLayout } from './layout';

const ORIGIN = 'http://127.0.0.1:4173';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const FIXTURE_UUID = '00000000-0000-4000-8000-000000000001';
const SEEDED_MEMO =
  'これは合成データの共有メモです。キーノートで発表されたサーバーレスとエージェントの要点を、後で AI に読ませるための全文テキストです。';
const HISTORY_TEXT = '会話履歴の合成テキストです。';
const CAPTION_TEXT = '字幕全文の合成テキストです。';
const PRIVATE_MARKERS = [
  'HIDDEN_MEMO_MARKER',
  'SHARE_HIDDEN_PHOTO_MARKER',
  'TRASH_MEMO_MARKER',
  'PHOTO_ORIGINAL_PRIVATE_MARKER',
  '36.114678',
  '-115.172891',
  '111122223333',
];

type Layout = 'phone' | 'desktop';

const CASES = [
  {
    name: 'phone 412x915',
    layout: 'phone' as const,
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2.625,
  },
  {
    name: 'desktop 1280x800',
    layout: 'desktop' as const,
    viewport: { width: 1280, height: 800 },
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
    userAgent: DESKTOP_UA,
  },
] as const;

function switchInput(page: Page, testid: string) {
  return page.getByTestId(testid).locator('input');
}

function externalRequests(page: Page): string[] {
  const external: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return;
    if (new URL(url).origin !== ORIGIN) external.push(url);
  });
  return external;
}

async function openShareSheet(page: Page, layout: Layout) {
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
  await page.getByTestId('timeline-share-open').click();
  await expect(page.getByTestId('share-sheet')).toBeVisible();
}

async function publishCurrent(page: Page, title: string) {
  const before = await page.locator('[data-testid^="share-row-"]').count();
  await page.getByTestId('share-title').fill(title);
  await page.getByTestId('share-publish').click();
  await expect(page.locator('[data-testid^="share-row-"]')).toHaveCount(before + 1);
  const row = page.locator('[data-testid^="share-row-"]').first();
  const id = (await row.getAttribute('data-testid'))?.replace('share-row-', '') ?? '';
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  const url = (await page.getByTestId(`share-url-${id}`).innerText()).trim();
  expect(url).toBe(`${ORIGIN}/share/${id}`);
  return { id, url };
}

async function openInNewContext(browser: Browser, viewport: (typeof CASES)[number], url: string) {
  const context = await browser.newContext({
    viewport: viewport.viewport,
    isMobile: viewport.isMobile,
    hasTouch: viewport.hasTouch,
    deviceScaleFactor: viewport.deviceScaleFactor,
    ...(viewport.layout === 'desktop' ? { userAgent: DESKTOP_UA } : {}),
    locale: 'ja-JP',
    baseURL: ORIGIN,
  });
  const page = await context.newPage();
  const external = externalRequests(page);
  await page.goto(url);
  return { context, page, external };
}

async function expectNotAvailable(page: Page, url: string) {
  await page.goto(url);
  const body = page.locator('body');
  await expect(body).toContainText('この共有は利用できません');
  await expect(body).toContainText('This share is not available');
}

for (const viewport of CASES) {
  test.describe(`T-056 reference mode at ${viewport.name}`, () => {
    test.use({
      viewport: viewport.viewport,
      isMobile: viewport.isMobile,
      hasTouch: viewport.hasTouch,
      deviceScaleFactor: viewport.deviceScaleFactor,
      ...(viewport.layout === 'desktop' ? { userAgent: DESKTOP_UA } : {}),
      permissions: ['clipboard-read', 'clipboard-write'],
    });

    test('publish, exact preview, cross-context viewer, AI Markdown/llms, revoke, extras, passcode, and old fixtures', async ({
      page,
      browser,
    }) => {
      const ownerExternal = externalRequests(page);
      await openShareSheet(page, viewport.layout);

      // Defaults are sessions/photos/memos/summaries/places.
      for (const category of ['sessions', 'photos', 'memos', 'summaries', 'places']) {
        await expect(switchInput(page, `share-category-${category}`)).toBeChecked();
      }
      for (const category of ['history', 'captionText']) {
        await expect(switchInput(page, `share-category-${category}`)).not.toBeChecked();
      }

      // Exact preview: title, day count, seeded memo, and photo are visible.
      const title = 'T-056 共有 (synthetic)';
      await page.getByTestId('share-title').fill(title);
      await page.getByTestId('share-preview-button').click();
      await expect(page.getByTestId('share-preview')).toBeVisible();
      await expect(page.getByTestId('share-preview-memo').first()).toContainText(SEEDED_MEMO);
      await expect(page.getByTestId('share-preview-photo').first()).toBeVisible();
      const previewDays = await page
        .locator('[data-testid^="share-preview-day-"]')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('data-testid')?.replace('share-preview-day-', '')),
        );
      expect(previewDays).toEqual(['2026-12-01']);
      const previewPhotoCount = await page.getByTestId('share-preview-photo').count();

      const first = await publishCurrent(page, title);
      expect(first.url).toMatch(/\/share\/[0-9a-f-]{36}$/);

      // Same-context page reads the local share-store (localStorage path).
      const sameContext = await page.context().newPage();
      await sameContext.goto(first.url);
      await expect(sameContext.getByTestId('share-title')).toHaveText(title);
      await expect(sameContext.getByTestId('share-readonly-badge')).toContainText('読み取り専用');
      await expect(sameContext.getByTestId('share-item-memo').first()).toContainText(SEEDED_MEMO);
      await sameContext.close();

      // A genuinely isolated browser context reads the same-origin dev relay.
      const { context: viewerContext, page: viewer, external } = await openInNewContext(
        browser,
        viewport,
        first.url,
      );
      await expect(viewer.getByTestId('share-title')).toHaveText(title);
      await expect(viewer.getByTestId('share-readonly-badge')).toContainText('読み取り専用');
      await expect(viewer.getByTestId('share-snapshot-note')).toContainText(
        '読み取り専用のスナップショット',
      );
      await expect(viewer.getByTestId('share-days')).toContainText('12月1日');
      await expect(viewer.getByTestId('share-item-memo').first()).toContainText(SEEDED_MEMO);
      await expect(viewer.getByTestId('share-item-session').first()).toContainText('KEY001');
      await expect(viewer.getByTestId('share-photo')).toHaveCount(previewPhotoCount);
      await expect(viewer.locator('[data-testid="share-day-section"]')).toHaveAttribute(
        'data-day',
        '2026-12-01',
      );
      for (const marker of PRIVATE_MARKERS) {
        expect(await viewer.locator('body').innerText()).not.toContain(marker);
      }
      await checkLayout(viewer, `t056-viewer-${viewport.name}`, { tabbar: false });
      await checkLayout(page, `t056-owner-${viewport.name}`, { tabbar: false });

      // The AI Markdown URL renders the same selected content.
      const markdownUrl = `${first.url}/index.md`;
      const indexUrl = `${first.url}/llms.txt`;
      await viewer.goto(markdownUrl);
      const markdown = await viewer.locator('body').innerText();
      expect(markdown).toContain('retranslate-share-markdown');
      expect(markdown).toContain('T-056 共有');
      expect(markdown).toContain(SEEDED_MEMO);
      expect(markdown).not.toContain(HISTORY_TEXT);
      expect(markdown).not.toContain(CAPTION_TEXT);

      // The llms.txt index resolves to working day/document Markdown URLs.
      await viewer.goto(indexUrl);
      const index = await viewer.locator('body').innerText();
      expect(index).toContain(`/share/${first.id}/index.md`);
      expect(index).toContain(`/share/${first.id}/2026-12-01.md`);
      const links = [
        ...new Set(
          [...index.matchAll(/<(\/share\/[0-9a-f-]+\/[^>]+\.md)>/gi)].map((match) => match[1]),
        ),
      ];
      expect(links.length).toBeGreaterThanOrEqual(2);
      for (const link of links) {
        const response = await viewer.request.get(new URL(link, ORIGIN).href);
        expect(response.status(), link).toBe(200);
        const body = await response.text();
        expect(body).toContain('retranslate-share-markdown');
        expect(body).toContain('2026-12-01');
      }
      const jsonIndex = await viewer.request.get(`${first.url}/index.json`);
      expect(jsonIndex.status()).toBe(200);
      expect(await jsonIndex.text()).toContain(first.id);

      // Revoking is keyboard-cancellable, then blocks viewer, Markdown, index.
      await page.getByTestId(`share-revoke-${first.id}`).click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await expect(page.getByTestId(`share-state-${first.id}`)).toHaveText('有効');
      await page.getByTestId(`share-revoke-${first.id}`).click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await page.getByRole('button', { name: '取り消す' }).click();
      await expect(page.getByTestId(`share-state-${first.id}`)).toHaveText('取り消し済み');
      await expectNotAvailable(viewer, first.url);
      await expectNotAvailable(viewer, markdownUrl);
      await expectNotAvailable(viewer, indexUrl);

      // Re-publish with history/caption text only after explicit confirmation.
      await page.getByTestId('share-title').fill('T-056 extras (synthetic)');
      await switchInput(page, 'share-category-history').click();
      await switchInput(page, 'share-category-captionText').click();
      await page.getByTestId('share-preview-button').click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await page.getByRole('button', { name: '含める' }).click();
      await expect(page.getByTestId('share-extra-confirm')).toBeChecked();
      await page.getByTestId('share-preview-button').click();
      await expect(page.getByTestId('share-preview-history')).toContainText(HISTORY_TEXT);
      await expect(page.getByTestId('share-preview-caption-text')).toContainText(CAPTION_TEXT);
      const second = await publishCurrent(page, 'T-056 extras (synthetic)');
      const secondMarkdownUrl = `${second.url}/index.md`;
      await viewer.goto(secondMarkdownUrl);
      const secondMarkdown = await viewer.locator('body').innerText();
      expect(secondMarkdown).toContain(HISTORY_TEXT);
      expect(secondMarkdown).toContain(CAPTION_TEXT);

      // Passcode shares have no Markdown/llms link and no Markdown preview.
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('share-sheet')).toHaveCount(0);
      await page.getByTestId('timeline-share-open').click();
      await expect(page.getByTestId('share-sheet')).toBeVisible();
      await page.getByTestId('share-title').fill('T-056 passcode (synthetic)');
      await page.getByTestId('share-passcode').fill('synthetic-passcode');
      await expect(page.getByTestId('share-ai-markdown').locator('input')).toBeDisabled();
      await expect(page.getByTestId('share-passcode-no-markdown')).toBeVisible();
      await page.getByTestId('share-preview-button').click();
      await expect(page.getByTestId('share-preview')).toBeVisible();
      await expect(page.getByTestId('share-preview-markdown')).toHaveCount(0);
      const third = await publishCurrent(page, 'T-056 passcode (synthetic)');
      await expect(page.getByTestId(`share-index-url-${third.id}`)).toHaveCount(0);
      await expect(page.getByTestId(`share-copy-markdown-${third.id}`)).toHaveCount(0);
      const passcodeView = await openInNewContext(browser, viewport, third.url);
      await expect(passcodeView.page.getByTestId('share-passcode-required')).toBeVisible();
      await expect(passcodeView.page.getByTestId('share-title')).toHaveCount(0);
      await passcodeView.context.close();

      // Old T-021 fixture links still open in the same read-only viewer.
      await viewer.goto(`/share/?fixture=v1#${FIXTURE_UUID}`);
      await expect(viewer.getByTestId('share-title')).toBeVisible();
      await expect(viewer.getByTestId('share-readonly-badge')).toContainText('読み取り専用');
      await expect(viewer.getByTestId('share-item-memo').first()).toContainText(
        'キーノートのメモ',
      );

      expect(ownerExternal, `owner external requests: ${ownerExternal.join(', ')}`).toEqual([]);
      expect(external, `viewer external requests: ${external.join(', ')}`).toEqual([]);
      await viewerContext.close();
    });
  });
}