import { describe, expect, it } from 'vitest';
import { tradePerformance, linkDecisionsToTrades, type RealizedTradeLike } from '../../src/core/portfolio/performance';

const trade = (id: string, pnl: number, extra: Partial<RealizedTradeLike> = {}): RealizedTradeLike => ({
  id,
  type: 'sell',
  symbol: '600519',
  timestamp: Date.UTC(2026, 10, 20),
  realizedPnl: pnl,
  ...extra,
});

describe('tradePerformance', () => {
  it('样本不足时不下胜率结论', () => {
    const p = tradePerformance([trade('t1', 100), trade('t2', -50)]);
    expect(p.closedTrades).toBe(2);
    expect(p.insufficient).toBe(true);
    expect(p.note).toContain('少于');
  });

  it('按已实现盈亏计算胜率、盈亏比与期望值', () => {
    const p = tradePerformance([
      trade('t1', 100), trade('t2', 200), trade('t3', -50),
      trade('t4', -50), trade('t5', 0),
    ]);
    expect(p.closedTrades).toBe(5);
    expect(p.wins).toBe(2);
    expect(p.losses).toBe(2);
    expect(p.flat).toBe(1);
    expect(p.winRate).toBeCloseTo(40, 5);
    expect(p.profitFactor).toBeCloseTo(3, 5);
    expect(p.expectancy).toBeCloseTo(40, 5);
    expect(p.insufficient).toBe(false);
  });

  it('忽略买入流水和没有已实现盈亏的记录', () => {
    const p = tradePerformance([
      { ...trade('b1', 0), type: 'buy', realizedPnl: undefined },
      { ...trade('s1', undefined as unknown as number), realizedPnl: undefined },
    ]);
    expect(p.closedTrades).toBe(0);
    expect(p.winRate).toBeNull();
  });
});

describe('linkDecisionsToTrades', () => {
  it('优先用 planId 精确关联', () => {
    const linked = linkDecisionsToTrades(
      [{ id: 'd1', planId: 'p1', object: '600519', createdAt: '2026-11-01T00:00:00Z' }],
      [{ ...trade('t1', 10), planId: 'p1', symbol: '000001' }],
    );
    expect(linked[0].trades).toHaveLength(1);
    expect(linked[0].isInferred).toBe(false);
  });

  it('无 planId 时按同标的 30 天内推断关联并标记', () => {
    const linked = linkDecisionsToTrades(
      [{ id: 'd2', object: '600519', createdAt: '2026-11-01T00:00:00Z' }],
      [
        trade('t2', 10, { timestamp: Date.UTC(2026, 10, 10) }),
        trade('t3', 10, { timestamp: Date.UTC(2026, 8, 1) }),
      ],
    );
    expect(linked[0].trades).toHaveLength(1);
    expect(linked[0].isInferred).toBe(true);
  });
});
