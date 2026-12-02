import { describe, expect, it } from 'vitest';
import {
  analyzeCN,
  analyzeUS,
  percentileOf,
  returnPct,
  type SeriesPointInput,
} from '../../src/core/market/capitalStructure';
import { parseOptionsPage } from '../../server/adapters/cboe.mjs';

function makeSeries(start: number, stepPct: number, n = 80, volume = 1_000_000): SeriesPointInput[] {
  let value = start;
  return Array.from({ length: n }, (_, i) => {
    if (i > 0) value = value * (1 + stepPct / 100);
    const d = new Date(Date.UTC(2026, 8, 1));
    d.setUTCDate(d.getUTCDate() + i);
    return { date: d.toISOString().slice(0, 10), value, extra: { volume } };
  });
}

describe('capital structure math', () => {
  it('百分位单调且忽略非法值', () => {
    const values = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(percentileOf(values, 1)).toBeCloseTo(6.25, 2);
    expect(percentileOf(values, 8)).toBeCloseTo(93.75, 2);
    expect(percentileOf([...values, NaN], 8)).toBeCloseTo(93.75, 2);
  });

  it('区间收益按交易日索引，不按自然日', () => {
    const points = makeSeries(100, 1, 22);
    expect(returnPct(points, 20)).toBeCloseTo((points[21].value / points[1].value - 1) * 100, 5);
    expect(returnPct(points, 100)).toBeNull();
  });
});

describe('A 股资金结构', () => {
  const bench = makeSeries(4000, -0.35, 80); // 下跌 20 日
  const small = makeSeries(6000, -0.15, 80);
  const growth = makeSeries(2500, 0.05, 80);

  it('识别杠杆逆势加仓，并给出应对规则', () => {
    const marginRows = Array.from({ length: 60 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 7, 1));
      d.setUTCDate(d.getUTCDate() + i);
      return {
        date: d.toISOString().slice(0, 10),
        financingBalance: 20000 + i * 40,
        shortBalance: 300 + i * 2,
        financingNetBuy: 15,
        shortNetSell: 0.2,
        leverageRatio: 2.3,
      };
    });
    const out = analyzeCN({
      sectorRows: [
        { name: '电子', changePct: 1.2, change5d: 3, change20d: 8, change60d: 12, mainNetInflow: -20, turnover: 1_000_000 },
        { name: '银行', changePct: -0.3, change5d: -4, change20d: -9, change60d: -5, mainNetInflow: 8, turnover: 500_000 },
        { name: '医药', changePct: 0.4, change5d: 0.5, change20d: 1, change60d: 2, mainNetInflow: 3, turnover: 300_000 },
      ],
      breadth: { up: 10, down: 20, flat: 1, total: 31, asOf: '2026-12-01' },
      activity: { data: { limitUp: 30, limitDown: 8, realLimitUp: 25, realLimitDown: 5, asOf: '2026-12-01' } },
      limitPool: {
        up: [{ code: '1', name: 'A', limitStreak: 4, sealAmount: 2e8, industry: '电子' }],
        down: [{ code: '2', name: 'B', limitStreak: 2, sealAmount: 1e8, industry: '医药' }],
      },
      margin: { available: true, rows: marginRows, asOf: '2026-12-01' },
      bench,
      small,
      growth,
    });

    expect(out.market).toBe('CN');
    expect(out.score).not.toBeNull();
    expect(out.score!).toBeGreaterThanOrEqual(0);
    expect(out.score!).toBeLessThanOrEqual(100);
    const contribSum = out.subIndices.reduce((sum, item) => sum + (item.contribution ?? 0), 0);
    expect(Math.abs(contribSum - ((out.score ?? 0) - 50))).toBeLessThan(0.5);
    expect(out.flowPulse.netInflow).toBeGreaterThan(0);
    expect(out.flowPulse.netOutflow).toBeGreaterThan(0);
    expect(out.flowPulse.bullBearRatio).not.toBeNull();
    expect(out.flowPulse.allFlows.length).toBeGreaterThan(0);
    expect(out.flowPulse.resonanceUp.length).toBeGreaterThan(0);
    expect(out.flowPulse.priceUpFlowOut.some((r) => r.name === '电子')).toBe(true);
    expect(out.margin?.financingChg20d).toBeGreaterThan(0);
    expect(out.margin?.financingNetBuy5d).toBe(75);
    expect(out.divergences.some((d) => d.id === 'margin-dip-buy')).toBe(true);
    expect(out.divergences.some((d) => d.id === 'price-up-flow-out')).toBe(true);
    expect(out.playbook.rules.some((r) => r.id === 'margin-crowding')).toBe(true);
    expect(out.sectors.find((s) => s.name === '电子')?.quadrant).toBe('supply');
    expect(out.sectors.find((s) => s.name === '银行')?.quadrant).toBe('absorb');
  });

  it('融资降杠杆、融券加仓时给出防御规则与背离', () => {
    const marginRows = Array.from({ length: 60 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 7, 1));
      d.setUTCDate(d.getUTCDate() + i);
      return {
        date: d.toISOString().slice(0, 10),
        financingBalance: 24000 - i * 50,
        shortBalance: 280 + i * 0.6,
        financingNetBuy: -10,
        shortNetSell: 0.1,
        leverageRatio: 2.4,
      };
    });
    const out = analyzeCN({
      sectorRows: [
        { name: '电子', changePct: 1.2, change5d: 3, change20d: 8, change60d: 12, mainNetInflow: -20, turnover: 1_000_000 },
        { name: '银行', changePct: -0.3, change5d: -4, change20d: -9, change60d: -5, mainNetInflow: 8, turnover: 500_000 },
      ],
      breadth: { up: 10, down: 20, flat: 1, total: 31 },
      margin: { available: true, rows: marginRows },
      bench,
      small,
      growth,
    });
    expect(out.margin?.financingChg20d).toBeLessThan(-2);
    expect(out.margin?.shortChg20d).toBeGreaterThan(3);
    expect(out.divergences.some((d) => d.id === 'margin-deleveraging')).toBe(true);
    expect(out.playbook.rules.some((r) => r.id === 'margin-deleveraging')).toBe(true);
    expect(out.margin?.reading).toContain('多头在降杠杆');
  });

  it('缺失输入时不编造分数，只降低覆盖', () => {
    const out = analyzeCN({
      sectorRows: [],
      bench: [],
      small: [],
      growth: [],
    });
    expect(out.score).toBeNull();
    expect(out.coverage).toBe(0);
    expect(out.dataGaps.length).toBeGreaterThan(0);
    expect(out.playbook.base.status).toBe('active');
  });
});

