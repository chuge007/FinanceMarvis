import { describe, expect, it } from 'vitest';
import { evaluateWatchCondition } from '../../src/core/market/watchlist';

const quote = (overrides = {}) => ({
  price: 10,
  changePct: 2,
  volume: 1000,
  asOf: '2026-11-30',
  stale: false,
  missing: [] as string[],
  ...overrides,
});

describe('evaluateWatchCondition', () => {
  it('价格突破触发', () => {
    const r = evaluateWatchCondition({ condition: 'price_above', targetValue: 9.5 }, quote());
    expect(r.state).toBe('triggered');
    expect(r.currentValue).toBe(10);
  });

  it('价格跌破触发', () => {
    const r = evaluateWatchCondition({ condition: 'price_below', targetValue: 10.5 }, quote());
    expect(r.state).toBe('triggered');
  });

  it('涨幅条件按百分比判断', () => {
    const r = evaluateWatchCondition({ condition: 'change_above', targetValue: 1.5 }, quote());
    expect(r.state).toBe('triggered');
    const waiting = evaluateWatchCondition({ condition: 'change_above', targetValue: 3 }, quote());
    expect(waiting.state).toBe('waiting');
  });

  it('陈旧/缺失时不触发', () => {
    expect(evaluateWatchCondition({ condition: 'price_above', targetValue: 1 }, quote({ stale: true })).state).toBe('unknown');
    expect(evaluateWatchCondition({ condition: 'price_above', targetValue: 1 }, quote({ price: null })).state).toBe('unknown');
  });

  it('冷却期内不重复触发', () => {
    const now = Date.now();
    const r = evaluateWatchCondition(
      { condition: 'price_above', targetValue: 9, cooldownMinutes: 30, lastTriggeredAt: now - 5 * 60_000 },
      quote(),
      now,
    );
    expect(r.state).toBe('waiting');
    expect(r.reason).toContain('冷却');
  });

  it('未接入的指标条件不假装可评估', () => {
    expect(evaluateWatchCondition({ condition: 'rsi_overbought', targetValue: 70 }, quote()).state).toBe('unknown');
  });
});
