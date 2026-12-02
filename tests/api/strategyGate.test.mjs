import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, stopServer } from './helpers/server.mjs';

describe('stock screening data gate', () => {
  let ctx;

  beforeAll(async () => {
    ctx = await startServer({ driver: 'jsonl', port: 5294 });
  }, 90_000);

  afterAll(async () => {
    await stopServer(ctx);
  });

  it('universe is unavailable without point-in-time data', async () => {
    const res = await fetch(`${ctx.base}/api/v1/strategy/universe?market=CN`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.available).toBe(false);
    expect(body.meta.missing.length).toBeGreaterThan(0);
    expect(body.data.requirements.length).toBeGreaterThan(0);
  });

  it('candidates returns no fake list when data is missing', async () => {
    const res = await fetch(`${ctx.base}/api/v1/strategy/candidates?market=CN&template=quality`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.available).toBe(false);
    expect(body.data.candidates).toEqual([]);
    expect(body.data.eligibleCount).toBe(0);
  });

  it('single candidate also degrades explicitly', async () => {
    const res = await fetch(`${ctx.base}/api/v1/strategy/candidates/600519`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.available).toBe(false);
    expect(body.data.candidate).toBeNull();
  });
});
