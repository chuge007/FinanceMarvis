import { expect, test } from '@playwright/test';

const pages = [
  { path: '/#/today', title: '今日' },
  { path: '/#/market/cross', title: '市场' },
  { path: '/#/research', title: '研究' },
  { path: '/#/portfolio/positions', title: '组合' },
  { path: '/#/data/series', title: '数据' },
];

test.describe('five-page smoke', () => {
  for (const item of pages) {
    test(`${item.title} 页面可打开且无未捕获异常`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto(item.path);
      await expect(page.locator('h1')).toBeVisible({ timeout: 20_000 });
      const nav = page.getByRole('navigation', { name: '一级导航' });
      await expect(nav.getByRole('button', { name: '今日', exact: true })).toBeVisible();
      await expect(nav.getByRole('button', { name: '市场', exact: true })).toBeVisible();
      await expect(nav.getByRole('button', { name: '研究', exact: true })).toBeVisible();
      await expect(nav.getByRole('button', { name: '组合', exact: true })).toBeVisible();
      await expect(nav.getByRole('button', { name: '数据', exact: true })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  for (const width of [1366, 1920]) {
    test(`${width} 宽度无横向溢出且可见字号不小于 12px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 1366 ? 768 : 1080 });
      await page.goto('/#/today');
      await expect(page.locator('h1')).toBeVisible({ timeout: 20_000 });
      const metrics = await page.evaluate(() => {
        const els = [...document.querySelectorAll('main p, main td, main span, main li, main h1, main h2, main h3, main button, header span, header button, footer')];
        const fonts = els.map((el) => parseFloat(getComputedStyle(el).fontSize)).filter((n) => Number.isFinite(n) && n > 0);
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          minFont: fonts.length ? Math.min(...fonts) : null,
        };
      });
      expect(metrics.overflow).toBe(false);
      expect(metrics.minFont).not.toBeNull();
      expect(metrics.minFont ?? 0).toBeGreaterThanOrEqual(12);
    });
  }
});
