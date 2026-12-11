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
  { name: 'phone-360x780', width: 360, height: 780, layout: 'phone' },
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

async function openCaptionsRun(page: Page, id: string, search = '') {
  await page.goto(`/${search}`);
  await page.getByTestId('nav-captions').click();
  await expect(page.getByTestId('screen-title')).toHaveText('字幕');
  await page.getByTestId(`captions-run-${id}`).click();
  await expect(page.getByTestId('captions-detail')).toHaveAttribute('data-run-id', id);
}

async function openNextSessions(page: Page, search = '') {
  await openCaptionsRun(page, 'op:op-captions-day1', search);
  const open = page.getByTestId('captions-next-sessions-open');
  await expect(open).toBeEnabled();
  await open.click();
  await expect(page.getByTestId('next-sessions-content')).toBeVisible();
}

for (const vp of VIEWPORTS) {
  test.describe(`next sessions at ${vp.name}`, () => {
    test.use(useViewport(vp));

    test('opens from the keynote captions with local rules, picks, reasons and real quotes', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openNextSessions(page);

      await expect(page.getByTestId('next-keynote-name')).toContainText(
        're:Invent 2026 オープニングキーノート',
      );
      await expect(page.getByTestId('next-data-notice')).toHaveText(
        '英語の字幕だけを端末内で解析します',
      );
      await expect(page.getByTestId('next-rule-label')).toContainText('ルールベース');

      const picks = page.getByTestId('next-picks').locator('[data-testid^="next-pick-session:"]');
      await expect(picks).toHaveCount(6);
      await expect(page.getByTestId('next-pick-session:keynote')).toHaveCount(0);
      await expect(page.getByTestId('next-pick-session:expo-resident')).toHaveCount(0);
      await expect(page.getByTestId('next-pick-session:evening')).toHaveCount(0);
      await expect(page.getByTestId('next-pick-session:security-operations')).toHaveCount(0);
      await expect(page.getByTestId('next-pick-session:agentcore-repeat')).toHaveCount(0);

      const first = page.getByTestId('next-pick-session:agentcore');
      await expect(first).toContainText('AIM402');
      await expect(first).toContainText('AgentCore 深掘り');
      await expect(page.getByTestId('next-pick-time-session:agentcore')).toContainText('12月2日');
      await expect(page.getByTestId('next-pick-venue-session:agentcore')).toContainText(
        'The Venetian',
      );
      await expect(page.getByTestId('next-pick-track-session:agentcore')).toContainText('AI');
      await expect(page.getByTestId('next-pick-level-session:agentcore')).toContainText('400');
      await expect(page.getByTestId('next-pick-format-session:agentcore')).toContainText(
        'ワークショップ',
      );
      await expect(page.getByTestId('next-pick-reason-session:agentcore')).toContainText(
        '字幕の',
      );
      await expect(page.getByTestId('next-pick-quote-session:agentcore')).toHaveText(
        '「AgentCore helps you run agents.」',
      );

      const overlap = page.getByTestId('next-pick-session:serverless-observability');
      await expect(overlap).toBeVisible();
      await expect(
        page.getByTestId('next-pick-warning-session:serverless-observability'),
      ).toContainText('計画と時間が重なっています');

      await expect(page.getByTestId('next-planned-session:serverless')).toBeVisible();
      await expect(page.getByTestId('next-planned-session:serverless')).toHaveAttribute(
        'data-source',
        'fixture',
      );
      await expect(page.getByTestId('next-planned-session:serverless')).toContainText(
        '追加済み',
      );

      await checkLayout(page, `next-sessions-${vp.name}`, { tabbar: false });
      await shot(page, `next-sessions-${vp.name}`);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('adds a pick to the local plan, shows it in the plan list, and removes it', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openNextSessions(page);
      const id = 'session:serverless-observability';
      const pick = page.getByTestId(`next-pick-${id}`);
      await expect(pick).toBeVisible();
      await page.getByTestId(`next-add-${id}`).click();

      await expect(page.getByTestId(`next-pick-${id}`)).toHaveCount(0);
      const planned = page.getByTestId(`next-planned-${id}`);
      await expect(planned).toBeVisible();
      await expect(planned).toHaveAttribute('data-source', 'plan');
      await expect(planned).toContainText('この端末で追加');
      await expect(page.getByTestId(`next-planned-added-${id}`)).toBeVisible();
      await expect(page.getByTestId(`next-planned-remove-${id}`)).toBeVisible();

      const stored = await page.evaluate(() => {
        const key = Object.keys(localStorage).find((entry) =>
          entry.startsWith('reinvent-next:next-session-plan:v1:'),
        );
        return key ? localStorage.getItem(key) : null;
      });
      expect(stored).toContain(id);
      expect(stored).toContain('synthetic-user-001');

      await page.getByTestId(`next-planned-remove-${id}`).click();
      await expect(page.getByTestId(`next-planned-${id}`)).toHaveCount(0);
      await expect(page.getByTestId(`next-pick-${id}`)).toBeVisible();
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('explains when a short captions run does not have enough English text', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openCaptionsRun(page, 'op:op-captions-day2-nosummary');
      const open = page.getByTestId('captions-next-sessions-open');
      await expect(open).toBeDisabled();
      await expect(page.getByTestId('captions-next-sessions-disabled-reason')).toContainText(
        '英語の字幕が3行・80文字以上',
      );
      await expect(page.getByTestId('next-sessions-content')).toHaveCount(0);
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });

    test('shows the no-upcoming message when the fixture clock is past the catalog', async ({
      page,
    }) => {
      const external = externalRequests(page);
      await openNextSessions(page, '?now=2026-12-05T00:00:00Z');
      await expect(page.getByTestId('next-picks')).toHaveCount(0);
      await expect(page.getByTestId('next-empty')).toContainText(
        'これから3日間に、開始前のセッションはありません。',
      );
      await expect(page.getByTestId('next-planned-session:serverless')).toBeVisible();
      expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
    });
  });
}

test.describe('next sessions keyboard and 360 layout', () => {
  test.use(useViewport(VIEWPORTS[1]));

  test('has no horizontal overflow at 360px with the sheet open', async ({ page }) => {
    await openNextSessions(page);
    await checkLayout(page, 'next-sessions-phone-360-layout', { tabbar: false });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
});

test.describe('next sessions keyboard at 1280x800', () => {
  test.use(useViewport(VIEWPORTS[2]));

  test('opens with Enter and closes with Escape', async ({ page }) => {
    await openCaptionsRun(page, 'op:op-captions-day1');
    const open = page.getByTestId('captions-next-sessions-open');
    await open.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('next-sessions-content')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('next-sessions-content')).toHaveCount(0);
  });
});