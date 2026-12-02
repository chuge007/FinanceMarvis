import { expect, test } from '@playwright/test';

test('workspace backup restores every kind', async ({ request }) => {
  const stamp = Date.now();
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
  const ids = kinds.map((kind) => `${kind}_backup_${stamp}`);

  try {
    for (let i = 0; i < kinds.length; i += 1) {
      const kind = kinds[i];
      const res = await request.put(`/api/v1/workspace/${kind}/${ids[i]}`, {
        data: {
          payload: kind === 'preference'
            ? { value: 100000 }
            : { note: kind, schemaVersion: 1, symbol: 'BACKUP.TEST' },
          expectedUpdatedAt: 0,
        },
      });
      expect(res.ok()).toBe(true);
    }

    const exported = await request.get('/api/v1/workspace').then((r) => r.json());
    const before = new Set(exported.data.items.map((item: any) => `${item.kind}:${item.id}`));
    for (let i = 0; i < kinds.length; i += 1) {
      expect(before.has(`${kinds[i]}:${ids[i]}`)).toBe(true);
    }

    const restored = await request.post('/api/v1/workspace/import', {
      data: { items: exported.data.items, replace: false },
    });
    expect(restored.ok()).toBe(true);
    const result = await restored.json();
    expect(result.data.written).toBe(exported.data.items.length);
    expect(result.data.rejected).toEqual([]);

    const after = await request.get('/api/v1/workspace').then((r) => r.json());
    const afterSet = new Set(after.data.items.map((item: any) => `${item.kind}:${item.id}`));
    expect(afterSet).toEqual(before);
  } finally {
    for (let i = 0; i < kinds.length; i += 1) {
      await request.delete(`/api/v1/workspace/${kinds[i]}/${ids[i]}`);
    }
  }
});
