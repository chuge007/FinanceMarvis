/**
 * 选股研究室的数据层与纯计算层。
 *
 * 硬约束：
 *  - 财务来自 /api/v1/strategy/factor-universe（Baostock 股票池 + 东财最新报告期批量财务）；
 *  - 价格来自项目统一行情服务 fetchStockCandles（腾讯 / 东财 / Yahoo 真实日线，含回退）；
 *  - 缺失字段一律 null，横截面 z-score 后按可用因子重新归一，不补 0；
 *  - 回测只用价格派生因子，避免把“最新报告期财务”套到历史日期造成前视偏差。
 */
import { apiGet } from '../../core/data/client';
import { fetchStockCandles, fetchStockQuote, fetchTencentQuotes, type StockCandle } from '../../services/api';
import { SYMBOL_INDUSTRY } from '../../services/strategy';

export type FactorKey = 'value' | 'growth' | 'momentum' | 'quality' | 'lowVol';
export type Market = 'CN' | 'US';
export type WeightMap = Record<FactorKey, number>;

export const FACTOR_KEYS: FactorKey[] = ['value', 'growth', 'momentum', 'quality', 'lowVol'];

export const FACTOR_DEFS: Record<FactorKey, { label: string; short: string; fields: string[]; note: string }> = {
  value: { label: '价值', short: 'PE/PB 越低越好', fields: ['pe', 'pb'], note: 'PE、PB 横截面反向 z-score；亏损/负 PB 标缺，不记高分' },
  growth: { label: '成长', short: '营收/利润增速', fields: ['revenueGrowth', 'profitGrowth'], note: '最新报告期同比增速；非历史 PIT' },
  momentum: { label: '动量', short: '12-1 / 60 日', fields: ['close'], note: '来自真实日线，剔除最近 20 日的短期反转' },
  quality: { label: '质量', short: 'ROE / 毛利 / 现金流', fields: ['roe', 'grossMargin', 'debtRatio', 'cashQuality'], note: '现金流/净利润为负时不参与，避免假性高质量' },
  lowVol: { label: '低波动', short: '60 日波动率越低越好', fields: ['vol60'], note: '来自真实日线年化波动率；数据不足标缺' },
};

export const PRESETS: Array<{ id: string; label: string; weights: WeightMap; note: string }> = [
  { id: 'balanced', label: '均衡五因子', weights: { value: 20, growth: 20, momentum: 20, quality: 25, lowVol: 15 }, note: '默认起点；权重可再调' },
  { id: 'value', label: '深度价值', weights: { value: 45, growth: 5, momentum: 10, quality: 30, lowVol: 10 }, note: '估值为主，质量做安全垫' },
  { id: 'growth', label: '成长优先', weights: { value: 10, growth: 45, momentum: 25, quality: 15, lowVol: 5 }, note: '增速与趋势共振，波动更大' },
  { id: 'quality', label: '质量精选', weights: { value: 15, growth: 10, momentum: 10, quality: 50, lowVol: 15 }, note: 'ROE / 毛利 / 现金流为主' },
  { id: 'lowvol', label: '低波防守', weights: { value: 15, growth: 5, momentum: 5, quality: 25, lowVol: 50 }, note: '以真实波动率为核心' },
  { id: 't', label: '做T候选', weights: { value: 10, growth: 10, momentum: 35, quality: 15, lowVol: 30 }, note: '流动性/波动先过门禁，再看质量；仅用于候选，不生成买卖点' },
];

// ─────────────────────────── 类型 ───────────────────────────

export interface UniverseRow {
  symbol: string;
  name: string;
  code: string | null;
  market: string;
  asOf: string | null;
  /** PIT：报告期与首次可知的披露日；非 PIT 时为 null。 */
  statDate: string | null;
  pubDate: string | null;
  source: string | null;
  revenue: number | null;
  netProfit: number | null;
  roe: number | null;
  grossMargin: number | null;
  debtRatio: number | null;
  operatingCashFlow: number | null;
  profitGrowth: number | null;
  revenueGrowth: number | null;
  pe: number | null;
  pb: number | null;
  marketCap: number | null;
  listed: boolean | null;
  isST: boolean | null;
  suspended: boolean | null;
  adv: number | null;
  listedDays: number | null;
  /** 可选行业标签；当前只有少量手工静态映射，缺失一律 null。 */
  industry?: string | null;
  coverage: { available: number; required: number; missing: string[] };
}

export interface UniverseResult {
  available: boolean;
  market: Market;
  scope: string;
  rows: UniverseRow[];
  coverage: { covered: number; total: number };
  universeSource: string | null;
  reportDate: string | null;
  asOf: string | null;
  pitAsOf: string | null;
  reason: string | null;
  missing: string[];
  requirements: string[];
}

export interface PriceMetrics {
  symbol: string;
  bars: number;
  lastDate: string | null;
  lastClose: number | null;
  mom12_1: number | null;
  mom60: number | null;
  rev20: number | null;
  vol60: number | null;
  atrPct: number | null;
  amplitude20: number | null;
  turnoverLike: number | null;
  ma20: number | null;
  ma60: number | null;
  trendUp: boolean | null;
  maxDD: number | null;
}

