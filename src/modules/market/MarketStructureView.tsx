/**
 * 结构资金：资金流、强弱、多空仓位、情绪与应对。
 *
 * 页面只负责展示；所有分数与判断来自 core/market/capitalStructure.ts，
 * 每个分项都带原始读数、公式与数据日期，缺失就写缺失，不补 0。
 */
import { useMemo, useState } from 'react';
import {
  analyzeCN,
  analyzeUS,
  CAPITAL_METHODS,
  returnPct,
  type CapitalAnalysis,
  type Divergence,
  type PlaybookItem,
  type SectorMetric,
  type SubIndex,
  type Tone,
  type USOptionsBlock,
} from '../../core/market/capitalStructure';
import { useCapital, useSeries } from '../../core/data/hooks';
import { CapitalEvidencePanel } from '../../shared/components/CapitalEvidencePanel';
import { OptionBattlePanel } from './OptionBattlePanel';
import { QuadrantPanel } from './QuadrantPanel';
import { Change, Empty, Panel, Pill } from '../../shared/ui';

// ─── 快照类型（与 /api/v1/snapshot 对齐） ───

export interface BreadthSnap {
  available?: boolean;
  up?: number;
  down?: number;
  flat?: number;
  total?: number;
  asOf?: string;
  caliber?: string;
  _fetchedAt?: string;
}

export interface SectorFlowRow {
  code?: string;
  name: string;
  changePct: number;
  change5d?: number | null;
  change20d?: number | null;
  change60d?: number | null;
  mainNetInflow: number | null;
  turnover?: number | null;
}

export interface SectorFlowSnap {
  available?: boolean;
  rows?: SectorFlowRow[];
  asOf?: string;
  caliber?: string;
  _fetchedAt?: string;
}

export interface OptionsSnap {
  available?: boolean;
  ratios?: Record<string, number>;
  categories?: Record<string, {
    key?: string | null;
    label: string;
    callOi: number | null;
    putOi: number | null;
    callVolume: number | null;
    putVolume: number | null;
    pcOi: number | null;
    pcVolume: number | null;
  }>;
  asOf?: string;
  reason?: string;
  _fetchedAt?: string;
}

export interface CotSnap {
  available?: boolean;
  markets?: Record<string, { label: string; date: string; netRatio: number; net: number; openInterest?: number }>;
}

export interface MarketActivitySnap {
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
  _fetchedAt?: string;
}

export interface LimitRow {
  code: string;
  name: string;
  changePct: number | null;
  price: number | null;
  turnover: number | null;
  industry: string | null;
  limitStreak: number | null;
  sealAmount: number | null;
}

export interface LimitPoolSnap {
  available?: boolean;
  asOf?: string;
  caliber?: string;
  up?: LimitRow[];
  down?: LimitRow[];
  _fetchedAt?: string;
}

export interface MarginRow {
  date: string;
  financingBalance: number | null;
  shortBalance: number | null;
  financingNetBuy: number | null;
  shortNetSell?: number | null;
  leverageRatio?: number | null;
}

export interface MarginSnap {
  available?: boolean;
  asOf?: string | null;
  caliber?: string;
  note?: string;
  rows?: MarginRow[];
  _fetchedAt?: string;
}

export interface ExpiriesSnap {
  available?: boolean;
  rows?: Array<{ category: string; expiries: string[] }>;
}

export type MarketSnapshot =
  | BreadthSnap
  | SectorFlowSnap
  | OptionsSnap
  | CotSnap
  | MarketActivitySnap
  | LimitPoolSnap
  | MarginSnap
  | ExpiriesSnap;

interface Props {
  market: 'CN' | 'US';
  breadth?: BreadthSnap;
  sectorFlow?: SectorFlowSnap;
  conceptFlow?: SectorFlowSnap;
  activity?: MarketActivitySnap;
  limitPool?: LimitPoolSnap;
  options?: OptionsSnap;
  cot?: CotSnap;
  margin?: MarginSnap;
  expiries?: ExpiriesSnap;
  freshness?: Array<{ label: string; value: string; tone?: Tone }>;
}

const US_SECTOR_META = [
  { id: 'XLK', label: '科技', defensive: false },
  { id: 'XLF', label: '金融', defensive: false },
  { id: 'XLE', label: '能源', defensive: false },
  { id: 'XLV', label: '医疗', defensive: true },
  { id: 'XLI', label: '工业', defensive: false },
  { id: 'XLY', label: '可选消费', defensive: false },
  { id: 'XLP', label: '必需消费', defensive: true },
  { id: 'XLU', label: '公用事业', defensive: true },
  { id: 'XLB', label: '原材料', defensive: false },
  { id: 'XLRE', label: '房地产', defensive: true },
  { id: 'XLC', label: '通信', defensive: false },
];

const TONE_TEXT: Record<Tone, string> = {
  good: 'text-[#3dd9a4]',
  warn: 'text-[#f7b267]',
  bad: 'text-[#ff7b80]',
  neutral: 'text-[#aeb4c2]',
  info: 'text-[#8fb0ff]',
  missing: 'text-[#7b8192]',
};

const TONE_PILL: Record<Tone, 'good' | 'warn' | 'bad' | 'neutral' | 'info' | 'missing'> = {
  good: 'good',
  warn: 'warn',
  bad: 'bad',
  neutral: 'neutral',
  info: 'info',
  missing: 'missing',
};

const QUADRANT_COLOR = {
  demand: '#e5484d',
  supply: '#f59e4b',
  absorb: '#4078ff',
  exit: '#0ca678',
  neutral: '#6b7180',
} as const;

const SEVERITY_LABEL = { 3: '高', 2: '中', 1: '低' } as const;

