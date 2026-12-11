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

async function openConversations(page: Page, layout: LayoutKind, path = '/') {
  await page.goto(path);
  await page.getByTestId('nav-conversations').click();
  await expect(page.getByTestId('screen-title')).toHaveText('会話');
  await expect(page.getByTestId('conversations-list')).toBeVisible();
  if (layout === 'desktop') {
    await expect(page.getByTestId('desk-shell')).toBeVisible();
  } else {
    await expect(page.getByTestId('bottom-nav')).toBeVisible();
  }
}

function rows(page: Page) {
  return page
    .getByTestId('conversations-list')
    .locator('[data-testid^="conversation-session-"]');
}

async function openSession(page: Page, id: string) {
  await page.getByTestId(`conversation-session-${id}`).click();
  await expect(page.getByTestId('conversations-detail')).toHaveAttribute('data-session-id', id);
}

for (const vp of VIEWPORTS) {
  test.describe(`saved conversations at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('lists sessions newest first with real/fallback title treatment, counts and last lines', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openConversations(page, vp.layout);

      await expect(rows(page)).toHaveCount(3);
      await expect(rows(page).nth(0)).toHaveAttribute(
        'data-testid',
        'conversation-session-conv-long-untitled',
      );
      await expect(rows(page).nth(1)).toHaveAttribute(
        'data-testid',
        'conversation-session-conv-ai-runtime',
      );
      await expect(rows(page).nth(2)).toHaveAttribute(
        'data-testid',
        'conversation-session-conv-user-serverless',
      );

      const ai = page.getByTestId('conversation-session-conv-ai-runtime');
      await expect(ai).toContainText('AgentCore Runtime と Gateway の質問');
      await expect(ai).toContainText('自動タイトル');
      await expect(ai).toContainText('4件');
      await expect(ai).toContainText('共有する場合もアクセス権限は分けたままです。');

      const user = page.getByTestId('conversation-session-conv-user-serverless');
      await expect(user).toContainText('展示ブースで話したサーバーレスのこと');
      await expect(user).toContainText('3件');
      await expect(user).toContainText('再試行と冪等性も確認できました。');

      const long = page.getByTestId('conversation-session-conv-long-untitled');
      await expect(long).toContainText('12月2日');
      await expect(long).toContainText('15:02');
      await expect(long).toContainText('250件');
      await expect(long).toContainText('This is the final saved turn.');

      await checkLayout(page, `conversations-list-${vp.name}`, {
        tabbar: vp.layout === 'phone',
      });
      await shot(page, `conversations-list-${vp.name}`);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('filters by title and both turn texts; supports keyboard search/list navigation', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openConversations(page, vp.layout);
      const search = page.getByTestId('conversations-search');

      await search.fill('gateway');
      await expect(rows(page)).toHaveCount(1);
      await expect(rows(page).first()).toHaveAttribute(
        'data-testid',
        'conversation-session-conv-ai-runtime',
      );
      await expect(page.getByTestId('conversations-list')).toContainText('1 / 3件');

      await search.fill('Queues absorb');
      await expect(rows(page)).toHaveCount(1);
      await expect(rows(page).first()).toHaveAttribute(
        'data-testid',
        'conversation-session-conv-user-serverless',
      );

      await search.fill('最後の保存');
      await expect(rows(page)).toHaveCount(1);
      await expect(rows(page).first()).toHaveAttribute(
        'data-testid',
        'conversation-session-conv-long-untitled',
      );

      await search.fill('存在しない言葉');
      await expect(page.getByTestId('conversations-empty-search')).toBeVisible();
      await expect(rows(page)).toHaveCount(0);
      await checkLayout(page, `conversations-search-empty-${vp.name}`, {
        tabbar: vp.layout === 'phone',
      });

      // Search -> ArrowDown focuses the first result; Enter opens it. Native
      // list buttons remain Tab-reachable and support the arrow-key handler.
      await search.fill('AgentCore');
      await expect(rows(page)).toHaveCount(1);
      await search.focus();
      await page.keyboard.press('ArrowDown');
      await expect(rows(page).first().locator('button')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('conversations-detail')).toHaveAttribute(
        'data-session-id',
        'conv-ai-runtime',
      );
      await expect(page.getByTestId('conversation-title')).toHaveText(
        'AgentCore Runtime と Gateway の質問',
      );
      await expect(page.getByTestId('conversation-title-source')).toHaveText('自動タイトル');

      if (vp.layout === 'phone') {
        await page.getByTestId('conversations-back').click();
        await expect(page.getByTestId('conversations-list')).toBeVisible();
        await expect(page.getByTestId('conversations-search')).toHaveValue('AgentCore');
      }
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('detail shows time, duration, speakers, original/translated labels and phone back', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openConversations(page, vp.layout);
      await openSession(page, 'conv-ai-runtime');

      await expect(page.getByTestId('conversation-title-source')).toHaveText('自動タイトル');
      const detail = page.getByTestId('conversations-detail');
      await expect(detail).toContainText('12月2日');
      await expect(detail).toContainText('14:10–14:18');
      await expect(detail).toContainText('8分');
      await expect(detail).toContainText('4件');
      await expect(detail).toContainText('英語・日本語');

      const turns = page
        .getByTestId('conversations-turns')
        .locator('[data-testid^="conversation-turn-"]');
      await expect(turns).toHaveCount(4);
      const turn0 = page.getByTestId('conversation-turn-0');
      await expect(turn0).toHaveAttribute('data-lang', 'en');
      await expect(turn0).toContainText('相手');
      await expect(turn0).toContainText('英語（原文）');
      await expect(turn0).toContainText('How does the runtime keep session state?');
      await expect(turn0).toContainText('日本語（訳文）');
      await expect(turn0).toContainText('ランタイムはどのようにセッション状態を保持しますか？');

      const turn1 = page.getByTestId('conversation-turn-1');
      await expect(turn1).toHaveAttribute('data-lang', 'ja');
      await expect(turn1).toContainText('自分');
      await expect(turn1).toContainText('日本語（原文）');
      await expect(turn1).toContainText('セッションごとに状態を分けています。');
      await expect(turn1).toContainText('英語（訳文）');
      await expect(turn1).toContainText('State is kept separately for each session.');

      // T-051 is display-only: no speech synthesis, edit, rename, or delete.
      await expect(page.getByRole('button', { name: '読み上げ' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '削除' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '名前を付ける' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '名前を変える' })).toHaveCount(0);

      if (vp.layout === 'phone') {
        await expect(page.getByTestId('conversations-back')).toBeVisible();
        await page.getByTestId('conversations-back').click();
        await expect(page.getByTestId('conversations-list')).toBeVisible();
        await expect(page.getByTestId('conversations-detail')).toHaveCount(0);
      } else {
        await expect(page.getByTestId('conversations-back')).toHaveCount(0);
        const listBox = await page.getByTestId('conversations-list').boundingBox();
        const detailBox = await page.getByTestId('conversations-detail').boundingBox();
        expect(listBox).not.toBeNull();
        expect(detailBox).not.toBeNull();
        expect(detailBox!.x).toBeGreaterThan(listBox!.x + listBox!.width * 0.5);
        await expect(page.getByTestId('bottom-nav')).toHaveCount(0);
      }

      await checkLayout(page, `conversations-detail-${vp.name}`, {
        tabbar: vp.layout === 'phone',
      });
      await shot(page, `conversations-detail-${vp.name}`);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('user title stays untagged and a 250-turn session paginates 200 then the rest', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openConversations(page, vp.layout);
      await openSession(page, 'conv-user-serverless');
      await expect(page.getByTestId('conversation-title')).toHaveText(
        '展示ブースで話したサーバーレスのこと',
      );
      await expect(page.getByTestId('conversation-title-source')).toHaveCount(0);

      // Desktop can switch rows directly; phone returns to the list first.
      if (vp.layout === 'phone') await page.getByTestId('conversations-back').click();
      await openSession(page, 'conv-long-untitled');
      await expect(page.getByTestId('conversation-title')).toHaveText('会話 15:02');
      await expect(page.getByTestId('conversation-title-source')).toHaveCount(0);
      const detail = page.getByTestId('conversations-detail');
      await expect(detail).toContainText('15:02–15:35');
      await expect(detail).toContainText('33分');
      await expect(detail).toContainText('250件');
      await expect(page.getByTestId('conversations-turn-progress')).toHaveText(
        '全250件中 200件を表示',
      );
      const turns = page
        .getByTestId('conversations-turns')
        .locator('[data-testid^="conversation-turn-"]');
      await expect(turns).toHaveCount(200);
      await expect(page.getByTestId('conversation-turn-199')).toBeVisible();
      await expect(page.getByTestId('conversation-turn-200')).toHaveCount(0);
      await expect(page.getByTestId('conversations-more')).toBeVisible();
      await expect(detail).toContainText('残り 50 件');

      await page.getByTestId('conversations-more').click();
      await expect(turns).toHaveCount(250);
      await expect(turns.nth(249)).toBeVisible();
      await expect(turns.nth(249)).toContainText(
        'This is the final saved turn.',
      );
      await expect(turns.nth(249)).toContainText(
        'これが最後の保存された発話です。',
      );
      await expect(page.getByTestId('conversations-turn-progress')).toHaveText(
        '全250件中 250件を表示',
      );
      await expect(page.getByTestId('conversations-more')).toHaveCount(0);
      await expect(detail).not.toContainText('残り 50 件');

      await checkLayout(page, `conversations-long-${vp.name}`, {
        tabbar: vp.layout === 'phone',
      });
      await shot(page, `conversations-long-${vp.name}`);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });
  });
}

for (const vp of [VIEWPORTS[0], VIEWPORTS[4]]) {
  test.describe(`empty conversations at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('shows the no-conversations empty state without hiding search', async ({ page }) => {
      const external = externalRequests(page);
      await openConversations(page, vp.layout, '/?fixture=conversations-empty');
      await expect(page.getByTestId('conversations-empty')).toBeVisible();
      await expect(page.getByTestId('conversations-empty')).toContainText(
        '保存された会話はありません',
      );
      await expect(page.getByTestId('conversations-search')).toBeVisible();
      await expect(rows(page)).toHaveCount(0);
      if (vp.layout === 'desktop') {
        await expect(page.getByTestId('conversations-no-selection')).toBeVisible();
      } else {
        await expect(page.getByTestId('conversations-detail')).toHaveCount(0);
      }
      await checkLayout(page, `conversations-empty-${vp.name}`, {
        tabbar: vp.layout === 'phone',
      });
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });
  });
}