export interface ScoredRow extends UniverseRow {
  groupZ: Partial<Record<FactorKey, number | null>>;
  score: number | null;
  usedGroups: FactorKey[];
  missingGroups: string[];
  price: PriceMetrics | null;
}

export interface BacktestMetrics {
  totalReturn: number | null;
  annualizedReturn: number | null;
  annualizedVol: number | null;
  maxDrawdown: number | null;
  sharpe: number | null;
  sortino: number | null;
  calmar: number | null;
  /** 正收益日占比；不是盈利交易占比，避免与交易胜率混淆。 */
  positiveDayRatio: number | null;
}

export interface BacktestResult {
  dates: string[];
  equity: number[];
  benchmark: number[];
  metrics: BacktestMetrics;
  benchmarkMetrics: BacktestMetrics;
  rebalances: number;
  avgTurnover: number | null;
  holdings: string[];
  asOf: string | null;
  note: string;
  missing: string[];
}

// ─────────────────────────── 工具 ───────────────────────────

export function numOrNull(v: unknown): number | null {
  if (v == null || v === '' || v === '-') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function mean(xs: number[]): number {
  return xs.reduce((s, x) => s + x, 0) / (xs.length || 1);
}

function stdev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

/** 行业内 z-score：只在同标签且样本 ≥3 的组内标准化；无标签保持 null，不补 0。 */
export function groupedCrossSectionZ(
  values: Array<number | null>,
  groups: Array<string | null>,
  direction: 1 | -1 = 1,
): Array<number | null> {
  const buckets = new Map<string, number[]>();
  groups.forEach((g, i) => {
    const key = typeof g === 'string' ? g.trim() : '';
    if (!key) return;
    const bucket = buckets.get(key) ?? [];
    bucket.push(i);
    buckets.set(key, bucket);
  });
  const out: Array<number | null> = values.map(() => null);
  for (const indices of buckets.values()) {
    const z = crossSectionZ(indices.map((i) => values[i]), direction);
    indices.forEach((idx, k) => { out[idx] = z[k]; });
  }
  return out;
}

/** 横截面 z-score：先做 2.5σ 缩尾；方向 -1 表示数值越小越好。 */
export function crossSectionZ(values: Array<number | null>, direction: 1 | -1 = 1): Array<number | null> {
  const valid = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (valid.length < 3) return values.map(() => null);
  const m = mean(valid);
  const s = stdev(valid);
  if (!s) return values.map(() => null);
  const lo = m - 2.5 * s;
  const hi = m + 2.5 * s;
  return values.map((v) => {
    if (v == null || !Number.isFinite(v)) return null;
    const clipped = Math.min(hi, Math.max(lo, v));
    const z = direction * ((clipped - m) / s);
    return Number.isFinite(z) ? z : null;
  });
}

function maxDrawdownOf(equity: number[]): number {
  if (!equity.length) return 0;
  let peak = equity[0];
  let worst = 0;
  for (const v of equity) {
    if (v > peak) peak = v;
    if (peak > 0) worst = Math.min(worst, v / peak - 1);
  }
  return worst * 100;
}

function metricsFromEquity(equity: number[], dates: string[]): BacktestMetrics {
  if (equity.length < 2) {
    return { totalReturn: null, annualizedReturn: null, annualizedVol: null, maxDrawdown: null, sharpe: null, sortino: null, calmar: null, positiveDayRatio: null };
  }
  const rets: number[] = [];
  for (let i = 1; i < equity.length; i++) {
    if (equity[i - 1] > 0) rets.push(equity[i] / equity[i - 1] - 1);
  }
  const total = equity[equity.length - 1] / equity[0] - 1;
  const years = dates.length > 1 ? Math.max(1 / 252, (dates.length - 1) / 252) : 1;
  const annual = Math.pow(Math.max(1e-9, 1 + total), 1 / years) - 1;
  const vol = stdev(rets) * Math.sqrt(252);
  const downside = rets.filter((r) => r < 0);
  const downVol = downside.length ? Math.sqrt(mean(downside.map((r) => r * r))) * Math.sqrt(252) : 0;
  const mdd = maxDrawdownOf(equity);
  return {
    totalReturn: total * 100,
    annualizedReturn: annual * 100,
    annualizedVol: vol * 100,
    maxDrawdown: mdd,
    sharpe: vol > 0 ? annual / vol : null,
    sortino: downVol > 0 ? annual / downVol : null,
    calmar: mdd < 0 ? annual / (Math.abs(mdd) / 100) : null,
    positiveDayRatio: rets.length ? (rets.filter((r) => r > 0).length / rets.length) * 100 : null,
  };
}

// ─────────────────────────── 真实数据 ───────────────────────────

export async function fetchUniverse(scope: 'hs300' | 'all', market: Market, limit = 200, symbol?: string, asOf?: string): Promise<UniverseResult> {
  const env = await apiGet<UniverseResult>('/strategy/factor-universe', {
    scope, market, limit, symbol, ...(asOf ? { asOf } : {}),
  }, 60_000);
  return env.data;
}

/** 真实日线：统一行情服务已经带 Yahoo / 腾讯 / 东财回退，这里只做标准化。 */
export async function fetchBars(symbol: string, market: Market, range = '2y'): Promise<StockCandle[]> {
  const raw = symbol.replace(/^(sh|sz|bj)/i, '');
  const rows = await fetchStockCandles(raw, market, range, '1d');
  return rows.filter((r) => Number.isFinite(r.close) && r.close > 0);
}

export interface LiveQuote {
  code: string;
  name: string;
  price: number | null;
  changePercent: number | null;
  prevClose: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  amount: number | null;
  turnover: number | null;
  pe: number | null;
  time: string | null;
  bids: Array<{ price: number; volume: number }>;
  asks: Array<{ price: number; volume: number }>;
  source: string;
}

/** A 股实时五档走腾讯 JSONP；美股用东财快照，无五档时明确标缺。 */
export async function fetchLiveQuote(symbol: string, market: Market): Promise<LiveQuote | null> {
  const raw = symbol.replace(/^(sh|sz|bj)/i, '');
  if (market === 'CN') {
    const map = await fetchTencentQuotes([raw]);
    const q = map[raw];
    if (!q) return null;
    return {
      code: q.code,
      name: q.name,
      price: q.price,
      changePercent: q.changePercent,
      prevClose: q.prevClose,
      high: q.high,
      low: q.low,
      volume: q.volume,
      amount: q.amount,
      turnover: q.turnover,
      pe: q.pe,
      time: q.time,
      bids: q.bids.map((b) => ({ price: b.price, volume: b.volume })),
      asks: q.asks.map((a) => ({ price: a.price, volume: a.volume })),
      source: 'tencent',
    };
  }
  const q = await fetchStockQuote(raw, 'US');
  if (!q) return null;
  return {
    code: raw,
    name: q.name,
    price: q.price,
    changePercent: q.changePercent,
    prevClose: q.previousClose,
    high: null,
    low: null,
    volume: null,
    amount: null,
    turnover: null,
    pe: null,
    time: null,
    bids: [],
    asks: [],
    source: 'eastmoney/tencent',
  };
}

export interface FlowPoint {
  date: string;
  mainNet: number | null;
  smallNet: number | null;
}

/** 个股资金流：东财公开 fflow 日线，失败返回空，不生成模拟值。 */
export async function fetchStockFlow(symbol: string, market: Market): Promise<FlowPoint[]> {
  if (market !== 'CN') return [];
  const raw = symbol.replace(/^(sh|sz|bj)/i, '');
  const secid = /^[689]/.test(raw) ? `1.${raw}` : `0.${raw}`;
  const base = import.meta.env.VITE_UPSTREAM === 'direct' ? 'https://push2his.eastmoney.com' : '/eastmoney-kline';
  const url = `${base}/api/qt/stock/fflow/daykline/get?lmt=0&klt=101&secid=${secid}&fields1=f1,f2,f3,f7&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61,f62,f63,f64,f65`;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const resp = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!resp.ok) return [];
    const json = await resp.json();
    const rows: string[] = json?.data?.klines ?? [];
    return rows.slice(-60).map((row) => {
      const p = row.split(',');
      return { date: p[0] ?? '', mainNet: numOrNull(p[1]), smallNet: numOrNull(p[6]) };
    });
  } catch {
    return [];
  }
}

