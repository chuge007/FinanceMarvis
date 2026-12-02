import { expect, test } from '@playwright/test';

test('手动持仓可加载并记录交易流水', async ({ page, request }) => {
  const stamp = Date.now();
  const id = `pos_e2e_${stamp}`;
  const name = `E2E 标的 ${stamp}`;
  const seed = await request.put(`/api/v1/workspace/position/${id}`, {
    data: {
      payload: {
        symbol: 'E2E.TEST',
        name,
        quantity: 100,
        avgCost: 10,
        manualPrice: 12,
        priceMode: 'manual',
        market: 'US',
        currency: 'USD',
        assetClass: 'stock',
        sector: '测试',
        thesis: '端到端测试',
        createdAt: Date.now(),
      },
      expectedUpdatedAt: 0,
    },
  });
  expect(seed.ok()).toBe(true);

  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('/#/portfolio/positions');
  await expect(page.getByText(name).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('手工估值').first()).toBeVisible();

  await page.getByLabel('代码', { exact: true }).fill('E2E.TEST');
  await page.getByLabel('数量', { exact: true }).fill('10');
  await page.getByLabel('成交价').fill('11');
  await page.getByLabel('费用', { exact: true }).fill('1');
  await page.getByRole('button', { name: '记录成交' }).click();
  await expect(page.getByText(/已记录 买入 E2E.TEST 10/)).toBeVisible();
  await expect(page.getByText(/买入 · E2E.TEST/).first()).toBeVisible();

  const trades = await request.get('/api/v1/workspace/trade').then((r) => r.json());
  expect(trades.data.items.length).toBeGreaterThan(0);
  expect(trades.data.items[0].payload.symbol).toBe('E2E.TEST');
  expect(errors).toEqual([]);
});

test('观察列表从工作区加载', async ({ page, request }) => {
  const id = `watch_e2e_${Date.now()}`;
  const symbol = `WATCH.E2E.${Date.now()}`;
  const seed = await request.put(`/api/v1/workspace/watchlist/${id}`, {
    data: {
      payload: {
        symbol,
        name: symbol,
        condition: 'price_above',
        targetValue: 100,
        message: '测试观察',
        enabled: true,
        cooldownMinutes: 30,
        createdAt: Date.now(),
        notifySound: false,
        notifyDesktop: false,
      },
      expectedUpdatedAt: 0,
    },
  });
  expect(seed.ok()).toBe(true);

  await page.goto('/#/market/watchlist');
  await expect(page.getByText(symbol).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('当前清单')).toBeVisible();
});
