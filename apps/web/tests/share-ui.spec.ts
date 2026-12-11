import { expect, type Page, test } from '@playwright/test';
import { checkLayout, shot } from './layout';

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const ORIGIN = 'http://127.0.0.1:4173';
const SEEDED_MEMO =
  'これは合成データの共有メモです。キーノートで発表されたサーバーレスとエージェントの要点を、後で AI に読ませるための全文テキストです。';

const PRIVATE_MARKERS = [
  'HIDDEN_MEMO_MARKER',
  'SHARE_HIDDEN_PHOTO_MARKER',
  'TRASH_MEMO_MARKER',
  'PHOTO_ORIGINAL_PRIVATE_MARKER',
  '36.114678',
  '-115.172891',
  '111122223333',
  'photoOriginal',
  'takenPos',
];

type Layout = 'phone' | 'desktop';

const PHONE_VIEWPORTS = [
  { name: '360x780', width: 360, height: 780 },
  { name: '412x915', width: 412, height: 915 },
] as const;
const LANDSCAPE_PHONE_VIEWPORTS = [
  { name: '915x412', width: 915, height: 412 },
  { name: '740x360', width: 740, height: 360 },
] as const;
const DESKTOP_VIEWPORTS = [
  { name: '1280x800', width: 1280, height: 800 },
  { name: '1920x1080', width: 1920, height: 1080 },
] as const;

async function openTimeline(page: Page, layout: Layout) {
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
  await expect(page.getByTestId('timeline-share-open')).toBeVisible();
}

function switchInput(page: Page, testid: string) {
  return page.getByTestId(testid).locator('input');
}

async function openShareSheet(page: Page, layout: Layout) {
  await openTimeline(page, layout);
  await page.getByTestId('timeline-share-open').click();
  await expect(page.getByTestId('share-sheet')).toBeVisible();
}

