import { describe, expect, it } from 'vitest';
import { coverageOf, isEligible, scoreTemplate } from '../../server/compute/stockSelection.mjs';

function row(symbol, overrides = {}) {
  return {
    symbol,
    name: symbol,
    market: 'CN',
    asOf: '2026-12-01',
    listed: true,
    isST: false,
    suspended: false,
    listedDays: 500,
    adv: 20_000_000,
    revenue: 100,
    netProfit: 20,
    roe: 15,
    grossMargin: 40,
    debtRatio: 35,
    pe: 18,
    pb: 2.5,
    marketCap: 50_000_000_000,
    operatingCashFlow: 30,
    profitGrowth: 10,
    ...overrides,
  };
}

describe('stockSelection', () => {
  it('coverage counts missing fields and never treats null as zero', () => {
    const coverage = coverageOf(row('A', { roe: null, operatingCashFlow: null }));
    expect(coverage.available).toBe(5);
    expect(coverage.required).toBe(7);
    expect(coverage.missing).toEqual(['roe', 'operatingCashFlow']);
  });

  it('excludes ST, suspended, low liquidity and low coverage', () => {
    expect(isEligible(row('ST', { isST: true })).exclusions).toContain('ST/风险警示');
    expect(isEligible(row('HALT', { suspended: true })).exclusions).toContain('停牌');
    expect(isEligible(row('THIN', { adv: 1000 })).exclusions).toContain('流动性不足');
    expect(isEligible(row('LOW', { roe: null, operatingCashFlow: null, profitGrowth: null })).exclusions.join('')).toContain('财务覆盖不足');
  });

  it('ranks only eligible rows, by transparent factor z, not a composite score', () => {
    const result = scoreTemplate([
      row('HIGH', { roe: 25, grossMargin: 55, debtRatio: 20, netProfit: 40 }),
      row('LOW', { roe: 8, grossMargin: 20, debtRatio: 60, netProfit: 8 }),
      row('ST', { isST: true, roe: 99 }),
      row('MISSING', { revenue: null, netProfit: null, pe: null }),
    ], 'quality');

    expect(result.eligibleCount).toBe(2);
    expect(result.candidates.find((c: any) => c.symbol === 'ST').eligible).toBe(false);
    expect(result.candidates.find((c: any) => c.symbol === 'MISSING').eligible).toBe(false);
    const high = result.candidates.find((c: any) => c.symbol === 'HIGH');
    const low = result.candidates.find((c: any) => c.symbol === 'LOW');
    expect(high.rank).toBe(1);
    expect(low.rank).toBe(2);
    expect(high).not.toHaveProperty('score');
    expect(result.rankBasis).toContain('不是“综合看好分”');
  });

  it('missing factor gets null z, not zero', () => {
    const result = scoreTemplate([
      row('A', { roe: 20 }),
      row('B', { roe: null }),
    ], 'quality');
    const b = result.candidates.find((c: any) => c.symbol === 'B');
    const roe = b.factors.find((f: any) => f.id === 'roe');
    expect(roe.raw).toBeNull();
    expect(roe.z).toBeNull();
    expect(roe.note).toContain('不记 0 分');
  });
});
