import { describe, expect, it } from 'vitest';
import { computeTradePlan } from '../../src/core/portfolio/tradePlan';

describe('computeTradePlan', () => {
  it('A 股按 100 股整手并扣除费用计算净盈亏比', () => {
    const r = computeTradePlan({
      entry: 100,
      stop: 90,
      target: 120,
      fees: 10,
      riskBudget: 2000,
      availableCash: 200000,
      totalAssets: 200000,
      market: 'CN',
    });
    expect(r.problems).toEqual([]);
    expect(r.riskPerUnit).toBe(10);
    expect(r.qty).toBe(200);
    expect(r.maxLoss).toBe(2010);
    expect(r.netRR).toBeCloseTo(1.985, 3);
    expect(r.breakevenWin).toBeCloseTo(0.335, 3);
  });

  it('美股按整数股', () => {
    const r = computeTradePlan({
      entry: 100,
      stop: 95,
      target: 110,
      fees: 1,
      riskBudget: 55,
      availableCash: 10000,
      totalAssets: 50000,
      market: 'US',
    });
    expect(r.qty).toBe(11);
    expect(r.netRR).toBeCloseTo(1.95, 2);
  });

  it('缺止损/目标时不生成数量', () => {
    const r = computeTradePlan({
      entry: 100,
      stop: null,
      target: null,
      fees: 0,
      riskBudget: 1000,
      availableCash: 10000,
      totalAssets: 50000,
      market: 'CN',
    });
    expect(r.complete).toBe(false);
    expect(r.qty).toBeNull();
    expect(r.problems.join('')).toContain('止损');
  });

  it('现金不足时不生成建议数量', () => {
    const r = computeTradePlan({
      entry: 100,
      stop: 90,
      target: 120,
      fees: 0,
      riskBudget: 1000,
      availableCash: 0,
      totalAssets: 100000,
      market: 'CN',
    });
    expect(r.qty).toBeNull();
    expect(r.complete).toBe(false);
  });

  it('行业剩余额度与流动性容量会压低数量', () => {
    const sector = computeTradePlan({
      entry: 100,
      stop: 90,
      target: 120,
      fees: 0,
      riskBudget: 10000,
      availableCash: 100000,
      totalAssets: 100000,
      market: 'US',
      sectorRemaining: 1500,
    });
    expect(sector.qtyBySector).toBe(15);
    expect(sector.qty).toBe(15);

    const liquidity = computeTradePlan({
      entry: 100,
      stop: 90,
      target: 120,
      fees: 0,
      riskBudget: 10000,
      availableCash: 100000,
      totalAssets: 100000,
      market: 'US',
      liquidityCap: 1200,
    });
    expect(liquidity.qtyByLiquidity).toBe(12);
    expect(liquidity.qty).toBe(12);
  });

  it('行业额度耗尽时明确报错且不生成数量', () => {
    const r = computeTradePlan({
      entry: 100,
      stop: 90,
      target: 120,
      fees: 0,
      riskBudget: 1000,
      availableCash: 100000,
      totalAssets: 100000,
      market: 'US',
      sectorRemaining: 0,
    });
    expect(r.problems.join('')).toContain('行业剩余额度不足');
    expect(r.qty).toBeNull();
  });

  it('滑点进入净盈亏比，不藏成本', () => {
    const base = computeTradePlan({
      entry: 100,
      stop: 90,
      target: 120,
      fees: 0,
      riskBudget: 1000,
      availableCash: 100000,
      totalAssets: 100000,
      market: 'US',
    });
    const slipped = computeTradePlan({
      entry: 100,
      stop: 90,
      target: 120,
      fees: 0,
      slippageBps: 100,
      riskBudget: 1000,
      availableCash: 100000,
      totalAssets: 100000,
      market: 'US',
    });
    expect(slipped.slippageCost).toBeGreaterThan(0);
    expect(slipped.netRR).toBeLessThan(base.netRR as number);
  });
});
