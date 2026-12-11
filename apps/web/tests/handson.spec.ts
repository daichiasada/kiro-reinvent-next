import { expect, type Page, test } from '@playwright/test';
import { checkLayout, shot } from './layout';

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

type Layout = 'phone' | 'desktop';
const VIEWPORTS: readonly {
  name: string;
  width: number;
  height: number;
  layout: Layout;
}[] = [
  { name: 'phone-412x915', width: 412, height: 915, layout: 'phone' },
  { name: 'desktop-1280x800', width: 1280, height: 800, layout: 'desktop' },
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

async function openHandsOn(page: Page, vp: (typeof VIEWPORTS)[number], search = '') {
  await page.goto(`/${search}`);
  if (vp.layout === 'phone') {
    await page.getByTestId('nav-more').click();
  }
  await page.getByTestId('nav-hands-on').click();
  await expect(page.getByTestId('screen-title')).toHaveText('ハンズオン');
  await expect(page.getByTestId('handson-lab-list')).toBeVisible();
}

async function openLab(page: Page, vp: (typeof VIEWPORTS)[number], search = '') {
  await openHandsOn(page, vp, search);
  await page.getByTestId('handson-lab-lab-001').click();
  await expect(page.getByTestId('handson-detail')).toBeVisible();
  await expect(page.getByTestId('handson-lab-title')).toContainText('Amazon S3 ハンズオン');
}

for (const vp of VIEWPORTS) {
  test.describe(`hands-on at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('shows the lab, three generated captures, the saved answer and mock notice', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openLab(page, vp);

      await expect(page.getByTestId('handson-lab-note')).toContainText('ラボのメモ');
      for (const id of ['shot-001', 'shot-002', 'shot-003']) {
        await expect(page.getByTestId(`handson-shot-${id}`)).toBeVisible();
        const src = await page
          .getByTestId(`handson-shot-image-${id}`)
          .locator('img')
          .getAttribute('src');
        expect(src, `${id} thumbnail`).toMatch(/^data:image\/png;base64,/);
      }
      await expect(page.getByTestId('handson-ocr-shot-001')).toHaveValue(
        /AKIAIOSFODNN7EXAMPLE/,
      );
      await expect(page.getByTestId('handson-note-shot-001')).toHaveValue(
        '手順 1: バケット名を入力',
      );
      await expect(page.getByTestId('handson-mock-notice')).toContainText(
        'AWS・AgentCore・公式ドキュメントの検索には接続していません',
      );

      // Only the second capture has a saved Navigator answer.
      await expect(page.getByTestId('navigator-answer-shot-001')).toHaveCount(0);
      const saved = page.getByTestId('navigator-answer-shot-002');
      await expect(saved).toBeVisible();
      await expect(saved).toContainText('AccessDenied');
      for (const n of [1, 2, 3]) {
        const link = page.getByTestId(`navigator-source-${n}-shot-002`).locator('a');
        await expect(link).toHaveAttribute('href', /^https:\/\/docs\.aws\.amazon\.com\//);
        await expect(link).toHaveAttribute('rel', /noopener/);
        await expect(link).toHaveAttribute('rel', /noreferrer/);
      }
      await expect(page.getByTestId('navigator-grounded-shot-002')).toContainText(
        '公式ドキュメントの出典に基づく回答です（モック）',
      );

      await checkLayout(page, `handson-detail-${vp.name}`, {
        tabbar: vp.layout === 'phone',
      });
      await shot(page, `handson-detail-${vp.name}`);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('masks counts, sends <=500 chars without secrets, saves after reload, and appends memo only on tap', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openLab(page, vp);
      await page.getByTestId('handson-next-shot-001').click();

      const panel = page.getByTestId('navigator-panel-shot-001');
      await expect(panel).toBeVisible();
      const counts = page.getByTestId('navigator-mask-counts-shot-001');
      await expect(counts).toHaveAttribute('data-access-key', '1');
      await expect(counts).toHaveAttribute('data-account-id', '1');
      await expect(counts).toHaveAttribute('data-email', '1');
      await expect(counts).toHaveAttribute('data-arn-account', '0');
      await expect(page.getByTestId('navigator-mask-summary-shot-001')).toContainText(
        'アクセスキー 1',
      );
      await expect(page.getByTestId('navigator-mask-summary-shot-001')).toContainText(
        'アカウントID 1',
      );
      await expect(page.getByTestId('navigator-mask-summary-shot-001')).toContainText('メール 1');
      const outgoingText = await page.getByTestId('navigator-text-shot-001').inputValue();
      expect(outgoingText).toContain('[アクセスキー]');
      expect(outgoingText).toContain('[アカウントID]');
      expect(outgoingText).toContain('[メール]');
      expect(outgoingText).not.toContain('AKIAIOSFODNN7EXAMPLE');
      expect(outgoingText).not.toContain('123456789012');
      expect(outgoingText).not.toContain('user@example.com');

      await page
        .getByTestId('navigator-question-shot-001')
        .fill('バケット名はこれで合っていますか？');
      const length = Number(
        await page.getByTestId('navigator-count-shot-001').getAttribute('data-length'),
      );
      expect(length).toBeGreaterThan(0);
      expect(length).toBeLessThanOrEqual(500);
      const preview = await page.getByTestId('navigator-preview-shot-001').textContent();
      expect(preview).not.toContain('AKIAIOSFODNN7EXAMPLE');
      expect(preview).not.toContain('123456789012');
      expect(preview).not.toContain('user@example.com');

      const noteBefore = await page.getByTestId('handson-note-shot-001').inputValue();
      await page.getByTestId('navigator-send-shot-001').click();
      const answer = page.getByTestId('navigator-answer-shot-001');
      await expect(answer).toBeVisible();
      await expect(answer).toContainText('バケットを作成');
      for (const n of [1, 2, 3]) {
        await expect(
          page.getByTestId(`navigator-source-${n}-shot-001`).locator('a'),
        ).toHaveAttribute('href', /^https:\/\/docs\.aws\.amazon\.com\//);
      }
      // Saving the answer must not write the note.
      await expect(page.getByTestId('handson-note-shot-001')).toHaveValue(noteBefore);
      const stored = await page.evaluate(() => {
        const key = Object.keys(localStorage).find((entry) =>
          entry.startsWith('reinvent-next:handson:v1:'),
        );
        return key ? JSON.parse(localStorage.getItem(key) as string) : null;
      });
      expect(stored.userId).toBe('synthetic-user-001');
      expect(stored.shots['shot-001'].navigator.answer).toContain('バケットを作成');
      expect(stored.shots['shot-001'].note).toBeUndefined();

      await page.reload();
      await openLab(page, vp);
      const saved = page.getByTestId('navigator-answer-shot-001');
      await expect(saved).toBeVisible();
      await expect(saved).toContainText('バケットを作成');
      await expect(page.getByTestId('handson-note-shot-001')).toHaveValue(noteBefore);
      await expect(page.getByTestId('navigator-memo-shot-001')).toBeEnabled();

      await page.getByTestId('navigator-memo-shot-001').click();
      await expect(page.getByTestId('handson-note-shot-001')).toHaveValue(
        /\[Navigator\] 次にやること/,
      );
      await expect(page.getByTestId('handson-note-shot-001')).toHaveValue(
        /バケットを作成/,
      );
      await expect(page.getByTestId('navigator-memo-shot-001')).toBeDisabled();
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('cancel keeps panel text, and an error shows Japanese without losing text', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openLab(page, vp);
      await page.getByTestId('handson-next-shot-001').click();
      const text = page.getByTestId('navigator-text-shot-001');
      const question = page.getByTestId('navigator-question-shot-001');
      await text.fill(`${await text.inputValue()}\n追加の操作メモ`);
      await question.fill('キャンセルしても残す質問');
      await page.getByTestId('navigator-cancel-shot-001').click();
      await expect(page.getByTestId('navigator-panel-shot-001')).toHaveCount(0);

      await page.getByTestId('handson-next-shot-001').click();
      await expect(text).toHaveValue(/追加の操作メモ/);
      await expect(question).toHaveValue('キャンセルしても残す質問');
      await page.getByTestId('navigator-cancel-shot-001').click();

      await openLab(page, vp, '?navigator=error');
      await page.getByTestId('handson-error-shot-001').click();
      await text.fill('エラー時も残す文字');
      await question.fill('エラー時の質問');
      await page.getByTestId('navigator-send-shot-001').click();
      await expect(page.getByTestId('navigator-error-shot-001')).toContainText(
        '回答を取得できませんでした。入力内容は保持しています。',
      );
      await expect(text).toHaveValue('エラー時も残す文字');
      await expect(question).toHaveValue('エラー時の質問');
      await expect(page.getByTestId('navigator-panel-shot-001')).toBeVisible();
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('shows loading and then the cited mock answer', async ({ page }) => {
      const external = externalRequests(page);
      await openLab(page, vp, '?navigator=slow');
      await page.getByTestId('handson-next-shot-001').click();
      await page.getByTestId('navigator-send-shot-001').click();
      await expect(page.getByTestId('navigator-loading-shot-001')).toBeVisible();
      await expect(page.getByTestId('navigator-answer-shot-001')).toBeVisible();
      await expect(page.getByTestId('navigator-loading-shot-001')).toHaveCount(0);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });
  });
}

test.describe('hands-on keyboard at 1280x800', () => {
  test.use(useViewport(VIEWPORTS[1]));

  test('opens, types and cancels the inline panel with the keyboard', async ({ page }) => {
    await openLab(page, VIEWPORTS[1]);
    const open = page.getByTestId('handson-next-shot-001');
    await open.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('navigator-panel-shot-001')).toBeVisible();

    const question = page.getByTestId('navigator-question-shot-001');
    await question.focus();
    await page.keyboard.type('キーボードの質問');
    await expect(question).toHaveValue('キーボードの質問');

    const cancel = page.getByTestId('navigator-cancel-shot-001');
    await cancel.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('navigator-panel-shot-001')).toHaveCount(0);
  });
});