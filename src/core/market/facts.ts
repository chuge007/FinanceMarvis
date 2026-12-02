/**
 * 市场事实引擎：把本地历史库的原始点变成可解释的事实、状态、异常与动作。
 *
 * 设计约束（来自产品方案）：
 *  - 只消费真实序列点，缺就是缺，不做插值、不补零、不编造；
 *  - 事实（Fact）与解释（Interpretation）分开：解释必须写「候选 / 原因未明」；
 *  - 动作（Action）必须带对象、依据、触发、失效与风险，宁可不给结论；
 *  - 所有阈值写死在规则里并显示出来，方便事后复盘规则是否有效。
 */
import type { SeriesPoint } from '../data/contracts';

export type FactGroup = 'indices' | 'rates' | 'liquidity' | 'credit' | 'fx' | 'commodities' | 'crypto';
export type ChangeUnit = 'pct' | 'bp' | 'abs';

export interface FactDef {
  id: string;
  label: string;
  short: string;
  group: FactGroup;
  unit: string;
  digits: number;
  changeUnit: ChangeUnit;
  /** 重要性 1~3，用于异常排序。 */
  importance: 1 | 2 | 3;
  /** 超过多少天未更新视为陈旧。 */
  staleDays: number;
  note: string;
}

export const GROUP_LABEL: Record<FactGroup, string> = {
  indices: '股指与期指',
  rates: '国债与利率',
  liquidity: '流动性与信用',
  credit: '信用与波动',
  fx: '美元与外汇',
  commodities: '商品',
  crypto: '加密',
};

export const GROUP_ORDER: FactGroup[] = ['indices', 'rates', 'liquidity', 'credit', 'fx', 'commodities', 'crypto'];

/**
 * 今日页/市场页共用的事实清单。
 *
 * 这里只登记「已被历史库覆盖、且同一指标只有一个正式口径」的序列；
 * 快照类（板块资金、宽度、COT、P/C）不伪装成时间序列，单独在仪表盘展示。
 */