function fmtPct(v: number | null | undefined, digits = 2): string {
  return v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

function fmtNum(v: number | null | undefined, digits = 2): string {
  return v == null || !Number.isFinite(v) ? '—' : v.toFixed(digits);
}

function fmtYi(v: number | null | undefined, digits = 1): string {
  return v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)} 亿`;
}

function fmtContracts(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 1e8) return `${(v / 1e8).toFixed(2)} 亿`;
  if (Math.abs(v) >= 1e4) return `${(v / 1e4).toFixed(1)} 万`;
  return v.toFixed(0);
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

export function MarketStructureView({
  market,
  breadth,
  sectorFlow,
  conceptFlow,
  activity,
  limitPool,
  options,
  cot,
  margin,
  expiries,
  freshness,
}: Props) {
  const isCN = market === 'CN';
  const [granularity, setGranularity] = useState<'industry' | 'concept'>('industry');
  const [period, setPeriod] = useState<5 | 20 | 60>(20);
  const [benchId, setBenchId] = useState('cn:index:sh000300');
  const conceptRows = conceptFlow?.rows ?? [];
  const ids = useMemo(
    () => (isCN
      ? ['cn:index:sh000300', 'cn:index:sh000852', 'cn:index:sz399006', 'cn:index:sh000001']
      : [
        'yahoo:SPY', 'yahoo:QQQ', 'yahoo:^VIX', 'yahoo:^VIX3M', 'yahoo:^VVIX', 'yahoo:^SKEW',
        'yahoo:HYG', 'yahoo:^RUT', 'yahoo:XLY', 'yahoo:XLP', 'alt:fear-greed',
        ...US_SECTOR_META.map((s) => `yahoo:${s.id}`),
      ]),
    [isCN],
  );
  const series = useSeries(ids, '1y', true);
  const map = useMemo(() => {
    const out = new Map<string, Array<{ date: string; value: number; extra?: Record<string, number | string | null> }>>();
    for (const bundle of series.data?.series ?? []) out.set(bundle.id, bundle.points);
    return out;
  }, [series.data]);

  const cnInput = useMemo<Parameters<typeof analyzeCN>[0]>(() => ({
    sectorRows: sectorFlow?.rows ?? [],
    breadth,
    activity,
    limitPool,
    margin,
    bench: map.get('cn:index:sh000300') ?? [],
    small: map.get('cn:index:sh000852') ?? [],
    growth: map.get('cn:index:sz399006') ?? [],
  }), [sectorFlow, breadth, activity, limitPool, margin, map]);

  const analysis = useMemo<CapitalAnalysis>(() => {
    if (isCN) return analyzeCN(cnInput);
    return analyzeUS({
      sectorSeries: US_SECTOR_META.map((s) => ({
        id: s.id,
        label: s.label,
        defensive: s.defensive,
        points: map.get(`yahoo:${s.id}`) ?? [],
      })).filter((s) => s.points.length > 0),
      spy: map.get('yahoo:SPY') ?? [],
      vix: map.get('yahoo:^VIX') ?? [],
      vix3m: map.get('yahoo:^VIX3M') ?? [],
      vvix: map.get('yahoo:^VVIX') ?? [],
      skew: map.get('yahoo:^SKEW') ?? [],
      hyg: map.get('yahoo:HYG') ?? [],
      rut: map.get('yahoo:^RUT') ?? [],
      xly: map.get('yahoo:XLY') ?? [],
      xlp: map.get('yahoo:XLP') ?? [],
      fearGreed: map.get('alt:fear-greed') ?? [],
      options,
      cot,
      expiries,
    });
  }, [isCN, cnInput, map, options, cot, expiries]);

  const conceptAnalysis = useMemo<CapitalAnalysis>(
    () => analyzeCN({ ...cnInput, sectorRows: conceptFlow?.rows ?? [] }),
    [cnInput, conceptFlow?.rows],
  );

  const benchOptions = isCN
    ? [
      { id: 'cn:index:sh000300', label: '沪深300' },
      { id: 'cn:index:sh000852', label: '中证1000' },
      { id: 'cn:index:sz399006', label: '创业板指' },
      { id: 'cn:index:sh000001', label: '上证指数' },
    ]
    : [
      { id: 'yahoo:SPY', label: 'SPY' },
      { id: 'yahoo:QQQ', label: 'QQQ' },
      { id: 'yahoo:^RUT', label: '罗素2000' },
    ];
  const activeBenchId = benchOptions.some((o) => o.id === benchId) ? benchId : benchOptions[0].id;
  const benchLabel = benchOptions.find((o) => o.id === activeBenchId)?.label ?? '基准';
  const benchReturn = returnPct(map.get(activeBenchId), period);
  const conceptActive = isCN && granularity === 'concept' && conceptRows.length > 0;
  const chartAnalysis = conceptActive ? conceptAnalysis : analysis;
  const xValues = useMemo(() => {
    const out: Record<string, number | null> = {};
    for (const r of chartAnalysis.sectors) {
      const change = r[`change${period}d`] ?? null;
      out[r.id] = change != null && benchReturn != null ? change - benchReturn : null;
    }
    return out;
  }, [chartAnalysis, period, benchReturn]);

  return (
    <div className="space-y-4">
      {!isCN && (
        <div className="rounded border border-[#4078ff]/30 bg-[#4078ff]/5 px-3 py-2 text-[0.8125rem] leading-relaxed text-[#8fb0ff]">
          美股没有公开的逐笔「主力资金」。这里用 11 个行业 ETF 的真实成交量构造 OBV 量价资金（明确标为代理），
          再叠加 CBOE 期权未平仓、VIX 期限结构、SKEW/VVIX 与信用资产；不与 A 股口径混用。
        </div>
      )}

      <StatusPanel analysis={analysis} loading={series.isLoading} freshness={freshness} />

      <BattleLinesPanel analysis={analysis} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <QuadrantPanel
          analysis={chartAnalysis}
          xValues={xValues}
          xLabel={`${period} 日相对${benchLabel}超额`}
          actions={
            <div className="flex flex-wrap items-center gap-2 text-[0.75rem]">
              {isCN && (
                <div className="flex items-center gap-1 rounded border border-[#2a3040] p-0.5">
                  <button
                    onClick={() => setGranularity('industry')}
                    className={`rounded px-2 py-1 ${granularity === 'industry' ? 'bg-[#4078ff] text-white' : 'text-[#8b91a1]'}`}
                  >行业</button>
                  <button
                    onClick={() => setGranularity('concept')}
                    disabled={!conceptRows.length}
                    title={conceptRows.length ? '' : '概念板块数据不可得'}
                    className={`rounded px-2 py-1 ${granularity === 'concept' ? 'bg-[#4078ff] text-white' : 'text-[#8b91a1]'} ${conceptRows.length ? '' : 'opacity-40'}`}
                  >概念</button>
                </div>
              )}
              <div className="flex items-center gap-1 rounded border border-[#2a3040] p-0.5">
                {([5, 20, 60] as const).map((d) => (
                  <button
                    key={d}
                    onClick={() => setPeriod(d)}
                    className={`rounded px-2 py-1 ${period === d ? 'bg-[#4078ff] text-white' : 'text-[#8b91a1]'}`}
                  >{d}日</button>
                ))}
              </div>
              <select
                value={activeBenchId}
                onChange={(e) => setBenchId(e.target.value)}
                aria-label="相对基准"
                className="rounded border border-[#2a3040] bg-[#0b0d13] px-2 py-1 text-[#d8dce6]"
              >
                {benchOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            </div>
          }
          unitNote={
            conceptActive
              ? '当前为概念板块口径；数量多、成分会变，情绪分与应对手册仍按 31 个行业口径。'
              : isCN
                ? '当前为 31 个行业口径；情绪分与应对手册同口径。'
                : '当前为 11 个行业 ETF 口径，OBV 是量价代理。'
          }
        />
        <FlowPulsePanel analysis={analysis} market={market} />
      </div>

      {isCN ? (
        <CNPositioningPanel analysis={analysis} margin={margin} limits={analysis.limits} />
      ) : (
        <USPositioningPanel options={analysis.usOptions} />
      )}

      {!isCN && <OptionBattlePanel symbol="SPY" compact expiries={2} title="SPY 期权战场" />}
      {!isCN && (
        <p className="text-[0.75rem] text-[#6b7180]">
          想看单只美股：顶部搜索代码（如 AAPL / TSLA / NVDA）→ 打开个股 →「期权战场」，会按该标的的期权链算 Call/Put 墙、Max Pain、偏斜与异常成交。A 股个股没有场内期权。
        </p>
      )}

      <SectorMatrix analysis={analysis} market={market} />

      <DivergencePanel divergences={analysis.divergences} />

      <PlaybookPanel playbook={analysis.playbook} />

      <MethodPanel analysis={analysis} />

      {isCN && <RawSnapshotPanel activity={activity} limitPool={limitPool} />}

      <CapitalEvidencePanel
        market={market}
        scope="market"
        title={isCN ? 'A 股市场级资金/筹码历史' : '美股市场级资金/筹码历史'}
      />
      {isCN ? (
        <CapitalEvidencePanel market="CN" scope="sector" title="行业资金历史（真实归档）" />
      ) : (
        <CapitalEvidencePanel market="US" scope="participant" title="COT 仓位历史（周度）" />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 态势
// ─────────────────────────────────────────────────────────────

function BattleLinesPanel({ analysis }: { analysis: CapitalAnalysis }) {
  const score = analysis.score ?? 50
  const bull = Math.round(score)
  const bear = 100 - bull
  const find = (id: string) => analysis.subIndices.find((s) => s.id === id)
  const bulls: string[] = []
  const bears: string[] = []
  const push = (side: 'bull' | 'bear', text: string) => {
    if (side === 'bull') bulls.push(text)
    else bears.push(text)
  }

  if (analysis.market === 'CN') {
    const breadth = find('breadth')?.value
    if (breadth != null) push(breadth >= 50 ? 'bull' : 'bear', `行业宽度 ${breadth.toFixed(0)} · ${find('breadth')?.detail ?? '—'}`)
    const flow = find('flow-breadth')?.value
    if (flow != null) push(flow >= 50 ? 'bull' : 'bear', `资金广度 ${flow.toFixed(0)}（${analysis.flowPulse.flowBreadth != null ? `${Math.round(analysis.flowPulse.flowBreadth * 100)}% 行业净流入` : '—'}）`)
    if (analysis.limits?.limitRatio != null) {
      push(analysis.limits.limitRatio >= 50 ? 'bull' : 'bear', `涨停 ${analysis.limits.upCount ?? '—'} / 跌停 ${analysis.limits.downCount ?? '—'}`)
    }
    if (analysis.margin?.financingChg20d != null) {
      push(analysis.margin.financingChg20d >= 0 ? 'bull' : 'bear', `融资余额 20 日 ${fmtPct(analysis.margin.financingChg20d)}`)
    }
    if (analysis.margin?.financingNetBuy5d != null) {
      push(analysis.margin.financingNetBuy5d >= 0 ? 'bull' : 'bear', `5 日融资净买入 ${fmtYi(analysis.margin.financingNetBuy5d)}`)
    }
    if (analysis.margin?.shortChg20d != null) {
      push(analysis.margin.shortChg20d <= 0 ? 'bull' : 'bear', `融券余额 20 日 ${fmtPct(analysis.margin.shortChg20d)}`)
    }
    const demand = analysis.sectors.filter((s) => s.quadrant === 'demand').length
    const exit = analysis.sectors.filter((s) => s.quadrant === 'exit').length
    const supply = analysis.sectors.filter((s) => s.quadrant === 'supply').length
    const absorb = analysis.sectors.filter((s) => s.quadrant === 'absorb').length
    push(demand >= 2 ? 'bull' : 'bear', `主动做多 ${demand} 个行业`)
    if (exit >= 2) push('bear', `主动撤退 ${exit} 个行业`)
    else if (exit === 0) push('bull', '没有行业落在主动撤退象限')
    if (supply) push('bear', `借涨派发 ${supply} 个行业`)
    if (absorb) push('bull', `逆势吸筹 ${absorb} 个行业（左侧）`)
  } else {
    const breadth = find('breadth')?.value
    if (breadth != null) push(breadth >= 50 ? 'bull' : 'bear', `板块宽度 ${breadth.toFixed(0)}（跑赢 SPY 的行业占比）`)
    const obv = find('obv-breadth')?.value
    if (obv != null) push(obv >= 50 ? 'bull' : 'bear', `OBV 资金广度 ${obv.toFixed(0)}`)
    if (analysis.usOptions?.available) {
      const o = analysis.usOptions
      push((o.totalPcOi ?? 1) < 0.8 ? 'bull' : 'bear', `期权 P/C 持仓 ${fmtNum(o.totalPcOi)}`)
      if (o.hedgingTilt != null && o.hedgingTilt > 1.5) push('bear', `机构对冲倾斜 ${o.hedgingTilt.toFixed(2)}`)
      const term = o.vol.find((v) => v.id === 'term')
      if (term?.value != null) push(term.value > 1 ? 'bear' : 'bull', `VIX/VIX3M ${term.value.toFixed(3)}`)
    }
    const credit = find('credit')?.value
    if (credit != null) push(credit >= 50 ? 'bull' : 'bear', `信用确认 ${credit.toFixed(0)}`)
    if (analysis.flowPulse.defensiveSpread != null && Math.abs(analysis.flowPulse.defensiveSpread) >= 1) {
      push(analysis.flowPulse.defensiveSpread > 0 ? 'bear' : 'bull', `防御-周期价差 ${fmtPct(analysis.flowPulse.defensiveSpread)}`)
    }
    const demand = analysis.sectors.filter((s) => s.quadrant === 'demand').length
    const exit = analysis.sectors.filter((s) => s.quadrant === 'exit').length
    push(demand >= 2 ? 'bull' : 'bear', `主动做多 ${demand} 个行业`)
    if (exit >= 2) push('bear', `主动撤退 ${exit} 个行业`)
    else if (exit === 0) push('bull', '没有行业落在主动撤退象限')
  }

  return (
    <Panel
      title="多空战线 · 同一时点的攻守"
      subtitle="不是预测：把资金、宽度、杠杆与期权放在一条战线上，看哪一边的证据更多；分数是情绪分，不是胜率。"
      actions={<><Pill tone="bad">多方 {bull}</Pill><Pill tone="good">空方 {bear}</Pill></>}
    >
      <div className="flex h-4 overflow-hidden rounded bg-[#151823]">
        <div className="h-full bg-[#e5484d]" style={{ width: `${bull}%` }} title={`多方 ${bull}`} />
        <div className="h-full bg-[#0ca678]" style={{ width: `${bear}%` }} title={`空方 ${bear}`} />
      </div>
      <div className="mt-1 flex justify-between text-[0.75rem] text-[#6b7180]">
        <span>多方证据</span>
        <span>情绪分 {analysis.score == null ? '—' : analysis.score.toFixed(1)} · 50 为多空均衡</span>
        <span>空方证据</span>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded border border-[#e5484d]/30 bg-[#e5484d]/5 p-2">
          <h3 className="text-[0.8125rem] text-[#ff7b80]">多方 {bull}</h3>
          <ul className="mt-1 space-y-1 text-[0.75rem] leading-relaxed text-[#aeb4c2]">
            {bulls.length ? bulls.map((b) => <li key={b}>· {b}</li>) : <li>· 没有明显多方证据</li>}
          </ul>
        </div>
        <div className="rounded border border-[#0ca678]/30 bg-[#0ca678]/5 p-2">
          <h3 className="text-[0.8125rem] text-[#3dd9a4]">空方 {bear}</h3>
          <ul className="mt-1 space-y-1 text-[0.75rem] leading-relaxed text-[#aeb4c2]">
            {bears.length ? bears.map((b) => <li key={b}>· {b}</li>) : <li>· 没有明显空方证据</li>}
          </ul>
        </div>
      </div>
    </Panel>
  )
}

function StatusPanel({
  analysis,
  loading,
  freshness,
}: {
  analysis: CapitalAnalysis;
  loading: boolean;
  freshness?: Array<{ label: string; value: string; tone?: Tone }>;
}) {
  const score = analysis.score;
  const marker = score == null ? 0 : clamp(score, 0, 100);
  const shown = analysis.subIndices.filter((s) => s.value != null);
  const missing = analysis.subIndices.filter((s) => s.value == null);

  return (
    <Panel
      title={`资金态势 · ${analysis.market === 'CN' ? 'A 股' : '美股'}`}
      subtitle={analysis.market === 'CN'
        ? '由行业宽度、资金广度/强度、涨跌停、小盘成长相对强弱、三周期共振与指数动量加权；缺失分项权重重归一，不补 0。'
        : '由板块宽度、OBV 量价资金、信用、波动期限、尾部对冲、期权多空与风险偏好加权；缺失分项权重重归一，不补 0。'}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {loading && <Pill tone="warn">序列加载中</Pill>}
          <Pill tone={TONE_PILL[analysis.regime.tone]}>{analysis.regime.label}</Pill>
          <Pill tone={TONE_PILL[analysis.phase.tone]}>阶段 · {analysis.phase.label}</Pill>
          <Pill tone="neutral">覆盖 {analysis.coverage > 0 ? `${Math.round(analysis.coverage * 100)}%` : '—'}</Pill>
        </div>
      }
    >
      <div className="grid gap-4 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,2fr)]">
        <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className="text-[0.75rem] text-[#8b91a1]">资金情绪分（0 冰点 · 50 中性 · 100 过热）</div>
              <div className={`font-mono text-[2.4rem] font-bold leading-none ${TONE_TEXT[analysis.regime.tone]}`}>
                {score == null ? '—' : score.toFixed(1)}
              </div>
            </div>
            <div className="text-right text-[0.75rem] text-[#7b8192]">
              <div>阶段：{analysis.phase.label}</div>
              <div>{analysis.asOf ?? '数据日期 —'}</div>
            </div>
          </div>

          <div className="relative mt-4 h-3 overflow-hidden rounded bg-[#151823]">
            <div className="flex h-full">
              <div className="h-full bg-[#2f6fed]" style={{ width: '20%' }} />
              <div className="h-full bg-[#3a6ea8]" style={{ width: '20%' }} />
              <div className="h-full bg-[#6b7180]" style={{ width: '20%' }} />
              <div className="h-full bg-[#f59e4b]" style={{ width: '20%' }} />
              <div className="h-full bg-[#e5484d]" style={{ width: '20%' }} />
            </div>
            <div
              className="absolute top-[-3px] h-[18px] w-[3px] rounded bg-white shadow"
              style={{ left: `calc(${marker}% - 1.5px)` }}
              title={`情绪分 ${score ?? '—'}`}
            />
          </div>
          <div className="mt-1 flex justify-between text-[0.75rem] text-[#6b7180]">
            <span>冰点</span><span>偏冷</span><span>中性</span><span>偏热</span><span>过热</span>
          </div>

          <p className="mt-3 text-[0.8125rem] leading-relaxed text-[#aeb4c2]">{analysis.regime.read}</p>
          <p className="mt-2 text-[0.75rem] leading-relaxed text-[#7b8192]">{analysis.phase.read}</p>
          {analysis.fearGreed && (
            <p className="mt-2 rounded border border-[#1a1d26] bg-[#0f1118] px-2 py-1.5 text-[0.75rem] leading-relaxed text-[#8b91a1]">
              外部对照：alternative.me 恐惧贪婪 <span className="font-mono text-[#d8dce6]">{analysis.fearGreed.value ?? '—'}</span>
              {analysis.fearGreed.classification ? `（${analysis.fearGreed.classification}）` : ''}
              {analysis.fearGreed.divergence == null ? '' : ` · 与自算分差 ${analysis.fearGreed.divergence >= 0 ? '+' : ''}${analysis.fearGreed.divergence.toFixed(0)} 分`}
              。外部指数只作对照，不进入自算分。
            </p>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2 text-[0.75rem]">
            <div className="rounded border border-[#1a1d26] bg-[#0f1118] p-2">
              <div className="text-[#7b8192]">资金广度（当日）</div>
              <div className="font-mono text-[#d8dce6]">{analysis.phase.flowBreadth == null ? '—' : `${Math.round(analysis.phase.flowBreadth * 100)}%`}</div>
            </div>
            <div className="rounded border border-[#1a1d26] bg-[#0f1118] p-2">
              <div className="text-[#7b8192]">价格广度（5 日上涨）</div>
              <div className="font-mono text-[#d8dce6]">{analysis.phase.priceBreadth == null ? '—' : `${Math.round(analysis.phase.priceBreadth * 100)}%`}</div>
            </div>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {shown.map((item) => <SubIndexRow key={item.id} item={item} />)}
          {missing.length > 0 && (
            <div className="rounded border border-dashed border-[#2a3040] p-2 text-[0.75rem] leading-relaxed text-[#7b8192] sm:col-span-2">
              缺失分项：{missing.map((m) => m.label).join('、')}。这些分项不参与本次加权，覆盖率为 {Math.round(analysis.coverage * 100)}%。
            </div>
          )}
        </div>
      </div>
      {freshness?.length ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#1a1d26] pt-2 text-[0.75rem] text-[#7b8192]">
          <span className="text-[#6b7180]">数据时点</span>
          {freshness.map((f) => (
            <span key={f.label}>
              {f.label} <span className={f.tone ? TONE_TEXT[f.tone] : 'text-[#aeb4c2]'}>{f.value}</span>
            </span>
          ))}
        </div>
      ) : null}
    </Panel>
  );
}

function SubIndexRow({ item }: { item: SubIndex }) {
  const value = item.value ?? 0;
  const color = value >= 62 ? '#ff7b80' : value <= 38 ? '#3dd9a4' : '#8fb0ff';
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2" title={item.formula}>
      <div className="flex items-center justify-between gap-2 text-[0.75rem]">
        <span className="truncate text-[#c4c9d6]">{item.label}</span>
        <span className="font-mono text-[#e4e8f0]">{item.value == null ? '—' : item.value.toFixed(0)}</span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded bg-[#151823]">
        <div className="h-full rounded" style={{ width: `${clamp(value, 0, 100)}%`, background: color }} />
      </div>
      <div className="mt-1 flex items-start justify-between gap-2 text-[0.75rem] leading-relaxed">
        <span className="text-[#7b8192]">{item.detail}</span>
        <span className={`shrink-0 font-mono ${item.contribution == null ? 'text-[#6b7180]' : item.contribution >= 0 ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}`}>
          {item.contribution == null ? '—' : `${item.contribution >= 0 ? '+' : ''}${item.contribution.toFixed(1)}`}
        </span>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 资金四象限
// ─────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────
// 资金脉冲
// ─────────────────────────────────────────────────────────────

function FlowPulsePanel({ analysis, market }: { analysis: CapitalAnalysis; market: 'CN' | 'US' }) {
  const pulse = analysis.flowPulse;
  const capital = useCapital(market === 'CN'
    ? { market: 'CN', scope: 'sector', metric: 'main_net_inflow', limit: 600 }
    : { market: 'US', scope: 'sector', metric: 'main_net_inflow', limit: 1 });

  const history = useMemo(() => {
    if (market !== 'CN') return [];
    const rows = capital.data?.rows ?? [];
    const byDate = new Map<string, { total: number; positive: number; count: number }>();
    for (const row of rows) {
      const date = String(row.asOf ?? '').slice(0, 10);
      const value = Number(row.value);
      if (!date || !Number.isFinite(value)) continue;
      const item = byDate.get(date) ?? { total: 0, positive: 0, count: 0 };
      item.total += value;
      item.count += 1;
      if (value > 0) item.positive += 1;
      byDate.set(date, item);
    }
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-24)
      .map(([date, v]) => ({ date, total: v.total, breadth: v.count ? (v.positive / v.count) * 100 : null, count: v.count }));
  }, [capital.data, market]);

  const maxFlow = Math.max(1, ...pulse.allFlows.map((s) => Math.abs(s.flow ?? 0)));
  const flowText = (v: number | null) => market === 'CN' ? fmtYi(v) : fmtPct(v, 1);
  const netLabel = market === 'CN' ? '主力净流入 / 流出（亿元）' : 'OBV 资金强度（正 / 负，%）';

  return (
    <Panel
      title="资金脉冲与轮动"
      subtitle={
        market === 'CN'
          ? '资金广度、集中度、轮动速度与三周期共振；下面拆到每个行业与每个交易日，不把单日流入当趋势。'
          : 'OBV 量价资金广度、集中度、轮动速度与防御/周期价差；美股无逐笔主力，只用量价代理。'
      }
      actions={
        <Pill tone={history.length >= 3 ? 'good' : 'missing'}>
          {market === 'CN' ? `归档 ${history.length} 日` : 'OBV 口径 · 未逐日归档'}
        </Pill>
      }
    >
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        <PulseStat label="资金广度" value={pulse.flowBreadth == null ? '—' : `${Math.round(pulse.flowBreadth * 100)}%`} note={market === 'CN' ? '主力净流入为正的行业占比' : 'OBV 20 日净累积为正的行业占比'} />
        <PulseStat label="资金集中度" value={pulse.concentration == null ? '—' : `${Math.round(pulse.concentration * 100)}%`} note={`前三净流入 ÷ 全部净流入${pulse.allFlows.filter((s) => (s.flow ?? 0) > 0).length < 3 ? '（正流入样本不足 3 个，参考意义有限）' : ''}`} />
        <PulseStat label="轮动速度" value={pulse.rotation == null ? '—' : pulse.rotation.toFixed(0)} note="5 日与 20 日横截面排名的错位程度，越高越难追" />
        {market === 'CN' ? (
          <PulseStat label="三周期共振" value={pulse.consistency == null ? '—' : `${Math.round(pulse.consistency)}%`} note="5 日、20 日、资金三者同向的行业占比" />
        ) : (
          <PulseStat label="防御-周期价差" value={pulse.defensiveSpread == null ? '—' : fmtPct(pulse.defensiveSpread)} note="防御行业 20 日平均超额 − 周期行业平均超额" />
        )}
        <PulseStat
          label="净流入 / 净流出"
          value={market === 'CN'
            ? `${fmtNum(pulse.netInflow, 0)} / ${fmtNum(pulse.netOutflow == null ? null : -pulse.netOutflow, 0)}`
            : `${flowText(pulse.netInflow)} / ${flowText(pulse.netOutflow == null ? null : -pulse.netOutflow)}`}
          note={market === 'CN' ? '亿元 · 主力净流入 / 流出' : netLabel}
        />
        <PulseStat
          label="多方资金占比"
          value={pulse.bullBearRatio == null ? '—' : `${pulse.bullBearRatio.toFixed(0)}%`}
          note={`资金强度中位数 ${pulse.flowMedian == null ? '—' : fmtNum(pulse.flowMedian, 2)}%`}
          tone={pulse.bullBearRatio == null ? 'neutral' : pulse.bullBearRatio >= 50 ? 'warn' : 'good'}
        />
      </div>

      {pulse.netInflow != null && pulse.netOutflow != null && pulse.netInflow + pulse.netOutflow > 0 && (
        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-[0.75rem]">
            <span className="text-[#ff7b80]">流入方 {flowText(pulse.netInflow)}</span>
            <span className="text-[#6b7180]">多空资金量（不是持仓方向）</span>
            <span className="text-[#3dd9a4]">流出方 {market === 'CN' ? fmtYi(-pulse.netOutflow) : flowText(-pulse.netOutflow)}</span>
          </div>
          <div className="flex h-4 overflow-hidden rounded bg-[#151823]">
            <div className="h-full bg-[#e5484d]" style={{ width: `${pulse.bullBearRatio ?? 0}%` }} />
            <div className="h-full bg-[#0ca678]" style={{ width: `${100 - (pulse.bullBearRatio ?? 0)}%` }} />
          </div>
        </div>
      )}

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <FlowBarList title={`资金流入前 8（共 ${pulse.allFlows.filter((s) => (s.flow ?? 0) > 0).length} 个）`} rows={pulse.allFlows.filter((s) => (s.flow ?? 0) > 0).slice(0, 8)} tone="good" market={market} max={maxFlow} />
        <FlowBarList title={`资金流出前 8（共 ${pulse.allFlows.filter((s) => (s.flow ?? 0) < 0).length} 个）`} rows={pulse.allFlows.filter((s) => (s.flow ?? 0) < 0).slice(0, 8)} tone="bad" market={market} max={maxFlow} />
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <MiniList title={market === 'CN' ? '三周期共振做多' : '价格涨 · OBV 流出'} rows={(market === 'CN' ? pulse.resonanceUp : pulse.priceUpFlowOut).slice(0, 4)} flowText={flowText} tone="warn" />
        <MiniList title={market === 'CN' ? '三周期共振撤退' : '价格跌 · OBV 流入'} rows={(market === 'CN' ? pulse.resonanceDown : pulse.priceDownFlowIn).slice(0, 4)} flowText={flowText} tone="bad" />
        <MiniList title="借涨派发" rows={pulse.priceUpFlowOut.slice(0, 4)} flowText={flowText} tone="bad" />
        <MiniList title="逆势吸筹" rows={pulse.priceDownFlowIn.slice(0, 4)} flowText={flowText} tone="good" />
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <RotationList title="轮动上升（5 日排名较 20 日提升）" rows={pulse.risers} tone="warn" />
        <RotationList title="轮动降温（5 日排名较 20 日下降）" rows={pulse.fallers} tone="bad" />
      </div>

      {market === 'CN' && (
        <div className="mt-3 rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[0.75rem]">
            <span className="text-[#c4c9d6]">行业资金脉冲历史（真实归档，最多 24 日）</span>
            <span className="text-[#6b7180]">{history.length >= 3 ? '线=当日全行业净流入合计，点=资金广度' : `归档仅 ${history.length} 日，趋势样本不足`}</span>
          </div>
          <FlowHistory points={history} />
        </div>
      )}

      {pulse.totalFlow != null && (
        <p className="mt-2 text-[0.75rem] leading-relaxed text-[#7b8192]">
          行业主力净流入合计 {fmtYi(pulse.totalFlow)}。涨跌与资金不同步时，不能当成确认。
        </p>
      )}
    </Panel>
  );
}

function PulseStat({ label, value, note, tone = 'neutral' }: { label: string; value: string; note: string; tone?: Tone }) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
      <div className="text-[0.75rem] text-[#7b8192]">{label}</div>
      <div className={`font-mono text-[1.125rem] font-semibold ${TONE_TEXT[tone]}`}>{value}</div>
      <div className="mt-0.5 text-[0.75rem] leading-relaxed text-[#6b7180]">{note}</div>
    </div>
  );
}

function FlowBarList({
  title,
  rows,
  tone,
  market,
  max,
}: {
  title: string;
  rows: SectorMetric[];
  tone: 'good' | 'bad';
  market: 'CN' | 'US';
  max: number;
}) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
      <div className={`mb-1 text-[0.75rem] ${TONE_TEXT[tone]}`}>{title}</div>
      {rows.length ? rows.map((r) => {
        const value = r.flow ?? 0;
        const width = Math.min(100, (Math.abs(value) / max) * 100);
        return (
          <div key={r.id} className="mt-1.5 flex items-center gap-2 text-[0.75rem]">
            <span className="w-20 shrink-0 truncate text-[#aeb4c2]" title={r.name}>{r.name}</span>
            <div className="h-3 min-w-0 flex-1 rounded bg-[#151823]">
              <div
                className={`h-full rounded ${tone === 'good' ? 'bg-[#e5484d]' : 'bg-[#0ca678]'}`}
                style={{ width: `${width}%` }}
              />
            </div>
            <span className={`w-20 shrink-0 text-right font-mono ${tone === 'good' ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}`}>
              {market === 'CN' ? fmtYi(value) : `${fmtPct(value, 1)}`}
            </span>
          </div>
        );
      }) : <div className="mt-1 text-[0.75rem] text-[#6b7180]">—</div>}
    </div>
  );
}

function MiniList({
  title,
  rows,
  flowText,
  tone,
}: {
  title: string;
  rows: SectorMetric[];
  flowText: (v: number | null) => string;
  tone: Tone;
}) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
      <div className={`mb-1 text-[0.75rem] ${TONE_TEXT[tone]}`}>{title}</div>
      {rows.length ? rows.map((r) => (
        <div key={`${title}-${r.id}`} className="mt-1 flex items-center justify-between gap-2 text-[0.75rem]">
          <span className="truncate text-[#aeb4c2]" title={r.name}>{r.name}</span>
          <span className="shrink-0 font-mono text-[#d8dce6]">{flowText(r.flow)}</span>
        </div>
      )) : <div className="mt-1 text-[0.75rem] text-[#6b7180]">—</div>}
    </div>
  );
}

function RotationList({
  title,
  rows,
  tone,
}: {
  title: string;
  rows: Array<{ name: string; rank5: number; rank20: number; change: number }>;
  tone: Tone;
}) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
      <div className={`mb-1 text-[0.75rem] ${TONE_TEXT[tone]}`}>{title}</div>
      {rows.length ? rows.map((r) => (
        <div key={`${title}-${r.name}`} className="mt-1 flex items-center justify-between gap-2 text-[0.75rem]">
          <span className="truncate text-[#aeb4c2]" title={r.name}>{r.name}</span>
          <span className="shrink-0 font-mono text-[#d8dce6]">
            #{r.rank20} → #{r.rank5} <span className={tone === 'warn' ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}>{r.change > 0 ? '+' : ''}{r.change}</span>
          </span>
        </div>
      )) : <div className="mt-1 text-[0.75rem] text-[#6b7180]">—</div>}
    </div>
  );
}

function FlowHistory({ points }: { points: Array<{ date: string; total: number; breadth: number | null; count: number }> }) {
  if (!points.length) return <p className="text-[0.75rem] text-[#6b7180]">还没有归档观测。</p>;
  const W = 640;
  const H = 96;
  const pad = { l: 46, r: 12, t: 12, b: 20 };
  const totals = points.map((p) => p.total);
  const max = Math.max(1, ...totals.map((v) => Math.abs(v)));
  const y = (v: number) => pad.t + ((max - v) / (2 * max)) * (H - pad.t - pad.b);
  const x = (i: number) => pad.l + (i / Math.max(1, points.length - 1)) * (W - pad.l - pad.r);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.total).toFixed(1)}`).join(' ');
  const area = `${path} L${x(points.length - 1).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[96px] w-full" preserveAspectRatio="none" role="img" aria-label="行业资金净流入归档">
      <line x1={pad.l} y1={y(0)} x2={W - pad.r} y2={y(0)} stroke="#2a3040" strokeDasharray="3 3" />
      <path d={area} fill="#4078ff" fillOpacity={0.14} />
      <path d={path} fill="none" stroke="#8fb0ff" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
      {points.map((p, i) => (
        <circle key={p.date} cx={x(i)} cy={y(p.total)} r={2.5} fill={p.total >= 0 ? '#e5484d' : '#3dd9a4'}>
          <title>{`${p.date} 净流入 ${fmtYi(p.total)} · ${p.count} 个行业 · 资金广度 ${p.breadth == null ? '—' : `${p.breadth.toFixed(0)}%`}`}</title>
        </circle>
      ))}
      <text x={4} y={y(max) + 4} fontSize="12" fill="#6b7180">+{fmtYi(max)}</text>
      <text x={4} y={y(0) + 4} fontSize="12" fill="#6b7180">0</text>
      <text x={4} y={y(-max) + 4} fontSize="12" fill="#6b7180">-{fmtYi(max)}</text>
      <text x={pad.l} y={H - 3} fontSize="12" fill="#6b7180">{points[0].date}</text>
      <text x={W - pad.r} y={H - 3} textAnchor="end" fontSize="12" fill="#6b7180">{points[points.length - 1].date}</text>
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────
// A 股多空仓位
// ─────────────────────────────────────────────────────────────

function CNPositioningPanel({
  analysis,
  margin,
  limits,
}: {
  analysis: CapitalAnalysis;
  margin?: MarginSnap;
  limits: CapitalAnalysis['limits'];
}) {
  const block = analysis.margin;
  return (
    <Panel
      title="多空仓位 · A 股两融与涨跌停"
      subtitle="融资余额是多头杠杆存量，融券余额是空头杠杆存量；北向实时披露已停止，不用两融冒充北向。"
      actions={<Pill tone={block ? 'good' : 'missing'}>{block ? '两融已接入' : '两融不可得'}</Pill>}
    >
      {block ? (
        <>
          <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
            <BigStat label="融资余额" value={block.financingBalance == null ? '—' : `${block.financingBalance.toFixed(0)} 亿`} note={`近一年 ${block.financingPercentile == null ? '—' : `${block.financingPercentile.toFixed(0)} 分位`}`} />
            <BigStat label="融资 20 日变化" value={fmtPct(block.financingChg20d)} note="多头杠杆存量变化" tone={block.financingChg20d != null && block.financingChg20d > 1 ? 'warn' : 'neutral'} />
            <BigStat label="5 日融资净买入" value={fmtYi(block.financingNetBuy5d)} note="买入 − 偿还，正=杠杆加仓" tone={block.financingNetBuy5d != null && block.financingNetBuy5d > 0 ? 'warn' : 'neutral'} />
            <BigStat label="融券余额" value={block.shortBalance == null ? '—' : `${block.shortBalance.toFixed(1)} 亿`} note={`近一年 ${block.shortPercentile == null ? '—' : `${block.shortPercentile.toFixed(0)} 分位`}`} />
            <BigStat label="融券 20 日变化" value={fmtPct(block.shortChg20d)} note="空头杠杆存量变化" tone={block.shortChg20d != null && block.shortChg20d > 10 ? 'bad' : 'neutral'} />
            <BigStat label="融资 / 融券" value={block.longShortRatio == null ? '—' : `${block.longShortRatio.toFixed(1)} 倍`} note={`杠杆水位 ${block.leverageRatio == null ? '—' : `${block.leverageRatio.toFixed(2)}%`}`} />
          </div>

          <div className="mt-3 rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[0.75rem]">
              <span className="text-[#8b91a1]">两融余额走势（各自起点 = 100，仅比趋势）</span>
              <span className="text-[#6b7180]">数据日期 {block.asOf ?? '—'} · 近 60 个交易日</span>
            </div>
            <MarginSpark rows={margin?.rows ?? []} />
          </div>

          <p className={`mt-2 text-[0.8125rem] leading-relaxed ${TONE_TEXT[block.tone]}`}>{block.reading}</p>
          <p className="mt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">{block.note}</p>
        </>
      ) : (
        <Empty>两融汇总未取到（不是 0，是数据源未返回）；涨跌停结构仍可看下方原始快照。</Empty>
      )}

      {limits ? (
        <div className="mt-3 rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[0.8125rem] text-[#c4c9d6]">涨跌停结构（短线多空）</span>
            <span className="text-[0.75rem] text-[#6b7180]">数据日期 {limits.asOf ?? '—'}</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
            <BigStat label="涨停" value={limits.upCount == null ? '—' : String(limits.upCount)} note={`真实涨停 ${limits.realUpCount ?? '—'}`} tone="warn" />
            <BigStat label="跌停" value={limits.downCount == null ? '—' : String(limits.downCount)} note={`真实跌停 ${limits.realDownCount ?? '—'}`} tone="bad" />
            <BigStat label="涨停 / 跌停" value={limits.limitRatio == null ? '—' : `${limits.limitRatio.toFixed(0)}%`} note="> 70% 偏强，< 40% 偏弱" />
            <BigStat label="连板高度" value={limits.maxStreak == null ? '—' : String(limits.maxStreak)} note="涨停池最高连板" />
            <BigStat label="涨停封板资金" value={fmtYi(limits.sealUpYi)} note="涨停池合计封单" />
            <BigStat label="跌停封单资金" value={fmtYi(limits.sealDownYi)} note="跌停池合计封单" />
          </div>
          <p className={`mt-2 text-[0.75rem] leading-relaxed ${TONE_TEXT[limits.tone]}`}>{limits.reading}</p>
        </div>
      ) : (
        <p className="mt-3 text-[0.75rem] leading-relaxed text-[#f7b267]">
          涨跌停统计未取到（不是 0）；短线多空这一项不参与情绪分，覆盖率会相应下降。
        </p>
      )}
    </Panel>
  );
}

function BigStat({
  label,
  value,
  note,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  note: string;
  tone?: Tone;
}) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0f1118] p-2">
      <div className="text-[0.75rem] text-[#7b8192]">{label}</div>
      <div className={`font-mono text-[1.1rem] font-semibold ${TONE_TEXT[tone]}`}>{value}</div>
      <div className="mt-0.5 text-[0.75rem] leading-relaxed text-[#6b7180]">{note}</div>
    </div>
  );
}

function MarginSpark({ rows }: { rows: MarginRow[] }) {
  const points = rows
    .filter((r) => r.financingBalance != null)
    .slice(-60)
    .map((r, i, arr) => {
      const baseF = arr[0]?.financingBalance ?? r.financingBalance ?? 1;
      const baseS = arr[0]?.shortBalance ?? r.shortBalance ?? 1;
      return {
        date: r.date,
        financing: r.financingBalance == null ? null : (r.financingBalance / baseF) * 100,
        short: r.shortBalance == null ? null : (r.shortBalance / baseS) * 100,
      };
    });
  if (points.length < 2) return <Empty>两融历史不足 2 个交易日。</Empty>;
  const W = 640;
  const H = 110;
  const all = points.flatMap((p) => [p.financing, p.short]).filter((v): v is number => v != null);
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const path = (key: 'financing' | 'short') => points
    .map((p, i) => {
      const v = p[key];
      if (v == null) return null;
      const x = (i / (points.length - 1)) * W;
      const y = H - 6 - ((v - min) / span) * (H - 12);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(' ');
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[150px] w-full" preserveAspectRatio="none" role="img" aria-label="融资融券趋势">
        <line x1={0} y1={H - 6} x2={W} y2={H - 6} stroke="#1a1d26" />
        <path d={path('financing')} fill="none" stroke="#e5484d" strokeWidth={1.8} vectorEffect="non-scaling-stroke" />
        <path d={path('short')} fill="none" stroke="#3dd9a4" strokeWidth={1.8} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex flex-wrap gap-3 text-[0.75rem] text-[#8b91a1]">
        <span className="inline-flex items-center gap-1"><span className="h-1.5 w-4 rounded bg-[#e5484d]" />融资余额（多头杠杆）</span>
        <span className="inline-flex items-center gap-1"><span className="h-1.5 w-4 rounded bg-[#3dd9a4]" />融券余额（空头杠杆）</span>
        <span className="text-[#6b7180]">起点各自归一为 100，避免量级差异把融券压成直线。</span>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 美股期权多空
// ─────────────────────────────────────────────────────────────

function USPositioningPanel({ options }: { options: USOptionsBlock | null }) {
  if (!options || !options.available) {
    return (
      <Panel title="多空仓位 · 美股期权" subtitle="CBOE 官方统计；未平仓=存量，成交量=流量，分品种列示。">
        {options && Object.keys(options.ratios ?? {}).length > 0 && (
          <div className="mb-3 grid gap-2 sm:grid-cols-3 xl:grid-cols-5">
            {Object.entries(options.ratios).slice(0, 10).map(([k, v]) => (
              <div key={k} className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2 text-[0.75rem]">
                <div className="text-[#7b8192]">{k}</div>
                <div className="font-mono text-[#d8dce6]">{Number(v).toFixed(2)}</div>
              </div>
            ))}
          </div>
        )}
        <Empty>
          CBOE 期权统计未取到{options?.reason ? `：${options.reason}` : '（快照可能只有 Put/Call 比率，缺未平仓与成交量）'}；
          采集时间 {options?.fetchedAt ? options.fetchedAt.slice(0, 19).replace('T', ' ') : '—'}。
          点页面右上角「刷新数据」会触发一轮快照抓取。
        </Empty>
      </Panel>
    );
  }
  return (
    <Panel
      title="多空仓位 · 美股期权未平仓与成交"
      subtitle={`P/C 持仓是存量、P/C 成交是流量。指数与股票分开看：机构对冲和散户追涨经常同时发生。数据日期 ${options.asOf ?? '—'}${options.fetchedAt ? ` · 采集 ${options.fetchedAt.slice(0, 16).replace('T', ' ')}` : ''}。`}
      actions={<Pill tone={TONE_PILL[options.tone]}>{options.tone === 'warn' ? '偏防御' : '结构中性'}</Pill>}
    >
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <BigStat label="全市场 P/C 持仓" value={fmtNum(options.totalPcOi)} note="Put 未平仓 ÷ Call 未平仓" />
        <BigStat label="全市场 P/C 成交" value={fmtNum(options.totalPcVolume)} note="Put 成交量 ÷ Call 成交量" />
        <BigStat label="机构对冲倾斜" value={fmtNum(options.hedgingTilt)} note="指数 P/C 持仓 ÷ 股票 P/C 持仓；>1.5 机构更防御" tone={options.hedgingTilt != null && options.hedgingTilt > 1.5 ? 'warn' : 'neutral'} />
        <BigStat label="Put 需求代理" value={options.putDemand == null ? '—' : options.putDemand.toFixed(0)} note="0–100；越高越防御（非净 gamma）" tone={options.putDemand != null && options.putDemand > 65 ? 'warn' : 'neutral'} />
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[52rem] border-collapse text-[0.8125rem]">
          <thead>
            <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
              <th className="py-1.5 pr-3 font-normal">品种</th>
              <th className="py-1.5 pr-3 text-right font-normal">Call 持仓</th>
              <th className="py-1.5 pr-3 text-right font-normal">Put 持仓</th>
              <th className="py-1.5 pr-3 text-right font-normal">P/C 持仓</th>
              <th className="py-1.5 pr-3 text-right font-normal">P/C 成交</th>
              <th className="py-1.5 font-normal">结构解读</th>
            </tr>
          </thead>
          <tbody>
            {options.rows.map((row) => (
              <tr key={row.key} className="border-b border-[#151823] last:border-0">
                <td className="py-1.5 pr-3 text-[#d8dce6]">{row.label}</td>
                <td className="py-1.5 pr-3 text-right font-mono text-[#aeb4c2]">{fmtContracts(row.callOi)}</td>
                <td className="py-1.5 pr-3 text-right font-mono text-[#aeb4c2]">{fmtContracts(row.putOi)}</td>
                <td className={`py-1.5 pr-3 text-right font-mono ${row.pcOi != null && row.pcOi > 1 ? 'text-[#f7b267]' : 'text-[#d8dce6]'}`}>{fmtNum(row.pcOi)}</td>
                <td className="py-1.5 pr-3 text-right font-mono text-[#d8dce6]">{fmtNum(row.pcVolume)}</td>
                <td className={`py-1.5 text-[0.75rem] ${TONE_TEXT[row.tone]}`}>{row.reading}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={`mt-2 text-[0.8125rem] leading-relaxed ${TONE_TEXT[options.tone]}`}>{options.reading}</p>

      <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div>
          <h3 className="mb-2 text-[0.8125rem] text-[#c4c9d6]">波动与尾部（近一年分位）</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {options.vol.map((v) => (
              <div key={v.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
                <div className="flex items-center justify-between gap-2 text-[0.75rem]">
                  <span className="text-[#aeb4c2]">{v.label}</span>
                  <span className={`font-mono ${TONE_TEXT[v.tone]}`}>{fmtNum(v.value, v.id === 'term' ? 3 : 2)}</span>
                </div>
                <div className="mt-1 text-[0.75rem] text-[#7b8192]">{v.state}{v.percentile == null ? '' : ` · 近一年 ${v.percentile.toFixed(0)} 分位`}</div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-[0.8125rem] text-[#c4c9d6]">CFTC 非商业净持仓（周度）</h3>
          {options.cot.length ? (
            <div className="space-y-1">
              {options.cot.map((c) => (
                <div key={c.key} className="flex items-center justify-between gap-2 border-b border-[#151823] py-1 text-[0.75rem] last:border-0">
                  <span className="text-[#aeb4c2]">{c.label}</span>
                  <span className={`font-mono ${TONE_TEXT[c.tone]}`}>{(c.netRatio * 100).toFixed(1)}%</span>
                  <span className={`font-mono ${c.stale ? 'text-[#f7b267]' : 'text-[#6b7180]'}`}>{c.date}{c.stale ? ' 陈旧' : ''}</span>
                </div>
              ))}
            </div>
          ) : <p className="text-[0.75rem] text-[#6b7180]">COT 不可得。</p>}
          {options.cot.some((c) => c.stale) && (
            <p className="mt-1 text-[0.75rem] leading-relaxed text-[#f7b267]">陈旧项（例如美债/美元指数）不参与本周仓位判断，只保留历史坐标。</p>
          )}
        </div>
      </div>

      {options.expectedMove && (
        <div className="mt-3 rounded border border-[#4078ff]/30 bg-[#4078ff]/5 px-3 py-2 text-[0.75rem] leading-relaxed text-[#8fb0ff]">
          下一个到期 {options.expectedMove.expiry}（{options.expectedMove.dte} 天）：以 VIX 近似的 1σ 到期波动约
          <span className="font-mono"> ±{options.expectedMove.pct.toFixed(1)}%</span>
          （SPY {options.expectedMove.spot?.toFixed(2) ?? '—'}）。这不是期权链精算，只用于把止损/加仓间距放在波动之外。
        </div>
      )}
    </Panel>
  );
}

// ─────────────────────────────────────────────────────────────
// 强弱矩阵
// ─────────────────────────────────────────────────────────────

function SectorMatrix({ analysis, market }: { analysis: CapitalAnalysis; market: 'CN' | 'US' }) {
  const [sort, setSort] = useState<'rs20' | 'flow' | 'change'>('rs20');
  const rows = useMemo(() => {
    const list = [...analysis.sectors];
    list.sort((a, b) => {
      if (sort === 'flow') return (b.flowRatio ?? -999) - (a.flowRatio ?? -999);
      if (sort === 'change') return (b.change1d ?? -999) - (a.change1d ?? -999);
      return (b.excess20d ?? -999) - (a.excess20d ?? -999);
    });
    return list;
  }, [analysis.sectors, sort]);

  return (
    <Panel
      title="强弱矩阵"
      subtitle={market === 'CN'
        ? '相对沪深300 的超额、主力资金与资金强度同表；涨得多但资金流出的行会被标成「借涨派发」。'
        : '相对 SPY 的超额、OBV 资金与相对量同表；OBV 是量价代理，不是逐笔主力。'}
      actions={
        <div className="flex gap-1">
          {[
            { id: 'rs20' as const, label: '按 20 日超额' },
            { id: 'flow' as const, label: '按资金' },
            { id: 'change' as const, label: '按当日' },
          ].map((s) => (
            <button
              key={s.id}
              onClick={() => setSort(s.id)}
              className={`rounded px-2 py-1 text-[0.75rem] ${sort === s.id ? 'bg-[#4078ff] text-white' : 'border border-[#2a3040] text-[#aeb4c2]'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      }
    >
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[58rem] border-collapse text-[0.8125rem]">
            <thead>
              <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                <th className="py-1.5 pr-3 font-normal">行业 / 板块</th>
                <th className="py-1.5 pr-3 text-right font-normal">当日</th>
                <th className="py-1.5 pr-3 text-right font-normal">5 日超额</th>
                <th className="py-1.5 pr-3 text-right font-normal">20 日超额</th>
                <th className="py-1.5 pr-3 text-right font-normal">60 日超额</th>
                <th className="py-1.5 pr-3 text-right font-normal">{market === 'CN' ? '主力净流入' : 'OBV 资金'}</th>
                <th className="py-1.5 pr-3 text-right font-normal">{market === 'CN' ? '资金强度' : '相对量'}</th>
                <th className="py-1.5 pr-3 font-normal">象限</th>
                <th className="py-1.5 text-right font-normal">确认</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-[#151823] last:border-0">
                  <td className="py-1.5 pr-3 text-[#d8dce6]">
                    <span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: QUADRANT_COLOR[r.quadrant] }} />
                    {r.name}
                    {r.defensive && <span className="ml-1 text-[0.75rem] text-[#6b7180]">防御</span>}
                  </td>
                  <td className="py-1.5 pr-3 text-right"><Change value={r.change1d} unit="pct" /></td>
                  <td className="py-1.5 pr-3 text-right"><Change value={r.excess5d} unit="pct" /></td>
                  <td className="py-1.5 pr-3 text-right"><Change value={r.excess20d} unit="pct" /></td>
                  <td className="py-1.5 pr-3 text-right"><Change value={r.excess60d} unit="pct" /></td>
                  <td className={`py-1.5 pr-3 text-right font-mono ${(r.flow ?? 0) >= 0 ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}`}>
                    {market === 'CN' ? fmtYi(r.flow) : fmtPct(r.flowRatio, 1)}
                  </td>
                  <td className="py-1.5 pr-3 text-right font-mono text-[#aeb4c2]">
                    {market === 'CN' ? fmtPct(r.flowRatio, 2) : fmtNum(r.volumeRatio, 2)}
                  </td>
                  <td className="py-1.5 pr-3">
                    <span className="text-[0.75rem]" style={{ color: QUADRANT_COLOR[r.quadrant] }}>{r.quadrantLabel}</span>
                  </td>
                  <td className="py-1.5 text-right font-mono text-[0.75rem] text-[#8b91a1]" title="5 日、20 日、资金三项同向的数量">
                    {'●'.repeat(r.confirmations)}{'○'.repeat(Math.max(0, 3 - r.confirmations))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty>行业数据不可得。</Empty>}
      <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
        {market === 'CN'
          ? '资金强度 = 主力净流入 ÷ 成交额；超额 = 行业涨跌 − 沪深300 同期涨跌。行业宽度是 31 个行业口径，不是个股家数。'
          : 'OBV 资金 = 20 日净累积成交量 ÷ 同期成交量；相对量 = 5 日均量 ÷ 20 日均量。美股无公开逐笔主力资金，OBV 只作量价代理。'}
      </p>
    </Panel>
  );
}

