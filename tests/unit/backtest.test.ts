import { describe, expect, it } from 'vitest';
import { runMaCross } from '../../server/compute/backtest.mjs';

function points(n = 140) {
  return Array.from({ length: n }, (_, i) => ({
    date: new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10),
    value: 100 + i * 0.15 + Math.sin(i / 4) * 4,
  }));
}

describe('runMaCross', () => {
  it('扣成本后的净收益不高于毛收益，并给出样本内外与基准', () => {
    const run = runMaCross(points(), {
      fast: 5,
      slow: 20,
      feeBps: 3,
      slippageBps: 2,
      trainRatio: 0.7,
    });
    expect(run.insufficient).toBeUndefined();
    expect(run.costs.perSideBps).toBe(5);
    expect(run.totalReturn).toBeLessThanOrEqual(run.grossTotalReturn);
    expect(run.benchmark.totalReturn).toBeTypeOf('number');
    expect(run.sample.inSample).not.toBeNull();
    expect(run.sample.outOfSample).not.toBeNull();
    expect(run.equity.length).toBe(run.days + 1);
    expect(run.assumptions.execution).toContain('t+1');
  });

  it('零成本时净收益与毛收益一致', () => {
    const run = runMaCross(points(), { fast: 5, slow: 20, feeBps: 0, slippageBps: 0 });
    expect(run.totalReturn).toBeCloseTo(run.grossTotalReturn, 8);
    expect(run.costs.transitions).toBeGreaterThan(0);
  });

  it('信号在 t 日收盘产生，成交在 t+1 日收盘，不占用信号当日收益', () => {
    const pts = Array.from({ length: 120 }, (_, i) => ({
      date: new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10),
      value: i < 40 ? 100 : 100 + (i - 39) * 2,
    }));
    const values = pts.map((p) => p.value);
    const sma = (i: number, n: number) =>
      i + 1 < n ? null : values.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n;
    let cross = -1;
    for (let i = 1; i < values.length; i += 1) {
      const pf = sma(i - 1, 5);
      const ps = sma(i - 1, 20);
      const cf = sma(i, 5);
      const cs = sma(i, 20);
      if (pf != null && ps != null && cf != null && cs != null && pf <= ps && cf > cs) {
        cross = i;
        break;
      }
    }
    expect(cross).toBeGreaterThan(0);
    const run = runMaCross(pts, { fast: 5, slow: 20, feeBps: 0, slippageBps: 0 });
    expect(run.assumptions.sameBar).toBe(false);
    expect(run.assumptions.tPlusOne).toBe(true);
    expect(run.tradesLog[0].entryDate).toBe(pts[cross + 1].date);
  });

  it('样本不足时明确返回 insufficient', () => {
    const run = runMaCross(points(10), { fast: 5, slow: 20 });
    expect(run.insufficient).toBe(true);
    expect(run.totalReturn).toBeUndefined();
  });
});
