import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 5289;
const BASE = `http://127.0.0.1:${PORT}`;
let child = null;
let dataDir = '';

async function waitForServer(timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/__marvis_ping`);
      if (res.ok) return;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('test server did not start');
}

async function put(kind, id, payload, expectedUpdatedAt) {
  return fetch(`${BASE}/api/v1/workspace/${kind}/${id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ payload, expectedUpdatedAt }),
  });
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(process.cwd(), '.tmp-test-workspace-'));
  child = spawn(process.execPath, ['server/index.mjs'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(PORT),
      MARVIS_DATA_DIR: dataDir,
      MARVIS_DB_DRIVER: 'jsonl',
      MARVIS_PROFILE: 'lean',
      MARVIS_NO_BACKFILL: '1',
    },
    stdio: 'ignore',
  });
  await waitForServer();
}, 90_000);

afterAll(async () => {
  if (child) {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 500));
    try {
      child.kill('SIGKILL');
    } catch {
      /* 已退出 */
    }
  }
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* Windows 偶发占用，测试临时目录可保留 */
  }
});

describe('workspace API', () => {
  it('creates, versions and rejects stale writes with 409', async () => {
    const first = await put('position', 'pos_test_1', {
      symbol: 'TEST',
      quantity: 100,
      avgCost: 10,
      manualPrice: 12,
      priceMode: 'auto',
      market: 'CN',
      currency: 'CNY',
    }, 0);
    expect(first.status).toBe(200);
    const created = await first.json();
    expect(created.data.payload.schemaVersion).toBe(1);
    const version = created.data.updatedAt;
    expect(version).toBeGreaterThan(0);

    const stale = await put('position', 'pos_test_1', { symbol: 'TEST', quantity: 200, avgCost: 10 }, 0);
    expect(stale.status).toBe(409);
    const staleBody = await stale.json();
    expect(staleBody.error.code).toBe('CONFLICT');
    expect(staleBody.error.detail.current.id).toBe('pos_test_1');

    const updated = await put('position', 'pos_test_1', {
      symbol: 'TEST',
      quantity: 200,
      avgCost: 10,
      manualPrice: 12,
      priceMode: 'auto',
      market: 'CN',
      currency: 'CNY',
    }, version);
    expect(updated.status).toBe(200);
    const body = await updated.json();
    expect(body.data.updatedAt).toBeGreaterThan(version);

    const list = await fetch(`${BASE}/api/v1/workspace/position`).then((r) => r.json());
    expect(list.data.items).toHaveLength(1);
    expect(list.data.items[0].payload.quantity).toBe(200);
  });

  it('imports old payloads and adds schemaVersion', async () => {
    const res = await fetch(`${BASE}/api/v1/workspace/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        items: [
          { kind: 'watchlist', id: 'watch_test_1', payload: { symbol: 'TEST', condition: 'price_above', targetValue: 10 } },
          { kind: 'profile', id: 'profile.default', payload: { profile: { riskScore: 50 } } },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.written).toBe(2);
    expect(body.data.rejected).toEqual([]);

    const watch = await fetch(`${BASE}/api/v1/workspace/watchlist`).then((r) => r.json());
    expect(watch.data.items[0].payload.schemaVersion).toBe(1);
    const profile = await fetch(`${BASE}/api/v1/workspace/profile`).then((r) => r.json());
    expect(profile.data.items[0].payload.schemaVersion).toBe(1);
  });

  it('exports all workspace kinds', async () => {
    const res = await fetch(`${BASE}/api/v1/workspace`);
    expect(res.status).toBe(200);
    const body = await res.json();
    const kinds = new Set(body.data.items.map((i) => i.kind));
    expect(kinds.has('position')).toBe(true);
    expect(kinds.has('watchlist')).toBe(true);
    expect(kinds.has('profile')).toBe(true);
  });

  it('serves capital observations with an explicit empty state', async () => {
    const res = await fetch(`${BASE}/api/v1/capital?market=CN&scope=sector`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data.rows)).toBe(true);
    expect(body.meta.missing).toContain('尚未积累资金/筹码观测');
  });

  it('exports and re-imports a backup without losing kinds', async () => {
    const exported = await fetch(`${BASE}/api/v1/workspace`).then((r) => r.json());
    const items = exported.data.items;
    expect(items.length).toBeGreaterThan(0);
    const res = await fetch(`${BASE}/api/v1/workspace/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items, replace: true }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.written).toBe(items.length);
    const after = await fetch(`${BASE}/api/v1/workspace`).then((r) => r.json());
    expect(new Set(after.data.items.map((i) => `${i.kind}:${i.id}`))).toEqual(new Set(items.map((i) => `${i.kind}:${i.id}`)));
  });

  it('backtest targets exclude rates and amount-like series', async () => {
    const targets = await fetch(`${BASE}/api/v1/strategy/targets`).then((r) => r.json());
    expect(targets.data.targets.length).toBeGreaterThan(0);
    for (const target of targets.data.targets) {
      expect(target.unit).toMatch(/^(美元|元|港元|点|usd|cny|hkd|usdt)(\/.*)?$/i);
      expect(target.dataset).not.toMatch(/fund-nav/i);
    }
    const rejected = await fetch(`${BASE}/api/v1/strategy/backtest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ engine: 'ma-cross', seriesId: 'fred:DGS10', fast: 10, slow: 30 }),
    });
    expect(rejected.status).toBe(400);
  });
});