export const FACT_DEFS: FactDef[] = [
  { id: 'yahoo:^GSPC', label: '标普 500', short: '标普', group: 'indices', unit: 'pt', digits: 0, changeUnit: 'pct', importance: 3, staleDays: 5, note: 'Yahoo 现货指数收盘，非期货。' },
  { id: 'yahoo:^IXIC', label: '纳斯达克综合', short: '纳指', group: 'indices', unit: 'pt', digits: 0, changeUnit: 'pct', importance: 3, staleDays: 5, note: '综合指数，不等同纳指 100（NDX）。' },
  { id: 'yahoo:^DJI', label: '道琼斯工业', short: '道指', group: 'indices', unit: 'pt', digits: 0, changeUnit: 'pct', importance: 2, staleDays: 5, note: '30 只成分、价格加权。' },
  { id: 'yahoo:^RUT', label: '罗素 2000', short: '小盘', group: 'indices', unit: 'pt', digits: 0, changeUnit: 'pct', importance: 2, staleDays: 5, note: '小盘股对信用与内需更敏感。' },
  { id: 'yahoo:ES=F', label: '标普 500 期货', short: '标普期指', group: 'indices', unit: 'pt', digits: 0, changeUnit: 'pct', importance: 3, staleDays: 4, note: '连续合约，含基差与换月，不等同现货。' },
  { id: 'yahoo:NQ=F', label: '纳指 100 期货', short: '纳指期指', group: 'indices', unit: 'pt', digits: 0, changeUnit: 'pct', importance: 3, staleDays: 4, note: '连续合约，久期敏感度最高。' },
  { id: 'cn:index:sh000300', label: '沪深 300', short: '沪深300', group: 'indices', unit: 'pt', digits: 2, changeUnit: 'pct', importance: 3, staleDays: 5, note: '腾讯指数日线，A 股大盘基准。' },
  { id: 'cn:index:sh000001', label: '上证指数', short: '上证', group: 'indices', unit: 'pt', digits: 2, changeUnit: 'pct', importance: 2, staleDays: 5, note: '权重股影响大，个股体验可能不同。' },
  { id: 'cn:index:sz399006', label: '创业板指', short: '创业板', group: 'indices', unit: 'pt', digits: 2, changeUnit: 'pct', importance: 2, staleDays: 5, note: '高弹性成长，波动显著高于沪深 300。' },
  { id: 'cn:index:sh000688', label: '科创 50', short: '科创50', group: 'indices', unit: 'pt', digits: 2, changeUnit: 'pct', importance: 2, staleDays: 5, note: '半导体与硬科技权重高。' },
  { id: 'cn:index:hkHSI', label: '恒生指数', short: '恒指', group: 'indices', unit: 'pt', digits: 2, changeUnit: 'pct', importance: 2, staleDays: 5, note: '离岸中国资产，对美元流动性敏感。' },

  { id: 'fred:DGS2', label: '2Y 美债收益率', short: '2Y', group: 'rates', unit: '%', digits: 2, changeUnit: 'bp', importance: 2, staleDays: 5, note: '对美联储路径最敏感。' },
  { id: 'fred:DGS10', label: '10Y 美债收益率', short: '10Y', group: 'rates', unit: '%', digits: 2, changeUnit: 'bp', importance: 3, staleDays: 5, note: '全球资产定价基准；FRED 日度收盘。' },
  { id: 'fred:DGS30', label: '30Y 美债收益率', short: '30Y', group: 'rates', unit: '%', digits: 2, changeUnit: 'bp', importance: 2, staleDays: 5, note: '长端看财政与期限溢价。' },
  { id: 'fred:DFII10', label: '10Y 实际利率', short: '实际利率', group: 'rates', unit: '%', digits: 2, changeUnit: 'bp', importance: 3, staleDays: 5, note: 'TIPS 定价的真实资金成本，成长股估值分母。' },
  { id: 'fred:T10YIE', label: '10Y 通胀预期', short: '通胀预期', group: 'rates', unit: '%', digits: 2, changeUnit: 'bp', importance: 2, staleDays: 5, note: '盈亏平衡通胀，是市场定价不是真实通胀。' },

  { id: 'fred:RRPONTSYD', label: '隔夜逆回购 RRP', short: 'RRP', group: 'liquidity', unit: '十亿美元', digits: 1, changeUnit: 'abs', importance: 2, staleDays: 7, note: 'FRED 日度；RRP 下降通常意味着流动性从管道回流市场。' },
  { id: 'fred:WALCL', label: '美联储总资产', short: 'WALCL', group: 'liquidity', unit: '百万美元', digits: 0, changeUnit: 'pct', importance: 2, staleDays: 21, note: '周度；扩表/缩表的方向比绝对规模更重要。' },
  { id: 'fred:WRESBAL', label: '银行准备金', short: '准备金', group: 'liquidity', unit: '百万美元', digits: 0, changeUnit: 'pct', importance: 2, staleDays: 21, note: '周度；对风险资产最直接的流动性口径之一。' },
  { id: 'fred:WTREGEN', label: '财政部现金账户 TGA', short: 'TGA', group: 'liquidity', unit: '百万美元', digits: 0, changeUnit: 'pct', importance: 1, staleDays: 21, note: '周度；TGA 抽水会减少银行准备金，和 RRP 一起看。' },

  { id: 'fred:BAMLH0A0HYM2', label: '高收益债 OAS', short: 'HY OAS', group: 'credit', unit: '%', digits: 2, changeUnit: 'bp', importance: 3, staleDays: 5, note: '信用风险价格，通常先于股票反应。' },
  { id: 'fred:BAMLC0A0CM', label: '投资级债 OAS', short: 'IG OAS', group: 'credit', unit: '%', digits: 2, changeUnit: 'bp', importance: 2, staleDays: 5, note: '高质量信用，变动通常小于高收益。' },
  { id: 'fred:VIXCLS', label: 'VIX 收盘', short: 'VIX', group: 'credit', unit: 'pt', digits: 2, changeUnit: 'pct', importance: 3, staleDays: 5, note: '期权保护价格；低波动不等于低风险。' },
  { id: 'yahoo:^VIX3M', label: 'VIX3M', short: 'VIX3M', group: 'credit', unit: 'pt', digits: 2, changeUnit: 'pct', importance: 2, staleDays: 5, note: '3 个月波动率预期，用于期限结构。' },
  { id: 'yahoo:^SKEW', label: 'SKEW 尾部风险', short: 'SKEW', group: 'credit', unit: 'pt', digits: 1, changeUnit: 'pct', importance: 1, staleDays: 5, note: '价外看跌期权相对贵贱，边际比绝对值有用。' },
  { id: 'fred:NFCI', label: 'NFCI 金融条件', short: 'NFCI', group: 'credit', unit: 'idx', digits: 2, changeUnit: 'abs', importance: 2, staleDays: 21, note: '周度；正=收紧，负=宽松。' },

  { id: 'yahoo:DX-Y.NYB', label: '美元指数 DXY', short: 'DXY', group: 'fx', unit: 'pt', digits: 2, changeUnit: 'pct', importance: 3, staleDays: 5, note: '美元走强常对应全球美元流动性收紧。' },
  { id: 'fred:DEXJPUS', label: '美元 / 日元', short: 'USDJPY', group: 'fx', unit: 'pt', digits: 2, changeUnit: 'pct', importance: 1, staleDays: 10, note: '日元是套息资金来源，方向会受干预影响。' },

  { id: 'yahoo:GC=F', label: 'COMEX 黄金', short: '黄金', group: 'commodities', unit: 'usd', digits: 0, changeUnit: 'pct', importance: 2, staleDays: 5, note: '实际利率与避险需求的合成读数。' },
  { id: 'yahoo:HG=F', label: 'COMEX 铜', short: '铜', group: 'commodities', unit: 'usd', digits: 3, changeUnit: 'pct', importance: 1, staleDays: 5, note: '工业需求与制造业景气的实物探针。' },
  { id: 'yahoo:CL=F', label: 'WTI 原油', short: 'WTI', group: 'commodities', unit: 'usd', digits: 2, changeUnit: 'pct', importance: 2, staleDays: 4, note: '通胀与地缘的双向指标，方向不明。' },
  { id: 'yahoo:BZ=F', label: '布伦特原油', short: 'Brent', group: 'commodities', unit: 'usd', digits: 2, changeUnit: 'pct', importance: 1, staleDays: 4, note: '与 WTI 口径不同，不混合平均。' },
  { id: 'yahoo:SI=F', label: 'COMEX 白银', short: '白银', group: 'commodities', unit: 'usd', digits: 3, changeUnit: 'pct', importance: 1, staleDays: 5, note: '兼具贵金属与工业属性。' },

  { id: 'yahoo:BTC-USD', label: '比特币', short: 'BTC', group: 'crypto', unit: 'usd', digits: 0, changeUnit: 'pct', importance: 1, staleDays: 2, note: '7×24 交易，全球流动性转向的先行温度计之一。' },
];

