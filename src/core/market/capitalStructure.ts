/**
 * 资金结构引擎：把「资金流 / 强弱 / 多空仓位 / 情绪 / 应对」拆成可核算的分项。
 *
 * 原则：
 *  - 不把不同频率、不同口径的数据合成一个黑箱「主力意图分」；
 *  - 每个分项都带公式、原始读数、数据日期与缺失标记；
 *  - 情绪分是「当前风险偏好」的横截面读数，不是预测；极端值另做反向提示；
 *  - 美股没有公开的逐笔「主力资金」，用真实成交量构造 OBV 量价资金代理，并明确标注；
 *  - A 股两融是杠杆多空存量，北向实时披露已停止，二者不能互相替代。
 *
 * 方法参考：Wyckoff 吸筹/拉升/派发/下跌四阶段、广度推力、P/C 持仓结构、
 * 量价累积（OBV）、横截面分位与 z 分。全部为确定性计算，不含随机数。
 */

export type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'info' | 'missing';
export type SentimentKey = 'ice' | 'cold' | 'neutral' | 'hot' | 'overheat';
export type PhaseKey = 'accumulate' | 'markup' | 'distribute' | 'markdown' | 'transition';
export type QuadrantKey = 'demand' | 'supply' | 'absorb' | 'exit' | 'neutral';

export interface SeriesPointInput {
  date: string;
  value: number;
  extra?: Record<string, number | string | null>;
}

export interface SectorFlowRowInput {
  name: string;
  changePct: number;
  change5d?: number | null;
  change20d?: number | null;
  change60d?: number | null;
  mainNetInflow: number | null;
  turnover?: number | null;
}

export interface BreadthInput {
  available?: boolean;
  up?: number;
  down?: number;
  flat?: number;
  total?: number;
  asOf?: string;
  caliber?: string;
}

export interface ActivityInput {
  available?: boolean;
  asOf?: string;
  caliber?: string;
  data?: {
    up?: number | null;
    down?: number | null;
    flat?: number | null;
    suspended?: number | null;
    limitUp?: number | null;
    limitDown?: number | null;
    realLimitUp?: number | null;
    realLimitDown?: number | null;
    activity?: string | number | null;
    asOf?: string;
  };
}

export interface LimitRowInput {
  code?: string;
  name?: string;
  changePct?: number | null;
  price?: number | null;
  industry?: string | null;
  limitStreak?: number | null;
  sealAmount?: number | null;
}

export interface LimitPoolInput {
  available?: boolean;
  asOf?: string;
  caliber?: string;
  up?: LimitRowInput[];
  down?: LimitRowInput[];
}

export interface MarginRowInput {
  date: string;
  financingBalance: number | null;
  shortBalance: number | null;
  financingNetBuy: number | null;
  shortNetSell?: number | null;
  floatMktCap?: number | null;
  leverageRatio?: number | null;
  indexClose?: number | null;
  indexChange?: number | null;
}

export interface MarginSnapshotInput {
  available?: boolean;
  asOf?: string | null;
  caliber?: string;
  note?: string;
  rows?: MarginRowInput[];
}

export interface OptionsCategoryInput {
  key?: string | null;
  label: string;
  callOi: number | null;
  putOi: number | null;
  callVolume: number | null;
  putVolume: number | null;
  pcOi: number | null;
  pcVolume: number | null;
}

export interface OptionsSnapshotInput {
  available?: boolean;
  ratios?: Record<string, number>;
  categories?: Record<string, OptionsCategoryInput>;
  asOf?: string;
  caliber?: string;
  reason?: string;
  _fetchedAt?: string;
}

export interface CotMarketInput {
  label: string;
  date: string;
  netRatio: number;
  net: number;
  long?: number;
  short?: number;
  openInterest?: number;
}

export interface CotSnapshotInput {
  available?: boolean;
  markets?: Record<string, CotMarketInput>;
}

export interface ExpiriesSnapshotInput {
  available?: boolean;
  rows?: Array<{ category: string; expiries: string[] }>;
  asOf?: string;
}

export interface SectorSeriesInput {
  id: string;
  label: string;
  defensive?: boolean;
  points: SeriesPointInput[];
}

export interface CNAnalysisInput {
  sectorRows: SectorFlowRowInput[];
  breadth?: BreadthInput | null;
  activity?: ActivityInput | null;
  limitPool?: LimitPoolInput | null;
  margin?: MarginSnapshotInput | null;
  bench: SeriesPointInput[];
  small: SeriesPointInput[];
  growth: SeriesPointInput[];
  hkTech?: SeriesPointInput[];
}

export interface USAnalysisInput {
  sectorSeries: SectorSeriesInput[];
  spy: SeriesPointInput[];
  vix: SeriesPointInput[];
  vix3m: SeriesPointInput[];
  vvix: SeriesPointInput[];
  skew: SeriesPointInput[];
  hyg: SeriesPointInput[];
  rut: SeriesPointInput[];
  xly: SeriesPointInput[];
  xlp: SeriesPointInput[];
  fearGreed: SeriesPointInput[];
  options?: OptionsSnapshotInput | null;
  cot?: CotSnapshotInput | null;
  expiries?: ExpiriesSnapshotInput | null;
}

export interface SubIndex {
  id: string;
  label: string;
  value: number | null;
  weight: number;
  contribution: number | null;
  detail: string;
  source: string;
  formula: string;
}

export interface SectorMetric {
  id: string;
  name: string;
  change1d: number | null;
  change5d: number | null;
  change20d: number | null;
  change60d: number | null;
  excess5d: number | null;
  excess20d: number | null;
  excess60d: number | null;
  flow: number | null;
  flowRatio: number | null;
  flowStrength: number | null;
  volumeRatio: number | null;
  quadrant: QuadrantKey;
  quadrantLabel: string;
  tag: string;
  confirmations: number;
  defensive?: boolean;
}

export interface Divergence {
  id: string;
  title: string;
  severity: 1 | 2 | 3;
  tone: Tone;
  evidence: string[];
  meaning: string;
  confirm: string;
  invalidate: string;
}

export interface PlaybookItem {
  id: string;
  title: string;
  status: 'active' | 'watch' | 'inactive';
  action: string;
  position: string;
  trigger: string;
  invalidation: string;
  evidence: string[];
  tone: Tone;
}

export interface CNMarginBlock {
  available: boolean;
  asOf: string | null;
  financingBalance: number | null;
  shortBalance: number | null;
  financingNetBuy5d: number | null;
  financingChg20d: number | null;
  shortChg20d: number | null;
  leverageRatio: number | null;
  longShortRatio: number | null;
  financingPercentile: number | null;
  shortPercentile: number | null;
  series: Array<{ date: string; financing: number; short: number; netBuy: number }>;
  reading: string;
  tone: Tone;
  note: string;
}

export interface CNLimitBlock {
  upCount: number | null;
  downCount: number | null;
  realUpCount: number | null;
  realDownCount: number | null;
  flatCount: number | null;
  suspended: number | null;
  activity: string | number | null;
  limitRatio: number | null;
  maxStreak: number | null;
  sealUpYi: number | null;
  sealDownYi: number | null;
  sealBalance: number | null;
  reading: string;
  tone: Tone;
  asOf: string | null;
}

export interface USOptionsRow {
  key: string;
  label: string;
  callOi: number | null;
  putOi: number | null;
  pcOi: number | null;
  callVolume: number | null;
  putVolume: number | null;
  pcVolume: number | null;
  reading: string;
  tone: Tone;
}

export interface USVolRow {
  id: string;
  label: string;
  value: number | null;
  percentile: number | null;
  state: string;
  tone: Tone;
}

export interface USCotRow {
  key: string;
  label: string;
  date: string;
  netRatio: number;
  stale: boolean;
  reading: string;
  tone: Tone;
}

export interface USOptionsBlock {
  available: boolean;
  asOf: string | null;
  fetchedAt: string | null;
  reason: string | null;
  ratios: Record<string, number>;
  rows: USOptionsRow[];
  totalPcOi: number | null;
  totalPcVolume: number | null;
  hedgingTilt: number | null;
  putDemand: number | null;
  vol: USVolRow[];
  cot: USCotRow[];
  expectedMove: { expiry: string; dte: number; pct: number; spot: number | null } | null;
  reading: string;
  tone: Tone;
}

export interface FlowPulse {
  totalFlow: number | null;
  netInflow: number | null;
  netOutflow: number | null;
  bullBearRatio: number | null;
  flowBreadth: number | null;
  concentration: number | null;
  rotation: number | null;
  consistency: number | null;
  flowMedian: number | null;
  allFlows: SectorMetric[];
  resonanceUp: SectorMetric[];
  resonanceDown: SectorMetric[];
  risers: Array<{ name: string; rank5: number; rank20: number; change: number }>;
  fallers: Array<{ name: string; rank5: number; rank20: number; change: number }>;
  priceUpFlowOut: SectorMetric[];
  priceDownFlowIn: SectorMetric[];
  topInflow: SectorMetric[];
  topOutflow: SectorMetric[];
  strongest: SectorMetric[];
  weakest: SectorMetric[];
  defensiveSpread: number | null;
}

export interface CapitalAnalysis {
  market: 'CN' | 'US';
  asOf: string | null;
  score: number | null;
  coverage: number;
  regime: { key: SentimentKey; label: string; tone: Tone; read: string };
  phase: { key: PhaseKey; label: string; tone: Tone; read: string; flowBreadth: number | null; priceBreadth: number | null };
  subIndices: SubIndex[];
  sectors: SectorMetric[];
  flowPulse: FlowPulse;
  margin: CNMarginBlock | null;
  limits: CNLimitBlock | null;
  usOptions: USOptionsBlock | null;
  divergences: Divergence[];
  playbook: { base: PlaybookItem; rules: PlaybookItem[] };
  fearGreed: { value: number | null; classification: string | null; divergence: number | null } | null;
  dataGaps: string[];
}

// ─────────────────────────────────────────────────────────────
// 基础数学
// ─────────────────────────────────────────────────────────────

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function mean(values: number[]): number | null {
  const list = values.filter(finite);
  if (!list.length) return null;
  return list.reduce((a, b) => a + b, 0) / list.length;
}

/** 百分位：小于 x 的占一半、等于 x 的占一半，0-100。 */
export function percentileOf(values: number[], x: number | null | undefined): number | null {
  if (x == null || !Number.isFinite(x)) return null;
  const list = values.filter(finite);
  if (list.length < 5) return null;
  let below = 0;
  let equal = 0;
  for (const v of list) {
    if (v < x) below += 1;
    else if (v === x) equal += 1;
  }
  return ((below + equal * 0.5) / list.length) * 100;
}

