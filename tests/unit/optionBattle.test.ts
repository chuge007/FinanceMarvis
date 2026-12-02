import { describe, expect, it } from 'vitest';
import { analyzeOptionBattle, impliedVol, type OptionChainData, type OptionContract } from '../../src/core/market/optionBattle';

const now = Date.now();
const expiryTs = Math.floor((now + 2 * 86_400_000) / 1000);
const expiryDate = new Date(expiryTs * 1000).toISOString().slice(0, 10);

function contract(strike: number, oi: number, volume: number, iv: number, side: 'call' | 'put'): OptionContract {
  const mid = side === 'call' ? 4 : 3.5;
  return {
    strike,
    last: mid,
    bid: mid - 0.1,
    ask: mid + 0.1,
    volume,
    openInterest: oi,
    iv,
    itm: false,
    expiration: expiryTs,
  };
}

function chain(oiReliable = true): OptionChainData {
  const strikes = [90, 95, 100, 105, 110];
  const callOi = [100, 200, 400, 600, 100];
  const putOi = [50, 500, 400, 200, 80];
  return {
    symbol: 'TEST',
    quote: { spot: 100, time: new Date(now).toISOString() },
    expirations: [{
      timestamp: expiryTs,
      date: expiryDate,
      calls: strikes.map((k, i) => contract(k, oiReliable ? callOi[i] : 0, 100 + i * 10, 0.3, 'call')),
      puts: strikes.map((k, i) => contract(k, oiReliable ? putOi[i] : 0, 80 + i * 10, 0.37, 'put')),
    }],
    asOf: new Date(now).toISOString(),
    fetchedAt: new Date(now).toISOString(),
    source: 'nasdaq-options',
    oiReliable,
  };
}

describe('option battle', () => {
  it('计算 max pain、call/put 墙与 ATM 跨式', () => {
    const out = analyzeOptionBattle(chain());
    expect(out.available).toBe(true);
    expect(out.spot).toBe(100);
    expect(out.maxPain).toBe(100);
    expect(out.walls.call?.strike).toBe(105);
    expect(out.walls.put?.strike).toBe(95);
    expect(out.walls.basis).toBe('oi');
    expect(out.expectedMove?.pct).toBeGreaterThan(0);
    expect(out.totals.pcOi).toBeCloseTo(1230 / 1400, 4);
    expect(out.signals.some((s) => s.id === 'call-wall')).toBe(true);
    expect(out.signals.some((s) => s.id === 'put-wall')).toBe(true);
    expect(out.signals.some((s) => s.id === 'skew')).toBe(true);
    expect(out.levels.map((l) => l.kind)).toContain('spot');
  });

  it('OI 不可靠时退回成交量，不编造 max pain', () => {
    const out = analyzeOptionBattle(chain(false));
    expect(out.available).toBe(true);
    expect(out.walls.basis).toBe('volume');
    expect(out.maxPain).toBeNull();
    expect(out.dataQuality).toContain('OI 不可靠');
    expect(out.walls.call ?? out.walls.put).toBeTruthy();
  });

  it('IV 反解在合理区间', () => {
    const iv = impliedVol('call', 5, 100, 100, 30 / 365);
    expect(iv).not.toBeNull();
    expect(iv!).toBeGreaterThan(0.05);
    expect(iv!).toBeLessThan(2);
  });
});
