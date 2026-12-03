import { describe, expect, it } from 'vitest';
import { normalizeAsOf, quoteFromSeries, quoteFromSnapshot } from '../../src/services/marketPrice';

const NOW = Date.UTC(2026, 11, 1, 10, 0, 0);

describe('quoteFromSeries', () => {
  it('使用最后两个点计算现价、上一收盘和涨跌幅', () => {
    const q = quoteFromSeries(
      'TEST',
      'CN',
      [
        { date: '2026-11-30', value: 100 },
        { date: '2026-12-01', value: 102 },
      ],
      'fixture',
      NOW,
    );
    expect(q.price).toBe(102);
    expect(q.previousClose).toBe(100);
    expect(q.changePct).toBeCloseTo(2, 5);
    expect(q.missing).toEqual([]);
    expect(q.stale).toBe(false);
  });

  it('只有一个点时明确缺上一收盘', () => {
    const q = quoteFromSeries('TEST', 'CN', [{ date: '2026-11-30', value: 100 }], 'fixture', NOW);
    expect(q.price).toBe(100);
    expect(q.previousClose).toBeNull();
    expect(q.missing[0]).toContain('上一交易日');
  });

  it('没有点时返回 missing，不补价格', () => {
    const q = quoteFromSeries('TEST', 'CN', [], 'fixture', NOW);
    expect(q.price).toBeNull();
    expect(q.kind).toBe('missing');
  });

  it('过期日线标记陈旧', () => {
    const q = quoteFromSeries(
      'TEST',
      'CN',
      [
        { date: '2026-10-01', value: 100 },
        { date: '2026-10-02', value: 101 },
      ],
      'fixture',
      NOW,
    );
    expect(q.stale).toBe(true);
  });
});

describe('quoteFromSnapshot', () => {
  it('解析腾讯 14 位时间并保留上一收盘', () => {
    const asOf = '2026-12-01 10:32:45';
    const snapNow = Date.parse('2026-12-01T10:32:45') + 60_000;
    const q = quoteFromSnapshot(
      'cn:index:sh000300',
      'CN',
      { symbol: 'sh000300', price: 4087.31, prevClose: 4114.32, changePct: -0.66, asOf: '20261201103245' },
      'tencent-quote',
      snapNow,
    );
    expect(q.price).toBe(4087.31);
    expect(q.previousClose).toBe(4114.32);
    expect(q.asOf).toBe(asOf);
    expect(q.stale).toBe(false);
    expect(q.missing).toEqual([]);
  });

  it('快照超过 3 分钟即标记陈旧，不用于盘中决策', () => {
    const q = quoteFromSnapshot(
      'cn:index:sh000300',
      'CN',
      { symbol: 'sh000300', price: 4087.31, prevClose: 4114.32, asOf: '20261201100000' },
      'tencent-quote',
      Date.parse('2026-12-01T10:10:00'),
    );
    expect(q.stale).toBe(true);
  });

  it('快照缺上一收盘时不计算当日盈亏', () => {
    const q = quoteFromSnapshot('TEST', 'US', { price: 10, asOf: '2026-12-01 09:30:00' }, 'fixture', NOW);
    expect(q.previousClose).toBeNull();
    expect(q.missing.join('')).toContain('上一收盘');
  });
});

describe('normalizeAsOf', () => {
  it('统一 ISO 和空格格式', () => {
    expect(normalizeAsOf('2026-11-30T16:43:07Z')).toBe('2026-11-30 16:43:07');
    expect(normalizeAsOf('2026-11-30 16:43:07')).toBe('2026-11-30 16:43:07');
  });
});