export interface NewsHit {
  title: string;
  time: string;
  tone: 'positive' | 'negative' | 'neutral';
}

const POS_WORDS = ['增长', '超预期', '创新高', '中标', '回购', '增持', '盈利', '突破', '涨价', '订单', '获批', '上调', '利好', '净流入'];
const NEG_WORDS = ['亏损', '下滑', '减持', '处罚', '风险', '下跌', '跌停', '降价', '退市', '警示', '调查', '诉讼', '下调', '停工', '减持'];

/** 真实快讯标题 + 关键词情绪；没有命中标的的新闻时返回空并显式标缺。 */
export async function fetchStockNews(name: string, code: string): Promise<NewsHit[]> {
  const base = import.meta.env.VITE_UPSTREAM === 'direct' ? 'https://np-listapi.eastmoney.com' : '/eastmoney-news';
  const end = new Date(Date.now() - 60_000).toISOString().replace('T', ' ').slice(0, 19);
  const url = `${base}/comm/web/getFastNewsList?client=web&biz=web_news_col&fastColumn=102&sortEnd=${encodeURIComponent(end)}&pageSize=100&type=1&req_trace=${Date.now().toString(36)}`;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const resp = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timer);
    if (!resp.ok) return [];
    const json = await resp.json();
    const list: any[] = json?.data?.fastNewsList ?? json?.data?.list ?? json?.list ?? [];
    return list
      .map((n) => {
        const title = String(n?.title ?? n?.summary ?? '').trim();
        if (!title || (!title.includes(name) && !title.includes(code))) return null;
        const pos = POS_WORDS.filter((w) => title.includes(w)).length;
        const neg = NEG_WORDS.filter((w) => title.includes(w)).length;
        return { title, time: String(n?.showTime ?? n?.time ?? ''), tone: pos > neg ? 'positive' as const : neg > pos ? 'negative' as const : 'neutral' as const };
      })
      .filter((x): x is NewsHit => x != null)
      .slice(0, 12);
  } catch {
    return [];
  }
}

