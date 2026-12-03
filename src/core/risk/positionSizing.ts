/**
 * 风险预算 → 仓位测算。
 *
 * 输入来自用户真实风险偏好（maxLossPct）、当前账户资产、入场/止损和持仓相关性。
 * 输出是可执行的股数/金额和组合风险占用；任何输入缺失都写清楚，不生成「看起来专业」的假数量。
 */

export interface PositionSizeInput {
  equity: number | null;
  maxLossPct: number | null;
  entry: number | null;
  stop: number | null;
  atr?: number | null;
  volatility20dPct?: number | null;
  correlationToPortfolio?: number | null;
  currentHeatPct?: number | null;
  maxSinglePositionPct?: number;
  lotSize?: number;
}

export interface PositionSizeResult {
  ok: boolean;
  reason: string | null;
  riskBudget: number | null;
  riskPerShare: number | null;
  rawShares: number | null;
  shares: number | null;
  notional: number | null;
  weightPct: number | null;
  heatAfterPct: number | null;
  riskPctOfEquity: number | null;
  warnings: string[];
  formula: string;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export interface PortfolioHeatInput {
  positions: Array<{ symbol: string; marketValue: number; currentPrice: number; avgCost?: number }>;
  equity: number;
  /** 画像的单笔最大亏损预算（%），只用于超限提示，不用于伪造止损价。 */
  maxLossPct?: number | null;
  /** 每笔持仓的止损价；持仓台账未存止损，缺失时明确返回不可得。 */
  stopBySymbol?: Record<string, number | null | undefined>;
}

export interface PortfolioHeatResult {
  heatPct: number | null;
  caliber: 'stop-risk' | 'unavailable';
  reason: string | null;
  warnings: string[];
}

/**
 * 组合热度 = 各持仓按现价到止损价的剩余风险占账户资产的百分比之和。
 * 没有止损价时宁可返回 unavailable，也不拿浮亏或权重冒充 heat。
 */
export function estimatePortfolioHeatPct(input: PortfolioHeatInput): PortfolioHeatResult {
  const base: PortfolioHeatResult = { heatPct: null, caliber: 'unavailable', reason: null, warnings: [] };
  const equity = Number(input.equity);
  if (!Number.isFinite(equity) || equity <= 0) {
    return { ...base, reason: '账户资产不可得，无法计算组合热度。' };
  }
  if (!input.positions.length) {
    return { ...base, heatPct: 0, caliber: 'stop-risk', reason: '当前无持仓，组合热度按 0 处理。' };
  }

  const missing: string[] = [];
  let heatPct = 0;
  for (const p of input.positions) {
    const price = Number(p.currentPrice);
    const stop = Number(input.stopBySymbol?.[p.symbol]);
    const value = Number(p.marketValue);
    if (!(price > 0) || !(stop > 0) || !(stop < price) || !Number.isFinite(value) || value <= 0) {
      missing.push(p.symbol);
      continue;
    }
    const riskPct = (value * ((price - stop) / price) / equity) * 100;
    heatPct += riskPct;
    const budget = Number(input.maxLossPct);
    if (Number.isFinite(budget) && budget > 0 && riskPct > budget) {
      base.warnings.push(`${p.symbol} 剩余止损风险 ${riskPct.toFixed(2)}% 超过画像单笔预算 ${budget.toFixed(2)}%。`);
    }
  }
  if (missing.length) {
    return {
      ...base,
      reason: `${missing.slice(0, 3).join('、')} 等 ${missing.length} 条持仓缺少有效止损价，组合热度不可得，未做热度检查。`,
    };
  }
  return { ...base, heatPct, caliber: 'stop-risk', reason: null };
}

export function computePositionSize(input: PositionSizeInput): PositionSizeResult {
  const base: PositionSizeResult = {
    ok: false,
    reason: null,
    riskBudget: null,
    riskPerShare: null,
    rawShares: null,
    shares: null,
    notional: null,
    weightPct: null,
    heatAfterPct: null,
    riskPctOfEquity: null,
    warnings: [],
    formula: '风险预算 = 账户资产 × 单次最大亏损%；股数 = 风险预算 ÷ 每股风险，再受单票上限与相关性约束。',
  };

  const equity = Number(input.equity);
  const maxLossPct = Number(input.maxLossPct);
  const entry = Number(input.entry);
  const stop = Number(input.stop);
  if (!(equity > 0) || !(maxLossPct > 0) || !(entry > 0) || !(stop > 0) || !(stop < entry)) {
    return { ...base, reason: '需要账户资产 > 0、最大亏损% > 0、入场价 > 止损价 > 0。' };
  }

  const riskPerShare = entry - stop;
  let riskBudget = equity * (maxLossPct / 100);
  const warnings: string[] = [];

  const corr = input.correlationToPortfolio;
  if (corr != null && Number.isFinite(corr) && corr > 0.6) {
    const factor = clamp(1 - (corr - 0.6) * 0.5, 0.5, 1);
    riskBudget *= factor;
    warnings.push(`与现有组合相关性 ${corr.toFixed(2)}，风险预算按 ${(factor * 100).toFixed(0)}% 折减。`);
  }

  const atr = input.atr;
  if (atr != null && Number.isFinite(atr) && atr > 0) {
    if (riskPerShare < atr * 0.5) warnings.push(`止损距离 ${riskPerShare.toFixed(2)} 小于 0.5×ATR（${atr.toFixed(2)}），容易被噪声扫损。`);
    if (riskPerShare > atr * 3) warnings.push(`止损距离 ${riskPerShare.toFixed(2)} 大于 3×ATR，单笔风险过大，建议缩小仓位。`);
  }
  const vol = input.volatility20dPct;
  if (vol != null && Number.isFinite(vol) && vol > 0 && riskPerShare / entry * 100 < vol / 4) {
    warnings.push(`止损幅度 ${(riskPerShare / entry * 100).toFixed(1)}% 小于 20 日波动率 ${vol.toFixed(1)}% 的四分之一，止损可能过近。`);
  }

  const rawShares = riskBudget / riskPerShare;
  const maxSinglePct = Number(input.maxSinglePositionPct) > 0 ? Number(input.maxSinglePositionPct) : 25;
  const capShares = (equity * (maxSinglePct / 100)) / entry;
  const lot = Number(input.lotSize) > 0 ? Math.max(1, Math.floor(Number(input.lotSize))) : 1;
  const shares = Math.max(0, Math.floor(Math.min(rawShares, capShares) / lot) * lot);

  if (shares <= 0) {
    return {
      ...base,
      ok: false,
      reason: `风险预算只够 ${rawShares.toFixed(2)} 股，按 ${lot} 股一手取整后为 0；请放宽止损或降低单笔预算。`,
      riskBudget,
      riskPerShare,
      rawShares,
      warnings,
    };
  }

  const notional = shares * entry;
  const weightPct = (notional / equity) * 100;
  const riskPctOfEquity = (shares * riskPerShare / equity) * 100;
  const currentHeat = Number(input.currentHeatPct);
  const heatAfterPct = Number.isFinite(currentHeat) ? currentHeat + riskPctOfEquity : null;
  if (heatAfterPct != null && heatAfterPct > 6) {
    warnings.push(`组合 heat 预计升至 ${heatAfterPct.toFixed(1)}%，超过 6% 的常用上限；应降低数量或等其它仓位退出。`);
  }
  if (weightPct > maxSinglePct) warnings.push(`单票权重 ${weightPct.toFixed(1)}% 超过设定上限 ${maxSinglePct}%。`);

  return {
    ok: true,
    reason: null,
    riskBudget,
    riskPerShare,
    rawShares,
    shares,
    notional,
    weightPct,
    heatAfterPct,
    riskPctOfEquity,
    warnings,
    formula: `风险预算 ${riskBudget.toFixed(0)} ÷ 每股风险 ${riskPerShare.toFixed(2)} = ${rawShares.toFixed(1)} 股；单票上限 ${maxSinglePct}% 与 ${lot} 股取整后为 ${shares} 股。`,
  };
}
