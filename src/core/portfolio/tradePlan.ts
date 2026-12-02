/**
 * 交易计划计算：只做多，缺输入不生成数字。
 *
 * 计划盈亏比与净盈亏比分开；数量受风险预算、现金和单票上限共同约束；
 * 这里不预测胜率，只给“盈亏平衡所需胜率”。
 */
export interface TradePlanInput {
  entry: number | null;
  stop: number | null;
  target: number | null;
  fees: number;
  /** 单边滑点，bps；与 fees 分开显示，便于核对成本口径。 */
  slippageBps?: number;
  riskBudget: number | null;
  availableCash: number;
  totalAssets: number;
  market: 'CN' | 'US';
  /** 行业剩余可买金额；为空表示未提供该约束。 */
  sectorRemaining?: number | null;
  /** 流动性可买金额上限（ADV×最大参与率）；为空表示未提供。 */
  liquidityCap?: number | null;
}

export interface TradePlanResult {
  problems: string[];
  riskPerUnit: number | null;
  qtyByBudget: number | null;
  qtyByCash: number | null;
  qtyByCap: number | null;
  qtyBySector: number | null;
  qtyByLiquidity: number | null;
  qty: number | null;
  grossRR: number | null;
  netRR: number | null;
  breakevenWin: number | null;
  maxLoss: number | null;
  availableCash: number;
  singleCap: number | null;
  slippageCost: number | null;
  complete: boolean;
}

export function computeTradePlan(input: TradePlanInput): TradePlanResult {
  const E = Number(input.entry);
  const S = Number(input.stop);
  const T = Number(input.target);
  const C = Number.isFinite(Number(input.fees)) ? Math.max(0, Number(input.fees)) : 0;
  const budget = Number(input.riskBudget);
  const availableCash = Number.isFinite(Number(input.availableCash)) ? Math.max(0, Number(input.availableCash)) : 0;
  const totalAssets = Number.isFinite(Number(input.totalAssets)) ? Math.max(0, Number(input.totalAssets)) : 0;

  const problems: string[] = [];
  if (!Number.isFinite(E) || E <= 0) problems.push('缺少有效入场价');
  if (!Number.isFinite(S) || S <= 0) problems.push('缺少有效止损价');
  if (!Number.isFinite(T) || T <= 0) problems.push('缺少有效目标价');
  if (Number.isFinite(E) && Number.isFinite(S) && S >= E) problems.push('止损必须低于入场（本工具只做多）');
  if (Number.isFinite(E) && Number.isFinite(T) && T <= E) problems.push('目标必须高于入场');
  if (!Number.isFinite(budget) || budget <= 0) problems.push('缺少单笔风险预算');

  const riskPerUnit = Number.isFinite(E) && Number.isFinite(S) && E > S ? E - S : null;
  const singleCap = totalAssets > 0 ? totalAssets * 0.25 : null;
  const qtyByBudget = riskPerUnit && budget > 0 ? budget / riskPerUnit : null;
  const qtyByCash = E > 0 ? availableCash / E : null;
  const qtyByCap = E > 0 && singleCap != null ? singleCap / E : null;

  const slippageBps = Number.isFinite(Number(input.slippageBps))
    ? Math.min(200, Math.max(0, Number(input.slippageBps)))
    : 0;
  const sectorRemaining = Number.isFinite(Number(input.sectorRemaining))
    ? Math.max(0, Number(input.sectorRemaining))
    : null;
  const liquidityCap = Number.isFinite(Number(input.liquidityCap))
    ? Math.max(0, Number(input.liquidityCap))
    : null;
  const qtyBySector = sectorRemaining != null && E > 0 ? sectorRemaining / E : null;
  const qtyByLiquidity = liquidityCap != null && E > 0 ? liquidityCap / E : null;

  if (sectorRemaining != null && sectorRemaining <= 0) problems.push('行业剩余额度不足');
  if (liquidityCap != null && liquidityCap <= 0) problems.push('流动性容量不足');

  let qty: number | null = null;
  if (qtyByBudget != null) {
    const candidates = [qtyByBudget, qtyByCash, qtyByCap, qtyBySector, qtyByLiquidity]
      .filter((v): v is number => v != null && Number.isFinite(v));
    const min = candidates.length ? Math.min(...candidates) : null;
    if (min != null && min > 0) {
      qty = input.market === 'CN' ? Math.floor(min / 100) * 100 : Math.floor(min);
      if (qty <= 0) qty = null;
    }
  }

  const slippageCost = qty != null && Number.isFinite(E) && Number.isFinite(T)
    ? (E + T) * qty * slippageBps / 10000
    : null;
  const totalCost = C + (slippageCost ?? 0);
  const grossRR = riskPerUnit && Number.isFinite(T) ? (T - E) / riskPerUnit : null;
  const netR = qty != null && riskPerUnit ? riskPerUnit * qty + totalCost : null;
  const netG = qty != null && Number.isFinite(T) ? (T - E) * qty - totalCost : null;
  const netRR = netR != null && netG != null && netR > 0 ? netG / netR : null;
  const breakevenWin = netRR != null && netRR > 0 ? 1 / (1 + netRR) : null;

  return {
    problems,
    riskPerUnit,
    qtyByBudget,
    qtyByCash,
    qtyByCap,
    qtyBySector,
    qtyByLiquidity,
    qty,
    grossRR,
    netRR,
    breakevenWin,
    maxLoss: netR,
    availableCash,
    singleCap,
    slippageCost,
    complete: problems.length === 0 && qty != null,
  };
}