// ─────────────────────────── 因子计算 ───────────────────────────

export function priceMetrics(symbol: string, bars: StockCandle[]): PriceMetrics {
  const n = bars.length;
  const empty: PriceMetrics = {
    symbol, bars: n, lastDate: bars[n - 1]?.time ?? null, lastClose: bars[n - 1]?.close ?? null,
    mom12_1: null, mom60: null, rev20: null, vol60: null, atrPct: null, amplitude20: null,
    turnoverLike: null, ma20: null, ma60: null, trendUp: null, maxDD: null,
  };
  if (n < 25) return empty;
  const closes = bars.map((b) => b.close);
  const at = (i: number) => (i >= 0 && i < n ? closes[i] : null);
  const last = closes[n - 1];
  const mom12_1 = n > 240 && at(n - 21) && at(n - 241) ? at(n - 21)! / at(n - 241)! - 1 : null;
  const mom60 = n > 60 && at(n - 61) ? last / at(n - 61)! - 1 : null;
  const rev20 = n > 20 && at(n - 21) ? last / at(n - 21)! - 1 : null;
  const rets: number[] = [];
  for (let i = Math.max(1, n - 60); i < n; i++) {
    if (closes[i - 1] > 0) rets.push(closes[i] / closes[i - 1] - 1);
  }
  const vol60 = rets.length >= 20 ? stdev(rets) * Math.sqrt(252) : null;
  const recent = bars.slice(-20);
  const atr = recent.length
    ? mean(recent.map((b) => (b.high > 0 && b.low > 0 ? (b.high - b.low) / Math.max(0.01, b.close) : 0))) * 100
    : null;
  const amp = recent.length
    ? mean(recent.map((b) => (b.high > 0 && b.low > 0 ? (b.high - b.low) / b.close : 0))) * 100
    : null;
  const vols = recent.map((b) => b.volume).filter((v) => Number.isFinite(v) && v > 0);
  const ma20 = mean(closes.slice(-20));
  const ma60 = n >= 60 ? mean(closes.slice(-60)) : null;
  return {
    ...empty,
    mom12_1: mom12_1 == null && mom60 != null ? mom60 : mom12_1,
    mom60,
    rev20,
    vol60,
    atrPct: atr,
    amplitude20: amp,
    turnoverLike: vols.length ? mean(vols) : null,
    ma20,
    ma60,
    trendUp: ma60 ? last > ma20 && ma20 > ma60 : null,
    maxDD: maxDrawdownOf(closes),
  };
}

/** 按用户权重打分；缺失因子不记 0，权重只在可用因子间重新归一。 */
export function scoreUniverse(
  rows: UniverseRow[],
  weights: WeightMap,
  prices: Map<string, PriceMetrics>,
  opts: { industryNeutral?: boolean } = {},
): ScoredRow[] {
  const enriched = rows.map((row) => {
    const p = prices.get(row.symbol) ?? null;
    const industry = row.industry ?? SYMBOL_INDUSTRY[row.symbol] ?? null;
    const cashQuality = row.operatingCashFlow != null && row.netProfit != null && row.netProfit > 0
      ? row.operatingCashFlow / row.netProfit
      : null;
    return { row: { ...row, industry }, p, cashQuality };
  });
  const picks = (key: FactorKey): Array<number | null> => enriched.map(({ row, p, cashQuality }) => {
    switch (key) {
      case 'value': {
        const pe = row.pe != null && row.pe > 0 ? 1 / row.pe : null;
        const pb = row.pb != null && row.pb > 0 ? 1 / row.pb : null;
        const usable = [pe, pb].filter((v): v is number => v != null);
        return usable.length ? mean(usable) : null;
      }
      case 'growth': {
        const vals = [row.revenueGrowth, row.profitGrowth].filter((v): v is number => v != null && Number.isFinite(v));
        return vals.length ? mean(vals) : null;
      }
      case 'momentum': {
        const vals = [p?.mom12_1, p?.mom60].filter((v): v is number => v != null && Number.isFinite(v));
        return vals.length ? mean(vals) : null;
      }
      case 'quality': {
        const vals = [row.roe, row.grossMargin, cashQuality].filter((v): v is number => v != null && Number.isFinite(v));
        const debt = row.debtRatio != null && Number.isFinite(row.debtRatio) ? -row.debtRatio : null;
        if (debt != null) vals.push(debt);
        // 缩放差异过大，先各自标准化再平均，避免负债率量纲主导
        return vals.length ? mean(vals.map((v) => Math.sign(v) * Math.log1p(Math.abs(v)))) : null;
      }
      case 'lowVol':
        return p?.vol60 != null ? -p.vol60 : null;
      default:
        return null;
    }
  });
  const zMaps = {} as Record<FactorKey, Array<number | null>>;
  const groups = enriched.map(({ row }) => row.industry ?? null);
  for (const key of FACTOR_KEYS) {
    zMaps[key] = opts.industryNeutral
      ? groupedCrossSectionZ(picks(key), groups, 1)
      : crossSectionZ(picks(key), 1);
  }

  return enriched.map(({ row, p }, i) => {
    const groupZ: Partial<Record<FactorKey, number | null>> = {};
    const usedGroups: FactorKey[] = [];
    const missingGroups: string[] = [];
    for (const key of FACTOR_KEYS) {
      const z = zMaps[key][i];
      groupZ[key] = z;
      if (z != null) usedGroups.push(key);
      else missingGroups.push(FACTOR_DEFS[key].label);
    }
    const weightSum = usedGroups.reduce((s, k) => s + (Math.max(0, weights[k]) || 0), 0);
    const score = weightSum > 0 && usedGroups.length >= 2
      ? usedGroups.reduce((s, k) => s + (Math.max(0, weights[k]) || 0) * (groupZ[k] ?? 0), 0) / weightSum
      : null;
    return { ...row, groupZ, score, usedGroups, missingGroups, price: p };
  });
}

