import { describe, expect, it } from 'vitest';
import { computePositionSize } from '../../src/core/risk/positionSizing';
import { computeNavRisk, riskContributionProxy } from '../../src/core/risk/portfolioRisk';

describe('position sizing', () => {
  it('按风险预算和止损给出可执行股数并受单票上限约束', () => {
    const out = computePositionSize({
      equity: 1_000_000,
      maxLossPct: 1,
      entry: 100,
      stop: 95,
      maxSinglePositionPct: 25,
      lotSize: 100,
    });
    expect(out.ok).toBe(true);
    expect(out.riskBudget).toBe(10_000);
    expect(out.riskPerShare).toBe(5);
    expect(out.shares).toBe(2000);
    expect(out.notional).toBe(200_000);
    expect(out.heatAfterPct).toBeNull();
  });

  it('相关性高时折减预算，止损过近时给警告', () => {
    const out = computePositionSize({
      equity: 1_000_000,
      maxLossPct: 1,
      entry: 100,
      stop: 99.5,
      atr: 3,
      correlationToPortfolio: 0.9,
      currentHeatPct: 4,
      lotSize: 100,
    });
    expect(out.ok).toBe(true);
    expect(out.riskBudget).toBeLessThan(10_000);
    expect(out.warnings.some((w) => w.includes('相关性'))).toBe(true);
    expect(out.warnings.some((w) => w.includes('止损距离'))).toBe(true);
    expect(out.heatAfterPct).not.toBeNull();
  });

  it('输入不合法时明确拒绝，不返回假数量', () => {
    const out = computePositionSize({ equity: 100, maxLossPct: 1, entry: 100, stop: 100 });
    expect(out.ok).toBe(false);
    expect(out.shares).toBeNull();
    expect(out.reason).toContain('止损');
  });
});

describe('portfolio NAV risk', () => {
  it('计算总收益、最大回撤、波动与样本不足原因', () => {
    const nav = [
      { date: '2026-01-01', value: 100 },
      { date: '2026-01-02', value: 110 },
      { date: '2026-01-03', value: 99 },
      { date: '2026-01-06', value: 105 },
    ];
    const out = computeNavRisk(nav);
    expect(out.count).toBe(4);
    expect(out.totalReturnPct).toBeCloseTo(5, 5);
    expect(out.maxDrawdownPct).toBeCloseTo(10, 5);
    expect(out.annVolPct).not.toBeNull();
    expect(out.unavailable.some((u) => u.includes('Sharpe'))).toBe(true);
  });

  it('样本不足时回撤/波动不编造', () => {
    const out = computeNavRisk([{ date: '2026-01-01', value: 100 }]);
    expect(out.totalReturnPct).toBeNull();
    expect(out.unavailable.length).toBeGreaterThan(0);
  });

  it('风险贡献代理 = 权重 × 波动，缺波动写 null', () => {
    const rows = riskContributionProxy(
      [{ symbol: 'A', weight: 20 }, { symbol: 'B', weight: 10 }],
      { A: 30, B: null },
    );
    expect(rows[0].contribution).toBeCloseTo(6, 5);
    expect(rows[1].contribution).toBeNull();
  });
});
