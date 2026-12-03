/**
 * 从事实推导状态、主线、异常与动作。
 *
 * 这里没有 AI、没有随机分：每条结论都能在页面上展开到具体序列与阈值。
 * 规则先写得保守一些，宁可输出「没有足够证据」，也不把相关性写成因果。
 */
import type { DecisionBasis } from '../../stores/useDecisionStore';
import type { Position } from '../../stores/usePortfolioStore';
import {
  FACT_DEFS,
  GROUP_LABEL,
  GROUP_ORDER,
  factChange,
  factValue,
  type Fact,
  type FactGroup,
} from './facts';

export type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'missing';

export interface Evidence {
  label: string;
  value: string;
  tone?: Tone;
}

export interface MarketStateRow {
  key: string;
  label: string;
  status: string;
  tone: Tone;
  evidence: Evidence[];
  note: string;
}

export interface MarketState {
  rows: MarketStateRow[];
  confirmation: '高' | '中' | '低';
  confirmationReason: string;
  riskLabel: string;
  riskTone: Tone;
}

export interface StructureInput {
  breadth?: {
    available?: boolean;
    up?: number;
    down?: number;
    flat?: number;
    total?: number;
    asOf?: string;
    caliber?: string;
  } | null;
  sectorFlow?: {
    available?: boolean;
    rows?: Array<{ name: string; changePct: number; change5d?: number; mainNetInflow: number; turnover?: number }>;
    asOf?: string;
    caliber?: string;
  } | null;
  options?: {
    available?: boolean;
    ratios?: Record<string, number>;
    asOf?: string;
  } | null;
  cot?: {
    available?: boolean;
    markets?: Record<string, { label: string; date: string; netRatio: number; net: number }>;
  } | null;
  alertsTriggered?: string[];
}

export interface Mainline {
  text: string;
  kind: 'candidate' | 'confirmed' | 'unknown';
  supports: string[];
  againsts: string[];
  evidenceIds: string[];
}

export interface MarketEvent {
  id: string;
  title: string;
  severity: number;
  facts: string[];
  catalyst: { kind: 'confirmed' | 'candidate' | 'unknown'; text: string };
  verification: Array<{ label: string; verdict: 'support' | 'against' | 'neutral'; detail: string }>;
  impact: string;
  evidenceIds: string[];
}

export interface ActionCard {
  id: string;
  type: 'risk' | 'portfolio' | 'observe' | 'hold';
  title: string;
  object: string;
  rationale: string;
  basis: DecisionBasis[];
  trigger: string;
  invalidation: string;
  risk: string;
  impact: string;
  severity: 'high' | 'medium' | 'low';
  ruleId: string;
}

const TONE_TEXT: Record<Tone, string> = {
  good: 'text-[#0ca678]',
  warn: 'text-[#f59e4b]',
  bad: 'text-[#e5484d]',
  neutral: 'text-[#8b91a1]',
  missing: 'text-[#636878]',
};

const MARKET_NAME: Record<string, string> = {
  CN: 'A 股',
  US: '美股',
  HK: '港股',
  CRYPTO: '加密',
  OTHER: '其他',
};

export function toneClass(tone: Tone): string {
  return TONE_TEXT[tone];
}

function byId(facts: Record<string, Fact>, id: string): Fact | undefined {
  return facts[id];
}

function change(id: string, facts: Record<string, Fact>, key: 'd1' | 'd5' | 'd20'): number | null {
  return byId(facts, id)?.[key] ?? null;
}

function basisOf(fact: Fact | undefined, label?: string): DecisionBasis | null {
  if (!fact) return null;
  return {
    label: label ?? fact.def.label,
    value: `${factValue(fact)}（${factChange(fact, 'd1')} / 5日 ${factChange(fact, 'd5')}）`,
    asOf: fact.latestDate,
    source: fact.source,
  };
}

function compact(list: Array<DecisionBasis | null>): DecisionBasis[] {
  return list.filter((x): x is DecisionBasis => Boolean(x));
}

function fmtPct(value: number | null, digits = 1): string {
  if (value == null) return '—';
  return `${value >= 0 ? '+' : ''}${value.toFixed(digits)}%`;
}

function fmtBp(value: number | null): string {
  if (value == null) return '—';
  return `${value >= 0 ? '+' : ''}${value.toFixed(0)}bp`;
}