export const FACT_BY_ID: Record<string, FactDef> = Object.fromEntries(FACT_DEFS.map((f) => [f.id, f]));

export type FactStatus = 'normal' | 'abnormal' | 'stale' | 'missing';

export interface Fact {
  def: FactDef;
  points: SeriesPoint[];
  latest: number | null;
  latestDate: string | null;
  d1: number | null;
  d5: number | null;
  d20: number | null;
  percentile: number | null;
  z60: number | null;
  changeVol: number | null;
  status: FactStatus;
  stale: boolean;
  source: string;
  missingReason?: string;
  coverage: { first: string | null; last: string | null; points: number };
}

function stdev(values: number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function changeAt(values: number[], lookback: number): number | null {
  if (values.length <= lookback) return null;
  const latest = values[values.length - 1];
  const prev = values[values.length - 1 - lookback];
  if (!Number.isFinite(latest) || !Number.isFinite(prev) || prev === 0) return null;
  return latest - prev;
}

function toDisplayChange(def: FactDef, absChange: number | null): number | null {
  if (absChange == null) return null;
  if (def.changeUnit === 'bp') return absChange * 100;
  if (def.changeUnit === 'pct') return (absChange / Math.max(1e-9, 1)) * 100;
  return absChange;
}

function pctChange(values: number[], lookback: number): number | null {
  if (values.length <= lookback) return null;
  const latest = values[values.length - 1];
  const prev = values[values.length - 1 - lookback];
  if (!Number.isFinite(latest) || !Number.isFinite(prev) || prev === 0) return null;
  return (latest / prev - 1) * 100;
}

function percentileOf(values: number[], latest: number, window = 252): number | null {
  const sample = values.slice(-window);
  if (sample.length < 20) return null;
  let below = 0;
  let equal = 0;
  for (const v of sample) {
    if (v < latest) below += 1;
    else if (v === latest) equal += 1;
  }
  return Math.round(((below + equal * 0.5) / sample.length) * 100);
}

function daysSince(date: string | null): number | null {
  if (!date) return null;
  const t = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(t)) return null;
  return Math.floor((Date.now() - t) / 86_400_000);
}

