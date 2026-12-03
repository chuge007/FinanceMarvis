import { describe, expect, it } from 'vitest';
import { evaluateWatchCondition } from '../../src/core/market/watchlist';
import { detectIntradayAnomalies } from '../../src/stores/useAlertStore';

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

  it('成交量突破按阈值判断，缺成交量时不触发', () => {
    expect(evaluateWatchCondition({ condition: 'volume_spike', targetValue: 800 }, quote()).state).toBe('triggered');
    const missing = evaluateWatchCondition({ condition: 'volume_spike', targetValue: 800 }, quote({ volume: null }));
    expect(missing.state).toBe('unknown');
    expect(missing.reason).toContain('成交量');
  });

  it('成交量阈值缺省时用均量基准', () => {
    expect(evaluateWatchCondition({ condition: 'volume_spike', targetValue: 0 }, quote({ avgVolume: 900 })).state).toBe('triggered');
    expect(evaluateWatchCondition({ condition: 'volume_spike', targetValue: 0 }, quote()).state).toBe('unknown');
  });

  it('RSI 超买/超卖按传入的指标值判断', () => {
    const rsiQuote = quote({ rsi: 72 });
    expect(evaluateWatchCondition({ condition: 'rsi_overbought', targetValue: 70 }, rsiQuote).state).toBe('triggered');
    expect(evaluateWatchCondition({ condition: 'rsi_oversold', targetValue: 30 }, rsiQuote).state).toBe('waiting');
    expect(
      evaluateWatchCondition({ condition: 'rsi_oversold', targetValue: 30 }, quote({ rsi: 26 })).state,
    ).toBe('triggered');
  });

  it('指标历史不足时明确 unknown，不假装触发', () => {
    const noRsi = evaluateWatchCondition({ condition: 'rsi_overbought', targetValue: 70 }, quote());
    expect(noRsi.state).toBe('unknown');
    expect(noRsi.reason).toContain('指标所需历史不足');
    const noMa = evaluateWatchCondition({ condition: 'ma_cross', targetValue: 0 }, quote());
    expect(noMa.state).toBe('unknown');
    expect(noMa.reason).toContain('指标所需历史不足');
  });

  it('均线金叉要求上一周期未金叉且当前快线上穿慢线', () => {
    const cross = quote({ maFast: 11, maSlow: 10, prevMaFast: 9, prevMaSlow: 10 });
    expect(evaluateWatchCondition({ condition: 'ma_cross', targetValue: 0 }, cross).state).toBe('triggered');
    const noCross = quote({ maFast: 11, maSlow: 10, prevMaFast: 10.5, prevMaSlow: 10 });
    expect(evaluateWatchCondition({ condition: 'ma_cross', targetValue: 0 }, noCross).state).toBe('waiting');
  });
});

describe('detectIntradayAnomalies', () => {
  it('数据不可得时不生成异动', () => {
    expect(detectIntradayAnomalies(null, null)).toEqual([]);
  });

  it('宽度急缩与上涨板块资金流出生成结构化事件', () => {
    const items = detectIntradayAnomalies(
      { available: true, up: 4, down: 20, asOf: '2026-12-02 10:30:00' },
      {
        available: true,
        asOf: '2026-12-02 10:30:00',
        rows: [
          { name: '银行', changePct: 2.1, mainNetInflow: -5 },
          { name: '证券', changePct: 1.6, mainNetInflow: -3 },
        ],
      },
    );
    expect(items.map((i) => i.id)).toContain('intraday:breadth:shrink:2026-12-02 10:30:00');
    expect(items.some((i) => i.title.includes('主力净流出'))).toBe(true);
    expect(items.every((i) => i.category === 'market')).toBe(true);
  });
});
