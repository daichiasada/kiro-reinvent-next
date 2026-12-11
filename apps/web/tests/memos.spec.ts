import { expect, type Page, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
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

async function openMemos(page: Page, layout: LayoutKind) {
  await page.goto('/');
  if (layout === 'desktop') {
    await expect(page.getByTestId('desk-shell')).toBeVisible();
    await page.getByTestId('nav-memos').click();
  } else {
    await expect(page.getByTestId('bottom-nav')).toBeVisible();
    await page.getByTestId('nav-memos').click();
  }
  await expect(page.getByTestId('screen-title')).toHaveText('メモ');
  await expect(page.getByTestId('memo-list')).toBeVisible();
}

async function openDayReport(page: Page, layout: LayoutKind) {
  await openMemos(page, layout);
  if (layout === 'phone') {
    await page.getByTestId('memo-report-r-memo-day1').click();
    await expect(page.getByTestId('memo-detail')).toBeVisible();
  } else {
    await expect(page.getByTestId('memo-detail')).toHaveAttribute(
      'data-report-id',
      'r-memo-day1',
    );
  }
  await expect(page.getByTestId('memo-report-title')).toHaveText('re:Invent 2026 1日目メモ');
}

async function entryOrder(page: Page): Promise<string[]> {
  return page
    .locator('[data-testid^="memo-entry-e-memo-"]')
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-testid') ?? ''));
}

async function captureObjectUrls(page: Page) {
  await page.addInitScript(() => {
    const state = {
      created: [] as { type: string; url: string }[],
      revoked: [] as string[],
    };
    (window as unknown as { __memoUrls: typeof state }).__memoUrls = state;
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (value: Blob | MediaSource) => {
      const url = create(value);
      if (value instanceof Blob) state.created.push({ type: value.type, url });
      return url;
    };
    URL.revokeObjectURL = (url: string) => {
      state.revoked.push(url);
      revoke(url);
    };
  });
}

async function downloadText(
  page: Page,
  testid: string,
  expectedType: string,
): Promise<{ filename: string; content: string; type: string; url: string }> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId(testid).click();
  const download = await downloadPromise;
  const filename = download.suggestedFilename();
  const path = await download.path();
  expect(path, `${filename} should be written to disk`).toBeTruthy();
  const content = readFileSync(path as string, 'utf8');
  const record = await page.evaluate((type) => {
    const state = (window as unknown as {
      __memoUrls: { created: { type: string; url: string }[] };
    }).__memoUrls;
    const matches = state.created.filter((entry) => entry.type === type);
    return matches[matches.length - 1];
  }, expectedType);
  expect(record, `a ${expectedType} object URL should be created`).toBeTruthy();
  return { filename, content, type: record.type, url: record.url };
}

async function expectRevoked(page: Page, url: string) {
  await expect
    .poll(async () =>
      page.evaluate((target) => {
        const state = (window as unknown as { __memoUrls: { revoked: string[] } }).__memoUrls;
        return state.revoked.includes(target);
      }, url),
    )
    .toBe(true);
}

