import { describe, expect, it } from 'vitest';
import { computeSellableQuantity, computeTRoundPnl, validateTPlan } from '../../src/core/portfolio/tradeT';

describe('computeSellableQuantity', () => {
  it('A 股从总持仓扣除今日买入、冻结与挂卖', () => {
    expect(computeSellableQuantity({ total: 1000, todayBuys: 300, frozen: 100, pendingSell: 50 })).toBe(550);
  });

  it('不会出现负数可卖', () => {
    expect(computeSellableQuantity({ total: 100, todayBuys: 200, frozen: 0, pendingSell: 0 })).toBe(0);
  });
});

describe('computeTRoundPnl', () => {
  it('净收益扣除费用与滑点', () => {
    const result = computeTRoundPnl({ buyPrice: 10, sellPrice: 10.5, quantity: 1000, fees: 20, slippageBps: 5 });
    expect(result.gross).toBeCloseTo(500);
    expect(result.costs).toBeGreaterThan(20);
    expect(result.net).toBeCloseTo(500 - result.costs);
    expect(result.perShare).toBeCloseTo(result.net / 1000);
  });
});

describe('validateTPlan', () => {
  it('A 股按 100 股整手，且数量不能超过可卖底仓', () => {
    const result = validateTPlan({
      market: 'CN',
      side: 'buy_first',
      sellable: 550,
      buyPrice: 10,
      sellPrice: 10.5,
      quantity: 550,
      fees: 10,
    });
    expect(result.quantity).toBe(500);
    expect(result.problems).toEqual([]);
    expect(result.complete).toBe(true);
  });

  it('无底仓时明确拒绝', () => {
    const result = validateTPlan({
      market: 'CN',
      side: 'sell_first',
      sellable: 0,
      buyPrice: 10,
      sellPrice: 10.5,
      quantity: 100,
      fees: 10,
    });
    expect(result.problems.join('')).toContain('没有可卖底仓');
    expect(result.complete).toBe(false);
  });

  it('先买后卖时校验可用现金', () => {
    const result = validateTPlan({
      market: 'US',
      side: 'buy_first',
      sellable: 100,
      buyPrice: 100,
      sellPrice: 101,
      quantity: 10,
      fees: 1,
      availableCash: 500,
    });
    expect(result.problems.join('')).toContain('可用现金不足');
  });

  it('美股按整数股，数量超过可卖也拒绝', () => {
    const result = validateTPlan({
      market: 'US',
      side: 'sell_first',
      sellable: 5,
      buyPrice: 100,
      sellPrice: 101,
      quantity: 6,
      fees: 1,
    });
    expect(result.quantity).toBe(6);
    expect(result.problems.join('')).toContain('超过可卖底仓');
  });
});
