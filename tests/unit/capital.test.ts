import { describe, expect, it } from 'vitest';
import { observationsFor } from '../../server/jobs/capital.mjs';

describe('capital observations', () => {
  it('行业资金按行业归档，不合成单一分数', () => {
    const rows = observationsFor('cn:sector-flow', {
      available: true,
      asOf: '2026-12-01',
      rows: [
        { name: '电子', changePct: 1.2, mainNetInflow: 10.5 },
        { name: '银行', changePct: -0.3, mainNetInflow: -4.2 },
      ],
    }, Date.parse('2026-12-01T10:00:00Z'));
    expect(rows).toHaveLength(2);
    expect(rows[0].market).toBe('CN');
    expect(rows[0].scope).toBe('sector');
    expect(rows[0].metric).toBe('main_net_inflow');
    expect(rows[0].quality).toBe('real');
    expect(rows[0].asOf).toBe('2026-12-01');
  });

  it('宽度按市场级指标归档', () => {
    const rows = observationsFor('cn:breadth', { up: 28, down: 3, flat: 0, asOf: '2026-12-01' }, Date.now());
    expect(rows.map((r) => r.metric).sort()).toEqual(['breadth_down', 'breadth_flat', 'breadth_up']);
    expect(rows.every((r) => r.scope === 'market')).toBe(true);
  });

  it('COT 保持参与者和周度口径', () => {
    const rows = observationsFor('positioning:cot', {
      markets: { spx: { label: '标普500', date: '2026-11-17', netRatio: -0.045 } },
    }, Date.now());
    expect(rows).toHaveLength(1);
    expect(rows[0].scope).toBe('participant');
    expect(rows[0].period).toBe('weekly');
    expect(rows[0].unit).toBe('%');
    expect(rows[0].value).toBeCloseTo(-4.5, 3);
  });

  it('不可用快照不归档', () => {
    expect(observationsFor('cn:breadth', { available: false }, Date.now())).toEqual([]);
  });

  it('期权持仓与成交分品种归档，存量/流量分开', () => {
    const rows = observationsFor('us:options-sentiment', {
      available: true,
      asOf: '2026-11-30',
      ratios: { 'TOTAL P/C': 0.89 },
      categories: {
        total: { label: '全市场', callOi: 389, putOi: 291, callVolume: 7, putVolume: 6, pcOi: 0.748, pcVolume: 0.895 },
        equity: { label: '股票期权', callOi: 269, putOi: 169, callVolume: 2, putVolume: 1, pcOi: 0.628, pcVolume: 0.566 },
      },
    }, Date.now());
    const oi = rows.filter((r) => r.metric === 'put_call_oi');
    const vol = rows.filter((r) => r.metric === 'put_call_volume');
    expect(oi).toHaveLength(2);
    expect(vol).toHaveLength(2);
    expect(oi.every((r) => r.category === 'holding')).toBe(true);
    expect(vol.every((r) => r.category === 'flow')).toBe(true);
    expect(rows.find((r) => r.subjectId === 'total' && r.metric === 'put_call_oi')?.value).toBeCloseTo(0.748, 3);
  });

  it('两融只归档最新交易日，融资/融券分开', () => {
    const rows = observationsFor('cn:margin-summary', {
      available: true,
      asOf: '2026-11-30',
      rows: [
        { date: '2026-11-27', financingBalance: 21000, shortBalance: 290, financingNetBuy: 10, shortNetSell: 1, leverageRatio: 2.3 },
        { date: '2026-11-30', financingBalance: 21700, shortBalance: 300, financingNetBuy: 15, shortNetSell: 2, leverageRatio: 2.41 },
      ],
    }, Date.now());
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.asOf === '2026-11-30')).toBe(true);
    expect(rows.find((r) => r.metric === 'financing_balance')?.value).toBe(21700);
    expect(rows.find((r) => r.metric === 'short_balance')?.value).toBe(300);
    expect(rows.find((r) => r.metric === 'margin_leverage_ratio')?.unit).toBe('%');
  });
});