describe('美股资金与期权结构', () => {
  const spy = makeSeries(700, 0.3, 120, 80_000_000);
  const vix = makeSeries(18, -0.2, 120, 0);
  const vix3m = makeSeries(20, -0.1, 120, 0);
  const vvix = makeSeries(95, 0, 120, 0);
  const skew = makeSeries(140, 0.05, 120, 0);
  const hyg = makeSeries(76, 0.02, 120, 20_000_000);
  const rut = makeSeries(2300, 0.1, 120, 10_000_000);
  const xly = makeSeries(210, 0.25, 120, 5_000_000);
  const xlp = makeSeries(75, 0.05, 120, 4_000_000);
  const fearGreed = makeSeries(40, 0.1, 120, 0).map((p) => ({ ...p, extra: { classification: 'Neutral' } }));
  const sectors = ['XLK', 'XLF', 'XLE', 'XLV', 'XLI', 'XLY', 'XLP', 'XLU', 'XLB', 'XLRE', 'XLC'].map((id, i) => ({
    id,
    label: id,
    defensive: ['XLV', 'XLP', 'XLU', 'XLRE'].includes(id),
    points: makeSeries(100 + i, i % 2 === 0 ? 0.4 : -0.1, 120, 5_000_000),
  }));

  it('用真实 OI 区分指数对冲与股票追涨', () => {
    const out = analyzeUS({
      sectorSeries: sectors,
      spy,
      vix,
      vix3m,
      vvix,
      skew,
      hyg,
      rut,
      xly,
      xlp,
      fearGreed,
      options: {
        available: true,
        asOf: '2026-11-30',
        categories: {
          total: { label: '全市场', callOi: 389_000_000, putOi: 291_000_000, callVolume: 7_600_000, putVolume: 6_800_000, pcOi: 0.748, pcVolume: 0.895 },
          index: { label: '指数期权', callOi: 21_400_000, putOi: 22_950_000, callVolume: 3_380_000, putVolume: 3_590_000, pcOi: 1.072, pcVolume: 1.062 },
          equity: { label: '股票期权', callOi: 269_000_000, putOi: 169_000_000, callVolume: 2_500_000, putVolume: 1_415_000, pcOi: 0.628, pcVolume: 0.566 },
          etp: { label: 'ETF / ETP', callOi: 98_000_000, putOi: 98_800_000, callVolume: 1_790_000, putVolume: 1_831_000, pcOi: 1.008, pcVolume: 1.023 },
          spx: { label: 'SPX 期权', callOi: 10_700_000, putOi: 14_430_000, callVolume: 2_760_000, putVolume: 3_058_000, pcOi: 1.349, pcVolume: 1.108 },
          vix: { label: 'VIX 期权', callOi: 6_910_000, putOi: 4_290_000, callVolume: 368_000, putVolume: 297_000, pcOi: 0.621, pcVolume: 0.807 },
        },
      },
      cot: { markets: { spx: { label: '标普 500', date: '2026-11-24', netRatio: -0.024, net: -52246 } } },
      expiries: { rows: [{ category: 'Standard', expiries: ['2026-12-04', '2026-12-11'] }] },
    });

    expect(out.usOptions?.available).toBe(true);
    expect(out.usOptions?.hedgingTilt).toBeCloseTo(1.072 / 0.628, 3);
    expect(out.usOptions?.putDemand).not.toBeNull();
    expect(out.usOptions?.rows.find((r) => r.key === 'index')?.pcOi).toBeCloseTo(1.072, 3);
    expect(out.usOptions?.vol.find((v) => v.id === 'term')?.value).toBeCloseTo(vix[vix.length - 1].value / vix3m[vix3m.length - 1].value, 5);
    expect(out.usOptions?.expectedMove).not.toBeNull();
    expect(out.subIndices.find((s) => s.id === 'options')?.value).not.toBeNull();
    expect(out.fearGreed?.value).not.toBeNull();
    expect(out.divergences.some((d) => d.id === 'institutional-hedge')).toBe(true);
  });

  it('期权缺失时仍可出情绪分，但明确标缺口', () => {
    const out = analyzeUS({
      sectorSeries: sectors,
      spy,
      vix,
      vix3m,
      vvix,
      skew,
      hyg,
      rut,
      xly,
      xlp,
      fearGreed,
      options: null,
    });
    expect(out.usOptions?.available).toBe(false);
    expect(out.score).not.toBeNull();
    expect(out.dataGaps).toContain('CBOE 期权持仓不可得');
    expect(out.subIndices.find((s) => s.id === 'options')?.value).toBeNull();
  });
});