/** 四行市场状态：每行都必须附带证据，不允许只给一个形容词。 */
export function buildMarketState(
  facts: Record<string, Fact>,
  structure: StructureInput,
  positions: Position[],
  risk: { maxWeight: number; equityWeight: number; hhi: number },
  market: 'US' | 'CN' = 'CN',
): MarketState {
  const real = byId(facts, 'fred:DFII10');
  const dgs10 = byId(facts, 'fred:DGS10');
  const dxy = byId(facts, 'yahoo:DX-Y.NYB');
  const hy = byId(facts, 'fred:BAMLH0A0HYM2');
  const nfci = byId(facts, 'fred:NFCI');

  let macroScore = 0;
  const macroEvidence: Evidence[] = [];

  const real20 = real?.d20 ?? null;
  const dxy20 = dxy?.d20 ?? null;
  const hy20 = hy?.d20 ?? null;
  const nfciValue = nfci?.latest ?? null;

  if (real20 != null) {
    const tone: Tone = real20 > 5 ? 'bad' : real20 < -5 ? 'good' : 'neutral';
    macroScore += real20 > 5 ? -1 : real20 < -5 ? 1 : 0;
    macroEvidence.push({ label: '10Y 实际利率 20日', value: fmtBp(real20), tone });
  }
  if (dxy20 != null) {
    const tone: Tone = dxy20 > 1 ? 'bad' : dxy20 < -1 ? 'good' : 'neutral';
    macroScore += dxy20 > 1 ? -1 : dxy20 < -1 ? 1 : 0;
    macroEvidence.push({ label: '美元指数 20日', value: fmtPct(dxy20, 2), tone });
  }
  if (hy20 != null) {
    const tone: Tone = hy20 > 10 ? 'bad' : hy20 < -10 ? 'good' : 'neutral';
    macroScore += hy20 > 10 ? -1 : hy20 < -10 ? 1 : 0;
    macroEvidence.push({ label: 'HY OAS 20日', value: fmtBp(hy20), tone });
  }
  if (nfciValue != null) {
    const tone: Tone = nfciValue > 0 ? 'bad' : 'good';
    macroScore += nfciValue > 0 ? -1 : 1;
    macroEvidence.push({ label: 'NFCI 水平', value: nfciValue.toFixed(2), tone });
  }
  if (dgs10) macroEvidence.push({ label: '10Y 名义利率', value: `${factValue(dgs10)} · ${fmtBp(dgs10.d5 ?? null)} 5日`, tone: 'neutral' });

  const macroMissing = macroEvidence.length === 0;
  const macroRow: MarketStateRow = {
    key: 'macro',
    label: '宏观与流动性',
    status: macroMissing ? '数据不足' : macroScore >= 2 ? '支持风险资产' : macroScore <= -2 ? '收紧' : '中性',
    tone: macroMissing ? 'missing' : macroScore >= 2 ? 'good' : macroScore <= -2 ? 'bad' : 'warn',
    evidence: macroEvidence,
    note: '实际利率、美元、信用利差各按 20 日变化分档，NFCI 按正负分档；四项等权。',
  };

  const spx = byId(facts, 'yahoo:^GSPC');
  const vix = byId(facts, 'fred:VIXCLS');
  const vix3m = byId(facts, 'yahoo:^VIX3M');
  const spx5 = spx?.d5 ?? null;
  const hy5 = hy?.d5 ?? null;
  const vixLevel = vix?.latest ?? null;
  const vixTerm = vixLevel != null && vix3m?.latest ? vixLevel / vix3m.latest : null;

  let riskStatus = '数据不足';
  let riskTone: Tone = 'missing';
  if (spx5 != null) {
    if (spx5 > 1 && (hy5 == null || hy5 <= 5)) {
      riskStatus = '风险偏好上升';
      riskTone = 'good';
    } else if (spx5 < -1 && (hy5 == null || hy5 >= 5)) {
      riskStatus = '风险偏好下降';
      riskTone = 'bad';
    } else if (spx5 > 0 && hy5 != null && hy5 > 10) {
      riskStatus = '指数与信用分歧';
      riskTone = 'warn';
    } else {
      riskStatus = '风险偏好分歧';
      riskTone = 'neutral';
    }
  }
  const riskRow: MarketStateRow = {
    key: 'risk',
    label: '风险趋势',
    status: riskStatus,
    tone: riskTone,
    evidence: [
      { label: '标普 5日', value: fmtPct(spx5), tone: spx5 == null ? 'missing' : spx5 >= 0 ? 'good' : 'bad' },
      { label: 'HY OAS 5日', value: fmtBp(hy5), tone: hy5 == null ? 'missing' : hy5 <= 0 ? 'good' : 'bad' },
      { label: 'VIX', value: vixLevel == null ? '—' : vixLevel.toFixed(2), tone: vixLevel == null ? 'missing' : vixLevel > 25 ? 'warn' : 'neutral' },
      { label: 'VIX / VIX3M', value: vixTerm == null ? '—' : vixTerm.toFixed(2), tone: vixTerm == null ? 'missing' : vixTerm > 1 ? 'warn' : 'neutral' },
    ],
    note: '股指与信用同向才算确认；两者背离时只写「分歧」，不给方向。',
  };

  const breadth = structure.breadth;
  const ratio = breadth?.up != null && breadth?.down != null && breadth.up + breadth.down > 0
    ? breadth.up / (breadth.up + breadth.down)
    : null;
  const csi = byId(facts, 'cn:index:sh000300');
  const rut = byId(facts, 'yahoo:^RUT');
  const csi1 = csi?.d1 ?? null;
  const flowRows = structure.sectorFlow?.rows ?? [];
  const flowSum = flowRows.length ? flowRows.reduce((s, r) => s + (Number(r.mainNetInflow) || 0), 0) : null;

  let structureStatus = '数据不足';
  let structureTone: Tone = 'missing';
  let structureEvidence: Evidence[] = [];
  let structureNote = '';

  if (market === 'CN') {
    if (ratio != null) {
      if (ratio >= 0.65) {
        structureStatus = '扩散';
        structureTone = 'good';
      } else if (ratio <= 0.35) {
        structureStatus = '恶化';
        structureTone = 'bad';
      } else {
        structureStatus = '中性 / 混合';
        structureTone = 'neutral';
      }
      if (csi1 != null && csi1 > 0.3 && ratio < 0.5) {
        structureStatus = '指数上涨、宽度未扩散';
        structureTone = 'warn';
      }
    }
    structureEvidence = [
      {
        label: 'A股行业宽度',
        value: breadth?.up != null ? `${breadth.up} 涨 / ${breadth.down ?? 0} 跌` : '—',
        tone: ratio == null ? 'missing' : ratio >= 0.65 ? 'good' : ratio <= 0.35 ? 'bad' : 'neutral',
      },
      { label: '沪深300 当日', value: fmtPct(csi1), tone: csi1 == null ? 'missing' : csi1 >= 0 ? 'good' : 'bad' },
      { label: '板块主力净流入合计', value: flowSum == null ? '—' : `${flowSum.toFixed(1)} 亿`, tone: flowSum == null ? 'missing' : flowSum >= 0 ? 'good' : 'bad' },
    ];
    structureNote = 'breadth 为腾讯 31 个行业口径，不是全市场个股涨跌家数；资金为行业主力净流入合计。';
  } else {
    const spx5 = spx?.d5 ?? null;
    const rut5 = rut?.d5 ?? null;
    const rel = spx5 != null && rut5 != null ? rut5 - spx5 : null;
    if (rel != null) {
      if (rel > 1) {
        structureStatus = '小盘相对走强';
        structureTone = 'good';
      } else if (rel < -1) {
        structureStatus = '小盘相对走弱';
        structureTone = 'warn';
      } else {
        structureStatus = '大小盘混合';
        structureTone = 'neutral';
      }
    }
    structureEvidence = [
      { label: '标普 5日', value: fmtPct(spx5), tone: spx5 == null ? 'missing' : spx5 >= 0 ? 'good' : 'bad' },
      { label: '罗素2000 5日', value: fmtPct(rut5), tone: rut5 == null ? 'missing' : rut5 >= 0 ? 'good' : 'bad' },
      { label: '小盘相对标普（5日）', value: rel == null ? '—' : fmtPct(rel), tone: rel == null ? 'missing' : rel >= 0 ? 'good' : 'warn' },
    ];
    structureNote = '美股全市场宽度未接入；这里只用罗素 2000 相对标普的方向作代理，不等同于市场宽度，也不与 A 股宽度混算。';
  }

  const structureRow: MarketStateRow = {
    key: 'structure',
    label: '市场内部结构',
    status: structureStatus,
    tone: structureTone,
    evidence: structureEvidence,
    note: structureNote,
  };

  const cotSpx = structure.cot?.markets?.spx ?? null;
  const pcTotal = structure.options?.ratios?.['Index P/C'] ?? structure.options?.ratios?.['TOTAL PUT/CALL RATIO'] ?? null;
  let positionStatus = '数据不足';
  let positionTone: Tone = 'missing';
  if (cotSpx || pcTotal != null) {
    positionStatus = '常态';
    positionTone = 'neutral';
    if (cotSpx && cotSpx.netRatio > 0.2 && pcTotal != null && pcTotal < 0.6) {
      positionStatus = '极端多头 / 自满';
      positionTone = 'warn';
    } else if (cotSpx && cotSpx.netRatio < -0.2 && pcTotal != null && pcTotal > 1.2) {
      positionStatus = '极端空头 / 避险拥挤';
      positionTone = 'warn';
    } else if (vixTerm != null && vixTerm > 1.05) {
      positionStatus = '近端恐慌定价';
      positionTone = 'warn';
    }
  }
  const positioningRow: MarketStateRow = {
    key: 'positioning',
    label: '仓位与拥挤',
    status: positionStatus,
    tone: positionTone,
    evidence: [
      { label: '标普 COT 净持仓比例', value: cotSpx ? `${(cotSpx.netRatio * 100).toFixed(1)}%` : '—', tone: cotSpx ? (Math.abs(cotSpx.netRatio) > 0.2 ? 'warn' : 'neutral') : 'missing' },
      { label: '指数 Put/Call', value: pcTotal == null ? '—' : pcTotal.toFixed(2), tone: pcTotal == null ? 'missing' : pcTotal > 1.2 || pcTotal < 0.6 ? 'warn' : 'neutral' },
      { label: 'VIX 期限比', value: vixTerm == null ? '—' : vixTerm.toFixed(2), tone: vixTerm == null ? 'missing' : vixTerm > 1.05 ? 'warn' : 'neutral' },
    ],
    note: 'COT、P/C 与期权期限是不同口径，分列展示，不合成一个「情绪分」。',
  };

  const rows = [macroRow, riskRow, structureRow, positioningRow];
  const directional = rows.filter((r) => r.tone === 'good' || r.tone === 'bad');
  const good = directional.filter((r) => r.tone === 'good').length;
  const bad = directional.filter((r) => r.tone === 'bad').length;
  const missing = rows.filter((r) => r.tone === 'missing').length;
  const confirmation: MarketState['confirmation'] =
    missing >= 2 ? '低' : directional.length >= 3 && (good === 0 || bad === 0) ? '高' : directional.length >= 2 && Math.abs(good - bad) >= 1 ? '中' : '低';
  const confirmationReason =
    missing >= 2
      ? `四行中 ${missing} 行缺数据，无法确认`
      : good > 0 && bad > 0
        ? `支持 ${good} 行、压力 ${bad} 行，存在相互冲突`
        : `支持 ${good} 行、压力 ${bad} 行，方向一致度较高`;

  let riskLabel = '未录入持仓';
  let riskTone2: Tone = 'neutral';
  if (positions.length > 0) {
    if (risk.maxWeight > 35 || risk.hhi > 0.35 || (bad >= 2 && risk.equityWeight > 80)) {
      riskLabel = '偏高';
      riskTone2 = 'bad';
    } else if (risk.maxWeight > 25 || risk.hhi > 0.25) {
      riskLabel = '需关注';
      riskTone2 = 'warn';
    } else {
      riskLabel = '正常';
      riskTone2 = 'good';
    }
  }

  return { rows, confirmation, confirmationReason, riskLabel: riskLabel, riskTone: riskTone2 };
}

