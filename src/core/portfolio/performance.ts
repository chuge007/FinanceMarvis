/**
 * 交易绩效纯计算：只使用账本里已落库的卖出流水（含 realizedPnl），
 * 不用持仓浮动盈亏冒充已实现收益，样本不足时明确给出 null 与原因。
 */
export interface RealizedTradeLike {
  id: string;
  type: 'buy' | 'sell';
  symbol: string;
  timestamp: number;
  realizedPnl?: number;
  planId?: string;
}

export interface DecisionLike {
  id: string;
  planId?: string;
  object?: string;
  createdAt: string;
}

export interface TradePerformance {
  closedTrades: number;
  wins: number;
  losses: number;
  flat: number;
  winRate: number | null;
  profitFactor: number | null;
  expectancy: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  totalRealizedPnl: number;
  insufficient: boolean;
  note: string;
}

/** 最低样本量：少于 5 笔闭合交易不给出统计结论。 */
const MIN_SAMPLE = 5;

export function tradePerformance(trades: RealizedTradeLike[]): TradePerformance {
  const closed = trades.filter((t) => t.type === 'sell' && Number.isFinite(t.realizedPnl));
  const pnls = closed.map((t) => Number(t.realizedPnl));
  const wins = pnls.filter((v) => v > 0).length;
  const losses = pnls.filter((v) => v < 0).length;
  const flat = pnls.filter((v) => v === 0).length;
  const grossProfit = pnls.filter((v) => v > 0).reduce((s, v) => s + v, 0);
  const grossLoss = -pnls.filter((v) => v < 0).reduce((s, v) => s + v, 0);
  const total = pnls.reduce((s, v) => s + v, 0);
  const insufficient = closed.length < MIN_SAMPLE;
  return {
    closedTrades: closed.length,
    wins,
    losses,
    flat,
    winRate: closed.length ? (wins / closed.length) * 100 : null,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? null : null,
    expectancy: closed.length ? total / closed.length : null,
    avgWin: wins ? grossProfit / wins : null,
    avgLoss: losses ? -grossLoss / losses : null,
    totalRealizedPnl: total,
    insufficient,
    note: insufficient
      ? `已闭合交易 ${closed.length} 笔，少于 ${MIN_SAMPLE} 笔，不输出胜率/盈亏比结论`
      : '基于已卖出流水的已实现盈亏；不含仍持仓的浮动盈亏',
  };
}

export interface LinkedDecision {
  decision: DecisionLike;
  trades: RealizedTradeLike[];
}

/**
 * 决策 ↔ 成交关联：优先用 planId 精确匹配；没有 planId 时，
 * 退化为「对象同标的且在决策创建后 30 天内的卖出」，并标记 isInferred。
 */
export function linkDecisionsToTrades(
  decisions: DecisionLike[],
  trades: RealizedTradeLike[],
): Array<LinkedDecision & { isInferred: boolean }> {
  const WINDOW = 30 * 86_400_000;
  return decisions.map((decision) => {
    const exact = decision.planId
      ? trades.filter((t) => t.planId === decision.planId)
      : [];
    if (exact.length) return { decision, trades: exact, isInferred: false };
    const created = Date.parse(decision.createdAt);
    const inferred = Number.isFinite(created)
      ? trades.filter((t) =>
        t.type === 'sell' &&
        t.symbol.toLowerCase() === (decision.object ?? '').toLowerCase() &&
        t.timestamp >= created &&
        t.timestamp <= created + WINDOW)
      : [];
    return { decision, trades: inferred, isInferred: true };
  });
}
