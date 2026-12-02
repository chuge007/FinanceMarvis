import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, stopServer } from './helpers/server.mjs';

describe('fault and degradation behavior', () => {
  let ctx;

  beforeAll(async () => {
    ctx = await startServer({ driver: 'jsonl', port: 5291 });
  }, 90_000);

  afterAll(async () => {
    await stopServer(ctx);
  });

  it('unknown series returns missing, not zero or a fake line', async () => {
    const res = await fetch(`${ctx.base}/api/v1/series?ids=not:exist`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.meta.missing).toContain('not:exist');
    expect(body.data.series[0].points).toEqual([]);
  });

  it('snapshot missing returns an explicit missing list', async () => {
    const res = await fetch(`${ctx.base}/api/v1/snapshot?ids=not:exist`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.meta.missing).toContain('not:exist');
    expect(body.data.snapshots['not:exist']).toBeUndefined();
  });

  it('workspace rejects a missing payload with 400', async () => {
    const res = await fetch(`${ctx.base}/api/v1/workspace/position/bad`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ expectedUpdatedAt: 0 }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('BAD_REQUEST');
  });

  it('import rejects invalid kinds but writes valid rows', async () => {
    const res = await fetch(`${ctx.base}/api/v1/workspace/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [
          { kind: 'position', id: 'ok_1', payload: { symbol: 'OK' } },
          { kind: 'not-a-kind', id: 'bad_1', payload: {} },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.written).toBe(1);
    expect(body.data.rejected).toContain('bad_1');
  });

  it('capital empty state stays explicit', async () => {
    const res = await fetch(`${ctx.base}/api/v1/capital?market=CN&scope=sector`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.rows).toEqual([]);
    expect(body.meta.missing).toContain('尚未积累资金/筹码观测');
  });
});