/** 主线：按「最有解释力且证据最多」的顺序挑一条；证据不足就明确说原因未明。 */
export function buildMainline(
  facts: Record<string, Fact>,
  state: MarketState,
  structure: StructureInput,
  market: 'US' | 'CN' = 'CN',
): Mainline {
  const real = byId(facts, 'fred:DFII10');
  const hy = byId(facts, 'fred:BAMLH0A0HYM2');
  const dxy = byId(facts, 'yahoo:DX-Y.NYB');
  const spx = byId(facts, 'yahoo:^GSPC');
  const vix = byId(facts, 'fred:VIXCLS');
  const csi = byId(facts, 'cn:index:sh000300');
  const rut = byId(facts, 'yahoo:^RUT');
  const breadth = structure.breadth;
  const ratio = breadth?.up != null && breadth?.down != null ? breadth.up / Math.max(1, breadth.up + breadth.down) : null;
  const flowRows = structure.sectorFlow?.rows ?? [];
  const flowOut = flowRows.filter((r) => (r.changePct ?? 0) > 0.5 && (r.mainNetInflow ?? 0) < 0);

  const candidates: Array<{ score: number; mainline: Mainline }> = [];

  if (real && real.d20 != null && real.d20 > 5 && hy && hy.d20 != null && hy.d20 > 8 && ((spx?.d1 ?? 0) > 0 || (csi?.d1 ?? 0) > 0)) {
    candidates.push({
      score: 9,
      mainline: {
        text: '实际利率与信用利差同时上行，但指数仍在上涨；上涨缺乏利率与信用的内部确认，属于候选解释，不能据此断言方向。',
        kind: 'candidate',
        supports: [
          `10Y 实际利率 20日 ${fmtBp(real.d20)}`,
          `HY OAS 20日 ${fmtBp(hy.d20)}`,
          spx?.d1 != null ? `标普当日 ${fmtPct(spx.d1)}` : '',
        ].filter(Boolean),
        againsts: [
          vix?.d5 != null && vix.d5 < 0 ? `VIX 5日 ${fmtPct(vix.d5)}，风险价格未同步上升` : '',
          market === 'CN' && ratio != null && ratio >= 0.65 ? `A股行业宽度 ${(ratio * 100).toFixed(0)}% 在扩散` : '',
        ].filter(Boolean),
        evidenceIds: ['fred:DFII10', 'fred:BAMLH0A0HYM2', 'yahoo:^GSPC', 'fred:VIXCLS'],
      },
    });
  }

  if (real && real.d20 != null && real.d20 > 5 && dxy && dxy.d20 != null && dxy.d20 > 1) {
    candidates.push({
      score: 8,
      mainline: {
        text: '美元与实际利率同向上行，全球美元流动性边际收紧；对长久期成长和高估值资产是估值分母的压力，属于候选解释。',
        kind: 'candidate',
        supports: [`10Y 实际利率 20日 ${fmtBp(real.d20)}`, `美元指数 20日 ${fmtPct(dxy.d20, 2)}`],
        againsts: [
          hy?.d20 != null && hy.d20 <= 0 ? '信用利差没有同步走阔，风险偏好尚未恶化' : '',
          spx?.d20 != null && spx.d20 > 3 ? `标普 20日仍 ${fmtPct(spx.d20)}` : '',
        ].filter(Boolean),
        evidenceIds: ['fred:DFII10', 'yahoo:DX-Y.NYB', 'fred:BAMLH0A0HYM2'],
      },
    });
  }

  if (hy && hy.d5 != null && hy.d5 > 10 && vix && vix.d5 != null && vix.d5 < 3) {
    candidates.push({
      score: 7,
      mainline: {
        text: '信用利差走阔，但 VIX 尚未跟随；股票端可能还没有为信用风险定价，属于背离观察，不是卖出指令。',
        kind: 'candidate',
        supports: [`HY OAS 5日 ${fmtBp(hy.d5)}`, `VIX 5日 ${fmtPct(vix.d5)}`],
        againsts: ['VIX 是同步指标，可能滞后而不是缺席'],
        evidenceIds: ['fred:BAMLH0A0HYM2', 'fred:VIXCLS'],
      },
    });
  }

  if (market === 'CN' && csi && csi.d1 != null && csi.d1 > 0.3 && ratio != null && ratio < 0.5) {
    candidates.push({
      score: 8,
      mainline: {
        text: 'A 股指数上涨但行业宽度没有扩散，上涨集中在少数板块；追高贝塔缺少内部确认，属于候选解释。',
        kind: 'candidate',
        supports: [`沪深300 当日 ${fmtPct(csi.d1)}`, `行业宽度 ${breadth?.up ?? '—'} 涨 / ${breadth?.down ?? '—'} 跌`],
        againsts: flowOut.length ? ['板块普涨但部分行业主力资金净流出'] : [],
        evidenceIds: ['cn:index:sh000300'],
      },
    });
  }

  if (market === 'US' && spx?.d5 != null && spx.d5 > 0.5 && rut?.d5 != null && rut.d5 - spx.d5 < -1) {
    candidates.push({
      score: 8,
      mainline: {
        text: '标普上涨但小盘相对走弱，上涨集中在权重股；美股全市场宽度未接入，这只是小盘相对强弱的代理证据，属于候选解释。',
        kind: 'candidate',
        supports: [`标普 5日 ${fmtPct(spx.d5)}`, `罗素2000 5日 ${fmtPct(rut.d5)}`, `小盘相对标普 ${fmtPct(rut.d5 - spx.d5)}`],
        againsts: ['宽度数据未接入，不能用小盘相对表现替代全市场宽度'],
        evidenceIds: ['yahoo:^GSPC', 'yahoo:^RUT'],
      },
    });
  }

  if (market === 'CN' && flowOut.length >= 2) {
    candidates.push({
      score: 6,
      mainline: {
        text: '部分行业上涨但主力资金净流出，上涨缺少资金确认；这是结构层面的背离，需要结合宽度继续观察。',
        kind: 'candidate',
        supports: flowOut.slice(0, 3).map((r) => `${r.name} 涨 ${r.changePct.toFixed(2)}% / 主力 ${r.mainNetInflow.toFixed(1)} 亿`),
        againsts: [],
        evidenceIds: ['cn:index:sh000300'],
      },
    });
  }

  const macroGood = state.rows.find((r) => r.key === 'macro')?.tone === 'good';
  const riskGood = state.rows.find((r) => r.key === 'risk')?.tone === 'good';
  const structGood = state.rows.find((r) => r.key === 'structure')?.tone === 'good';
  if (macroGood && riskGood && structGood) {
    candidates.push({
      score: 5,
      mainline: {
        text: '利率、信用与市场宽度同向改善，风险资产的宏观与内部条件暂时一致；这是环境描述，不是收益承诺。',
        kind: 'candidate',
        supports: state.rows.filter((r) => r.tone === 'good').map((r) => `${r.label}：${r.status}`),
        againsts: [],
        evidenceIds: ['fred:DFII10', 'fred:BAMLH0A0HYM2', 'cn:index:sh000300'],
      },
    });
  }

  if (!candidates.length) {
    return {
      text: '今天没有出现足够强的跨资产共振，或关键数据缺失；按既定计划观察，不因为单日波动改变判断。',
      kind: 'unknown',
      supports: ['宏观、信用、宽度与价格没有形成同向证据'],
      againsts: [],
      evidenceIds: ['fred:DGS10', 'fred:BAMLH0A0HYM2', 'cn:index:sh000300'],
    };
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].mainline;
}