// ─────────────────────────────────────────────────────────────
// 背离与异常
// ─────────────────────────────────────────────────────────────

function DivergencePanel({ divergences }: { divergences: Divergence[] }) {
  return (
    <Panel
      title="背离与异常 · 不一样的信息"
      subtitle="这些是「价格没说出来、但资金/宽度/期权已经说了」的结构；每条都给出确认与否证条件。"
      actions={<Pill tone={divergences.length ? 'warn' : 'good'}>{divergences.length ? `${divergences.length} 条触发` : '无触发'}</Pill>}
    >
      {divergences.length ? (
        <div className="grid gap-3 xl:grid-cols-2">
          {divergences.map((d) => (
            <div key={d.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[0.875rem] font-semibold text-[#e4e8f0]">{d.title}</h3>
                <Pill tone={TONE_PILL[d.tone]}>{SEVERITY_LABEL[d.severity]}风险</Pill>
              </div>
              <ul className="mt-2 space-y-1 text-[0.75rem] leading-relaxed text-[#aeb4c2]">
                {d.evidence.map((e) => <li key={e}>· {e}</li>)}
              </ul>
              <p className="mt-2 text-[0.8125rem] leading-relaxed text-[#c4c9d6]">{d.meaning}</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <div className="rounded border border-[#0ca678]/30 bg-[#0ca678]/5 p-2 text-[0.75rem] leading-relaxed text-[#aeb4c2]">
                  <span className="text-[#3dd9a4]">确认：</span>{d.confirm}
                </div>
                <div className="rounded border border-[#e5484d]/30 bg-[#e5484d]/5 p-2 text-[0.75rem] leading-relaxed text-[#aeb4c2]">
                  <span className="text-[#ff7b80]">否证：</span>{d.invalidate}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Empty>没有触发异常。结构一致本身就是信息：按基准手册执行，不用为了交易而交易。</Empty>
      )}
    </Panel>
  );
}

// ─────────────────────────────────────────────────────────────
// 应对手册
// ─────────────────────────────────────────────────────────────

function PlaybookPanel({ playbook }: { playbook: CapitalAnalysis['playbook'] }) {
  return (
    <Panel
      title="应对手册 · 当前结构下的动作与否证"
      subtitle="不是点位预测，也不是个性化投资建议；按你的风险预算缩放仓位，逐条检查触发条件。"
    >
      <div className={`rounded border p-3 ${playbook.base.tone === 'bad' ? 'border-[#e5484d]/40 bg-[#e5484d]/5' : playbook.base.tone === 'warn' ? 'border-[#f59e4b]/40 bg-[#f59e4b]/5' : playbook.base.tone === 'info' ? 'border-[#4078ff]/40 bg-[#4078ff]/5' : 'border-[#2a3040] bg-[#0b0d13]'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[0.875rem] font-semibold text-[#e4e8f0]">{playbook.base.title}</h3>
          <Pill tone={TONE_PILL[playbook.base.tone]}>{playbook.base.position}</Pill>
        </div>
        <p className="mt-2 text-[0.8125rem] leading-relaxed text-[#c4c9d6]">{playbook.base.action}</p>
        <div className="mt-2 flex flex-wrap gap-2 text-[0.75rem] text-[#8b91a1]">
          {playbook.base.evidence.map((e) => <span key={e} className="rounded bg-[#151823] px-2 py-0.5">{e}</span>)}
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-2 text-[0.75rem] leading-relaxed text-[#8b91a1]">
          <div><span className="text-[#8fb0ff]">触发：</span>{playbook.base.trigger}</div>
          <div><span className="text-[#ff7b80]">否证：</span>{playbook.base.invalidation}</div>
        </div>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        {playbook.rules.map((item) => <RuleCard key={item.id} item={item} />)}
      </div>
      <p className="mt-3 text-[0.75rem] leading-relaxed text-[#6b7180]">
        以上是结构化情景手册，不是投资建议。仓位上限于风险预算的比例，不构成对任何标的的推荐。
      </p>
    </Panel>
  );
}

function RuleCard({ item }: { item: PlaybookItem }) {
  const border = item.status === 'active'
    ? item.tone === 'bad' ? 'border-[#e5484d]/40' : item.tone === 'warn' ? 'border-[#f59e4b]/40' : 'border-[#4078ff]/30'
    : 'border-[#1a1d26]';
  return (
    <div className={`rounded border ${border} bg-[#0b0d13] p-3 ${item.status === 'inactive' ? 'opacity-70' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[0.8125rem] font-semibold text-[#d8dce6]">{item.title}</h3>
        <div className="flex items-center gap-1">
          <Pill tone={item.status === 'active' ? TONE_PILL[item.tone] : item.status === 'watch' ? 'info' : 'missing'}>
            {item.status === 'active' ? '已触发' : item.status === 'watch' ? '观察' : '未触发'}
          </Pill>
          <Pill tone="neutral">{item.position}</Pill>
        </div>
      </div>
      <p className="mt-2 text-[0.8125rem] leading-relaxed text-[#c4c9d6]">{item.action}</p>
      <div className="mt-2 flex flex-wrap gap-1 text-[0.75rem] text-[#8b91a1]">
        {item.evidence.map((e) => <span key={e} className="rounded bg-[#151823] px-2 py-0.5">{e}</span>)}
      </div>
      <div className="mt-2 space-y-1 text-[0.75rem] leading-relaxed text-[#7b8192]">
        <div><span className="text-[#8fb0ff]">触发：</span>{item.trigger}</div>
        <div><span className="text-[#ff7b80]">否证：</span>{item.invalidation}</div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 方法
// ─────────────────────────────────────────────────────────────

function MethodPanel({ analysis }: { analysis: CapitalAnalysis }) {
  return (
    <Panel title="这些数字怎么算的" subtitle="每个分项都可追溯到公式与原始口径；缺失不补 0，模型不冒充真实。">
      <details className="group">
        <summary className="cursor-pointer select-none text-[0.8125rem] text-[#8fb0ff]">
          展开公式与口径（{CAPITAL_METHODS.length} 项）
        </summary>
        <div className="mt-3 grid gap-3 xl:grid-cols-2">
          {CAPITAL_METHODS.map((m) => (
            <div key={m.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
              <h3 className="text-[0.8125rem] font-semibold text-[#d8dce6]">{m.title}</h3>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-[#aeb4c2]">{m.formula}</p>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">{m.caveat}</p>
            </div>
          ))}
        </div>
      </details>
      <div className="mt-3 flex flex-wrap gap-2 text-[0.75rem] text-[#8b91a1]">
        <span className="rounded bg-[#151823] px-2 py-0.5">数据日期 {analysis.asOf ?? '—'}</span>
        <span className="rounded bg-[#151823] px-2 py-0.5">覆盖 {Math.round(analysis.coverage * 100)}%</span>
        <span className="rounded bg-[#151823] px-2 py-0.5">确定性计算 · 无随机数</span>
      </div>
      {analysis.dataGaps.length > 0 && (
        <div className="mt-2 rounded border border-[#f59e4b]/30 bg-[#f59e4b]/5 px-3 py-2 text-[0.75rem] leading-relaxed text-[#f7b267]">
          数据缺口：{analysis.dataGaps.join('；')}。缺失项不参与加权，不是 0。
        </div>
      )}
    </Panel>
  );
}

// ─────────────────────────────────────────────────────────────
// 原始快照
// ─────────────────────────────────────────────────────────────

function RawSnapshotPanel({ activity, limitPool }: { activity?: MarketActivitySnap; limitPool?: LimitPoolSnap }) {
  return (
    <Panel title="原始快照 · 全市场宽度与涨跌停梯队" subtitle="保留原始读数，便于核对上面的分数；涨跌停池只描述，不推荐。">
      {!activity ? (
        <Empty>全市场宽度快照未取到；等待调度器刷新或重启本地服务。</Empty>
      ) : activity.available === false ? (
        <Empty>全市场宽度快照不可得。</Empty>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
            {[
              { label: '上涨', value: activity.data?.up, tone: 'text-[#ff7b80]' },
              { label: '下跌', value: activity.data?.down, tone: 'text-[#3dd9a4]' },
              { label: '涨停', value: activity.data?.limitUp, tone: 'text-[#ff7b80]' },
              { label: '跌停', value: activity.data?.limitDown, tone: 'text-[#3dd9a4]' },
              { label: '平盘', value: activity.data?.flat, tone: 'text-[#aeb4c2]' },
              { label: '停牌', value: activity.data?.suspended, tone: 'text-[#8b91a1]' },
            ].map((item) => (
              <div key={item.label} className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2.5">
                <div className="text-[0.75rem] text-[#8b91a1]">{item.label}</div>
                <div className={`font-mono text-[1.35rem] font-semibold ${item.tone}`}>{item.value ?? '—'}</div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[0.75rem] text-[#6b7180]">
            活跃度 {activity.data?.activity ?? '—'} · 真实涨停 {activity.data?.realLimitUp ?? '—'} / 真实跌停 {activity.data?.realLimitDown ?? '—'} · 数据日期 {activity.data?.asOf || activity.asOf || '—'}
          </p>
        </>
      )}

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <LimitTable title="涨停梯队" rows={limitPool?.up ?? []} streakLabel="连板" sealLabel="封板资金（亿）" />
        <LimitTable title="跌停梯队" rows={limitPool?.down ?? []} streakLabel="连续跌停" sealLabel="封单资金（亿）" />
      </div>
    </Panel>
  );
}

function LimitTable({ title, rows, streakLabel, sealLabel }: { title: string; rows: LimitRow[]; streakLabel: string; sealLabel: string }) {
  return (
    <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
      <h3 className="mb-1 text-[0.8125rem] text-[#c4c9d6]">{title}</h3>
      {rows.length ? (
        <table className="w-full text-left text-[0.75rem]">
          <thead className="text-[#7b8192]">
            <tr>
              <th className="py-1 pr-2 font-medium">名称</th>
              <th className="py-1 pr-2 font-medium">{streakLabel}</th>
              <th className="py-1 pr-2 font-medium">行业</th>
              <th className="py-1 text-right font-medium">{sealLabel}</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 5).map((row) => (
              <tr key={row.code} className="border-t border-[#151823]">
                <td className="py-1 pr-2 text-[#d8dce6]">{row.name}<span className="ml-1 font-mono text-[#6b7180]">{row.code}</span></td>
                <td className="py-1 pr-2 font-mono text-[#f7b267]">{row.limitStreak ?? '—'}</td>
                <td className="py-1 pr-2 text-[#8b91a1]">{row.industry ?? '—'}</td>
                <td className="py-1 text-right font-mono text-[#aeb4c2]">{row.sealAmount == null ? '—' : (row.sealAmount / 1e8).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <div className="py-4 text-center text-[0.75rem] text-[#6b7180]">{title}不可得。</div>}
    </div>
  );
}
