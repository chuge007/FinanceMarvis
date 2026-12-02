import { expect, test } from '@playwright/test';

test('今日→研究→组合→数据备份 闭环可走通', async ({ page, request }) => {
  const id = `pos_flow_${Date.now()}`;
  const seeded = await request.put(`/api/v1/workspace/position/${id}`, {
    data: {
      payload: {
        symbol: 'FLOW.TEST',
        name: '闭环测试',
        quantity: 100,
        avgCost: 10,
        manualPrice: 12,
        priceMode: 'manual',
        market: 'US',
        currency: 'USD',
        assetClass: 'stock',
        sector: '测试',
        thesis: '闭环',
      },
      expectedUpdatedAt: 0,
    },
  });
  expect(seeded.ok()).toBe(true);

  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/#/today');
  await expect(page.locator('h1')).toBeVisible({ timeout: 20_000 });

  await page.goto('/#/research');
  await expect(page.locator('h1')).toBeVisible();
  await page.getByRole('button', { name: '利率 × 成长' }).click();
  await expect(page.getByRole('button', { name: '保存研究视图' })).toBeEnabled();
  await page.getByRole('button', { name: '保存研究视图' }).click();
  await page.getByLabel('视图名称').fill('闭环视图');
  await page.getByRole('button', { name: '保存', exact: true }).last().click();
  await expect(page.getByText('研究视图已保存到本机工作区')).toBeVisible();
  await expect(page.getByText('策略中心')).toBeVisible();
  await expect(page.getByText('选股 · 免费全市场')).toBeVisible();

  await page.goto('/#/portfolio/positions');
  await expect(page.getByText('日内 / 做 T（腾讯实时 + 回放）')).toBeVisible();

  await page.goto('/#/portfolio/journal');
  await expect(page.locator('h1')).toBeVisible();
  await page.getByRole('button', { name: '新增记录' }).click();
  await page.getByLabel('判断 / 标题').fill('闭环判断');
  await page.getByRole('button', { name: '保存', exact: true }).last().click();
  await expect(page.getByText('闭环判断').first()).toBeVisible();

  await page.goto('/#/data/advanced');
  await expect(page.getByText('工作区备份与恢复')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出全部工作区' }).click();
  const file = await download;
  expect(await file.path()).toBeTruthy();

  expect(errors).toEqual([]);
});