export function rankRows(rows: ScoredRow[]): ScoredRow[] {
  return rows
    .filter((r) => r.score != null && !r.isST && !r.suspended && r.listed !== false)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}

/** 组合权重：等权 / 得分加权 / 风险平价（用真实 60 日波动率倒数）。 */
export function portfolioWeights(
  rows: ScoredRow[],
  scheme: 'equal' | 'score' | 'risk',
): Array<{ symbol: string; name: string; weight: number; vol: number | null }> {
  if (!rows.length) return [];
  let raw: number[];
  if (scheme === 'score') {
    const min = Math.min(...rows.map((r) => r.score ?? 0));
    raw = rows.map((r) => Math.max(0.05, (r.score ?? 0) - min + 0.05));
  } else if (scheme === 'risk') {
    raw = rows.map((r) => (r.price?.vol60 != null && r.price.vol60 > 0 ? 1 / r.price.vol60 : 1));
  } else {
    raw = rows.map(() => 1);
  }
  const sum = raw.reduce((s, v) => s + v, 0) || 1;
  return rows.map((r, i) => ({
    symbol: r.symbol,
    name: r.name,
    weight: (raw[i] / sum) * 100,
    vol: r.price?.vol60 ?? null,
  }));
}

// ─────────────────────────── 回测（仅价格派生，无前视） ───────────────────────────

export type StrategyId = 'momentum' | 'lowvol' | 'blend' | 'equal' | 'trend';

export const BACKTEST_STRATEGIES: Array<{ id: StrategyId; label: string; note: string }> = [
  { id: 'blend', label: '动量+低波（按权重）', note: '只使用真实日线派生因子，每个调仓日只用当时可得数据' },
  { id: 'momentum', label: '纯动量 12-1', note: '剔除最近 20 日，避免短期反转污染' },
  { id: 'lowvol', label: '纯低波', note: '过去 60 日日收益波动率倒数加权' },
  { id: 'trend', label: '趋势跟随 MA20/60', note: '只持有站上双均线的标的，无符合则空仓' },
  { id: 'equal', label: '等权买入持有基准', note: '全样本等权不调仓，作为对照基准' },
];

function factorAt(bars: StockCandle[], i: number): { mom: number | null; lowVol: number | null; trend: boolean } {
  const n = i + 1;
  const close = (idx: number) => (idx >= 0 && idx < bars.length ? bars[idx].close : null);
  const last = close(i);
  if (last == null || last <= 0) return { mom: null, lowVol: null, trend: false };
  const far = n > 240 ? close(i - 240) : null;
  const skip = close(i - 20);
  const near60 = close(i - 60);
  const mom = far && skip && skip > 0 && far > 0
    ? skip / far - 1
    : near60 && near60 > 0 ? last / near60 - 1 : null;
  const rets: number[] = [];
  for (let k = Math.max(1, i - 59); k <= i; k++) {
    const prev = close(k - 1);
    const cur = close(k);
    if (prev && cur && prev > 0) rets.push(cur / prev - 1);
  }
  const lowVol = rets.length >= 20 ? -stdev(rets) * Math.sqrt(252) : null;
  const ma20 = mean(bars.slice(Math.max(0, i - 19), i + 1).map((b) => b.close));
  const ma60 = n >= 60 ? mean(bars.slice(i - 59, i + 1).map((b) => b.close)) : ma20;
  return { mom, lowVol, trend: last > ma20 && ma20 > ma60 };
}

