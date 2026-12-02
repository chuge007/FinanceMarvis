import { describe, expect, it } from 'vitest';
import { positionMetrics, realizedPnl, summarizePortfolio } from '../../src/core/portfolio/valuation';
import type { ResolvedQuote } from '../../src/services/marketPrice';

const quote = (overrides: Partial<ResolvedQuote> = {}): ResolvedQuote => ({
  symbol: 'TEST',
  market: 'CN',
  price: 11,
  previousClose: 10.5,
  changePct: 4.76,
  currency: 'CNY',
  asOf: '2026-11-30',
  source: 'fixture',
  stale: false,
  missing: [],
  kind: 'snapshot',
  ...overrides,
});

describe('positionMetrics', () => {
  it('行情缺失时使用手工估值，并明确当日盈亏不可得', () => {
    const m = positionMetrics({ quantity: 100, avgCost: 10, manualPrice: 12, priceMode: 'auto', quote: null });
    expect(m.price).toBe(12);
    expect(m.marketValue).toBe(1200);
    expect(m.pnl).toBe(200);
    expect(m.dayPnL).toBeNull();
    expect(m.priceSource).toBe('manual');
  });

  it('有行情时计算市值、浮动盈亏和当日盈亏', () => {
    const m = positionMetrics({ quantity: 100, avgCost: 10, manualPrice: 12, priceMode: 'auto', quote: quote() });
    expect(m.price).toBe(11);
    expect(m.marketValue).toBe(1100);
    expect(m.dayPnL).toBe(50);
    expect(m.dayPnLPercent).toBeCloseTo(4.76, 1);
  });

  it('手工模式固定使用手工价，不把行情冒充手工估值', () => {
    const m = positionMetrics({ quantity: 10, avgCost: 10, manualPrice: 12, priceMode: 'manual', quote: quote() });
    expect(m.price).toBe(12);
    expect(m.priceSource).toBe('manual');
    expect(m.dayPnL).toBeNull();
  });

  it('缺上一收盘时当日盈亏不是 0', () => {
    const m = positionMetrics({
      quantity: 100,
      avgCost: 10,
      manualPrice: null,
      priceMode: 'auto',
      quote: quote({ previousClose: null }),
    });
    expect(m.dayPnL).toBeNull();
    expect(m.dayPnLPercent).toBeNull();
  });

  it('只有日线时不用上一交易日涨跌冒充当日盈亏', () => {
    const m = positionMetrics({
      quantity: 100,
      avgCost: 10,
      manualPrice: null,
      priceMode: 'auto',
      quote: quote({ kind: 'series' }),
    });
    expect(m.dayPnL).toBeNull();
    expect(m.missing.join('')).toContain('仅有日线');
  });
});

describe('summarizePortfolio', () => {
  it('所有持仓都有上一收盘时才给组合当日盈亏', () => {
    const s = summarizePortfolio({
      cash: 1000,
      positions: [
        { id: 'a', quantity: 100, avgCost: 10, manualPrice: null, priceMode: 'auto', quote: quote() },
        { id: 'b', quantity: 10, avgCost: 20, manualPrice: 21, priceMode: 'auto', quote: null },
      ],
    });
    expect(s.totalValue).toBe(1100 + 210);
    expect(s.dayPnL).toBeNull();
    expect(s.dayPnLUnavailable).toBe(true);
    expect(s.dayPnLUnavailableReason).toContain('1 条持仓');
  });

  it('没有持仓时当日盈亏为 null', () => {
    const s = summarizePortfolio({ cash: 1000, positions: [] });
    expect(s.dayPnL).toBeNull();
    expect(s.totalAssets).toBe(1000);
  });
});

describe('realizedPnl', () => {
  it('卖出已实现盈亏扣除费用', () => {
    expect(realizedPnl(12, 10, 100, 5)).toBe(195);
  });
});
