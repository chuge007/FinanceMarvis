import { expect, test } from '@playwright/test';

test('旧画像迁移到工作区且重复刷新不重复写', async ({ page, request }) => {
  await request.delete('/api/v1/workspace/profile/profile.default');

  await page.addInitScript(() => {
    localStorage.setItem('marvis.profile.v1', JSON.stringify({
      profile: { riskScore: 60 },
      answers: { experience: 1, maxLossPct: 20, incomeStability: 2, reaction: 2, goal: 'growth' },
      acknowledged: true,
    }));
  });

  await page.goto('/#/today');

  await expect.poll(async () => {
    const body = await request.get('/api/v1/workspace/profile').then((r) => r.json());
    return body.data.items.filter((item: any) => item.id === 'profile.default').length;
  }, { timeout: 20_000 }).toBe(1);

  const oldKey = await page.evaluate(() => localStorage.getItem('marvis.profile.v1'));
  expect(oldKey).toBeNull();

  await page.reload();
  await page.waitForTimeout(500);
  const body = await request.get('/api/v1/workspace/profile').then((r) => r.json());
  expect(body.data.items.filter((item: any) => item.id === 'profile.default')).toHaveLength(1);
});

test('旧 IndexedDB 持仓迁移到工作区并删除旧记录', async ({ page, request }) => {
  const existing = await request.get('/api/v1/workspace/position').then((r) => r.json());
  for (const item of existing.data.items) {
    await request.delete(`/api/v1/workspace/position/${encodeURIComponent(item.id)}`);
  }

  await page.goto('/#/portfolio/positions');
  await expect(page.locator('h1')).toBeVisible({ timeout: 20_000 });

  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('StrategyLabDB', 2);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('positions', 'readwrite');
      tx.objectStore('positions').put({
        id: 'pos_legacy_e2e',
        symbol: 'LEGACY',
        name: '旧持仓迁移',
        quantity: 100,
        avgCost: 10,
        currentPrice: 12,
        market: 'CN',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });

  await page.reload();
  await expect(page.getByText('旧持仓迁移').first()).toBeVisible({ timeout: 20_000 });

  const migrated = await request.get('/api/v1/workspace/position').then((r) => r.json());
  expect(migrated.data.items.some((item: any) => item.id === 'pos_legacy_e2e')).toBe(true);

  const legacyCount = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('StrategyLabDB', 2);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const count = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction('positions', 'readonly');
      const req = tx.objectStore('positions').getAll();
      req.onsuccess = () => resolve(req.result.length);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return count;
  });
  expect(legacyCount).toBe(0);
});