export function runBacktest(
  barsBySymbol: Map<string, StockCandle[]>,
  opts: {
    strategy: StrategyId;
    weights: WeightMap;
    topN: number;
    rebalanceDays: number;
    feeBps: number;
    slippageBps: number;
  },
): BacktestResult {
  const symbols = [...barsBySymbol.keys()].filter((s) => (barsBySymbol.get(s)?.length ?? 0) > 120);
  const missing = [...barsBySymbol.entries()].filter(([, bars]) => bars.length <= 120).map(([s]) => s);
  const note = '严格 t 日收盘出信号、t+1 日起持有：当日收益用上一日已持有的仓位计算，调仓在收盘后生效；财务因子只有最新报告期，未纳入历史回测（避免前视偏差）。基准为同批标的等权买入持有，已扣除一次单边成本。';
  const empty: BacktestResult = {
    dates: [], equity: [], benchmark: [], metrics: metricsFromEquity([], []), benchmarkMetrics: metricsFromEquity([], []),
    rebalances: 0, avgTurnover: null, holdings: [], asOf: null, note, missing,
  };
  if (symbols.length < 2) return { ...empty, missing: [...missing, '可回测标的少于 2 只'] };

  const dateSet = new Set<string>();
  for (const s of symbols) for (const b of barsBySymbol.get(s)!) dateSet.add(b.time);
  const dates = [...dateSet].sort();
  const idxOf = new Map(dates.map((d, i) => [d, i]));
  const priceMap = new Map<string, Map<number, number>>();
  for (const s of symbols) {
    const m = new Map<number, number>();
    for (const b of barsBySymbol.get(s)!) {
      const idx = idxOf.get(b.time);
      if (idx != null) m.set(idx, b.close);
    }
    priceMap.set(s, m);
  }

  const topN = Math.min(opts.topN, symbols.length);
  const costRate = (opts.feeBps + opts.slippageBps) / 10_000;
  let equity = 100;
  let bench = 100;
  const equityCurve: number[] = [];
  const benchCurve: number[] = [];
  let holdings = new Map<string, number>();
  let rebalances = 0;
  let turnoverSum = 0;
  const start = 120;
  const step = Math.max(5, opts.rebalanceDays);
  const benchWeights = new Map(symbols.map((s) => [s, 1 / symbols.length]));
  let benchHold = benchWeights;

  for (let i = 0; i < dates.length; i++) {
    // 当日收益只能用上一日收盘后已确定的持仓；本日收盘后才计算下一日持仓。
    if (i > 0) {
      let dayRet = 0;
      for (const [s, w] of holdings) {
        const pm = priceMap.get(s)!;
        const prev = pm.get(i - 1);
        const cur = pm.get(i);
        if (prev && cur && prev > 0) dayRet += w * (cur / prev - 1);
      }
      equity *= 1 + dayRet;
      let bRet = 0;
      for (const [s, w] of benchHold) {
        const pm = priceMap.get(s)!;
        const prev = pm.get(i - 1);
        const cur = pm.get(i);
        if (prev && cur && prev > 0) bRet += w * (cur / prev - 1);
      }
      bench *= 1 + bRet;
    } else {
      // 基准为一次性等权买入持有，按单次单边成本扣除，与策略口径一致。
      bench *= Math.max(0, 1 - costRate);
    }

    // 收盘后按截至本日的真实数据计算下一日持仓（t 日信号，t+1 日起持有）。
    if (i > start && (i - start) % step === 0 && !(opts.strategy === 'equal' && holdings.size > 0)) {
      let next = new Map<string, number>();
      if (opts.strategy === 'equal') {
        next = new Map(symbols.slice(0, topN).map((s) => [s, 1 / topN]));
      } else {
        const candidates = symbols.filter((s) => {
          const bars = barsBySymbol.get(s)!;
          const localIdx = bars.findIndex((b) => b.time === dates[i]);
          return localIdx >= 60 && priceMap.get(s)!.has(i);
        });
        const scored = candidates.map((s) => {
          const bars = barsBySymbol.get(s)!;
          const localIdx = bars.findIndex((b) => b.time === dates[i]);
          return { s, f: factorAt(bars, localIdx) };
        });
        if (opts.strategy === 'trend') {
          const winners = scored.filter((x) => x.f.trend).slice(0, topN);
          next = new Map(winners.map((x) => [x.s, 1 / winners.length]));
        } else {
          const momZ = crossSectionZ(scored.map((x) => x.f.mom), 1);
          const volZ = crossSectionZ(scored.map((x) => x.f.lowVol), 1);
          const mw = Math.max(0, opts.weights.momentum);
          const vw = Math.max(0, opts.weights.lowVol);
          const wSum = mw + vw || 1;
          const combined = scored.map((x, k) => {
            const m = momZ[k];
            const v = volZ[k];
            if (opts.strategy === 'momentum') return m;
            if (opts.strategy === 'lowvol') return v;
            const parts: number[] = [];
            if (m != null) parts.push(m * (mw / wSum));
            if (v != null) parts.push(v * (vw / wSum));
            return parts.length ? mean(parts) : null;
          });
          const ranked = scored
            .map((x, k) => ({ s: x.s, score: combined[k] }))
            .filter((x) => x.score != null)
            .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
            .slice(0, topN);
          if (opts.strategy === 'lowvol') {
            const raws = ranked.map((x) => {
              const bars = barsBySymbol.get(x.s)!;
              const localIdx = bars.findIndex((b) => b.time === dates[i]);
              const v = factorAt(bars, localIdx).lowVol;
              return v != null ? 1 / Math.max(0.01, -v) : 1;
            });
            const sum = raws.reduce((a, b) => a + b, 0) || 1;
            next = new Map(ranked.map((x, k) => [x.s, raws[k] / sum]));
          } else {
            next = new Map(ranked.map((x) => [x.s, 1 / ranked.length]));
          }
        }
      }
      const all = new Set([...holdings.keys(), ...next.keys()]);
      let turnover = 0;
      for (const s of all) turnover += Math.abs((next.get(s) ?? 0) - (holdings.get(s) ?? 0));
      turnoverSum += turnover / 2;
      equity *= Math.max(0, 1 - (turnover / 2) * costRate);
      holdings = next;
      rebalances += 1;
    }

    equityCurve.push(equity);
    benchCurve.push(bench);
  }

  return {
    dates,
    equity: equityCurve,
    benchmark: benchCurve,
    metrics: metricsFromEquity(equityCurve, dates),
    benchmarkMetrics: metricsFromEquity(benchCurve, dates),
    rebalances,
    avgTurnover: rebalances ? (turnoverSum / rebalances) * 100 : null,
    holdings: [...holdings.keys()],
    asOf: dates[dates.length - 1] ?? null,
    note,
    missing,
  };
}