/** 今日异常：最多 5 条，按严重度排序；每条都能一键进研究。 */
export function buildEvents(facts: Record<string, Fact>, structure: StructureInput, market: 'US' | 'CN' = 'CN'): MarketEvent[] {
  const events: MarketEvent[] = [];
  const real = byId(facts, 'fred:DFII10');
  const hy = byId(facts, 'fred:BAMLH0A0HYM2');
  const vix = byId(facts, 'fred:VIXCLS');
  const spx = byId(facts, 'yahoo:^GSPC');
  const qqq = byId(facts, 'yahoo:^IXIC');
  const dxy = byId(facts, 'yahoo:DX-Y.NYB');
  const gold = byId(facts, 'yahoo:GC=F');
  const csi = byId(facts, 'cn:index:sh000300');
  const rut = byId(facts, 'yahoo:^RUT');
  const breadth = structure.breadth;
  const ratio = breadth?.up != null && breadth?.down != null ? breadth.up / Math.max(1, breadth.up + breadth.down) : null;
  const vix3m = byId(facts, 'yahoo:^VIX3M');

  if (real && real.status !== 'missing' && ((real.d5 != null && Math.abs(real.d5) >= 10) || (real.z60 != null && Math.abs(real.z60) >= 1.5))) {
    const dir = (real.d5 ?? 0) >= 0 ? '上行' : '回落';
    events.push({
      id: 'real-rate',
      title: `10Y 实际利率 5日${dir}，长久期资产估值分母${dir === '上行' ? '承压' : '获得缓解'}`,
      severity: 95,
      facts: [
        `当前 ${factValue(real)} · 当日 ${factChange(real, 'd1')} · 5日 ${factChange(real, 'd5')} · 20日 ${factChange(real, 'd20')}`,
        `近一年分位 ${real.percentile == null ? '—' : `${real.percentile}%`} · 数据日期 ${real.latestDate ?? '—'}`,
      ],
      catalyst: { kind: 'candidate', text: '没有已确认的事件时间戳；利率变化可能与通胀预期、财政部供给或政策预期有关，暂列候选解释。' },
      verification: [
        { label: '美元', verdict: dxy?.d5 != null && dxy.d5 > 0.5 ? 'support' : dxy?.d5 != null && dxy.d5 < -0.5 ? 'against' : 'neutral', detail: `DXY 5日 ${fmtPct(dxy?.d5 ?? null, 2)}` },
        { label: '纳指', verdict: qqq?.d5 != null && qqq.d5 < 0 ? 'support' : qqq?.d5 != null && qqq.d5 > 0 ? 'against' : 'neutral', detail: `纳指 5日 ${fmtPct(qqq?.d5 ?? null)}` },
        { label: '黄金', verdict: gold?.d5 != null && gold.d5 > 0 ? 'against' : gold?.d5 != null && gold.d5 < 0 ? 'support' : 'neutral', detail: `黄金 5日 ${fmtPct(gold?.d5 ?? null)}` },
        { label: '信用', verdict: hy?.d5 != null && hy.d5 > 5 ? 'support' : hy?.d5 != null && hy.d5 < -5 ? 'against' : 'neutral', detail: `HY OAS 5日 ${fmtBp(hy?.d5 ?? null)}` },
      ],
      impact: '影响长久期成长、高估值板块与黄金；具体到持仓需结合暴露，不做自动推断。',
      evidenceIds: ['fred:DFII10', 'yahoo:DX-Y.NYB', 'yahoo:^IXIC', 'yahoo:GC=F', 'fred:BAMLH0A0HYM2'],
    });
  }

  if (hy && hy.d5 != null && hy.d5 > 10 && vix && vix.d5 != null && vix.d5 < 3) {
    events.push({
      id: 'credit-vix-divergence',
      title: '信用利差走阔，VIX 未跟随',
      severity: 90,
      facts: [`HY OAS 当日 ${factChange(hy, 'd1')} · 5日 ${factChange(hy, 'd5')} · 20日 ${factChange(hy, 'd20')}`, `VIX 当前 ${factValue(vix)} · 5日 ${factChange(vix, 'd5')}`],
      catalyst: { kind: 'candidate', text: '信用市场先定价风险、股票波动率尚未跟上，是常见的背离组合；没有确认事件。' },
      verification: [
        { label: 'IG OAS', verdict: (byId(facts, 'fred:BAMLC0A0CM')?.d5 ?? 0) > 0 ? 'support' : 'neutral', detail: `投资级 5日 ${fmtBp(byId(facts, 'fred:BAMLC0A0CM')?.d5 ?? null)}` },
        { label: '标普', verdict: (spx?.d5 ?? 0) < 0 ? 'support' : 'against', detail: `标普 5日 ${fmtPct(spx?.d5 ?? null)}` },
      ],
      impact: '信用敏感型资产与高收益债暴露需要复核；VIX 未跟随时不宜把背离直接当看空信号。',
      evidenceIds: ['fred:BAMLH0A0HYM2', 'fred:VIXCLS', 'fred:BAMLC0A0CM', 'yahoo:^GSPC'],
    });
  }

  if (market === 'CN' && csi && csi.d1 != null && csi.d1 > 0.3 && ratio != null && ratio < 0.5) {
    events.push({
      id: 'breadth-divergence',
      title: '指数上涨，但行业宽度没有扩散',
      severity: 85,
      facts: [`沪深300 当日 ${factChange(csi, 'd1')} · 5日 ${factChange(csi, 'd5')}`, `行业宽度 ${breadth?.up ?? '—'} 涨 / ${breadth?.down ?? '—'} 跌（腾讯 31 行业口径）`],
      catalyst: { kind: 'unknown', text: '没有可靠的催化剂时间戳；只能确认价格与宽度不同步。' },
      verification: [
        { label: '主力资金', verdict: (structure.sectorFlow?.rows ?? []).reduce((s, r) => s + r.mainNetInflow, 0) >= 0 ? 'against' : 'support', detail: `行业主力净流入合计 ${((structure.sectorFlow?.rows ?? []).reduce((s, r) => s + r.mainNetInflow, 0)).toFixed(1)} 亿` },
        { label: '创业板', verdict: (byId(facts, 'cn:index:sz399006')?.d1 ?? 0) > 0 ? 'against' : 'neutral', detail: `创业板 当日 ${fmtPct(byId(facts, 'cn:index:sz399006')?.d1 ?? null)}` },
      ],
      impact: '指数型追高的胜率下降；持仓集中在少数上涨板块时，需要检查集中度。',
      evidenceIds: ['cn:index:sh000300', 'cn:index:sz399006'],
    });
  }

  if (market === 'US' && spx?.d5 != null && spx.d5 > 0.5 && rut?.d5 != null && rut.d5 - spx.d5 < -1) {
    events.push({
      id: 'small-cap-divergence',
      title: '标普上涨但小盘相对走弱',
      severity: 80,
      facts: [`标普 5日 ${fmtPct(spx.d5)}`, `罗素2000 5日 ${fmtPct(rut.d5)}`, `小盘相对标普 ${fmtPct(rut.d5 - spx.d5)}`],
      catalyst: { kind: 'unknown', text: '全市场宽度数据未接入；只能确认小盘相对走弱，不能断言上涨是否集中。' },
      verification: [
        { label: '信用', verdict: (hy?.d5 ?? 0) > 5 ? 'support' : 'against', detail: `HY OAS 5日 ${fmtBp(hy?.d5 ?? null)}` },
        { label: 'VIX', verdict: (vix?.d5 ?? 0) > 0 ? 'support' : 'against', detail: `VIX 5日 ${fmtPct(vix?.d5 ?? null)}` },
      ],
      impact: '小盘与信用敏感型持仓需要复核；权重股拉动的指数上涨缺乏内部确认。',
      evidenceIds: ['yahoo:^GSPC', 'yahoo:^RUT', 'fred:BAMLH0A0HYM2'],
    });
  }

  if (dxy && dxy.d20 != null && dxy.d20 > 1 && real && real.d20 != null && real.d20 > 5) {
    events.push({
      id: 'dollar-real-rate',
      title: '美元与实际利率同向上行',
      severity: 80,
      facts: [`美元指数 20日 ${fmtPct(dxy.d20, 2)}`, `10Y 实际利率 20日 ${fmtBp(real.d20)}`],
      catalyst: { kind: 'candidate', text: '可能反映全球美元流动性收紧或美国相对增长/利率优势，尚无确认事件。' },
      verification: [
        { label: '黄金', verdict: (gold?.d20 ?? 0) < 0 ? 'support' : 'against', detail: `黄金 20日 ${fmtPct(gold?.d20 ?? null)}` },
        { label: '新兴市场', verdict: 'neutral', detail: '本机未接入 MSCI EM 日线' },
      ],
      impact: '对港股、新兴市场与美元负债较高的资产形成压力；A 股受影响程度需结合外资流数据。',
      evidenceIds: ['yahoo:DX-Y.NYB', 'fred:DFII10', 'yahoo:GC=F'],
    });
  }

  const flowRows = structure.sectorFlow?.rows ?? [];
  const flowOut = flowRows.filter((r) => (r.changePct ?? 0) > 0.5 && (r.mainNetInflow ?? 0) < 0);
  if (market === 'CN' && flowOut.length >= 2) {
    events.push({
      id: 'sector-flow-divergence',
      title: '部分行业上涨但主力资金净流出',
      severity: 75,
      facts: flowOut.slice(0, 3).map((r) => `${r.name}：涨 ${r.changePct.toFixed(2)}%，主力 ${r.mainNetInflow.toFixed(1)} 亿`),
      catalyst: { kind: 'unknown', text: '只有价格与资金的不同步，无法确认是获利了结还是被动资金。' },
      verification: [
        { label: '行业宽度', verdict: ratio != null && ratio >= 0.65 ? 'against' : 'neutral', detail: `上涨行业占比 ${ratio == null ? '—' : `${(ratio * 100).toFixed(0)}%`}` },
      ],
      impact: '相关行业的追涨需要资金确认；若持仓集中在该行业，注意回撤风险。',
      evidenceIds: ['cn:index:sh000300'],
    });
  }

  const term = vix?.latest != null && vix3m?.latest ? vix.latest / vix3m.latest : null;
  if (term != null && term > 1.05) {
    events.push({
      id: 'vix-backwardation',
      title: 'VIX 高于 VIX3M，近端风险定价抬升',
      severity: 70,
      facts: [`VIX ${vix?.latest?.toFixed(2)} / VIX3M ${vix3m?.latest?.toFixed(2)} = ${term.toFixed(2)}`],
      catalyst: { kind: 'candidate', text: '近月保护需求高于远月，常见于事件前后；具体事件未确认。' },
      verification: [
        { label: '标普', verdict: (spx?.d5 ?? 0) < 0 ? 'support' : 'against', detail: `标普 5日 ${fmtPct(spx?.d5 ?? null)}` },
      ],
      impact: '短期波动风险抬升；期权买方成本更高，卖方需要更严格的风险预算。',
      evidenceIds: ['fred:VIXCLS', 'yahoo:^VIX3M', 'yahoo:^GSPC'],
    });
  }

  return events.sort((a, b) => b.severity - a.severity).slice(0, 5);
}

