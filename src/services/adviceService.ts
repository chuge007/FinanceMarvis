/**
 * 建议编排层：事实信号 → 标的级建议 → 适当性校验 → 风险提示。
 *
 * 硬约束：
 * - R1 环境门禁触发时，任何 bullish 建议降级为 watch。
 * - R10 数据门禁触发时，不输出方向。
 * - 未录入画像或台账时不输出方向，只输出 watch。
 * - 不输出目标价、买卖点位、收益承诺。
 */
import { aggregateConfidence, type SignalInput } from '../core/analysis/signals';
import { buildSignals } from '../core/analysis/signals';
import type { AdviceAction, Signal, TargetAdvice } from '../types/advice';

export interface AdviceContext {
  symbol: string;
  name: string;
  market: 'US' | 'CN' | 'HK';
  assetClass: 'stock' | 'option' | 'future' | 'etf';
  profileComplete: boolean;
  equityBlocked: boolean;
}

function directionToAction(direction: Signal['direction'], confidence: number): AdviceAction {
  if (confidence < 40) return 'watch';
  if (direction === 'bullish') return confidence >= 70 ? 'buy' : 'add';
  if (direction === 'bearish') return 'reduce';
  return 'hold';
}

export function buildAdvice(input: SignalInput, ctx: AdviceContext): TargetAdvice[] {
  const signals = buildSignals(input);
  const r1 = signals.find((s) => s.ruleId === 'R1');
  const r10 = signals.find((s) => s.ruleId === 'R10');

  const bullish = signals.filter((s) => s.direction === 'bullish');
  const bearish = signals.filter((s) => s.direction === 'bearish');
  const dominant = bullish.length >= bearish.length ? bullish : bearish;
  if (dominant.length === 0) return [];

  const profileComplete = ctx.profileComplete && input.portfolio != null;
  const dataComplete = signals.every((s) => !s.missing?.length);
  const confidence = aggregateConfidence(dominant, dataComplete, profileComplete);

  const reasons = dominant.flatMap((s) => s.reasons);
  const risks: string[] = [
    '规则基于公开数据自动生成，可能滞后或不适用于你的具体情况',
    '本建议不构成投资建议，不承诺收益，请自行核实并决策',
  ];
  if (input.pcrTotal != null) risks.push('CBOE P/C 仅当日值，无历史，不参与分位解读');
  if (input.cotNet == null) risks.push('COT 数据缺失（需 CFTC_APP_TOKEN），未参与仓位判断');
  if (!profileComplete) risks.push('画像或台账不完整，建议已降级为观察');

  let action = directionToAction(dominant[0].direction, confidence);
  if (r10) action = 'watch';
  if (r1?.direction === 'bearish' && (action === 'buy' || action === 'add')) action = 'watch';
  if (ctx.equityBlocked && (action === 'buy' || action === 'add')) action = 'watch';

  const budgetImpact = action === 'reduce' ? '降低权益敞口'
    : action === 'buy' || action === 'add' ? '增加权益敞口（不得超过 buildPlan 上限）'
      : '不调整风险预算';

  return [{
    id: `${ctx.symbol}:${signals.map((s) => s.ruleId).join('-')}:${new Date().toISOString().slice(0, 10)}`,
    symbol: ctx.symbol,
    name: ctx.name,
    market: ctx.market,
    assetClass: ctx.assetClass,
    action,
    confidence,
    asOf: new Date().toISOString().slice(0, 10),
    reasons,
    risks,
    budgetImpact,
    confirmationRequired: true,
  }];
}
