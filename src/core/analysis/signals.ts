/**
 * 操作信号规则引擎（纯函数，无网络、无副作用）。
 *
 * 输入：统一指标字典（useFactors 的 factors[]）+ 期权情绪 + 手动台账摘要。
 * 输出：Signal[]，每条带依据链与缺失点。
 * 硬规则：R1 环境门禁、R10 数据完整性门禁优先于所有方向性规则。
 */
import type { Signal, SignalReason } from '../../types/advice';

export interface SignalInput {
  factors: Array<{ id: string; value: number | null; asOf: string | null; source: string }>;
  pcrTotal: number | null;
  pcrAsOf: string | null;
  vixTermRatio: number | null;
  breadth: number | null;
  sectorFlow: number | null;
  cotNet?: number | null;
  marginBalance?: number | null;
  portfolio: {
    totalValue: number;
    equityPct: number;
    concentration: number;
    targetEquityPct: number;
  } | null;
}

const WEIGHT = {
  R1: 30, R2: 15, R3: 15, R4: 10, R5: 20, R6: 15, R7: 10, R8: 25, R9: 20, R10: 0,
} as const;

type RuleId = keyof typeof WEIGHT;

function makeReason(
  input: SignalInput, metric: string, ruleId: RuleId, threshold: string, actual: string,
  explicitValue?: number | null,
): SignalReason {
  const f = input.factors.find((x) => x.id === metric);
  const value = explicitValue ?? (metric === 'cboe:pcr-total'
    ? input.pcrTotal
    : metric === 'cftc:cot-net'
      ? input.cotNet
      : f?.value ?? null);
  return {
    sourceId: f?.source ?? metric,
    asOf: f?.asOf ?? input.pcrAsOf ?? '',
    metric,
    value: String(value ?? ''),
    caliber: metric === 'cboe:pcr-total' ? 'CBOE 当日值，无历史' : '本地历史库日频序列',
    ruleId,
    threshold,
    actual,
  };
}

function push(
  out: Signal[], ruleId: RuleId, direction: Signal['direction'],
  confidence: number, reasons: SignalReason[], missing?: string[],
) {
  out.push({
    id: `${ruleId}:${reasons[0]?.metric ?? 'none'}`,
    ruleId,
    direction,
    confidence: Math.max(0, Math.min(95, Math.round(confidence))),
    reasons,
    asOf: reasons[0]?.asOf ?? '',
    ...(missing?.length ? { missing } : {}),
  });
}