/** 组合暴露与集中度，供今日页/组合页共用。 */
export function portfolioRisk(positions: Position[]): {
  totalValue: number;
  equityWeight: number;
  maxWeight: number;
  hhi: number;
  effectiveN: number;
  byMarket: Array<{ key: string; value: number; weight: number }>;
  bySector: Array<{ key: string; value: number; weight: number }>;
  byAsset: Array<{ key: string; value: number; weight: number }>;
  missingSector: number;
  missingThesis: number;
} {
  const totalValue = positions.reduce((s, p) => s + p.marketValue, 0);
  const weights = positions.map((p) => (totalValue > 0 ? p.marketValue / totalValue : 0));
  const hhi = weights.reduce((s, w) => s + w * w, 0);
  const maxWeight = weights.length ? Math.max(...weights) : 0;
  const effectiveN = hhi > 0 ? 1 / hhi : 0;

  const bucket = (keyOf: (p: Position) => string) => {
    const map = new Map<string, number>();
    for (const p of positions) {
      const key = keyOf(p);
      map.set(key, (map.get(key) ?? 0) + p.marketValue);
    }
    return [...map.entries()]
      .map(([key, value]) => ({ key, value, weight: totalValue > 0 ? (value / totalValue) * 100 : 0 }))
      .sort((a, b) => b.value - a.value);
  };

  const equity = positions.filter((p) => p.assetClass === 'stock' || p.assetClass === 'etf').reduce((s, p) => s + p.marketValue, 0);

  return {
    totalValue,
    equityWeight: totalValue > 0 ? (equity / totalValue) * 100 : 0,
    maxWeight: maxWeight * 100,
    hhi,
    effectiveN,
    byMarket: bucket((p) => p.market),
    bySector: bucket((p) => p.sector?.trim() || '未标注行业'),
    byAsset: bucket((p) => p.assetClass),
    missingSector: positions.filter((p) => !p.sector?.trim()).length,
    missingThesis: positions.filter((p) => !p.thesis?.trim()).length,
  };
}