function sortedByDate(points: SeriesPointInput[] | undefined): SeriesPointInput[] {
  return [...(points ?? [])]
    .filter((p) => Number.isFinite(Number(p?.value)))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function lastValue(points: SeriesPointInput[] | undefined): number | null {
  const list = sortedByDate(points);
  return list.length ? Number(list[list.length - 1].value) : null;
}

/** 区间收益（%）。 */
export function returnPct(points: SeriesPointInput[] | undefined, days: number): number | null {
  const list = sortedByDate(points);
  if (list.length <= days) return null;
  const cur = Number(list[list.length - 1].value);
  const prev = Number(list[list.length - 1 - days].value);
  if (!(prev > 0) || !Number.isFinite(cur)) return null;
  return (cur / prev - 1) * 100;
}

function median(values: number[]): number | null {
  const list = values.filter(finite).sort((a, b) => a - b);
  if (!list.length) return null;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
}

function spearman(a: number[], b: number[]): number | null {
  if (a.length !== b.length || a.length < 5) return null;
  const rank = (arr: number[]) => {
    const idx = arr.map((v, i) => ({ v, i })).sort((x, y) => x.v - y.v);
    const out = new Array(arr.length).fill(0);
    idx.forEach((item, r) => { out[item.i] = r + 1; });
    return out;
  };
  const ra = rank(a);
  const rb = rank(b);
  const n = a.length;
  const ma = (n + 1) / 2;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i += 1) {
    const x = ra[i] - ma;
    const y = rb[i] - ma;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : null;
}

/** 两条序列按日期对齐后逐日相除。 */
function ratioByDate(a: SeriesPointInput[], b: SeriesPointInput[]): SeriesPointInput[] {
  const map = new Map(sortedByDate(b).map((p) => [p.date, Number(p.value)]));
  return sortedByDate(a)
    .filter((p) => map.has(p.date))
    .map((p) => ({ date: p.date, value: Number(p.value) / (map.get(p.date) || NaN) }))
    .filter((p) => Number.isFinite(p.value) && p.value > 0);
}

function fmtPct(v: number | null | undefined, digits = 2): string {
  return v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function fmtYi(v: number | null | undefined, digits = 1): string {
  return v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)} 亿`;
}

function fmtNum(v: number | null | undefined, digits = 2): string {
  return v == null ? '—' : v.toFixed(digits);
}

// ─────────────────────────────────────────────────────────────
// 分档与阶段
// ─────────────────────────────────────────────────────────────

const REGIME_BANDS: Array<{ key: SentimentKey; label: string; tone: Tone; min: number; read: string }> = [
  { key: 'overheat', label: '过热', tone: 'bad', min: 80, read: '资金与价格同时拥挤，追高的赔率最差；优先兑现、对冲，而不是加仓。' },
  { key: 'hot', label: '偏热', tone: 'warn', min: 62, read: '风险偏好在扩张，但只做资金与相对强弱同时确认的方向；回踩加、不追高。' },
  { key: 'neutral', label: '中性', tone: 'neutral', min: 42, read: '多空都没有决定性优势；等宽度与资金同向，避免用手感替代确认。' },
  { key: 'cold', label: '偏冷', tone: 'info', min: 22, read: '资金收缩、当日宽度不足；先防守，等吸筹与当日宽度回升同时出现。' },
  { key: 'ice', label: '冰点', tone: 'warn', min: -Infinity, read: '情绪极端低迷；逆向机会在形成，但必须等波动与信用止跌，分批而不是一次打满。' },
];

function regimeOf(score: number | null): CapitalAnalysis['regime'] {
  if (score == null) {
    return { key: 'neutral', label: '样本不足', tone: 'missing', read: '分项覆盖不足，暂不判断态势。' };
  }
  const band = REGIME_BANDS.find((b) => score >= b.min) ?? REGIME_BANDS[REGIME_BANDS.length - 1];
  return { key: band.key, label: band.label, tone: band.tone, read: band.read };
}

const PHASE_LABEL: Record<PhaseKey, { label: string; tone: Tone; read: string }> = {
  accumulate: { label: '吸筹', tone: 'info', read: '资金在流入，但价格/宽度还没确认；左侧观察，等价格止跌与宽度回升。' },
  markup: { label: '拉升', tone: 'good', read: '资金与价格同向扩张；趋势最顺，回踩不破关键均线可持有。' },
  distribute: { label: '派发', tone: 'warn', read: '价格在反弹高位，但资金/量价确认开始背离；减少追高，先兑现弱分支。' },
  markdown: { label: '退潮', tone: 'bad', read: '资金流出、价格走弱；不接飞刀，等成交与宽度同时止跌。' },
  transition: { label: '过渡', tone: 'neutral', read: '四象限信号不一致；降低交易频率，等下一次共振。' },
};

function phaseOf(flowBreadth: number | null, priceBreadth: number | null): CapitalAnalysis['phase'] {
  if (flowBreadth == null || priceBreadth == null) {
    return { key: 'transition', ...PHASE_LABEL.transition, flowBreadth, priceBreadth };
  }
  let key: PhaseKey = 'transition';
  if (flowBreadth >= 0.55 && priceBreadth >= 0.55) key = 'markup';
  else if (flowBreadth >= 0.55 && priceBreadth < 0.5) key = 'accumulate';
  else if (flowBreadth < 0.45 && priceBreadth >= 0.5) key = 'distribute';
  else if (flowBreadth < 0.45 && priceBreadth < 0.5) key = 'markdown';
  return { key, ...PHASE_LABEL[key], flowBreadth, priceBreadth };
}

const QUADRANT_LABEL: Record<QuadrantKey, string> = {
  demand: '主动做多',
  supply: '借涨派发',
  absorb: '逆势吸筹',
  exit: '主动撤退',
  neutral: '信号不足',
};

function quadrantOf(x: number | null, y: number | null): QuadrantKey {
  if (x == null || y == null) return 'neutral';
  if (Math.abs(x) < 0.15 && Math.abs(y) < 2) return 'neutral';
  if (x > 0 && y > 0) return 'demand';
  if (x > 0 && y <= 0) return 'supply';
  if (x <= 0 && y > 0) return 'absorb';
  return 'exit';
}

function compositeOf(subIndices: SubIndex[]): { score: number | null; coverage: number } {
  let weighted = 0;
  let total = 0;
  let weightSum = 0;
  for (const item of subIndices) {
    weightSum += item.weight;
    if (item.value == null) continue;
    weighted += item.value * item.weight;
    total += item.weight;
  }
  const score = total > 0 ? Math.round((weighted / total) * 10) / 10 : null;
  // 贡献按「可用权重」归一，使各分项贡献之和 = 情绪分 - 50，便于核对。
  for (const item of subIndices) {
    item.contribution = item.value == null || total <= 0
      ? null
      : Math.round(((item.value - 50) * item.weight / total) * 10) / 10;
  }
  return {
    score,
    coverage: weightSum > 0 ? total / weightSum : 0,
  };
}

function sub(
  id: string,
  label: string,
  value: number | null,
  weight: number,
  detail: string,
  source: string,
  formula: string,
): SubIndex {
  return {
    id,
    label,
    value: value == null ? null : Math.round(clamp(value, 0, 100) * 10) / 10,
    weight,
    contribution: value == null ? null : Math.round((clamp(value, 0, 100) - 50) * weight * 10) / 10,
    detail,
    source,
    formula,
  };
}

// ─────────────────────────────────────────────────────────────
// A 股
// ─────────────────────────────────────────────────────────────

function buildMarginBlock(input?: MarginSnapshotInput | null, bench20?: number | null): CNMarginBlock | null {
  if (!input || input.available === false || !Array.isArray(input.rows) || input.rows.length < 2) return null;
  const rows = [...input.rows].sort((a, b) => a.date.localeCompare(b.date));
  const latest = rows[rows.length - 1];
  const prev20 = rows[Math.max(0, rows.length - 21)];
  const last5 = rows.slice(-5);
  const financingChg20d = prev20?.financingBalance != null && prev20.financingBalance > 0 && latest.financingBalance != null
    ? (latest.financingBalance / prev20.financingBalance - 1) * 100
    : null;
  const shortChg20d = prev20?.shortBalance != null && prev20.shortBalance > 0 && latest.shortBalance != null
    ? (latest.shortBalance / prev20.shortBalance - 1) * 100
    : null;
  const financingNetBuy5d = last5.every((r) => Number.isFinite(Number(r.financingNetBuy)))
    ? last5.reduce((s, r) => s + Number(r.financingNetBuy), 0)
    : null;
  const financingValues = rows.map((r) => Number(r.financingBalance)).filter(finite);
  const shortValues = rows.map((r) => Number(r.shortBalance)).filter(finite);
  const financingPercentile = percentileOf(financingValues, latest.financingBalance);
  const shortPercentile = percentileOf(shortValues, latest.shortBalance);
  const longShortRatio = latest.shortBalance && latest.financingBalance
    ? latest.financingBalance / latest.shortBalance
    : null;

  let reading = '两融余额变化不大，杠杆多空没有给出方向。';
  let tone: Tone = 'neutral';
  if (financingChg20d != null && financingChg20d < -2 && shortChg20d != null && shortChg20d > 3) {
    reading = `融资余额 20 日 ${fmtPct(financingChg20d)}（近一年 ${fmtNum(financingPercentile, 0)} 分位），融券余额 ${fmtPct(shortChg20d)}（${fmtNum(shortPercentile, 0)} 分位）：多头在降杠杆、空头在加仓，筹码结构偏防御。反弹先看空头回补，而不是新增多头。`;
    tone = 'bad';
  } else if (financingChg20d != null && financingChg20d < -2) {
    reading = `融资余额 20 日 ${fmtPct(financingChg20d)}，杠杆多头在撤退；若指数仍在高位，说明上涨更多由存量资金支撑，追高赔率差。`;
    tone = 'warn';
  } else if (financingChg20d != null && financingChg20d > 2) {
    reading = `融资余额 20 日 ${fmtPct(financingChg20d)}（近一年 ${fmtNum(financingPercentile, 0)} 分位），杠杆多头在加仓；需要价格与资金同步确认，否则容易形成拥挤交易。`;
    tone = 'warn';
  } else if (financingChg20d != null && bench20 != null && financingChg20d > 0.8 && bench20 < -1) {
    reading = `融资余额 20 日 ${fmtPct(financingChg20d)}，而沪深 300 同期 ${fmtPct(bench20)}：杠杆资金在逆势加仓，反弹时是燃料，破位后会放大被动减仓。`;
    tone = 'warn';
  } else if (financingChg20d != null && bench20 != null && financingChg20d < -0.8 && bench20 > 1) {
    reading = `融资余额 20 日 ${fmtPct(financingChg20d)}，指数同期 ${fmtPct(bench20)}：上涨去杠杆，结构更健康，回撤时抛压更小。`;
    tone = 'good';
  }
  if (shortChg20d != null && shortChg20d > 12 && financingChg20d != null && financingChg20d >= -2) {
    reading += ` 融券余额 20 日 ${fmtPct(shortChg20d)}，空头杠杆在增加。`;
    tone = tone === 'good' ? 'warn' : tone;
  }
  if (financingNetBuy5d != null && financingNetBuy5d > 100 && financingChg20d != null && financingChg20d < -2) {
    reading += ` 但最近 5 日融资净买入 ${fmtYi(financingNetBuy5d)}，出现短线回补；回补能否延续要看指数能否站稳 20 日线。`;
  }

  return {
    available: true,
    asOf: latest.date,
    financingBalance: latest.financingBalance,
    shortBalance: latest.shortBalance,
    financingNetBuy5d,
    financingChg20d,
    shortChg20d,
    leverageRatio: latest.leverageRatio ?? (latest.floatMktCap && latest.financingBalance ? (latest.financingBalance / latest.floatMktCap) * 100 : null),
    longShortRatio,
    financingPercentile,
    shortPercentile,
    series: rows.slice(-60).map((r) => ({
      date: r.date,
      financing: Number(r.financingBalance ?? 0),
      short: Number(r.shortBalance ?? 0),
      netBuy: Number(r.financingNetBuy ?? 0),
    })),
    reading,
    tone,
    note: input.note ?? '融资=多头杠杆，融券=空头杠杆；北向实时披露已停止，两者不可互相替代',
  };
}

function buildLimitBlock(activity?: ActivityInput | null, limitPool?: LimitPoolInput | null): CNLimitBlock | null {
  const data = activity?.data ?? {};
  const upRows = limitPool?.up ?? [];
  const downRows = limitPool?.down ?? [];
  const upCount = Number.isFinite(Number(data.limitUp)) ? Number(data.limitUp) : null;
  const downCount = Number.isFinite(Number(data.limitDown)) ? Number(data.limitDown) : null;
  const realUpCount = Number.isFinite(Number(data.realLimitUp)) ? Number(data.realLimitUp) : null;
  const realDownCount = Number.isFinite(Number(data.realLimitDown)) ? Number(data.realLimitDown) : null;
  const flatCount = Number.isFinite(Number(data.flat)) ? Number(data.flat) : null;
  const suspended = Number.isFinite(Number(data.suspended)) ? Number(data.suspended) : null;
  const hasCounts = [upCount, downCount, realUpCount, realDownCount].some((v) => v != null);
  if (!hasCounts && !upRows.length && !downRows.length) return null;
  const limitRatio = upCount != null && downCount != null
    ? (upCount + downCount > 0 ? (upCount / (upCount + downCount)) * 100 : 50)
    : null;

  const maxStreak = upRows.length
    ? Math.max(...upRows.map((r) => Number(r.limitStreak ?? 0)))
    : null;
  const sealUpYi = upRows.length
    ? upRows.reduce((s, r) => s + Number(r.sealAmount ?? 0), 0) / 1e8
    : null;
  const sealDownYi = downRows.length
    ? downRows.reduce((s, r) => s + Number(r.sealAmount ?? 0), 0) / 1e8
    : null;
  const sealBalance = sealUpYi != null && sealDownYi != null && sealUpYi + sealDownYi > 0
    ? (sealUpYi / (sealUpYi + sealDownYi)) * 100
    : null;

  let reading = '涨跌停结构未给出明确方向。';
  let tone: Tone = 'neutral';
  if (limitRatio != null) {
    if (upCount === 0 && downCount === 0) {
      reading = '涨停与跌停均为 0，短线没有极端筹码；结构由宽度与资金决定。';
      tone = 'neutral';
    } else if (limitRatio > 80) {
      reading = `涨停 ${upCount} 家 / 跌停 ${downCount ?? 0} 家，封板资金 ${fmtYi(sealUpYi)}；短线情绪偏强。`;
      tone = 'good';
    } else if (limitRatio < 35) {
      reading = `涨停 ${upCount ?? 0} 家 / 跌停 ${downCount} 家，封板资金 ${fmtYi(sealDownYi)}；亏钱效应在扩散。`;
      tone = 'bad';
    } else {
      reading = `涨停 ${upCount ?? 0} 家 / 跌停 ${downCount ?? 0} 家，多空分化，连板高度 ${maxStreak ?? '—'}。`;
    }
  } else {
    reading = '涨跌停统计不完整，只能看梯队与封单，不能据此判断短线多空。';
    tone = 'missing';
  }

  return {
    upCount,
    downCount,
    realUpCount,
    realDownCount,
    flatCount,
    suspended,
    activity: data.activity ?? null,
    limitRatio,
    maxStreak,
    sealUpYi,
    sealDownYi,
    sealBalance,
    reading,
    tone,
    asOf: data.asOf ?? activity?.asOf ?? null,
  };
}

/** 把资金脉冲从「四个数字」扩成可核对的攻守清单，A 股/美股共用口径。 */
function enrichFlowPulse(
  sectors: SectorMetric[],
  base: Pick<FlowPulse, 'totalFlow' | 'flowBreadth' | 'concentration' | 'rotation' | 'consistency' | 'topInflow' | 'topOutflow' | 'strongest' | 'weakest' | 'defensiveSpread'>,
): FlowPulse {
  const withFlow = sectors.filter((s) => finite(s.flow) && s.flow != null);
  const netInflow = withFlow.length ? withFlow.reduce((sum, s) => sum + Math.max(0, s.flow ?? 0), 0) : null;
  const netOutflow = withFlow.length ? withFlow.reduce((sum, s) => sum + Math.abs(Math.min(0, s.flow ?? 0)), 0) : null;
  const bullBearRatio = netInflow != null && netOutflow != null && netInflow + netOutflow > 0
    ? (netInflow / (netInflow + netOutflow)) * 100
    : null;

  const rank = (field: 'change5d' | 'change20d') => {
    const list = sectors.filter((s) => finite(s[field]) && s[field] != null).sort((a, b) => (b[field] ?? 0) - (a[field] ?? 0));
    return new Map(list.map((s, i) => [s.name, i + 1]));
  };
  const rank5 = rank('change5d');
  const rank20 = rank('change20d');
  const moves = [...rank5.entries()]
    .filter(([name]) => rank20.has(name))
    .map(([name, r5]) => {
      const r20 = rank20.get(name) as number;
      return { name, rank5: r5, rank20: r20, change: r20 - r5 };
    })
    .sort((a, b) => b.change - a.change);

  const resonanceUp = sectors
    .filter((s) => (s.change5d ?? 0) > 0 && (s.change20d ?? 0) > 0 && (s.flow ?? 0) > 0)
    .sort((a, b) => (b.flow ?? 0) - (a.flow ?? 0));
  const resonanceDown = sectors
    .filter((s) => (s.change5d ?? 0) < 0 && (s.change20d ?? 0) < 0 && (s.flow ?? 0) < 0)
    .sort((a, b) => (a.flow ?? 0) - (b.flow ?? 0));

  return {
    ...base,
    netInflow,
    netOutflow,
    bullBearRatio,
    flowMedian: median(sectors.map((s) => s.flowRatio).filter(finite)),
    allFlows: [...withFlow].sort((a, b) => (b.flow ?? 0) - (a.flow ?? 0)),
    resonanceUp,
    resonanceDown,
    risers: moves.filter((m) => m.change > 0).slice(0, 3),
    fallers: moves.filter((m) => m.change < 0).slice(-3).reverse(),
    priceUpFlowOut: sectors
      .filter((s) => (s.change20d ?? 0) > 2 && (s.flow ?? 0) < 0)
      .sort((a, b) => (b.change20d ?? 0) - (a.change20d ?? 0)),
    priceDownFlowIn: sectors
      .filter((s) => (s.change20d ?? 0) < -2 && (s.flow ?? 0) > 0)
      .sort((a, b) => (a.change20d ?? 0) - (b.change20d ?? 0)),
  };
}

export function analyzeCN(input: CNAnalysisInput): CapitalAnalysis {
  const bench = sortedByDate(input.bench);
  const bench5 = returnPct(bench, 5);
  const bench20 = returnPct(bench, 20);
  const bench60 = returnPct(bench, 60);
  const small5 = returnPct(input.small, 5);
  const small20 = returnPct(input.small, 20);
  const growth5 = returnPct(input.growth, 5);

  const rows = input.sectorRows.filter((r) => Number.isFinite(Number(r.changePct)));
  const sectors: SectorMetric[] = rows.map((r) => {
    const change5d = Number.isFinite(Number(r.change5d)) ? Number(r.change5d) : null;
    const change20d = Number.isFinite(Number(r.change20d)) ? Number(r.change20d) : null;
    const change60d = Number.isFinite(Number(r.change60d)) ? Number(r.change60d) : null;
    const flow = Number.isFinite(Number(r.mainNetInflow)) ? Number(r.mainNetInflow) : null;
    const turnoverYi = Number.isFinite(Number(r.turnover)) && Number(r.turnover) > 0 ? Number(r.turnover) / 10000 : null;
    const flowRatio = flow != null && turnoverYi ? (flow / turnoverYi) * 100 : null;
    const flowStrength = flowRatio != null ? 50 + 50 * Math.tanh(flowRatio / 2) : null;
    const excess5d = change5d != null && bench5 != null ? change5d - bench5 : null;
    const excess20d = change20d != null && bench20 != null ? change20d - bench20 : null;
    const excess60d = change60d != null && bench60 != null ? change60d - bench60 : null;
    const x = excess20d ?? excess5d;
    const y = flowStrength != null ? flowStrength - 50 : null;
    const quadrant = quadrantOf(x, y);
    const confirmations = [
      (change5d ?? 0) > 0,
      (change20d ?? 0) > 0,
      (flow ?? 0) > 0,
    ].filter(Boolean).length;
    return {
      id: r.name,
      name: r.name,
      change1d: Number(r.changePct),
      change5d,
      change20d,
      change60d,
      excess5d,
      excess20d,
      excess60d,
      flow,
      flowRatio,
      flowStrength,
      volumeRatio: null,
      quadrant,
      quadrantLabel: QUADRANT_LABEL[quadrant],
      tag: QUADRANT_LABEL[quadrant],
      confirmations,
    };
  }).sort((a, b) => (b.excess20d ?? -999) - (a.excess20d ?? -999));

  const validFlow = sectors.filter((s) => s.flow != null);
  const flowBreadth = validFlow.length ? validFlow.filter((s) => (s.flow ?? 0) > 0).length / validFlow.length : null;
  const totalFlow = validFlow.length ? validFlow.reduce((s, r) => s + (r.flow ?? 0), 0) : null;
  const flowRatios = sectors.map((s) => s.flowRatio).filter(finite);
  const medianFlowRatio = median(flowRatios);
  const positiveFlows = validFlow.map((s) => s.flow ?? 0).filter((v) => v > 0).sort((a, b) => b - a);
  const positiveSum = positiveFlows.reduce((a, b) => a + b, 0);
  const concentration = positiveSum > 0
    ? positiveFlows.slice(0, 3).reduce((a, b) => a + b, 0) / positiveSum
    : null;

  const chg20ByName = new Map(sectors.map((s) => [s.name, s.change20d]));
  const aligned5: number[] = [];
  const aligned20: number[] = [];
  for (const s of sectors) {
    if (s.change5d != null && chg20ByName.get(s.name) != null) {
      aligned5.push(s.change5d);
      aligned20.push(chg20ByName.get(s.name) as number);
    }
  }
  const rho = spearman(aligned5, aligned20);
  const rotation = rho == null ? null : ((1 - rho) / 2) * 100;

  const resonance = sectors.filter((s) =>
    (s.change5d ?? 0) > 0 && (s.change20d ?? 0) > 0 && (s.flow ?? 0) > 0
  ).length + sectors.filter((s) =>
    (s.change5d ?? 0) < 0 && (s.change20d ?? 0) < 0 && (s.flow ?? 0) < 0
  ).length;
  const consistency = sectors.length ? (resonance / sectors.length) * 100 : null;

  const up = input.breadth?.up;
  const down = input.breadth?.down;
  const breadthShare = up != null && down != null && up + down > 0 ? (up / (up + down)) * 100 : null;
  const priceBreadth = sectors.length ? sectors.filter((s) => (s.change5d ?? 0) > 0).length / sectors.length : null;

  const limitBlock = buildLimitBlock(input.activity, input.limitPool);
  const margin = buildMarginBlock(input.margin, bench20);
  const limitRatio = limitBlock?.limitRatio ?? null;

  const sizeSpread = (small5 != null && bench5 != null ? small5 - bench5 : 0)
    + 0.4 * (growth5 != null && bench5 != null ? growth5 - bench5 : 0)
    + 0.2 * (small20 != null && bench20 != null ? small20 - bench20 : 0);

  const subIndices: SubIndex[] = [
    sub(
      'breadth',
      '行业宽度',
      breadthShare,
      0.18,
      up != null ? `${up} 涨 / ${down ?? 0} 跌（${input.breadth?.total ?? '—'} 个行业）` : '宽度不可得',
      '腾讯行业榜',
      '上涨行业 ÷ (上涨 + 下跌)',
    ),
    sub(
      'flow-breadth',
      '资金广度',
      flowBreadth == null ? null : flowBreadth * 100,
      0.2,
      `${validFlow.filter((s) => (s.flow ?? 0) > 0).length}/${validFlow.length} 个行业主力净流入为正`,
      '腾讯行业榜',
      '净流入行业数 ÷ 有效行业数',
    ),
    sub(
      'flow-intensity',
      '资金强度',
      medianFlowRatio == null ? null : 50 + 50 * Math.tanh(medianFlowRatio / 2),
      0.14,
      `行业中位资金强度 ${fmtPct(medianFlowRatio, 2)}（主力净流入 ÷ 成交额）`,
      '腾讯行业榜',
      '50 + 50×tanh(中位资金强度 ÷ 2)',
    ),
    sub(
      'limit',
      '涨跌停结构',
      limitRatio,
      0.14,
      limitBlock ? `涨停 ${limitBlock.upCount ?? '—'} / 跌停 ${limitBlock.downCount ?? '—'}；连板高度 ${limitBlock.maxStreak ?? '—'}` : '涨跌停不可得',
      '乐咕乐股 + 涨停池',
      '涨停 ÷ (涨停 + 跌停)',
    ),
    sub(
      'size',
      '小盘 / 成长相对强弱',
      bench5 == null ? null : 50 + clamp(sizeSpread * 8, -50, 50),
      0.1,
      `小盘 5 日 ${fmtPct(small5 != null && bench5 != null ? small5 - bench5 : null)} vs 沪深300；成长 5 日 ${fmtPct(growth5 != null && bench5 != null ? growth5 - bench5 : null)}`,
      '中证1000 / 创业板指',
      '50 + 8×(小盘超额 + 0.4×成长超额)',
    ),
    sub(
      'consistency',
      '三周期共振',
      consistency,
      0.12,
      `${resonance}/${sectors.length} 个行业 5 日、20 日与资金方向一致`,
      '腾讯行业榜',
      '三周期同向行业数 ÷ 总行业数',
    ),
    sub(
      'momentum',
      '指数动量',
      bench20 == null ? null : 50 + clamp((bench20 * 4 + (bench5 ?? 0) * 4), -50, 50),
      0.12,
      `沪深300 5 日 ${fmtPct(bench5)} / 20 日 ${fmtPct(bench20)} / 60 日 ${fmtPct(bench60)}`,
      '本地历史库',
      '50 + 4×(20日收益 + 5日收益)',
    ),
  ];

  const { score, coverage } = compositeOf(subIndices);
  const regime = regimeOf(score);
  const phase = phaseOf(flowBreadth, priceBreadth);

  const topInflow = [...sectors].filter((s) => (s.flow ?? 0) > 0).sort((a, b) => (b.flow ?? 0) - (a.flow ?? 0)).slice(0, 3);
  const topOutflow = [...sectors].filter((s) => (s.flow ?? 0) < 0).sort((a, b) => (a.flow ?? 0) - (b.flow ?? 0)).slice(0, 3);
  const strongest = [...sectors].filter((s) => s.excess20d != null).slice(0, 3);
  const weakest = [...sectors].filter((s) => s.excess20d != null).slice(-3).reverse();

  const divergences: Divergence[] = [];
  const add = (d: Divergence) => divergences.push(d);

  if (margin?.financingChg20d != null && margin.financingChg20d < -2 && margin.shortChg20d != null && margin.shortChg20d > 3) {
    add({
      id: 'margin-deleveraging',
      title: '多头降杠杆、空头加仓，筹码结构转防御',
      severity: 3,
      tone: 'bad',
      evidence: [
        `融资余额 20 日 ${fmtPct(margin.financingChg20d)}（近一年 ${fmtNum(margin.financingPercentile, 0)} 分位）`,
        `融券余额 20 日 ${fmtPct(margin.shortChg20d)}（${fmtNum(margin.shortPercentile, 0)} 分位）`,
        `融资/融券 ${fmtNum(margin.longShortRatio, 1)} 倍`,
      ],
      meaning: '多头杠杆在撤、空头杠杆在加，这是筹码结构的防御化；反弹更可能是空头回补，而不是新增资金推动。',
      confirm: '融资余额继续下降，指数反弹无量或冲高回落。',
      invalidate: '融资余额止跌回升，同时融券余额回落。',
    });
  }

  if (margin?.financingChg20d != null && bench20 != null && margin.financingChg20d > 0.8 && bench20 < -1) {
    add({
      id: 'margin-dip-buy',
      title: '杠杆资金逆势加仓，破位会放大抛压',
      severity: 3,
      tone: 'warn',
      evidence: [
        `融资余额 20 日 ${fmtPct(margin.financingChg20d)}`,
        `沪深300 20 日 ${fmtPct(bench20)}`,
        `融资余额处于近一年 ${fmtNum(margin.financingPercentile, 0)} 分位`,
      ],
      meaning: '杠杆资金把下跌当成机会，但这类仓位对回撤最敏感；若指数再破位，会触发被动减仓。',
      confirm: '指数 5 日继续走弱且融资净买入转负。',
      invalidate: '指数收复 20 日线，融资余额继续上升但融券余额不增。',
    });
  }

  if (bench5 != null && bench5 > 0.8 && breadthShare != null && breadthShare < 40) {
    add({
      id: 'breadth-divergence',
      title: '指数在涨，行业宽度没跟上',
      severity: 3,
      tone: 'bad',
      evidence: [`沪深300 5 日 ${fmtPct(bench5)}`, `行业宽度 ${fmtPct(breadthShare, 0)}（${up ?? '—'} 涨 / ${down ?? '—'} 跌）`],
      meaning: '上涨由少数权重/主题拉动，资金没有扩散；这种结构对利空更脆弱。',
      confirm: '宽度继续低于 40%，且资金广度跌破 45%。',
      invalidate: '宽度回到 55% 以上，同时资金广度扩张。',
    });
  }

  const supply = sectors.filter((s) => (s.change20d ?? 0) > 2 && (s.flow ?? 0) < 0).slice(0, 4);
  if (supply.length) {
    add({
      id: 'price-up-flow-out',
      title: '涨得最好的行业里，资金在借涨出货',
      severity: 2,
      tone: 'warn',
      evidence: supply.map((s) => `${s.name}：20 日 ${fmtPct(s.change20d)}，主力 ${fmtYi(s.flow)}`),
      meaning: '价格强势但资金净流出，说明上涨更多由存量/散户承接；不宜把涨幅当成资金确认。',
      confirm: '这些行业 5 日转弱，且资金继续流出。',
      invalidate: '资金回流为正，且 5 日相对强弱继续领先。',
    });
  }

  const absorb = sectors.filter((s) => (s.change20d ?? 0) < -2 && (s.flow ?? 0) > 0).slice(0, 4);
  if (absorb.length) {
    add({
      id: 'price-down-flow-in',
      title: '下跌行业里出现逆势吸筹',
      severity: 1,
      tone: 'info',
      evidence: absorb.map((s) => `${s.name}：20 日 ${fmtPct(s.change20d)}，主力 ${fmtYi(s.flow)}`),
      meaning: '价格还在跌但资金转为净流入，属于左侧信号；需要价格止跌确认，不能直接抄底。',
      confirm: '5 日跌幅收窄、资金连续 2-3 日净流入。',
      invalidate: '资金重新转为净流出，或行业跌破前低。',
    });
  }

  if (limitBlock?.upCount != null && limitBlock?.downCount != null && limitBlock.upCount >= 20 && limitBlock.downCount >= 10) {
    add({
      id: 'limit-split',
      title: '涨停与跌停同时很多，情绪高度分裂',
      severity: 2,
      tone: 'warn',
      evidence: [`涨停 ${limitBlock.upCount} 家、跌停 ${limitBlock.downCount} 家`, `封板资金 涨停 ${fmtYi(limitBlock.sealUpYi)} / 跌停 ${fmtYi(limitBlock.sealDownYi)}`],
      meaning: '这不是全面风险偏好上升，而是资金在少数题材里抱团；追高的容错率低。',
      confirm: '跌停家数继续增加，或涨停封板资金下降。',
      invalidate: '跌停家数回落到个位数，且宽度扩张。',
    });
  }

  if (sizeSpread > 1.5 && breadthShare != null && breadthShare < 45) {
    add({
      id: 'small-cap-speculation',
      title: '小盘/成长跑赢，但宽度不支持',
      severity: 2,
      tone: 'warn',
      evidence: [`小盘 5 日超额 ${fmtPct(small5 != null && bench5 != null ? small5 - bench5 : null)}`, `行业宽度 ${fmtPct(breadthShare, 0)}`],
      meaning: '资金集中在少数高弹性方向，属于投机性抱团；一旦宽度继续收缩，回撤会很快。',
      confirm: '小盘超额回落，同时涨停家数下降。',
      invalidate: '宽度回到 55% 以上，小盘超额保持。',
    });
  }

  if (totalFlow != null && totalFlow < -200 && bench5 != null && bench5 > 0) {
    add({
      id: 'flow-total-negative',
      title: '指数上涨，但全市场主力资金净流出',
      severity: 2,
      tone: 'warn',
      evidence: [`行业主力净流入合计 ${fmtYi(totalFlow)}`, `沪深300 5 日 ${fmtPct(bench5)}`],
      meaning: '上涨缺少资金确认，更可能是空头回补或权重护盘；持续性要打折。',
      confirm: '资金合计连续 3 日为负。',
      invalidate: '资金合计转正，且上涨行业数扩张。',
    });
  }

  if (margin?.shortChg20d != null && margin.shortChg20d > 12) {
    add({
      id: 'short-leverage-up',
      title: '融券余额快速上升，空头杠杆在加码',
      severity: 2,
      tone: 'bad',
      evidence: [`融券余额 20 日 ${fmtPct(margin.shortChg20d)}`, `融券/融资余额比 ${fmtNum(margin.longShortRatio, 1)} 倍`],
      meaning: '空头杠杆增加会压制反弹高度；若价格同时走弱，容易形成负反馈。',
      confirm: '融券余额继续上升，且指数跌破 20 日线。',
      invalidate: '融券余额回落，指数收复 20 日线。',
    });
  }

  const flowPulse: FlowPulse = enrichFlowPulse(sectors, {
    totalFlow,
    flowBreadth,
    concentration,
    rotation,
    consistency,
    topInflow,
    topOutflow,
    strongest,
    weakest,
    defensiveSpread: null,
  });

  const base = buildBasePlaybook('CN', regime, phase, score, margin, limitBlock);
  const rules = buildRules('CN', {
    regime,
    phase,
    sectors,
    topInflow,
    topOutflow,
    strongest,
    weakest,
    concentration,
    rotation,
    breadthShare,
    margin,
    limits: limitBlock,
    usOptions: null,
    creditExcess20: null,
    vixTerm: null,
    vixValue: null,
    obvBreadth: null,
    defensiveSpread: null,
  });

  const dataGaps: string[] = [];
  if (!input.sectorRows.length) dataGaps.push('行业资金快照不可得');
  if (up == null) dataGaps.push('行业宽度不可得');
  if (!input.activity?.data) dataGaps.push('全市场涨跌停不可得');
  if (!margin) dataGaps.push('两融汇总不可得（不是 0，是未取到）');
  if (!input.limitPool?.up?.length && !input.limitPool?.down?.length) dataGaps.push('涨停/跌停梯队不可得');

  return {
    market: 'CN',
    asOf: input.breadth?.asOf ?? margin?.asOf ?? null,
    score,
    coverage,
    regime,
    phase,
    subIndices,
    sectors,
    flowPulse,
    margin,
    limits: limitBlock,
    usOptions: null,
    divergences: divergences.sort((a, b) => b.severity - a.severity),
    playbook: { base, rules },
    fearGreed: null,
    dataGaps,
  };
}

// ─────────────────────────────────────────────────────────────
// 美股
// ─────────────────────────────────────────────────────────────

function obvSeries(points: SeriesPointInput[]): number[] {
  const list = sortedByDate(points);
  const out: number[] = [0];
  for (let i = 1; i < list.length; i += 1) {
    const prev = Number(list[i - 1].value);
    const cur = Number(list[i].value);
    const volume = Number(list[i].extra?.volume ?? 0);
    const delta = cur > prev ? volume : cur < prev ? -volume : 0;
    out.push(out[i - 1] + delta);
  }
  return out;
}

function avgVolume(points: SeriesPointInput[], days: number): number | null {
  const list = sortedByDate(points).slice(-days);
  const vols = list.map((p) => Number(p.extra?.volume)).filter(finite);
  return vols.length ? vols.reduce((a, b) => a + b, 0) / vols.length : null;
}

function buildUSOptions(
  input: USAnalysisInput,
  spy20: number | null,
  vixPct: number | null,
  vvixPct: number | null,
  skewPct: number | null,
  vixValue: number | null,
  term: number | null,
): USOptionsBlock {
  const snap = input.options;
  const categories = snap?.categories ?? {};
  const rows: USOptionsRow[] = [];
  const order = ['total', 'index', 'equity', 'etp', 'spx', 'vix'];
  for (const key of order) {
    const c = categories[key];
    if (!c) continue;
    let reading = '结构中性';
    let tone: Tone = 'neutral';
    if (key === 'total') {
      if (c.pcOi != null && c.pcOi > 1.0) { reading = 'Put 持仓占优，整体偏防御'; tone = 'warn'; }
      else if (c.pcOi != null && c.pcOi < 0.7) { reading = 'Call 持仓占优，多头/备兑结构为主'; tone = 'info'; }
    }
    if (key === 'index' && c.pcOi != null && c.pcOi > 1.1) { reading = '机构指数对冲偏重'; tone = 'warn'; }
    if (key === 'equity' && c.pcOi != null && c.pcOi < 0.65) { reading = '个股端 Call 拥挤，散户偏多'; tone = 'warn'; }
    if (key === 'spx' && c.pcOi != null && c.pcOi > 1.2) { reading = 'SPX Put 存量高，尾部保护需求强'; tone = 'warn'; }
    if (key === 'vix' && c.pcOi != null && c.pcOi < 0.7) { reading = 'VIX Call 存量大，波动率多头在押注'; tone = 'info'; }
    if (key === 'etp' && c.pcOi != null && c.pcOi > 1.1) { reading = 'ETF Put 对冲偏重'; tone = 'warn'; }
    rows.push({
      key,
      label: c.label,
      callOi: c.callOi,
      putOi: c.putOi,
      pcOi: c.pcOi,
      callVolume: c.callVolume,
      putVolume: c.putVolume,
      pcVolume: c.pcVolume,
      reading,
      tone,
    });
  }

  const total = categories.total;
  const index = categories.index;
  const equity = categories.equity;
  const totalPcOi = total?.pcOi ?? null;
  const totalPcVolume = total?.pcVolume ?? null;
  const hedgingTilt = index?.pcOi != null && equity?.pcOi != null && equity.pcOi > 0
    ? index.pcOi / equity.pcOi
    : null;

  let putDemand: number | null = null;
  if (totalPcOi != null || totalPcVolume != null) {
    const oiScore = totalPcOi != null ? clamp(50 + (totalPcOi - 0.75) * 80, 0, 100) : null;
    const volScore = totalPcVolume != null ? clamp(50 + (totalPcVolume - 0.85) * 70, 0, 100) : null;
    if (oiScore != null && volScore != null) putDemand = oiScore * 0.65 + volScore * 0.35;
    else putDemand = oiScore ?? volScore;
  }

  const vol: USVolRow[] = [
    {
      id: 'vix',
      label: 'VIX',
      value: vixValue,
      percentile: vixPct,
      state: vixPct == null ? '—' : vixPct > 80 ? '极端高波动' : vixPct > 50 ? '偏高' : vixPct < 20 ? '低波动' : '中性',
      tone: vixPct == null ? 'missing' : vixPct > 80 ? 'bad' : vixPct > 50 ? 'warn' : 'good',
    },
    {
      id: 'term',
      label: 'VIX / VIX3M',
      value: term,
      percentile: null,
      state: term == null ? '—' : term > 1 ? '倒挂：近端压力' : term > 0.92 ? '平坦' : '正价差：平静',
      tone: term == null ? 'missing' : term > 1 ? 'bad' : term > 0.92 ? 'warn' : 'good',
    },
    {
      id: 'vvix',
      label: 'VVIX',
      value: lastValue(input.vvix),
      percentile: vvixPct,
      state: vvixPct == null ? '—' : vvixPct > 80 ? '波动率的波动极端' : vvixPct > 50 ? '偏高' : '温和',
      tone: vvixPct == null ? 'missing' : vvixPct > 80 ? 'bad' : vvixPct > 50 ? 'warn' : 'good',
    },
    {
      id: 'skew',
      label: 'SKEW',
      value: lastValue(input.skew),
      percentile: skewPct,
      state: skewPct == null ? '—' : skewPct > 85 ? '尾部对冲需求极高' : skewPct > 60 ? '偏高' : '正常',
      tone: skewPct == null ? 'missing' : skewPct > 85 ? 'bad' : skewPct > 60 ? 'warn' : 'good',
    },
  ];

  const cot: USCotRow[] = [];
  if (input.cot?.markets) {
    const today = Date.now();
    for (const [key, m] of Object.entries(input.cot.markets)) {
      if (!m || !Number.isFinite(Number(m.netRatio))) continue;
      const ageDays = Number.isFinite(Date.parse(m.date)) ? (today - Date.parse(m.date)) / 86_400_000 : 999;
      const stale = ageDays > 14;
      let reading = '非商业净持仓接近平衡';
      let tone: Tone = 'neutral';
      if (m.netRatio > 0.1) { reading = '非商业净多头占优'; tone = 'good'; }
      if (m.netRatio < -0.1) { reading = '非商业净空头占优'; tone = 'bad'; }
      if (stale) { reading += '；数据陈旧，不能当作本周仓位'; tone = 'warn'; }
      cot.push({ key, label: m.label, date: m.date, netRatio: m.netRatio, stale, reading, tone });
    }
  }

  let expectedMove: USOptionsBlock['expectedMove'] = null;
  const expiries = (input.expiries?.rows ?? [])
    .flatMap((r) => r.expiries ?? [])
    .map((d) => String(d).slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Date.parse(d) >= Date.now() - 86_400_000)
    .sort();
  const nextExpiry = expiries[0];
  const spot = lastValue(input.spy);
  if (nextExpiry && vixValue != null && spot != null) {
    const dte = Math.max(1, Math.ceil((Date.parse(nextExpiry) - Date.now()) / 86_400_000));
    expectedMove = {
      expiry: nextExpiry,
      dte,
      pct: (vixValue / 100) * Math.sqrt(dte / 365) * 100,
      spot,
    };
  }

  let reading = '期权持仓结构未取到。';
  let tone: Tone = 'missing';
  if (rows.length) {
    if (hedgingTilt != null && hedgingTilt > 1.5 && (equity?.pcOi ?? 1) < 0.7) {
      reading = `机构指数 Put/Call 持仓 ${fmtNum(index?.pcOi)}，个股端仅 ${fmtNum(equity?.pcOi)}：机构在对冲、散户在追涨，属「防御性持仓」结构。`;
      tone = 'warn';
    } else if (totalPcOi != null && totalPcOi > 1.1) {
      reading = `全市场 Put/Call 未平仓 ${fmtNum(totalPcOi)}，Put 存量占优，期权市场整体偏防御。`;
      tone = 'warn';
    } else if (totalPcOi != null && totalPcOi < 0.7) {
      reading = `全市场 Put/Call 未平仓 ${fmtNum(totalPcOi)}，Call 存量占优，期权市场偏多但拥挤度在上升。`;
      tone = 'info';
    } else {
      reading = `全市场 Put/Call 未平仓 ${fmtNum(totalPcOi)}、成交 ${fmtNum(totalPcVolume)}，多空结构接近平衡。`;
      tone = 'neutral';
    }
    if (vixPct != null && vixPct < 20 && spy20 != null && spy20 > 3 && skewPct != null && skewPct > 70) {
      reading += ' 低波动上涨 + 高 SKEW：现货平静，但尾部保护并不便宜。';
      tone = 'warn';
    }
  }

  return {
    available: rows.length > 0,
    asOf: snap?.asOf ?? null,
    fetchedAt: snap?._fetchedAt ?? null,
    reason: snap?.reason ?? null,
    ratios: snap?.ratios ?? {},
    rows,
    totalPcOi,
    totalPcVolume,
    hedgingTilt,
    putDemand,
    vol,
    cot: cot.sort((a, b) => (a.stale === b.stale ? 0 : a.stale ? 1 : -1)),
    expectedMove,
    reading,
    tone,
  };
}

const US_SECTOR_META: Record<string, { label: string; defensive: boolean }> = {
  XLK: { label: '科技', defensive: false },
  XLF: { label: '金融', defensive: false },
  XLE: { label: '能源', defensive: false },
  XLV: { label: '医疗', defensive: true },
  XLI: { label: '工业', defensive: false },
  XLY: { label: '可选消费', defensive: false },
  XLP: { label: '必需消费', defensive: true },
  XLU: { label: '公用事业', defensive: true },
  XLB: { label: '原材料', defensive: false },
  XLRE: { label: '房地产', defensive: true },
  XLC: { label: '通信', defensive: false },
};

export function analyzeUS(input: USAnalysisInput): CapitalAnalysis {
  const spy = sortedByDate(input.spy);
  const spy5 = returnPct(spy, 5);
  const spy20 = returnPct(spy, 20);
  const spy60 = returnPct(spy, 60);

  const sectors: SectorMetric[] = input.sectorSeries.map((s) => {
    const meta = US_SECTOR_META[s.id.replace(/^yahoo:/, '')] ?? { label: s.label, defensive: !!s.defensive };
    const points = sortedByDate(s.points);
    const r5 = returnPct(points, 5);
    const r20 = returnPct(points, 20);
    const r60 = returnPct(points, 60);
    const obv = obvSeries(points);
    const avg20 = avgVolume(points, 20);
    const obvFlow = avg20 && obv.length > 20
      ? ((obv[obv.length - 1] - obv[obv.length - 21]) / (avg20 * 20)) * 100
      : null;
    const avg5 = avgVolume(points, 5);
    const volumeRatio = avg5 && avg20 ? avg5 / avg20 : null;
    const flowStrength = obvFlow != null ? 50 + 50 * Math.tanh(obvFlow / 8) : null;
    const excess5d = r5 != null && spy5 != null ? r5 - spy5 : null;
    const excess20d = r20 != null && spy20 != null ? r20 - spy20 : null;
    const excess60d = r60 != null && spy60 != null ? r60 - spy60 : null;
    const quadrant = quadrantOf(excess20d ?? excess5d, flowStrength != null ? flowStrength - 50 : null);
    const confirmations = [
      (r5 ?? 0) > 0,
      (r20 ?? 0) > 0,
      (obvFlow ?? 0) > 0,
    ].filter(Boolean).length;
    return {
      id: s.id,
      name: meta.label,
      change1d: returnPct(points, 1),
      change5d: r5,
      change20d: r20,
      change60d: r60,
      excess5d,
      excess20d,
      excess60d,
      flow: obvFlow,
      flowRatio: obvFlow,
      flowStrength,
      volumeRatio,
      quadrant,
      quadrantLabel: QUADRANT_LABEL[quadrant],
      tag: QUADRANT_LABEL[quadrant],
      confirmations,
      defensive: meta.defensive,
    };
  }).sort((a, b) => (b.excess20d ?? -999) - (a.excess20d ?? -999));

  const valid = sectors.filter((s) => s.excess20d != null);
  const priceBreadth = valid.length ? valid.filter((s) => (s.excess20d ?? 0) > 0).length / valid.length : null;
  const obvBreadth = valid.length ? valid.filter((s) => (s.flow ?? 0) > 0).length / valid.length : null;

  const chg5 = sectors.map((s) => s.excess5d).filter(finite);
  const chg20 = sectors.map((s) => s.excess20d).filter(finite);
  const rho = chg5.length === chg20.length ? spearman(chg5, chg20) : null;
  const rotation = rho == null ? null : ((1 - rho) / 2) * 100;
  const positives = sectors.map((s) => Math.max(0, s.flow ?? 0)).sort((a, b) => b - a);
  const positiveSum = positives.reduce((a, b) => a + b, 0);
  const concentration = positiveSum > 0 ? positives.slice(0, 3).reduce((a, b) => a + b, 0) / positiveSum : null;

  const defensive = sectors.filter((s) => s.defensive && s.excess20d != null);
  const cyclical = sectors.filter((s) => !s.defensive && s.excess20d != null);
  const defensiveAvg = mean(defensive.map((s) => s.excess20d as number));
  const cyclicalAvg = mean(cyclical.map((s) => s.excess20d as number));
  const defensiveSpread = defensiveAvg != null && cyclicalAvg != null ? defensiveAvg - cyclicalAvg : null;

  const vix = input.vix;
  const vix3m = input.vix3m;
  const vixValue = lastValue(vix);
  const vix3mValue = lastValue(vix3m);
  const vixPct = percentileOf(vix.map((p) => Number(p.value)), vixValue);
  const term = vixValue != null && vix3mValue ? vixValue / vix3mValue : null;
  const termSeries = ratioByDate(vix, vix3m);
  const termPct = percentileOf(termSeries.map((p) => p.value), term);
  const vvixPct = percentileOf(input.vvix.map((p) => Number(p.value)), lastValue(input.vvix));
  const skewPct = percentileOf(input.skew.map((p) => Number(p.value)), lastValue(input.skew));

  const creditRatio = ratioByDate(input.hyg, spy);
  const creditPct = percentileOf(creditRatio.map((p) => p.value), lastValue(creditRatio));
  const hyg20 = returnPct(input.hyg, 20);
  const creditExcess20 = hyg20 != null && spy20 != null ? hyg20 - spy20 : null;
  const rut20 = returnPct(input.rut, 20);
  const rutExcess20 = rut20 != null && spy20 != null ? rut20 - spy20 : null;
  const xly20 = returnPct(input.xly, 20);
  const xlp20 = returnPct(input.xlp, 20);
  const riskSpread = (rutExcess20 ?? 0) + (xly20 != null && xlp20 != null ? xly20 - xlp20 : 0);

  const fngValue = lastValue(input.fearGreed);
  const fngClass = (() => {
    const last = sortedByDate(input.fearGreed).slice(-1)[0];
    const raw = last?.extra?.classification;
    return typeof raw === 'string' ? raw : null;
  })();

  const options = buildUSOptions(input, spy20, vixPct, vvixPct, skewPct, vixValue, term);
  const putDemand = options.putDemand;

  const subIndices: SubIndex[] = [
    sub(
      'breadth',
      '板块宽度',
      priceBreadth == null ? null : priceBreadth * 100,
      0.16,
      `${valid.filter((s) => (s.excess20d ?? 0) > 0).length}/${valid.length} 个行业 20 日跑赢 SPY`,
      'Yahoo 行业 ETF',
      '跑赢 SPY 的行业数 ÷ 有效行业数',
    ),
    sub(
      'obv-breadth',
      '量价资金广度',
      obvBreadth == null ? null : obvBreadth * 100,
      0.16,
      `${valid.filter((s) => (s.flow ?? 0) > 0).length}/${valid.length} 个行业 OBV 20 日净累积为正`,
      'Yahoo 成交量',
      'OBV 20 日变化 > 0 的行业占比',
    ),
    sub(
      'credit',
      '信用确认',
      creditPct,
      0.14,
      `HYG/SPY 比值处于近一年 ${fmtNum(creditPct, 0)} 分位；20 日信用超额 ${fmtPct(creditExcess20)}`,
      'HYG / SPY',
      'HYG 与 SPY 比值的历史分位',
    ),
    sub(
      'vol-term',
      '波动期限结构',
      termPct == null ? null : 100 - termPct,
      0.14,
      `VIX/VIX3M ${fmtNum(term, 3)}（${termPct == null ? '—' : `近一年 ${fmtNum(termPct, 0)} 分位`}）`,
      'VIX / VIX3M',
      '100 - 期限比历史分位',
    ),
    sub(
      'tail',
      '尾部对冲成本',
      skewPct == null ? null : 100 - skewPct,
      0.12,
      `SKEW ${fmtNum(lastValue(input.skew), 1)}，近一年 ${fmtNum(skewPct, 0)} 分位`,
      'CBOE SKEW',
      '100 - SKEW 历史分位',
    ),
    sub(
      'options',
      '期权多空结构',
      putDemand == null ? null : 100 - putDemand,
      0.16,
      options.available
        ? `全市场 P/C 持仓 ${fmtNum(options.totalPcOi)}、成交 ${fmtNum(options.totalPcVolume)}；机构对冲倾斜 ${fmtNum(options.hedgingTilt)}`
        : 'CBOE 期权结构不可得',
      'CBOE OI / Volume',
      '100 - (0.65×持仓 Put 需求 + 0.35×成交 Put 需求)',
    ),
    sub(
      'risk-appetite',
      '风险偏好',
      spy20 == null ? null : 50 + clamp(riskSpread * 4, -50, 50),
      0.12,
      `罗素 2000 20 日超额 ${fmtPct(rutExcess20)}；可选消费 vs 必需消费 20 日差 ${fmtPct(xly20 != null && xlp20 != null ? xly20 - xlp20 : null)}`,
      'RUT / XLY / XLP',
      '50 + 4×(小盘超额 + 可选-必需消费差)',
    ),
  ];

  const { score, coverage } = compositeOf(subIndices);
  const regime = regimeOf(score);
  const phase = phaseOf(obvBreadth, priceBreadth);

  const fearGreedDivergence = fngValue != null && score != null ? score - fngValue : null;

  const topInflow = [...sectors].filter((s) => (s.flow ?? 0) > 0).sort((a, b) => (b.flow ?? 0) - (a.flow ?? 0)).slice(0, 3);
  const topOutflow = [...sectors].filter((s) => (s.flow ?? 0) < 0).sort((a, b) => (a.flow ?? 0) - (b.flow ?? 0)).slice(0, 3);
  const strongest = [...sectors].filter((s) => s.excess20d != null).slice(0, 3);
  const weakest = [...sectors].filter((s) => s.excess20d != null).slice(-3).reverse();

  const divergences: Divergence[] = [];
  const add = (d: Divergence) => divergences.push(d);

  if (spy20 != null && spy20 > 1.5 && priceBreadth != null && priceBreadth < 0.45) {
    add({
      id: 'narrow-rally',
      title: '指数在涨，但多数行业没跟上',
      severity: 3,
      tone: 'bad',
      evidence: [`SPY 20 日 ${fmtPct(spy20)}`, `仅 ${valid.filter((s) => (s.excess20d ?? 0) > 0).length}/${valid.length} 个行业跑赢 SPY`],
      meaning: '上涨集中在少数权重，市场内部宽度不足；这种结构对利率或龙头的利空更敏感。',
      confirm: '宽度继续低于 45%，且 OBV 资金广度同步走弱。',
      invalidate: '宽度回到 55% 以上，领涨行业扩散。',
    });
  }

  if (creditExcess20 != null && spy20 != null && spy20 > 1 && creditExcess20 < -1.5) {
    add({
      id: 'credit-divergence',
      title: '股指走强，信用资产掉队',
      severity: 3,
      tone: 'bad',
      evidence: [`SPY 20 日 ${fmtPct(spy20)}`, `HYG 相对 SPY 20 日 ${fmtPct(creditExcess20)}`, `HYG/SPY 比值近一年 ${fmtNum(creditPct, 0)} 分位`],
      meaning: '高收益债没有确认股市的风险偏好，通常是信用利差走阔的早期信号；别把指数强势当成全面 risk-on。',
      confirm: 'HYG 继续跑输，且 VIX 期限结构转平/倒挂。',
      invalidate: 'HYG 重新跑赢 SPY，信用比值回升。',
    });
  }

  if (term != null && term > 1) {
    add({
      id: 'vol-backwardation',
      title: 'VIX 期限结构倒挂，近端压力大于远端',
      severity: 3,
      tone: 'bad',
      evidence: [`VIX ${fmtNum(vixValue, 2)} / VIX3M ${fmtNum(vix3mValue, 2)} = ${fmtNum(term, 3)}`, `VIX 近一年 ${fmtNum(vixPct, 0)} 分位`],
      meaning: '市场在为眼前的风险定价，而不是远期；这种状态下反弹容易失败，杠杆应下调。',
      confirm: '倒挂持续 2 个交易日以上，且 SKEW 同步抬升。',
      invalidate: '期限比回到 0.95 以下。',
    });
  }

  if (skewPct != null && skewPct > 85 && vixPct != null && vixPct < 55) {
    add({
      id: 'tail-hedge',
      title: '现货不慌，但尾部保护很贵',
      severity: 2,
      tone: 'warn',
      evidence: [`SKEW ${fmtNum(lastValue(input.skew), 1)}（近一年 ${fmtNum(skewPct, 0)} 分位）`, `VIX ${fmtNum(vixValue, 2)}（近一年 ${fmtNum(vixPct, 0)} 分位）`],
      meaning: '机构在买远尾保护而近端波动不高；这类结构常见于「表面平静、内部对冲」的阶段。',
      confirm: 'SKEW 维持高位，且 Put/Call 持仓继续上升。',
      invalidate: 'SKEW 回落到 60 分位以下，或 VIX 快速上行释放压力。',
    });
  }

  if (options.hedgingTilt != null && options.hedgingTilt > 1.5 && (options.rows.find((r) => r.key === 'equity')?.pcOi ?? 1) < 0.7) {
    add({
      id: 'institutional-hedge',
      title: '机构在对冲，散户在追涨',
      severity: 2,
      tone: 'warn',
      evidence: [
        `指数期权 P/C 持仓 ${fmtNum(options.rows.find((r) => r.key === 'index')?.pcOi)}`,
        `股票期权 P/C 持仓 ${fmtNum(options.rows.find((r) => r.key === 'equity')?.pcOi)}`,
        `对冲倾斜 ${fmtNum(options.hedgingTilt)}（指数 ÷ 股票）`,
      ],
      meaning: '两个期权池的多空结构相反：机构用指数 Put 对冲，个股端 Call 更拥挤。跟随机构的对冲方向，比追个股 Call 更稳。',
      confirm: '指数 P/C 持仓继续上升，且 SPX Put 存量不降。',
      invalidate: '股票端 P/C 持仓回升、指数端回落，结构收敛。',
    });
  }

  if (defensiveSpread != null && defensiveSpread > 2) {
    add({
      id: 'defensive-rotation',
      title: '资金转向防御，周期在失血',
      severity: 2,
      tone: 'warn',
      evidence: [`防御行业（XLV/XLP/XLU/XLRE）20 日平均超额 ${fmtPct(defensiveAvg)}`, `周期行业平均超额 ${fmtPct(cyclicalAvg)}`, `防御-周期差 ${fmtPct(defensiveSpread)}`],
      meaning: '这不是普涨，而是风险预算在收缩；进攻方向应让位给低 beta 与现金流。',
      confirm: '防御价差继续扩大，且信用同步走弱。',
      invalidate: '周期行业重新跑赢，防御价差收敛到 0 附近。',
    });
  }

  if (rutExcess20 != null && rutExcess20 < -3) {
    add({
      id: 'small-cap-weak',
      title: '小盘持续跑输，风险偏好没有扩散',
      severity: 2,
      tone: 'warn',
      evidence: [`罗素 2000 相对 SPY 20 日 ${fmtPct(rutExcess20)}`, `SPY 20 日 ${fmtPct(spy20)}`],
      meaning: '小盘对流动性与信用更敏感；它们不参与，说明上涨更依赖少数大盘股。',
      confirm: '小盘继续跑输，且 HYG 同步走弱。',
      invalidate: '小盘超额回到 0 以上。',
    });
  }

  if (spy20 != null && spy20 > 1 && obvBreadth != null && obvBreadth < 0.35) {
    add({
      id: 'obv-divergence',
      title: '指数上涨，但量价资金没有确认',
      severity: 2,
      tone: 'warn',
      evidence: [`SPY 20 日 ${fmtPct(spy20)}`, `OBV 净累积为正的行业仅 ${fmtNum(obvBreadth * 100, 0)}%`],
      meaning: '上涨缺少成交量确认，更像空头回补或少数权重拉动；追高的持续性要打折。',
      confirm: 'OBV 广度继续低于 35%，且指数滞涨。',
      invalidate: 'OBV 广度回到 50% 以上。',
    });
  }

  if (fearGreedDivergence != null && Math.abs(fearGreedDivergence) >= 25) {
    add({
      id: 'external-fng-divergence',
      title: '自算资金情绪与外部恐惧贪婪指数背离',
      severity: 1,
      tone: 'info',
      evidence: [`自算情绪 ${fmtNum(score, 1)}`, `alternative.me 恐惧贪婪 ${fmtNum(fngValue, 0)}（${fngClass ?? '—'}）`, `差 ${fearGreedDivergence >= 0 ? '+' : ''}${fearGreedDivergence.toFixed(0)} 分`],
      meaning: 'fear & greed 主要由价格/波动/宽度构成，自算分更偏资金与期权结构；两者背离时，以结构证据为准，不把外部指数当结论。',
      confirm: '结构证据（宽度、信用、期权）继续朝自算分方向走。',
      invalidate: '外部指数与结构证据重新收敛。',
    });
  }

  const flowPulse: FlowPulse = enrichFlowPulse(sectors, {
    totalFlow: null,
    flowBreadth: obvBreadth,
    concentration,
    rotation,
    consistency: null,
    topInflow,
    topOutflow,
    strongest,
    weakest,
    defensiveSpread,
  });

  const base = buildBasePlaybook('US', regime, phase, score, null, null);
  const rules = buildRules('US', {
    regime,
    phase,
    sectors,
    topInflow,
    topOutflow,
    strongest,
    weakest,
    concentration,
    rotation,
    breadthShare: priceBreadth == null ? null : priceBreadth * 100,
    margin: null,
    limits: null,
    usOptions: options,
    creditExcess20,
    vixTerm: term,
    vixValue,
    obvBreadth: obvBreadth == null ? null : obvBreadth * 100,
    defensiveSpread,
  });

  const dataGaps: string[] = [];
  if (!input.sectorSeries.length) dataGaps.push('行业 ETF 序列不可得');
  if (!options.available) dataGaps.push('CBOE 期权持仓不可得');
  if (!input.cot?.markets) dataGaps.push('CFTC COT 不可得');
  if (!input.expiries?.rows?.length) dataGaps.push('期权到期日历不可得');

  return {
    market: 'US',
    asOf: lastValueDate(spy),
    score,
    coverage,
    regime,
    phase,
    subIndices,
    sectors,
    flowPulse,
    margin: null,
    limits: null,
    usOptions: options,
    divergences: divergences.sort((a, b) => b.severity - a.severity),
    playbook: { base, rules },
    fearGreed: { value: fngValue, classification: fngClass, divergence: fearGreedDivergence },
    dataGaps,
  };
}

function lastValueDate(points: SeriesPointInput[]): string | null {
  const list = sortedByDate(points);
  return list.length ? list[list.length - 1].date : null;
}

// ─────────────────────────────────────────────────────────────
// 应对手册
// ─────────────────────────────────────────────────────────────

function buildBasePlaybook(
  market: 'CN' | 'US',
  regime: CapitalAnalysis['regime'],
  phase: CapitalAnalysis['phase'],
  score: number | null,
  margin: CNMarginBlock | null,
  limits: CNLimitBlock | null,
): PlaybookItem {
  const actionByRegime: Record<SentimentKey, { position: string; action: string; tone: Tone }> = {
    overheat: { position: '仓位上限 30–40%', action: '兑现涨幅、收紧止损；不追高，不用杠杆放大', tone: 'bad' },
    hot: { position: '仓位上限 60–70%', action: '持有资金与相对强弱双确认的方向；回踩加、冲高不追', tone: 'warn' },
    neutral: { position: '仓位上限 40–50%', action: '半仓等确认；不做方向性重仓，保留现金与对冲预算', tone: 'neutral' },
    cold: { position: '仓位上限 20–30%', action: '防守优先；只做资金回流 + 价格止跌的左侧小仓', tone: 'info' },
    ice: { position: '仓位上限 ≤20%，分 3 批', action: '逆向观察，先等波动回落/信用止跌，再分批而不是一次打满', tone: 'warn' },
  };
  const base = actionByRegime[regime.key];
  const evidence = [
    `情绪分 ${fmtNum(score, 1)}`,
    `资金阶段 ${phase.label}`,
    market === 'CN' && margin ? `融资余额 20 日 ${fmtPct(margin.financingChg20d)}` : '',
    market === 'CN' && limits ? `涨停/跌停 ${limits.upCount ?? '—'}/${limits.downCount ?? '—'}` : '',
  ].filter(Boolean);
  return {
    id: 'base',
    title: `${market === 'CN' ? 'A 股' : '美股'}基准应对：${regime.label} · ${phase.label}`,
    status: 'active',
    action: `${regime.read} ${base.action}`,
    position: base.position,
    trigger: '按下方规则逐条检查触发条件；单一分项不构成加仓理由。',
    invalidation: '情绪分回到 42–58 中性区，或资金阶段切换到相反象限。',
    evidence,
    tone: base.tone,
  };
}

interface RuleContext {
  regime: CapitalAnalysis['regime'];
  phase: CapitalAnalysis['phase'];
  sectors: SectorMetric[];
  topInflow: SectorMetric[];
  topOutflow: SectorMetric[];
  strongest: SectorMetric[];
  weakest: SectorMetric[];
  concentration: number | null;
  rotation: number | null;
  breadthShare: number | null;
  margin: CNMarginBlock | null;
  limits: CNLimitBlock | null;
  usOptions: USOptionsBlock | null;
  creditExcess20: number | null;
  vixTerm: number | null;
  vixValue: number | null;
  obvBreadth: number | null;
  defensiveSpread: number | null;
}

function buildRules(market: 'CN' | 'US', ctx: RuleContext): PlaybookItem[] {
  const rules: PlaybookItem[] = [];
  const add = (item: PlaybookItem) => rules.push(item);

  const demand = ctx.sectors.filter((s) => s.quadrant === 'demand').slice(0, 3);
  const supply = ctx.sectors.filter((s) => s.quadrant === 'supply').slice(0, 3);
  const absorb = ctx.sectors.filter((s) => s.quadrant === 'absorb').slice(0, 3);

  if (demand.length) {
    add({
      id: 'demand-quadrant',
      title: '主动做多象限：资金与相对强弱同向',
      status: (ctx.regime.key === 'hot' || ctx.regime.key === 'neutral') ? 'active' : 'watch',
      action: `只在「主动做多」象限里选方向；当前 ${demand.map((s) => s.name).join('、')} 同时满足资金流入与相对强势。`,
      position: ctx.regime.key === 'neutral' ? '单方向不超过 15%，合计不超过 40%' : '单方向不超过 20%，合计不超过 60%',
      trigger: '回踩 5/20 日均线不破，且资金保持净流入。',
      invalidation: '资金转为净流出，或 20 日相对强弱跌回 0 以下。',
      evidence: demand.map((s) => `${s.name}：20 日超额 ${fmtPct(s.excess20d)}，资金强度 ${fmtNum(s.flowRatio, 2)}%`),
      tone: 'good',
    });
  } else if (ctx.sectors.length >= 5) {
    add({
      id: 'no-demand',
      title: '没有行业落在「主动做多」象限',
      status: 'active',
      action: '不做新的方向性做多；资金与相对强弱没有同时转正，等至少 2 个行业共振再动手。',
      position: '权益仓位比基准再降 10 个百分点',
      trigger: '出现 ≥2 个行业同时满足 20 日超额 > 0 且资金净流入。',
      invalidation: '共振行业数增加、宽度回到 55% 以上。',
      evidence: [`0/${ctx.sectors.length} 个行业满足资金+价格双正`],
      tone: 'warn',
    });
  }

  if (supply.length) {
    add({
      id: 'supply-quadrant',
      title: '借涨派发象限：涨幅不等于资金确认',
      status: 'active',
      action: `不追 ${supply.map((s) => s.name).join('、')}；已有仓位用移动止损，反弹减而非加。`,
      position: '这些方向不加仓；已有仓位降到舒适区间',
      trigger: '价格创新高但资金连续 2-3 日净流出。',
      invalidation: '资金回流为正，且相对强弱继续领先。',
      evidence: supply.map((s) => `${s.name}：20 日 ${fmtPct(s.change20d)}，资金 ${fmtPct(s.flowRatio, 2)}%`),
      tone: 'warn',
    });
  }

  if (absorb.length) {
    add({
      id: 'absorb-quadrant',
      title: '逆势吸筹象限：左侧信号，等价格确认',
      status: 'watch',
      action: `把 ${absorb.map((s) => s.name).join('、')} 放进观察池；先等价格止跌，不直接抄底。`,
      position: '确认前不超过 5–10% 试仓',
      trigger: '5 日跌幅收窄 + 资金连续净流入 + 行业不再创新低。',
      invalidation: '资金重新净流出，或跌破前低。',
      evidence: absorb.map((s) => `${s.name}：20 日 ${fmtPct(s.change20d)}，资金 ${fmtPct(s.flowRatio, 2)}%`),
      tone: 'info',
    });
  }

  if (ctx.concentration != null && ctx.concentration > 0.55) {
    add({
      id: 'concentration',
      title: '资金集中在少数方向，扩散不足',
      status: 'active',
      action: '领涨方向的持续性依赖增量资金；集中度高时只做龙头/ETF，不做补涨扩散。',
      position: '降低单一主题暴露，保留 20–30% 现金',
      trigger: '前三净流入占全部净流入的比例继续上升。',
      invalidation: '资金广度回到 55% 以上。',
      evidence: [
        `前三净流入集中度 ${fmtPct(ctx.concentration * 100, 0)}`,
        ctx.margin ? `行业宽度 ${fmtPct(ctx.breadthShare)}` : `价格广度 ${fmtPct(ctx.breadthShare)}`,
      ],
      tone: 'warn',
    });
  }

  if (ctx.rotation != null && ctx.rotation > 70) {
    add({
      id: 'fast-rotation',
      title: '轮动速度过快，隔日追涨的赔率差',
      status: 'active',
      action: '缩短持有周期，等回踩而不是追当日最强；用 ETF 代替个股降低切换成本。',
      position: '单日新增不超过总仓位的 10%',
      trigger: '5 日与 20 日排名相关性继续下降。',
      invalidation: '轮动速度回落到 50 以下。',
      evidence: [`5 日/20 日排名相关 ${fmtNum(100 - ctx.rotation, 0)}，轮动速度 ${fmtNum(ctx.rotation, 0)}`],
      tone: 'warn',
    });
  }

  if (market === 'CN' && ctx.limits?.limitRatio != null && ctx.limits.limitRatio < 40) {
    add({
      id: 'limit-risk',
      title: '跌停多于涨停，短线先防守',
      status: 'active',
      action: '不做跌停附近的接飞刀；已有高 beta 仓位先降，等跌停家数收敛。',
      position: '短线仓位降到 20% 以下',
      trigger: '涨停/跌停比回到 1 以上，且真实跌停减少。',
      invalidation: '跌停家数继续增加，或封板资金继续下降。',
      evidence: [`涨停 ${ctx.limits.upCount ?? '—'} / 跌停 ${ctx.limits.downCount ?? '—'}`, `封板资金 涨停 ${fmtYi(ctx.limits.sealUpYi)} / 跌停 ${fmtYi(ctx.limits.sealDownYi)}`],
      tone: 'bad',
    });
  }

  if (market === 'CN' && ctx.margin?.financingChg20d != null && ctx.margin.financingChg20d > 1.5) {
    add({
      id: 'margin-crowding',
      title: '融资余额抬升，杠杆多头在变拥挤',
      status: 'watch',
      action: '不在放量长阳后加杠杆；用现货替代融资，留出保证金空间。',
      position: '融资仓位不再增加；总杠杆不超过 1.2 倍',
      trigger: '融资余额继续上升而指数滞涨。',
      invalidation: '融资余额回落，指数站稳 20 日线。',
      evidence: [`融资余额 ${fmtYi(ctx.margin.financingBalance, 0)}`, `20 日 ${fmtPct(ctx.margin.financingChg20d)}`, `近一年 ${fmtNum(ctx.margin.financingPercentile, 0)} 分位`],
      tone: 'warn',
    });
  }

  if (market === 'CN' && ctx.margin?.financingChg20d != null && ctx.margin.financingChg20d < -2) {
    const shortUp = ctx.margin.shortChg20d != null && ctx.margin.shortChg20d > 3;
    add({
      id: 'margin-deleveraging',
      title: shortUp ? '多头降杠杆、空头加仓，先防守' : '杠杆多头在撤退，不接平仓盘',
      status: 'active',
      action: shortUp
        ? '不把反弹当反转：先看空头回补能否延续；新增仓位等融资余额止跌、融券余额回落。'
        : '杠杆平仓会放大下跌，反弹先减仓；等融资余额止跌再看新多。',
      position: '权益仓位上限下调 10 个百分点；不用融资抄底',
      trigger: shortUp ? '融资余额继续下降且融券余额上升。' : '融资余额继续下降且指数跌破 20 日线。',
      invalidation: '融资余额止跌回升，同时融券余额回落。',
      evidence: [
        `融资余额 20 日 ${fmtPct(ctx.margin.financingChg20d)}`,
        ctx.margin.shortChg20d != null ? `融券余额 20 日 ${fmtPct(ctx.margin.shortChg20d)}` : '',
        `融资余额近一年 ${fmtNum(ctx.margin.financingPercentile, 0)} 分位`,
      ].filter(Boolean),
      tone: 'bad',
    });
  }

  if (market === 'US' && ctx.usOptions) {
    const o = ctx.usOptions;
    if (o.hedgingTilt != null && o.hedgingTilt > 1.5) {
      add({
        id: 'hedge-follow',
        title: '机构对冲倾斜，跟随保护而不是裸多',
        status: 'active',
        action: '用指数 Put/领口/现金替代裸多；个股端 Call 拥挤，不追高。',
        position: '保护性对冲覆盖 20–30% 仓位',
        trigger: '指数 P/C 持仓继续高于股票端。',
        invalidation: '股票端 P/C 持仓回升、指数端回落，结构收敛。',
        evidence: [`指数 P/C 持仓 ${fmtNum(o.rows.find((r) => r.key === 'index')?.pcOi)}`, `股票 P/C 持仓 ${fmtNum(o.rows.find((r) => r.key === 'equity')?.pcOi)}`, `倾斜 ${fmtNum(o.hedgingTilt)}`],
        tone: 'warn',
      });
    }
    if (o.putDemand != null && o.putDemand > 65) {
      add({
        id: 'put-demand',
        title: 'Put 需求偏高，期权市场在买保护',
        status: 'watch',
        action: '不卖出裸 Put 收权利金；若要逆向，等 Put 需求回落到 50 附近。',
        position: '卖出波动率仓位降到 0',
        trigger: 'Put/Call 持仓与成交同时回落。',
        invalidation: 'Put 需求继续上升，且 VIX 期限倒挂。',
        evidence: [`Put 需求代理 ${fmtNum(o.putDemand, 0)}`, `全市场 P/C 持仓 ${fmtNum(o.totalPcOi)}`, `成交 ${fmtNum(o.totalPcVolume)}`],
        tone: 'warn',
      });
    }
    if (o.expectedMove) {
      add({
        id: 'expected-move',
        title: '到期前的隐含波动区间',
        status: 'watch',
        action: `下一个到期 ${o.expectedMove.expiry}（${o.expectedMove.dte} 天），按 VIX 近似的 1σ 到期波动约 ±${fmtNum(o.expectedMove.pct, 1)}%；不要用止损单贴着现价。`,
        position: '止损与加仓间距至少留 1 个隐含波动',
        trigger: '实际波动超过隐含区间，说明定价被突破。',
        invalidation: 'VIX 快速回落，区间收窄。',
        evidence: [`SPY ${fmtNum(o.expectedMove.spot, 2)}`, `VIX ${fmtNum(ctx.vixValue, 2)}`],
        tone: 'info',
      });
    }
  }

  if (market === 'US' && ctx.creditExcess20 != null && ctx.creditExcess20 < -1.5) {
    add({
      id: 'credit-risk',
      title: '信用不确认股市，先降 beta',
      status: 'active',
      action: '减掉高 beta / 高杠杆方向，增加现金流与短久期；等 HYG 重新跑赢再加风险。',
      position: '权益仓位上限下调 10–20 个百分点',
      trigger: 'HYG/SPY 比值继续走低。',
      invalidation: 'HYG 重新跑赢 SPY，信用比值回升。',
      evidence: [`HYG 相对 SPY 20 日 ${fmtPct(ctx.creditExcess20)}`],
      tone: 'bad',
    });
  }

  if (market === 'US' && ctx.vixTerm != null && ctx.vixTerm > 1) {
    add({
      id: 'vol-regime',
      title: '波动期限倒挂，杠杆先降',
      status: 'active',
      action: '不在倒挂期加杠杆；用现金/短债等波动回落，而不是猜底。',
      position: '杠杆不超过 1 倍；新增仓位分批',
      trigger: 'VIX/VIX3M 连续 2 日 > 1。',
      invalidation: '期限比回到 0.95 以下。',
      evidence: [`VIX/VIX3M ${fmtNum(ctx.vixTerm, 3)}`],
      tone: 'bad',
    });
  }

  if (!rules.length) {
    add({
      id: 'no-rule',
      title: '没有规则被触发',
      status: 'inactive',
      action: '结构一致，按基准手册执行；不为了交易而交易。',
      position: '按基准仓位',
      trigger: '等待下一次宽度/资金/波动共振。',
      invalidation: '—',
      evidence: ['所有分项都在中性区间'],
      tone: 'neutral',
    });
  }

  return rules.sort((a, b) => {
    const rank = { active: 0, watch: 1, inactive: 2 };
    return rank[a.status] - rank[b.status];
  });
}

export const CAPITAL_METHODS = [
  {
    id: 'flow-quadrant',
    title: '资金—价格四象限',
    formula: 'x = 20 日相对基准超额；y = 资金强度（A 股：主力净流入 ÷ 成交额；美股：OBV 20 日净累积 ÷ 同期成交量）',
    caveat: '四象限是横截面分类，不是买卖信号；美股没有公开逐笔主力资金，OBV 是量价代理。',
  },
  {
    id: 'breadth',
    title: '广度与共振',
    formula: '宽度 = 上涨 ÷ (上涨+下跌)；共振 = 5 日、20 日、资金三者同向的行业占比',
    caveat: 'A 股宽度是 31 个行业口径，不是全市场个股家数；两者不可混用。',
  },
  {
    id: 'sentiment',
    title: '情绪分',
    formula: 'Σ(分项 × 权重) ÷ 可用权重；分项为 0–100，50 为中性；缺失分项不补 0，只做权重重归一',
    caveat: '情绪分描述当前结构，不预测点位；极端值只用于反向提示。',
  },
  {
    id: 'margin',
    title: 'A 股两融杠杆',
    formula: '融资余额 = 多头杠杆存量；融券余额 = 空头杠杆存量；杠杆水位 = 融资余额 ÷ 流通市值',
    caveat: '北向资金实时披露已停止；两融不能冒充北向。250 日分位需要历史，样本不足时不显示。',
  },
  {
    id: 'options',
    title: '美股期权多空',
    formula: 'P/C 持仓 = Put 未平仓 ÷ Call 未平仓；机构对冲倾斜 = 指数 P/C 持仓 ÷ 股票 P/C 持仓；Put 需求 = 0.65×持仓分 + 0.35×成交分',
    caveat: '这是持仓结构，不是净 gamma；SPX/VIX 分品种单独看，不合成单一多空分。',
  },
  {
    id: 'vol',
    title: '波动与尾部',
    formula: '期限结构 = VIX ÷ VIX3M；SKEW/VVIX 取近一年分位；到期隐含波动 ≈ VIX × √(DTE/365)',
    caveat: '用 VIX 近似个股/指数期权的隐含波动，不是期权链精算；仅用于设置止损与仓位间距。',
  },
] as const;