async function publishShare(page: Page, title = '共有テスト (synthetic)') {
  await page.getByTestId('share-title').fill(title);
  await page.getByTestId('share-publish').click();
  await expect(page.getByTestId('share-published')).toBeVisible();
  const rows = page.locator('[data-testid^="share-row-"]');
  await expect(rows.first()).toBeVisible();
  return rows.first();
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

for (const vp of [
  { ...PHONE_VIEWPORTS[1], name: 'phone 412x915', layout: 'phone' as const },
  { ...DESKTOP_VIEWPORTS[0], name: 'desktop 1280x800', layout: 'desktop' as const },
]) {
  test.describe(`share UI at ${vp.name}`, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.layout === 'phone',
      hasTouch: vp.layout === 'phone',
      deviceScaleFactor: vp.layout === 'phone' ? 2.625 : 1,
      ...(vp.layout === 'desktop' ? { userAgent: DESKTOP_UA } : {}),
      permissions: ['clipboard-read', 'clipboard-write'],
    });

    test('opens from the timeline, shows category defaults, confirms extras, and previews exact safe content', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openShareSheet(page, vp.layout);

      // Defaults: sessions/photos/memos/summaries/places on; extras off.
      for (const category of ['sessions', 'photos', 'memos', 'summaries', 'places']) {
        await expect(switchInput(page, `share-category-${category}`)).toBeChecked();
      }
      for (const category of ['history', 'captionText']) {
        await expect(switchInput(page, `share-category-${category}`)).not.toBeChecked();
      }
      await expect(page.getByTestId('share-extra-confirm')).toHaveCount(0);

      // Enabling history reveals the explicit checkbox. Previewing without it
      // opens the confirmation dialog instead of silently publishing.
      await switchInput(page, 'share-category-history').click();
      await expect(switchInput(page, 'share-category-history')).toBeChecked();
      await expect(page.getByTestId('share-extra-confirm')).toBeVisible();
      await expect(page.getByTestId('share-extra-confirm')).not.toBeChecked();
      await page.getByTestId('share-preview-button').click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await expect(page.getByText('会話の履歴・字幕の全文を含めますか？')).toBeVisible();
      await page.getByRole('button', { name: '含める' }).click();
      await expect(page.getByTestId('share-extra-confirm')).toBeChecked();

      await page.getByTestId('share-preview-button').click();
      await expect(page.getByTestId('share-preview')).toBeVisible();
      await expect(page.getByTestId('share-preview-memo').first()).toContainText(SEEDED_MEMO);
      await expect(page.getByTestId('share-preview-history')).toContainText(
        '会話履歴の合成テキストです。',
      );

      const photo = page.getByTestId('share-preview-photo').first();
      await expect(photo).toBeVisible();
      await expect
        .poll(async () => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0);

      // Private markers are absent from the rendered DOM, including the
      // account id, coordinates, photoOriginal, hidden/trash, and captions.
      const body = await page.locator('body').innerText();
      for (const marker of PRIVATE_MARKERS) {
        expect(body, `rendered DOM must not contain ${marker}`).not.toContain(marker);
      }
      await expect(page.getByTestId('share-preview-markdown')).toContainText(
        'redacted-aws-account-id',
      );

      // Keyboard dismissal works for the sheet/dialog.
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('share-sheet')).toHaveCount(0);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('publishes URLs, mints a one-time token, copies config, and revoking the share blocks the token', async ({
      page,
    }) => {
      await openShareSheet(page, vp.layout);
      const row = await publishShare(page);
      const rowTestId = await row.getAttribute('data-testid');
      const shareId = rowTestId?.replace('share-row-', '') ?? '';
      expect(shareId).toMatch(/^[0-9a-f-]{36}$/);

      await expect(page.getByTestId(`share-state-${shareId}`)).toHaveText('有効');
      await expect(page.getByTestId(`share-url-${shareId}`)).toContainText(
        `${ORIGIN}/share/${shareId}`,
      );
      await expect(page.getByTestId(`share-index-url-${shareId}`)).toContainText(
        `${ORIGIN}/share/${shareId}/llms.txt`,
      );
      await expect(page.getByTestId(`share-copy-markdown-${shareId}`)).toBeVisible();
      await expect(page.getByTestId('ai-tokens-empty')).toBeVisible();

      // Mint a token. The raw value appears once with a Kiro/Claude snippet.
      await page.getByTestId('ai-token-label').fill('Kiro on the owner laptop');
      await page.getByTestId('ai-mint').click();
      const rawToken = (await page.getByTestId('ai-token-raw').innerText()).trim();
      expect(rawToken).toMatch(/^rts_[A-Za-z0-9_-]{43}$/);
      await expect(page.getByTestId('ai-config-snippet')).toContainText(rawToken);
      await expect(page.getByTestId('ai-config-snippet')).toContainText('mcpServers');
      await expect(page.getByTestId('ai-token-once-note')).toContainText('再発行');

      // Copy the raw token and inspect localStorage: only the hash is stored.
      await page.getByTestId('ai-copy-token').click();
      await expect
        .poll(async () => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(rawToken);
      // The CodeBlock's copy button copies the Kiro/Claude config snippet.
      await page
        .getByTestId('ai-config-snippet')
        .getByRole('button', { name: /copy/i })
        .click();
      await expect
        .poll(async () => page.evaluate(() => navigator.clipboard.readText()))
        .toContain(rawToken);
      await expect
        .poll(async () => page.evaluate(() => navigator.clipboard.readText()))
        .toContain('mcpServers');
      const persisted = await page.evaluate(() =>
        localStorage.getItem('reinvent-next.share.v1'),
      );
      expect(persisted).toBeTruthy();
      expect(persisted).not.toContain(rawToken);
      const parsed = JSON.parse(persisted as string);
      expect(parsed.tokens).toHaveLength(1);
      expect(parsed.tokens[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(parsed)).not.toContain(rawToken);

      // Closing and reopening removes the one-time raw value, but keeps the
      // token record in the list.
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('share-sheet')).toHaveCount(0);
      await page.getByTestId('timeline-share-open').click();
      await expect(page.getByTestId('share-sheet')).toBeVisible();
      await expect(page.getByTestId('ai-token-raw')).toHaveCount(0);
      await expect(page.getByTestId('ai-token-row')).toContainText('Kiro on the owner laptop');

      // Revoking the share changes its state and blocks the token.
      await page.getByTestId(`share-revoke-${shareId}`).click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await page.getByRole('button', { name: '取り消す' }).click();
      await expect(page.getByTestId(`share-state-${shareId}`)).toHaveText('取り消し済み');
      await expect(page.getByTestId('ai-token-state')).toContainText('ブロック中');

      // Revoking the token itself is also confirmed and changes its state.
      await page.getByTestId('ai-revoke-token').click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await expect(page.getByTestId('ai-token-state')).toContainText('ブロック中');

      await page.getByTestId('ai-revoke-token').click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await page.getByRole('button', { name: '取り消す' }).click();
      await expect(page.getByTestId('ai-token-state')).toContainText('取り消し済み');
    });
  });
}