/** 把一条序列的点变成带变化与历史位置的事实。 */
export function buildFact(def: FactDef, points: SeriesPoint[], source = 'local:sqlite'): Fact {
  const values = points.map((p) => Number(p.value)).filter((v) => Number.isFinite(v));
  const latest = values.length ? values[values.length - 1] : null;
  const latestDate = points.length ? points[points.length - 1].date : null;
  const coverage = {
    first: points.length ? points[0].date : null,
    last: latestDate,
    points: points.length,
  };

  if (latest == null) {
    return {
      def,
      points,
      latest: null,
      latestDate: null,
      d1: null,
      d5: null,
      d20: null,
      percentile: null,
      z60: null,
      changeVol: null,
      status: 'missing',
      stale: false,
      source,
      missingReason: '本地历史库没有这条序列的点',
      coverage,
    };
  }

  const d1 = toDisplayChange(def, changeAt(values, 1));
  const d5 = toDisplayChange(def, changeAt(values, 5));
  const d20 = toDisplayChange(def, changeAt(values, 20));
  const window = values.slice(-61);
  const mean = window.length ? window.reduce((a, b) => a + b, 0) / window.length : null;
  const sd = stdev(window);
  const z60 = mean != null && sd != null && sd > 0 ? (latest - mean) / sd : null;
  const recent = values.slice(-61);
  const diffs = recent.slice(1).map((v, i) => v - recent[i]);
  const diffVol = stdev(diffs);
  const absoluteVol = diffVol == null
    ? null
    : def.changeUnit === 'bp'
      ? diffVol * 100
      : (diffVol / Math.max(1e-9, Math.abs(latest))) * 100;
  const stale = (daysSince(latestDate) ?? 999) > def.staleDays;
  const move = d1 != null && absoluteVol != null && absoluteVol > 0 ? Math.abs(d1) / absoluteVol : 0;
  const abnormal = (z60 != null && Math.abs(z60) >= 1.8) || move >= 2.5;

  return {
    def,
    points,
    latest,
    latestDate,
    d1: def.changeUnit === 'pct' && values.length > 1 ? pctChange(values, 1) : d1,
    d5: def.changeUnit === 'pct' && values.length > 5 ? pctChange(values, 5) : d5,
    d20: def.changeUnit === 'pct' && values.length > 20 ? pctChange(values, 20) : d20,
    percentile: percentileOf(values, latest),
    z60,
    changeVol: absoluteVol,
    status: stale ? 'stale' : abnormal ? 'abnormal' : 'normal',
    stale,
    source,
    coverage,
  };
}

export function factValue(f: Fact | undefined): string {
  if (!f || f.latest == null) return '缺';
  const digits = f.def.digits;
  const unit = f.def.unit;
  const suffix =
    unit === '%'
      ? '%'
      : unit === 'pt' || unit === 'idx'
        ? ''
        : ` ${unit}`;
  return `${f.latest.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${suffix}`;
}

export function factChange(f: Fact | undefined, key: 'd1' | 'd5' | 'd20'): string {
  if (!f) return '—';
  const v = f[key];
  if (v == null) return '—';
  if (f.def.changeUnit === 'abs') {
    const sign = v >= 0 ? '+' : '';
    return `${sign}${v.toFixed(2)}`;
  }
  const unit = f.def.changeUnit === 'bp' ? 'bp' : '%';
  const sign = v >= 0 ? '+' : '';
  return `${sign}${v.toFixed(unit === 'bp' ? 0 : 2)}${unit}`;
}

export function factPercentile(f: Fact | undefined): string {
  if (!f || f.percentile == null) return '分位 —';
  return `分位 ${f.percentile}%`;
}

export function factLabel(f: Fact | undefined): string {
  return f?.def.short ?? '—';
}

/** 迷你走势用：按固定点数抽样，并在图上标注这是抽样预览。 */
export function downsamplePoints(points: SeriesPoint[], max = 90): SeriesPoint[] {
  if (points.length <= max) return points;
  const step = Math.ceil(points.length / max);
  const out: SeriesPoint[] = [];
  for (let i = 0; i < points.length; i += step) out.push(points[i]);
  const last = points[points.length - 1];
  if (out[out.length - 1]?.date !== last.date) out.push(last);
  return out;
}

/** 取事实的定义（用于展示口径、单位与数据日期）。 */
export function factNote(id: string): string {
  return FACT_BY_ID[id]?.note ?? '';
}