describe('CBOE 解析', () => {
  it('从 Next.js flight 分块中还原成交量与未平仓', () => {
    const payload = {
      data: {
        optionsData: {
          ratios: [
            { name: 'TOTAL PUT/CALL RATIO', value: '0.89' },
            { name: 'EQUITY PUT/CALL RATIO', value: '0.57' },
          ],
          'SUM OF ALL PRODUCTS': [
            { name: 'VOLUME', call: 7674394, put: 6834737, total: 14509131 },
            { name: 'OPEN INTEREST', call: 389229689, put: 290833735, total: 680063424 },
          ],
          'EQUITY OPTIONS': [
            { name: 'VOLUME', call: 2499386, put: 1415087, total: 3914473 },
            { name: 'OPEN INTEREST', call: 269786596, put: 169035350, total: 438821946 },
          ],
        },
        selectedDate: '2026-11-30',
        prevTradingDay: '2026-11-30',
      },
    };
    const html = `<script>self.__next_f.push([1,${JSON.stringify(JSON.stringify(payload))}])</script>`;
    const out = parseOptionsPage(html);
    expect(out.available).toBe(true);
    expect(out.asOf).toBe('2026-11-30');
    expect(out.ratios?.['TOTAL P/C']).toBe(0.89);
    expect(out.categories?.total?.callOi).toBe(389229689);
    expect(out.categories?.total?.pcOi).toBeCloseTo(0.747, 3);
    expect(out.categories?.equity?.pcVolume).toBeCloseTo(0.566, 3);
    expect(out.volume?.['EQUITY OPTIONS']).toEqual({ call: 2499386, put: 1415087, total: 3914473 });
  });

  it('页面结构变化时至少回退到 Put/Call 比率', () => {
    const html = '<script>{\"name\":\"TOTAL PUT/CALL RATIO\",\"value\":\"0.91\"}</script>';
    const out = parseOptionsPage(html);
    expect(out.available).toBe(true);
    expect(out.ratios?.['TOTAL P/C']).toBe(0.91);
    expect(Object.keys(out.categories ?? {})).toHaveLength(0);
  });

  it('页面结构变化时明确返回不可用', () => {
    const out = parseOptionsPage('<html>no data</html>');
    expect(out.available).toBe(false);
  });
});