export interface RebalanceOrder {
  symbol: string;
  side: 'buy' | 'sell';
  shares: number;
  estimatedValue: number;
  estimatedFee: number;
}

export interface RebalancePlan {
  orders: RebalanceOrder[];
  grossBuy: number;
  grossSell: number;
  /** 正数表示净现金流出（买入多于卖出）。 */
  netCash: number;
  estimatedFees: number;
  /** 因缺目标权重/现价等原因未生成订单的标的。 */
  skipped: string[];
  caliber: 'estimate';
  note: string;
}

export interface RebalanceOptions {
  /** 佣金费率，默认万三。 */
  feeRate?: number;
  /** 单笔最低佣金；默认 A 股 5 元、其它市场 0。 */
  minFee?: number;
  /** 卖出附加费率；默认 A 股印花税万五、其它市场 0。 */
  sellFeeRate?: number;
}

/**
 * 再平衡可执行股数：按传入目标权重（百分数）与当前总市值推算买卖股数。
 * 只做估算，不检查 T+1、涨跌停、流动性与实际可用现金；传入权重不做归一化。
 */
export function rebalanceOrders(
  positions: Position[],
  targetWeights: Record<string, number | null | undefined>,
  prices: Record<string, number | null | undefined>,
  lotSizes: Record<string, number | null | undefined>,
  options: RebalanceOptions = {},
): RebalancePlan {
  const totalValue = positions.reduce((sum, p) => sum + (Number.isFinite(p.marketValue) ? p.marketValue : 0), 0);
  const marketBySymbol = new Map(positions.map((p) => [p.symbol, p.market]));
  const skipped: string[] = [];
  const orders: RebalanceOrder[] = [];
  let grossBuy = 0;
  let grossSell = 0;
  let estimatedFees = 0;

  for (const p of positions) {
    const rawTarget = targetWeights[p.symbol];
    const target = Number(rawTarget);
    if (!Number.isFinite(target) || target < 0 || !(totalValue > 0)) continue;
    const rawPrice = prices[p.symbol];
    const price = Number(rawPrice);
    if (!(price > 0)) {
      skipped.push(`${p.symbol}（现价不可得）`);
      continue;
    }
    const market = marketBySymbol.get(p.symbol) ?? 'OTHER';
    const defaultLot = market === 'CN' ? 100 : 1;
    const rawLot = Number(lotSizes[p.symbol]);
    const lot = Number.isFinite(rawLot) && rawLot >= 1 ? Math.max(1, Math.floor(rawLot)) : defaultLot;
    const delta = (totalValue * target) / 100 - p.marketValue;
    if (!Number.isFinite(delta) || Math.abs(delta) < price) continue;
    const side: 'buy' | 'sell' = delta > 0 ? 'buy' : 'sell';
    let shares = Math.floor(Math.abs(delta) / price / lot) * lot;
    if (side === 'sell') {
      const sellable = Math.max(0, Math.floor(Number(p.quantity) / lot) * lot);
      shares = Math.min(shares, sellable);
    }
    if (shares <= 0) continue;

    const estimatedValue = shares * price;
    const feeRate = Number(options.feeRate);
    const rate = Number.isFinite(feeRate) && feeRate >= 0 ? feeRate : 0.0003;
    const rawMinFee = Number(options.minFee);
    const minFee = Number.isFinite(rawMinFee) && rawMinFee >= 0 ? rawMinFee : market === 'CN' ? 5 : 0;
    const rawSellFeeRate = Number(options.sellFeeRate);
    const sellFeeRate = Number.isFinite(rawSellFeeRate) && rawSellFeeRate >= 0
      ? rawSellFeeRate
      : market === 'CN' ? 0.0005 : 0;
    const estimatedFee = Math.max(estimatedValue * rate, minFee)
      + (side === 'sell' ? estimatedValue * sellFeeRate : 0);

    orders.push({ symbol: p.symbol, side, shares, estimatedValue, estimatedFee });
    if (side === 'buy') grossBuy += estimatedValue;
    else grossSell += estimatedValue;
    estimatedFees += estimatedFee;
  }

  orders.sort((a, b) => b.estimatedValue - a.estimatedValue || a.symbol.localeCompare(b.symbol));
  return {
    orders,
    grossBuy,
    grossSell,
    netCash: grossBuy - grossSell,
    estimatedFees,
    skipped,
    caliber: 'estimate',
    note: skipped.length
      ? `${skipped.join('、')} 未生成订单；未做 T+1、涨跌停、流动性与可用现金检查。`
      : '未做 T+1、涨跌停、流动性与可用现金检查。',
  };
}