test.describe('share UI empty states', () => {
  test.use({
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2.625,
  });

  test('shows empty shares and empty AI access without creating anything', async ({ page }) => {
    await openShareSheet(page, 'phone');
    await expect(page.getByTestId('share-list')).toContainText('共有リンクはまだありません');
    await expect(page.getByTestId('ai-section')).toContainText(
      '共有リンクを発行すると、AI トークンを発行できます。',
    );
    await expect(page.getByTestId('share-purge-expired')).toBeDisabled();
    await expect(page.getByTestId('ai-mint')).toHaveCount(0);
  });
});

for (const vp of [
  ...PHONE_VIEWPORTS.map((entry) => ({ ...entry, layout: 'phone' as const })),
  ...LANDSCAPE_PHONE_VIEWPORTS.map((entry) => ({ ...entry, layout: 'phone' as const })),
]) {
  test.describe(`share UI responsive phone ${vp.name}`, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2.625,
    });

    test('keeps the phone shell, has no overflow, and returns focus/Escape correctly', async ({
      page,
    }) => {
      await openShareSheet(page, 'phone');
      await expect(page.getByTestId('desk-shell')).toHaveCount(0);
      await expect(page.getByTestId('bottom-nav')).toBeVisible();
      await expect(page.locator('dialog[open]')).toHaveCount(1);

      const focusInside = await page.evaluate(() => {
        const dialog = document.querySelector('dialog[open]');
        const active = document.activeElement;
        return !!dialog && !!active && (active === dialog || dialog.contains(active));
      });
      expect(focusInside).toBe(true);

      await checkLayout(page, `share-ui-${vp.name}`, { tabbar: false });
      await shot(page, `share-ui-${vp.name}`);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('share-sheet')).toHaveCount(0);
    });
  });
}

for (const vp of DESKTOP_VIEWPORTS) {
  test.describe(`share UI responsive desktop ${vp.name}`, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      isMobile: false,
      hasTouch: false,
      deviceScaleFactor: 1,
      userAgent: DESKTOP_UA,
    });

    test('keeps the desktop two-pane shell and a keyboard-contained dialog', async ({ page }) => {
      await openShareSheet(page, 'desktop');
      await expect(page.getByTestId('desk-shell')).toBeVisible();
      await expect(page.getByTestId('timeline-list')).toBeVisible();
      await expect(page.getByTestId('timeline-detail')).toBeVisible();
      await expect(page.getByTestId('bottom-nav')).toHaveCount(0);
      await expect(page.locator('dialog[open]')).toHaveCount(1);

      const focusInside = await page.evaluate(() => {
        const dialog = document.querySelector('dialog[open]');
        const active = document.activeElement;
        return !!dialog && !!active && (active === dialog || dialog.contains(active));
      });
      expect(focusInside).toBe(true);

      await checkLayout(page, `share-ui-${vp.name}`, { tabbar: false });
      await shot(page, `share-ui-${vp.name}`);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('share-sheet')).toHaveCount(0);
    });
  });
}