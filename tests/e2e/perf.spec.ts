import { expect, test } from '@playwright/test';

test('首屏与本地 API 在预算内', async ({ page }) => {
  await page.goto('/#/today');
  await expect(page.locator('h1')).toBeVisible({ timeout: 20_000 });

  const nav = await page.evaluate(() => {
    const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return {
      domContentLoaded: entry?.domContentLoadedEventEnd ?? Number.POSITIVE_INFINITY,
      load: entry?.loadEventEnd ?? Number.POSITIVE_INFINITY,
    };
  });
  expect(nav.domContentLoaded).toBeLessThan(3000);

  const times: number[] = [];
  for (let i = 0; i < 20; i += 1) {
    const start = Date.now();
    const res = await page.request.get('/api/v1/series?ids=fred:DGS10&range=1y');
    expect(res.status()).toBe(200);
    times.push(Date.now() - start);
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(times.length * 0.95)];
  expect(p95).toBeLessThan(300);
});