/** 规则化操作参考：风险优先，其次组合，最后观察；宁可不给动作。 */
export function buildActions(
  facts: Record<string, Fact>,
  state: MarketState,
  positions: Position[],
  risk: ReturnType<typeof portfolioRisk>,
  structure: StructureInput,
  market: 'US' | 'CN' = 'CN',
): ActionCard[] {
  const actions: ActionCard[] = [];
  const hy = byId(facts, 'fred:BAMLH0A0HYM2');
  const real = byId(facts, 'fred:DFII10');
  const csi = byId(facts, 'cn:index:sh000300');
  const spx = byId(facts, 'yahoo:^GSPC');
  const macroRow = state.rows.find((r) => r.key === 'macro');
  const riskRow = state.rows.find((r) => r.key === 'risk');
  const structRow = state.rows.find((r) => r.key === 'structure');
  const commonBasis = compact([
    basisOf(real, '10Y 实际利率'),
    basisOf(hy, 'HY OAS'),
    basisOf(spx, '标普 500'),
    basisOf(csi, '沪深 300'),
  ]);
  const dataSources = [...new Set([real, hy, spx, csi].map((f) => f?.source).filter(Boolean))];
  const dataDates = [real, hy, spx, csi].map((f) => f?.latestDate).filter((d): d is string => Boolean(d)).sort();
  const dataBasis: DecisionBasis[] = [
    { label: '数据时点', value: dataDates.length ? dataDates[dataDates.length - 1] : '不可得' },
    { label: '数据来源', value: dataSources.length ? dataSources.join(' / ') : 'local:sqlite' },
  ];

  if (!positions.length) {
    return [
      {
        id: 'no-position',
        type: 'observe',
        title: '先录入真实持仓，再谈个人动作',
        object: '组合台账',
        rationale: '当前没有持仓记录。没有真实暴露时，任何「减仓/加仓」建议都是虚构的，系统不会生成。',
        basis: [...commonBasis, ...dataBasis],
        trigger: '在「组合 → 持仓」手工录入或导入 CSV 后，本条自动替换为个人动作。',
        invalidation: '录入持仓即失效。',
        risk: '无持仓数据，无法评估集中度、币种与事件暴露。',
        impact: '不适用。',
        severity: 'low',
        ruleId: 'P0-no-positions',
      },
      {
        id: 'observe-confirm',
        type: 'observe',
        title: '等待跨资产确认，不追单日波动',
        object: '市场 / 观察列表',
        rationale: `当前确认度${state.confirmation}：${state.confirmationReason}。在确认度不足时，动作以观察为主。`,
        basis: [
          ...state.rows.flatMap((r) => r.evidence.slice(0, 2).map((e) => ({ label: `${r.label} · ${e.label}`, value: e.value }))),
          ...dataBasis,
        ],
        trigger: '信用利差与股指同向、或宽度与指数同向时，再评估方向性动作。',
        invalidation: '出现新的确认数据（信用、宽度、资金）后重新评估。',
        risk: '把背离当确认、把单日反弹当中期反转。',
        impact: '无持仓影响。',
        severity: 'low',
        ruleId: 'P0-observe',
      },
    ];
  }

  if (risk.maxWeight > 35) {
    const top = [...positions].sort((a, b) => b.weight - a.weight)[0];
    actions.push({
      id: 'concentration-single',
      type: 'risk',
      title: '单一标的权重过高，先处理集中度',
      object: top ? `${top.name}（${top.symbol}）` : '组合',
      rationale: `最大单一标的权重 ${risk.maxWeight.toFixed(1)}%，超过 35% 的风险阈值；有效持仓数 ${risk.effectiveN.toFixed(1)}。`,
      basis: [
        { label: '最大单一权重', value: `${risk.maxWeight.toFixed(1)}%（阈值 35%）` },
        { label: 'HHI 集中度', value: risk.hhi.toFixed(3) },
        { label: '有效持仓数', value: risk.effectiveN.toFixed(2) },
        ...commonBasis.slice(0, 2),
      ],
      trigger: '权重继续上升，或该标的波动放大、出现事件风险。',
      invalidation: `权重回落到 25% 以下，或组合新增足够分散的暴露后，本条失效。`,
      risk: `缺少该标的的波动率与流动性数据；若为主要宽基 ETF，集中度风险低于单一个股。`,
      impact: `降低单一标的权重 10pp，可把最大权重降至约 ${Math.max(0, risk.maxWeight - 10).toFixed(1)}%。`,
      severity: 'high',
      ruleId: 'R-CONC-35',
    });
  }

  if (risk.byMarket[0] && risk.byMarket[0].weight > 70) {
    const marketName = MARKET_NAME[risk.byMarket[0].key] ?? risk.byMarket[0].key;
    actions.push({
      id: 'concentration-market',
      type: 'risk',
      title: '市场暴露集中，检查币种与事件风险',
      object: marketName,
      rationale: `${marketName} 暴露占组合 ${risk.byMarket[0].weight.toFixed(1)}%，超过 70%；单一市场的政策、汇率与交易日历风险会同时作用。`,
      basis: risk.byMarket.slice(0, 3).map((b) => ({ label: `${MARKET_NAME[b.key] ?? b.key} 暴露`, value: `${b.weight.toFixed(1)}%` })),
      trigger: '该市场出现重大事件、汇率大幅波动，或暴露继续上升。',
      invalidation: '该市场权重降至 60% 以下，或新增另一市场暴露后失效。',
      risk: '跨市场分散会引入汇率与交易时段差异，未必降低短期波动。',
      impact: '把该市场权重降到 60% 以内，需要约 10pp 的再配置。',
      severity: 'medium',
      ruleId: 'R-MARKET-70',
    });
  }

  const topSector = risk.bySector.find((s) => s.key !== '未标注行业');
  if (topSector && topSector.weight > 40) {
    actions.push({
      id: 'concentration-sector',
      type: 'risk',
      title: '行业暴露集中',
      object: topSector.key,
      rationale: `${topSector.key} 占组合 ${topSector.weight.toFixed(1)}%，超过 40%；同一条宏观/政策冲击会同时影响这些持仓。`,
      basis: [{ label: '行业权重', value: `${topSector.weight.toFixed(1)}%（阈值 40%）` }, ...commonBasis.slice(0, 2)],
      trigger: '该行业出现资金流出、政策事件或盈利下修。',
      invalidation: '行业权重降至 30% 以下，或组合新增低相关行业。',
      risk: risk.missingSector > 0 ? `有 ${risk.missingSector} 条持仓未标注行业，实际集中度可能更高。` : '行业分类来自手工录入，口径未统一。',
      impact: '降低该行业 10pp，可把行业权重降至约 30%。',
      severity: 'medium',
      ruleId: 'R-SECTOR-40',
    });
  }

  if ((macroRow?.tone === 'bad' || riskRow?.tone === 'bad') && risk.equityWeight > 80) {
    actions.push({
      id: 'risk-budget',
      type: 'risk',
      title: '环境转弱时权益暴露偏高',
      object: '组合',
      rationale: `宏观/流动性为「${macroRow?.status}」，风险趋势为「${riskRow?.status}」，权益类暴露仍占 ${risk.equityWeight.toFixed(1)}%。`,
      basis: [
        ...(macroRow?.evidence ?? []).slice(0, 2).map((e) => ({ label: `宏观 · ${e.label}`, value: e.value })),
        ...(riskRow?.evidence ?? []).slice(0, 2).map((e) => ({ label: `风险 · ${e.label}`, value: e.value })),
      ],
      trigger: '信用利差继续走阔、或 VIX 期限比升破 1.05。',
      invalidation: '信用与宽度重新同向改善，或权益暴露降至 70% 以下。',
      risk: '降低暴露可能错过反弹；本规则只控制新增风险，不预测方向。',
      impact: `权益暴露从 ${risk.equityWeight.toFixed(0)}% 降到 70%，约需减少 ${Math.max(0, risk.equityWeight - 70).toFixed(0)}pp。`,
      severity: 'high',
      ruleId: 'R-RISK-EQUITY',
    });
  }

  if (structRow?.tone === 'warn') {
    actions.push({
      id: 'breadth-caution',
      type: 'portfolio',
      title: market === 'CN' ? '指数上涨但宽度未扩散，暂停追高' : '小盘相对走弱，暂停追高',
      object: '新增仓位',
      rationale: `内部结构为「${structRow.status}」；${market === 'CN' ? '上涨集中在少数板块时，追高贝塔的回撤风险更高。' : '美股全市场宽度未接入，小盘相对走弱只作代理证据；权重股拉动的上涨缺乏内部确认。'}`,
      basis: structRow.evidence.map((e) => ({ label: e.label, value: e.value })),
      trigger: market === 'CN' ? '行业宽度回到 60% 以上，且主力资金净流入为正。' : '小盘相对标普重新转强，且信用利差不再走阔。',
      invalidation: '结构代理重新转强后，本条失效。',
      risk: market === 'CN' ? '宽度是行业口径，不等于个股涨跌家数；可能出现误判。' : '小盘相对表现不是全市场宽度，可能误判。',
      impact: '仅限制新增仓位，不要求卖出已有持仓。',
      severity: 'medium',
      ruleId: 'R-BREADTH',
    });
  }

  const drift = positions
    .filter((p) => p.targetWeight != null && Number.isFinite(p.targetWeight))
    .map((p) => ({ p, delta: p.weight - (p.targetWeight as number) }))
    .filter((d) => Math.abs(d.delta) >= 5);
  if (drift.length) {
    const worst = drift.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
    const targetWeights: Record<string, number> = {};
    const prices: Record<string, number> = {};
    for (const p of positions) {
      if (p.targetWeight != null && Number.isFinite(p.targetWeight)) targetWeights[p.symbol] = p.targetWeight;
      if (p.currentPrice > 0) prices[p.symbol] = p.currentPrice;
    }
    const plan = rebalanceOrders(positions, targetWeights, prices, {});
    const orderText = plan.orders.length
      ? plan.orders.slice(0, 3).map((o) => `${o.side === 'buy' ? '买' : '卖'} ${o.shares} 股（约 ${o.estimatedValue.toFixed(0)}）`).join('、')
      : '现价或股数不可得';
    actions.push({
      id: 'rebalance',
      type: 'portfolio',
      title: '配置偏离目标，检查再平衡',
      object: worst.p.name || worst.p.symbol,
      rationale: `${worst.p.name || worst.p.symbol} 实际权重 ${worst.p.weight.toFixed(1)}%，目标 ${(worst.p.targetWeight as number).toFixed(1)}%，偏离 ${worst.delta >= 0 ? '+' : ''}${worst.delta.toFixed(1)}pp。`,
      basis: [
        { label: '实际权重', value: `${worst.p.weight.toFixed(1)}%` },
        { label: '目标权重', value: `${(worst.p.targetWeight as number).toFixed(1)}%` },
      ],
      trigger: '偏离继续扩大，或该标的出现事件风险。',
      invalidation: '偏离回到 2pp 以内。',
      risk: '再平衡会产生交易成本；A 股还有 T+1 与整手约束。',
      impact: `调整 ${Math.abs(worst.delta).toFixed(1)}pp 回到目标区间；可执行估算：${orderText}；净现金${plan.netCash >= 0 ? '流出' : '流入'} ${Math.abs(plan.netCash).toFixed(0)}，预计费用 ${plan.estimatedFees.toFixed(0)}。`,
      severity: 'low',
      ruleId: 'R-DRIFT-5',
    });
  }

  const triggered = structure.alertsTriggered ?? [];
  if (triggered.length) {
    actions.push({
      id: 'watch-trigger',
      type: 'observe',
      title: '观察列表条件触发',
      object: triggered.slice(0, 3).join('、'),
      rationale: '预设的价格/涨跌幅条件已触发；触发只代表需要复核，不代表应该交易。',
      basis: [{ label: '触发项', value: triggered.join('、') }],
      trigger: '已触发。',
      invalidation: '复核后手动关闭提醒。',
      risk: '提醒基于用户手填阈值，未接入实时行情时可能滞后。',
      impact: '视是否持有该标的而定。',
      severity: 'low',
      ruleId: 'R-WATCH',
    });
  }

  const order = { risk: 0, portfolio: 1, observe: 2, hold: 3 } as const;
  actions.sort((a, b) => order[a.type] - order[b.type] || (a.severity === 'high' ? -1 : 1));
  const top = actions.slice(0, 3);

  if (!top.length) {
    top.push({
      id: 'hold',
      type: 'hold',
      title: '今日无需操作',
      object: '组合',
      rationale: `确认度${state.confirmation}：${state.confirmationReason}。没有触发集中度、目标偏离或环境阈值，保持现有计划。`,
      basis: [
        ...state.rows.slice(0, 3).flatMap((r) => r.evidence.slice(0, 1).map((e) => ({ label: `${r.label} · ${e.label}`, value: e.value }))),
        { label: '最大单一权重', value: `${risk.maxWeight.toFixed(1)}%（阈值 35%）` },
      ],
      trigger: '出现新的信用/宽度确认，或组合触发集中度/偏离阈值。',
      invalidation: '明日重新评估。',
      risk: '「不操作」也可能错过机会；这是风险控制结果，不是收益承诺。',
      impact: '无仓位变化。',
      severity: 'low',
      ruleId: 'R-HOLD',
    });
  }

  return top.map((action) => ({ ...action, basis: [...action.basis, ...dataBasis] }));
}