export interface WalkForwardResult {
  folds: number;
  trainRatio: number;
  warmupBars: number;
  splitDates: Array<{ fold: number; train: [string, string]; test: [string, string] }>;
  oosDates: string[];
  oosEquity: number[];
  oosMetrics: BacktestMetrics;
  perFold: Array<{
    fold: number;
    chosen: { strategy: StrategyId; rebalanceDays: number };
    trainDays: number;
    testDays: number;
    trainSharpe: number | null;
    testReturn: number | null;
    testSharpe: number | null;
  }>;
  /** 参数只在训练段选、验证段冻结；但选池仍非 PIT，因此不是全流程真样本外。 */
  parameterSelectionOos: boolean;
  isTrueOutOfSample: boolean;
  limitations: string[];
}

/**
 * 参数选择层面的 walk-forward：每折先用训练段挑策略/调仓周期，再冻结参数跑验证段。
 * 验证段收益按日收益跨折拼接，不能直接拼净值；数据不足时写「无结论」而不是 0。
 */
export function runWalkForward(
  barsBySymbol: Map<string, StockCandle[]>,
  opts: Omit<Parameters<typeof runBacktest>[1], 'strategy' | 'rebalanceDays'>,
  config: { folds: number; trainRatio: number },
): WalkForwardResult {
  const folds = Math.max(2, Math.min(4, Math.floor(config.folds) || 3));
  const trainRatio = Math.max(0.5, Math.min(0.8, Number(config.trainRatio) || 0.7));
  const warmup = 120;
  const allDates = [...new Set([...barsBySymbol.values()].flatMap((bars) => bars.map((b) => String(b.time).slice(0, 10))))].sort();
  const base: WalkForwardResult = {
    folds, trainRatio, warmupBars: warmup, splitDates: [], oosDates: [], oosEquity: [],
    oosMetrics: metricsFromEquity([], []), perFold: [], parameterSelectionOos: true,
    isTrueOutOfSample: false,
    limitations: ['股票池为当前截面、财务非 PIT；故仅为参数选择层面的样本外，不是全流程真样本外。'],
  };
  if (allDates.length < warmup + 60) {
    return { ...base, limitations: [...base.limitations, '共同交易日不足，未生成 walk-forward 结论。'] };
  }

  const candidates: Array<{ strategy: StrategyId; rebalanceDays: number }> = [];
  for (const s of BACKTEST_STRATEGIES) for (const d of [10, 20, 40]) candidates.push({ strategy: s.id, rebalanceDays: d });
  const usable = allDates.length - warmup;
  const foldLen = Math.floor(usable / folds);
  const sliceBars = (fromIdx: number, toIdx: number) => {
    const start = Math.max(0, fromIdx - warmup - 5);
    const set = new Set(allDates.slice(start, toIdx));
    return new Map([...barsBySymbol].map(([s, bars]) => [s, bars.filter((b) => set.has(String(b.time).slice(0, 10)))]));
  };

  const oosReturns: Array<{ date: string; ret: number }> = [];
  for (let k = 0; k < folds; k += 1) {
    const from = warmup + k * foldLen;
    const to = k === folds - 1 ? allDates.length : from + foldLen;
    const split = from + Math.floor((to - from) * trainRatio);
    if (to - split < 20 || split - from < 20) {
      base.limitations.push(`第 ${k + 1} 折训练/验证段不足 20 日，未生成结论。`);
      continue;
    }
    const trainBars = sliceBars(from, split);
    const trainRuns = candidates.map((c) => ({
      chosen: c,
      run: runBacktest(trainBars, { ...opts, strategy: c.strategy, rebalanceDays: c.rebalanceDays }),
    }));
    const trainable = trainRuns.filter((x) => x.run.dates.length >= 20);
    if (!trainable.length) {
      base.limitations.push(`第 ${k + 1} 折训练段没有足够回测样本，未生成结论。`);
      continue;
    }
    trainable.sort((a, b) => (b.run.metrics.sharpe ?? -Infinity) - (a.run.metrics.sharpe ?? -Infinity));
    const best = trainable[0];
    const testRun = runBacktest(sliceBars(split, to), {
      ...opts, strategy: best.chosen.strategy, rebalanceDays: best.chosen.rebalanceDays,
    });
    const testSet = new Set(allDates.slice(split, to));
    const keep = testRun.dates.map((d, i) => (testSet.has(d) ? i : -1)).filter((i) => i >= 0);
    const use = keep.length && keep[0] > 0 ? [keep[0] - 1, ...keep] : keep;
    const localReturns: number[] = [];
    for (let j = 1; j < use.length; j += 1) {
      const prev = testRun.equity[use[j - 1]];
      const cur = testRun.equity[use[j]];
      if (prev > 0 && Number.isFinite(cur)) localReturns.push(cur / prev - 1);
    }
    for (let j = 0; j < localReturns.length; j += 1) {
      oosReturns.push({ date: testRun.dates[use[j + 1]], ret: localReturns[j] });
    }
    base.splitDates.push({ fold: k + 1, train: [allDates[from], allDates[split - 1]], test: [allDates[split], allDates[to - 1]] });
    base.perFold.push({
      fold: k + 1,
      chosen: best.chosen,
      trainDays: split - from,
      testDays: to - split,
      trainSharpe: best.run.metrics.sharpe,
      testReturn: localReturns.length ? (localReturns.reduce((a, r) => a * (1 + r), 1) - 1) * 100 : null,
      testSharpe: (() => {
        const sd = stdev(localReturns);
        return localReturns.length >= 2 && sd > 0 ? (mean(localReturns) / sd) * Math.sqrt(252) : null;
      })(),
    });
  }

  if (!oosReturns.length) return { ...base, limitations: [...base.limitations, '所有折均无有效验证段，结果不可用。'] };
  let equity = 100;
  const oosEquity = [100];
  for (const r of oosReturns) {
    equity *= 1 + r.ret;
    oosEquity.push(equity);
  }
  const oosDates = [oosReturns[0].date, ...oosReturns.map((r) => r.date)];
  return {
    ...base,
    oosDates,
    oosEquity,
    oosMetrics: metricsFromEquity(oosEquity, oosDates),
  };
}

