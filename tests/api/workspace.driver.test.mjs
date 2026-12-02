import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, stopServer } from './helpers/server.mjs';

const CASES = [
  { driver: 'jsonl', port: 5292 },
  { driver: 'sqlite', port: 5293 },
];

for (const { driver, port } of CASES) {
  describe(`workspace API (${driver})`, () => {
    let ctx;

    beforeAll(async () => {
      ctx = await startServer({ driver, port });
    }, 90_000);

    afterAll(async () => {
      await stopServer(ctx);
    });

    function putPosition(expectedUpdatedAt, overrides = {}) {
      return fetch(`${ctx.base}/api/v1/workspace/position/p1`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          payload: {
            symbol: 'TEST',
            name: '测试标的',
            quantity: 100,
            avgCost: 10,
            manualPrice: 12,
            priceMode: 'manual',
            market: 'CN',
            currency: 'CNY',
            assetClass: 'stock',
            ...overrides,
          },
          expectedUpdatedAt,
        }),
      });
    }

    it('creates, versions and rejects stale writes', async () => {
      const first = await putPosition(0);
      expect(first.status).toBe(200);
      const created = await first.json();
      expect(created.data.payload.schemaVersion).toBe(1);
      expect(created.data.updatedAt).toBeGreaterThan(0);

      const stale = await putPosition(0, { quantity: 200 });
      expect(stale.status).toBe(409);
      const staleBody = await stale.json();
      expect(staleBody.error.code).toBe('CONFLICT');
      expect(staleBody.error.detail.current.id).toBe('p1');

      const updated = await putPosition(created.data.updatedAt, { quantity: 200 });
      expect(updated.status).toBe(200);
      const body = await updated.json();
      expect(body.data.payload.quantity).toBe(200);
    });

    it('imports all kinds and re-exports them', async () => {
      const kinds = [
        'position',
        'trade',
        'watchlist',
        'profile',
        'preference',
        'decision',
        'research-view',
        'plan',
        'review',
      ];
      const items = kinds.map((kind, index) => ({
        kind,
        id: `${kind}_driver_${index}`,
        payload: kind === 'preference' ? { value: 1000 } : { note: kind, schemaVersion: 1 },
      }));

      const res = await fetch(`${ctx.base}/api/v1/workspace/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ items, replace: true }),
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.data.written).toBe(kinds.length);
      expect(body.data.rejected).toEqual([]);

      const exported = await fetch(`${ctx.base}/api/v1/workspace`).then((r) => r.json());
      const exportedKinds = new Set(exported.data.items.map((item) => item.kind));
      for (const kind of kinds) expect(exportedKinds.has(kind)).toBe(true);

      const del = await fetch(`${ctx.base}/api/v1/workspace/plan/plan_driver_7`, { method: 'DELETE' });
      expect(del.status).toBe(200);
      const after = await fetch(`${ctx.base}/api/v1/workspace/plan`).then((r) => r.json());
      expect(after.data.items.some((item) => item.id === 'plan_driver_7')).toBe(false);
    });

    it('keeps data after restarting with the same data dir', async () => {
      const seeded = await putPosition(0, { symbol: 'RESTART' });
      expect(seeded.status).toBe(200);

      const dataDir = ctx.dataDir;
      await stopServer(ctx, { keepData: true });
      ctx = await startServer({ driver, port, dataDir });

      const list = await fetch(`${ctx.base}/api/v1/workspace/position`).then((r) => r.json());
      expect(list.data.items.some((item) => item.id === 'p1')).toBe(true);

      const capitalRes = await fetch(`${ctx.base}/api/v1/capital?market=CN&scope=sector`);
      expect(capitalRes.status).toBe(200);
      const capital = await capitalRes.json();
      expect(capital.meta.missing).toContain('尚未积累资金/筹码观测');
    });
  });
}