/** 今日页「与我有什么关系」：只给能算出来的东西。 */
export function buildHoldingInsight(positions: Position[], risk: ReturnType<typeof portfolioRisk>) {
  const contributors = [...positions].sort((a, b) => b.pnl - a.pnl).slice(0, 4);
  const losers = [...positions].sort((a, b) => a.pnl - b.pnl).slice(0, 3);
  return {
    hasPositions: positions.length > 0,
    totalValue: risk.totalValue,
    contributors,
    losers,
    risk,
    dataIssues: [
      risk.missingSector ? `${risk.missingSector} 条持仓未标注行业` : '',
      risk.missingThesis ? `${risk.missingThesis} 条持仓未记录投资假设，无法判断是否被新数据挑战` : '',
      positions.some((p) => !p.asOf) ? '部分持仓缺少数据日期' : '',
    ].filter(Boolean),
  };
}

export function groupFacts(facts: Fact[]): Array<{ group: FactGroup; label: string; items: Fact[] }> {
  return GROUP_ORDER.map((group) => ({
    group,
    label: GROUP_LABEL[group],
    items: facts.filter((f) => f.def.group === group),
  })).filter((g) => g.items.length > 0);
}

export function factByIds(ids: string[], facts: Record<string, Fact>): Fact[] {
  return ids.map((id) => facts[id]).filter((f): f is Fact => Boolean(f));
}

/** 事实排序：异常优先，其次重要性，最后与持仓的相关度（由调用方传入权重）。 */
export function sortFacts(facts: Fact[], sort: 'abnormal' | 'd1' | 'd5' | 'd20'): Fact[] {
  const copy = [...facts];
  if (sort === 'abnormal') {
    copy.sort((a, b) => severityOf(b) - severityOf(a) || b.def.importance - a.def.importance);
  } else {
    copy.sort((a, b) => Math.abs(b[sort] ?? 0) - Math.abs(a[sort] ?? 0));
  }
  return copy;
}

export function severityOf(f: Fact): number {
  const z = Math.abs(f.z60 ?? 0);
  const move = f.changeVol && f.d1 != null ? Math.abs(f.d1) / Math.max(1e-9, f.changeVol) : 0;
  return Math.max(z, move) * f.def.importance;
}

export const ALL_FACT_IDS = FACT_DEFS.map((d) => d.id);