export function buildSignals(input: SignalInput): Signal[] {
  const out: Signal[] = [];
  const factor = (id: string) => input.factors.find((f) => f.id === id)?.value ?? null;

  const hyOas = factor('fred:BAMLH0A0HYM2');
  const vix = factor('fred:VIXCLS');
  const realRate = factor('fred:DFII10');

  // R1 环境门禁：HY OAS 走阔或实际利率高企 → 只允许防守
  if (hyOas != null && hyOas > 500) {
    push(out, 'R1', 'bearish', WEIGHT.R1, [
      makeReason(input, 'fred:BAMLH0A0HYM2', 'R1', 'HY OAS < 500bp', `${hyOas}bp 触发`),
    ]);
  } else if (hyOas == null) {
    push(out, 'R1', 'neutral', 0, [], ['fred:BAMLH0A0HYM2']);
  }

  // R2 信用-波动背离：信用走阔但 VIX 未跟
  if (hyOas != null && vix != null && hyOas > 400 && vix < 20) {
    push(out, 'R2', 'neutral', WEIGHT.R2, [
      makeReason(input, 'fred:BAMLH0A0HYM2', 'R2', 'HY OAS < 400bp', `${hyOas}bp 触发`),
      makeReason(input, 'fred:VIXCLS', 'R2', 'VIX ≥ 20', `${vix} 未跟`),
    ]);
  }

  // R3 期权拥挤：P/C 极低（仅当日判定，禁止分位）
  if (input.pcrTotal != null && input.pcrTotal < 0.7) {
    push(out, 'R3', 'bearish', WEIGHT.R3, [
      makeReason(input, 'cboe:pcr-total', 'R3', 'P/C ≥ 0.70', `${input.pcrTotal} 偏低`),
    ]);
  } else if (input.pcrTotal == null) {
    push(out, 'R3', 'neutral', 0, [], ['cboe:pcr-total']);
  }

  // R4 期限倒挂：VIX 9D/30D < 1
  if (input.vixTermRatio != null && input.vixTermRatio < 1) {
    push(out, 'R4', 'bearish', WEIGHT.R4, [
      makeReason(input, 'yahoo:vix-term-ratio', 'R4', '9D/30D ≥ 1', `${input.vixTermRatio} backwardation`, input.vixTermRatio),
    ]);
  }

  // R5 资金确认：板块净流入为正 + 宽度 > 0.55
  if (input.sectorFlow != null && input.breadth != null && input.sectorFlow > 0 && input.breadth > 0.55) {
    push(out, 'R5', 'bullish', WEIGHT.R5, [
      makeReason(input, 'cn:sector-flow', 'R5', '净流入 > 0 亿', `${input.sectorFlow} 亿`),
      makeReason(input, 'cn:breadth', 'R5', '宽度 > 0.55', `${input.breadth}`),
    ]);
  }

  // R6 资金背离：流入为正但宽度弱
  if (input.sectorFlow != null && input.breadth != null && input.sectorFlow > 0 && input.breadth <= 0.45) {
    push(out, 'R6', 'neutral', WEIGHT.R6, [
      makeReason(input, 'cn:sector-flow', 'R6', '净流入 > 0 亿', `${input.sectorFlow} 亿`),
      makeReason(input, 'cn:breadth', 'R6', '宽度 > 0.45', `${input.breadth} 偏弱`),
    ]);
  }

  // R7 COT 拥挤：缺 token 时只报缺失，不给方向
  if (input.cotNet == null) {
    push(out, 'R7', 'neutral', 0, [], ['cftc:cot-net（需 CFTC_APP_TOKEN）']);
  } else if (Math.abs(input.cotNet) > 200000) {
    push(out, 'R7', 'neutral', WEIGHT.R7, [
      makeReason(input, 'cftc:cot-net', 'R7', '|净持仓| ≤ 200000 张', `${input.cotNet} 张，拥挤`),
    ]);
  }

  // R8 集中度超限
  if (input.portfolio && input.portfolio.concentration > 0.25) {
    push(out, 'R8', 'bearish', WEIGHT.R8, [{
      sourceId: 'local:portfolio', asOf: '', metric: 'portfolio:concentration',
      value: input.portfolio.concentration.toFixed(3), caliber: '本地手动台账，HHI',
      ruleId: 'R8', threshold: 'HHI ≤ 0.25', actual: `${input.portfolio.concentration.toFixed(3)} 超限`,
    }]);
  }

  // R9 目标偏离：实际权益 vs buildPlan 目标 ±10pct
  if (input.portfolio) {
    const gap = input.portfolio.equityPct - input.portfolio.targetEquityPct;
    if (Math.abs(gap) > 10) {
      push(out, 'R9', gap > 0 ? 'bearish' : 'bullish', WEIGHT.R9, [{
        sourceId: 'local:portfolio', asOf: '', metric: 'portfolio:target-gap',
        value: `${gap.toFixed(1)}pct`, caliber: '本地台账 vs buildPlan 风险预算',
        ruleId: 'R9', threshold: '|偏离| ≤ 10pct', actual: `${gap.toFixed(1)}pct 触发`,
      }]);
    }
  }

  // R10 数据完整性门禁：关键事实全缺时锁定所有方向
  const critical = [hyOas, vix, realRate, input.sectorFlow, input.breadth].filter((v) => v == null);
  if (critical.length >= 3) {
    push(out, 'R10', 'neutral', 0, [], ['关键事实不足 3 项以上，禁止输出方向']);
  }

  return out;
}

export function aggregateConfidence(signals: Signal[], dataComplete: boolean, profileComplete: boolean): number {
  if (signals.some((s) => s.ruleId === 'R10')) return 0;
  const directional = signals.filter((s) => s.direction !== 'neutral');
  if (!directional.length) return 0;
  const bull = directional.filter((s) => s.direction === 'bullish').length;
  const bear = directional.length - bull;
  const consensus = Math.max(bull, bear) / directional.length;
  const raw = directional.reduce((sum, s) => sum + s.confidence, 0) * consensus;
  return Math.min(95, Math.round(raw * (dataComplete ? 1 : 0.6) * (profileComplete ? 1 : 0.6)));
}