/** 信号置信度：多源一致度 + 样本长度；风险用真实波动率与回撤，不写死结论。 */
export function signalOf(p: PriceMetrics | null, quote: LiveQuote | null, news: NewsHit[]): {
  direction: '偏多' | '偏空' | '中性' | '不可判定';
  confidence: number | null;
  risk: '低' | '中' | '高' | '不可判定';
  reasons: string[];
} {
  if (!p || p.bars < 60) return { direction: '不可判定', confidence: null, risk: '不可判定', reasons: ['真实日线样本不足 60 根'] };
  const reasons: string[] = [];
  let votes = 0;
  if (p.trendUp != null) { votes += p.trendUp ? 1 : -1; reasons.push(p.trendUp ? 'MA20 > MA60 且价在均线上' : '均线空头排列'); }
  if (p.mom60 != null) { votes += p.mom60 > 0 ? 1 : -1; reasons.push(`60 日动量 ${(p.mom60 * 100).toFixed(1)}%`); }
  if (p.rev20 != null) { votes += p.rev20 > 0 ? 1 : -1; reasons.push(`20 日涨跌 ${(p.rev20 * 100).toFixed(1)}%`); }
  if (quote?.changePercent != null) { votes += quote.changePercent > 0 ? 1 : -1; reasons.push(`实时涨跌 ${quote.changePercent.toFixed(2)}%`); }
  if (news.length) {
    const pos = news.filter((n) => n.tone === 'positive').length;
    const neg = news.filter((n) => n.tone === 'negative').length;
    votes += pos > neg ? 1 : neg > pos ? -1 : 0;
    reasons.push(`命中 ${news.length} 条真实快讯（正 ${pos} / 负 ${neg}）`);
  } else {
    reasons.push('未命中该标的的真实快讯，情绪不参与评分');
  }
  const total = Math.max(1, Math.abs(votes));
  const confidence = Math.round(Math.min(0.92, 0.35 + (total - 1) * 0.12 + Math.min(0.2, p.bars / 2000)) * 100);
  const riskLevel = p.vol60 == null ? '不可判定' : p.vol60 > 0.55 || (p.maxDD ?? 0) < -35 ? '高' : p.vol60 > 0.3 || (p.maxDD ?? 0) < -20 ? '中' : '低';
  const direction = votes >= 2 ? '偏多' : votes <= -2 ? '偏空' : '中性';
  return { direction, confidence, risk: riskLevel as '低' | '中' | '高' | '不可判定', reasons };
}