for (const vp of VIEWPORTS) {
  test.describe(`memos at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('list, detail/back, report metadata, entry order, empty report, and layout', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openMemos(page, vp.layout);
      await expect(page.getByTestId('memo-report-r-memo-day1')).toContainText(
        're:Invent 2026 1日目メモ',
      );
      await expect(page.getByTestId('memo-report-r-memo-empty')).toContainText('空のレポート');
      await expect(page.getByTestId('memo-report-r-memo-day1')).toContainText(
        'エントリー 4件 · 写真 2枚',
      );

      if (vp.layout === 'phone') {
        await expect(page.getByTestId('memo-detail')).toHaveCount(0);
        await page.getByTestId('memo-report-r-memo-day1').click();
        await expect(page.getByTestId('memo-detail')).toBeVisible();
      } else {
        await expect(page.getByTestId('memo-detail')).toHaveAttribute(
          'data-report-id',
          'r-memo-day1',
        );
      }

      await expect(page.getByTestId('memo-report-title')).toHaveText(
        're:Invent 2026 1日目メモ',
      );
      await expect(page.getByTestId('memo-counts')).toContainText(
        'エントリー 4件 · 写真 2枚',
      );
      await expect(page.getByTestId('memo-readonly-note')).toContainText(
        '追加・編集・削除は今後のタスク',
      );
      await expect(page.getByTestId('memo-ai-report')).toBeDisabled();
      await expect(page.getByTestId('memo-ai-note')).toHaveText('AIレポートはまだ使えません');
      await expect(page.getByTestId('memo-entry-text-e-memo-text-1')).toContainText(
        "<script>alert('memo')</script>",
      );
      expect(await entryOrder(page)).toEqual([
        'memo-entry-e-memo-text-1',
        'memo-entry-e-memo-photo-1',
        'memo-entry-e-memo-photo-2',
        'memo-entry-e-memo-text-2',
      ]);
      const body = await page.locator('body').innerText();
      expect(body).not.toContain('MEMO_HIDDEN_MARKER');
      expect(body).not.toContain('MEMO_TRASH_MARKER');
      expect(body).not.toContain('photoOriginal');

      await checkLayout(page, `memo-detail-${vp.name}`, { tabbar: vp.layout === 'phone' });
      await shot(page, `memo-detail-${vp.name}`);

      if (vp.layout === 'phone') {
        await page.getByTestId('memo-back').click();
        await expect(page.getByTestId('memo-list')).toBeVisible();
        await expect(page.getByTestId('memo-detail')).toHaveCount(0);
      } else {
        await page.getByTestId('memo-report-r-memo-empty').click();
        await expect(page.getByTestId('memo-report-title')).toHaveText('空のレポート');
        await expect(page.getByTestId('memo-counts')).toContainText(
          'エントリー 0件 · 写真 0枚',
        );
        await expect(page.getByTestId('memo-entries-empty')).toBeVisible();
        await page.getByTestId('memo-report-r-memo-day1').click();
        await expect(page.getByTestId('memo-report-title')).toHaveText(
          're:Invent 2026 1日目メモ',
        );
      }
      await checkLayout(page, `memo-list-${vp.name}`, { tabbar: vp.layout === 'phone' });
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('photo thumbnail opens the Astryx Lightbox gallery', async ({ page }) => {
      await openDayReport(page, vp.layout);
      const first = page.locator(
        '[data-testid="memo-entry-photos-e-memo-photo-1"] [data-testid="timeline-photo"]',
      );
      await expect(first).toBeVisible();
      await first.scrollIntoViewIfNeeded();
      await expect(first).toHaveAttribute('data-loaded', 'true');
      await first.click();
      const dialog = page.locator('dialog[open]');
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute('aria-label', /写真|キーノート|photo|image/i);
      const next = dialog.getByRole('button', { name: /next|次/i });
      await expect(next).toBeVisible();
      await next.click();
      await expect(dialog).toContainText('2 / 2');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    });

    test('Markdown, JSON, and HTML downloads have names, MIME types, and safe content', async ({
      page,
    }) => {
      await captureObjectUrls(page);
      await openDayReport(page, vp.layout);

      const markdown = await downloadText(page, 'memo-export-markdown', 'text/markdown;charset=utf-8');
      expect(markdown.filename).toBe('memo-r-memo-day1.md');
      expect(markdown.type).toBe('text/markdown;charset=utf-8');
      expect(markdown.content).toMatch(/^---\n/);
      expect(markdown.content).toContain('entryCount: 4');
      expect(markdown.content).toContain('photoCount: 2');
      expect(markdown.content).toContain('キーノートのステージ');
      expect(markdown.content).toContain('&lt;script&gt;');
      expect(markdown.content).not.toContain('<script>');
      expect(markdown.content).not.toContain('data:image');
      expect(markdown.content).not.toContain('MEMO_HIDDEN_MARKER');
      expect(markdown.content).not.toContain('MEMO_TRASH_MARKER');
      expect(markdown.content).not.toContain('photoOriginal');
      expect(markdown.content).not.toContain('$blob');
      expect(markdown.content).not.toContain('36.1215');
      await expectRevoked(page, markdown.url);

      const json = await downloadText(page, 'memo-export-json', 'application/json;charset=utf-8');
      expect(json.filename).toBe('memo-r-memo-day1.json');
      expect(json.type).toBe('application/json;charset=utf-8');
      const parsed = JSON.parse(json.content);
      expect(parsed.schema).toBe('retranslate-backup');
      expect(parsed.main.reports.map((report: { id: string }) => report.id)).toEqual([
        'r-memo-day1',
      ]);
      expect(parsed.main.entries.map((entry: { id: string }) => entry.id)).toEqual([
        'e-memo-text-1',
        'e-memo-photo-1',
        'e-memo-photo-2',
        'e-memo-text-2',
      ]);
      for (const entry of parsed.main.entries) {
        expect('photoOriginal' in entry).toBe(false);
        expect('takenPos' in entry).toBe(false);
        expect('hash' in entry).toBe(false);
      }
      expect(json.content).not.toContain('MEMO_HIDDEN_MARKER');
      expect(json.content).not.toContain('MEMO_TRASH_MARKER');
      expect(json.content).not.toContain('photoOriginal');
      expect(json.content).not.toContain('36.1215');
      await expectRevoked(page, json.url);

      const html = await downloadText(page, 'memo-export-html', 'text/html;charset=utf-8');
      expect(html.filename).toBe('memo-r-memo-day1.html');
      expect(html.type).toBe('text/html;charset=utf-8');
      expect(html.content).toMatch(/^<!doctype html>/);
      expect(html.content).toContain('<style>');
      expect(html.content).toContain('@media print');
      expect(html.content).toContain('data:image/jpeg;base64,');
      expect(html.content).toContain('&lt;script&gt;');
      expect(html.content).toContain('&lt;b&gt;memo&lt;/b&gt;');
      expect(html.content).not.toContain('<script>');
      expect(html.content).not.toContain('MEMO_HIDDEN_MARKER');
      expect(html.content).not.toContain('MEMO_TRASH_MARKER');
      expect(html.content).not.toContain('photoOriginal');
      expect(html.content).not.toContain('36.1215');
      expect(html.content).not.toMatch(/https?:\/\//);
      await expectRevoked(page, html.url);
      await expect(page.getByTestId('memo-export-status')).toContainText('書き出しました');
    });

    test('print media shows only the report, not the shell or controls', async ({ page }) => {
      await openDayReport(page, vp.layout);
      await page.emulateMedia({ media: 'print' });
      await expect(page.getByTestId('memo-report-title')).toBeVisible();
      await expect(page.getByTestId('memo-entries')).toBeVisible();
      await expect(page.getByTestId('memo-export-markdown')).toBeHidden();
      await expect(page.getByTestId('memo-readonly-note')).toBeHidden();
      await expect(page.getByTestId('memo-ai-report')).toBeHidden();
      if (vp.layout === 'phone') {
        await expect(page.getByTestId('bottom-nav')).toBeHidden();
        await expect(page.getByTestId('memo-back')).toBeHidden();
      } else {
        await expect(page.getByTestId('nav-memos')).toBeHidden();
        await expect(page.getByTestId('memo-list')).toBeHidden();
      }
      const printed = await page.locator('body').innerText();
      expect(printed).toContain('re:Invent 2026 1日目メモ');
      expect(printed).not.toContain('空のレポート');
      await page.emulateMedia({ media: 'screen' });
    });
  });
}