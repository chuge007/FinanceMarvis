/**
 * 组合估值纯函数：页面、测试和 store 共用同一套公式。
 *
 * 关键约束：
 *  - 缺上一收盘时当日盈亏为 null，不是 0；
 *  - 手工价与行情价分开，手工价不能显示成实时；
 *  - 已实现盈亏用卖出价 − 平均成本 − 费用，不用持仓浮动盈亏冒充。
 */
import type { ResolvedQuote } from '../../services/marketPrice';

export interface PositionValuationInput {
  quantity: number;
  avgCost: number;
  manualPrice: number | null;
  priceMode?: 'auto' | 'manual';
  quote?: ResolvedQuote | null;
}

export interface PositionMetrics {
  price: number;
  priceSource: string;
  priceAsOf: string | null;
  quoteStale: boolean;
  marketValue: number;
  costBasis: number;
  pnl: number;
  pnlPercent: number;
  dayPnL: number | null;
  dayPnLPercent: number | null;
  missing: string[];
}

export interface SummaryInput {
  positions: Array<PositionValuationInput & {
    id: string;
    marketValue?: number;
    dayPnL?: number | null;
    /** 计价币种，缺省按 baseCurrency 处理。 */
    currency?: string;
    /** 该持仓换算到 baseCurrency 的汇率；缺则不参与换算并标记不可比。 */
    fxToBase?: number | null;
  }>;
  cash: number;
  /** 组合记账本位币，缺省 CNY（保持旧调用行为）。 */
  baseCurrency?: string;
}

export interface PortfolioSummaryMetrics {
  totalValue: number;
  totalCost: number;
  totalPnL: number;
  totalPnLPercent: number;
  dayPnL: number | null;
  dayPnLPercent: number | null;
  cash: number;
  totalAssets: number;
  positionCount: number;
  dayPnLUnavailable: boolean;
  dayPnLUnavailableReason: string | null;
  previousValue: number | null;
  /** 是否发生了跨币种相加；为 true 时合计数值不可直接用于决策。 */
  mixedCurrencyUnconverted: boolean;
  /** 未取得汇率、无法换算到本位币的币种列表。 */
  fxMissingCurrencies: string[];
  baseCurrency: string;
}

export function positionMetrics(input: PositionValuationInput): PositionMetrics {
  const quote = input.quote;
  const useManual = input.priceMode === 'manual' && input.manualPrice != null;
  const price = useManual ? input.manualPrice as number : quote?.price ?? input.manualPrice ?? input.avgCost;
  const costBasis = input.avgCost * input.quantity;
  const marketValue = price * input.quantity;
  const pnl = marketValue - costBasis;
  const previousClose = quote?.previousClose ?? null;
  const canUseDay = !useManual && quote?.kind === 'snapshot' && !quote.stale;
  const dayPnL = canUseDay && previousClose != null && quote?.price != null
    ? (quote.price - previousClose) * input.quantity
    : null;
  const dayPnLPercent = canUseDay && previousClose != null && previousClose > 0 && quote?.price != null
    ? (quote.price / previousClose - 1) * 100
    : null;
  const missing = useManual
    ? ['手工估值：当日盈亏不可计算']
    : quote?.missing ?? ['未获取行情，使用手工估值'];
  if (!useManual && quote?.kind === 'series') {
    missing.push('仅有日线，缺当日行情；当日盈亏不可计算');
  }
  return {
    price,
    priceSource: useManual ? 'manual' : quote?.price != null ? quote.source : 'manual',
    priceAsOf: useManual ? null : quote?.asOf ?? null,
    quoteStale: useManual ? false : quote?.stale ?? true,
    marketValue,
    costBasis,
    pnl,
    pnlPercent: costBasis > 0 ? (pnl / costBasis) * 100 : 0,
    dayPnL,
    dayPnLPercent,
    missing,
  };
}

export function summarizePortfolio(input: SummaryInput): PortfolioSummaryMetrics {
  const baseCurrency = input.baseCurrency ?? 'CNY';
  const metrics = input.positions.map((p) => ({ ...p, metrics: positionMetrics(p) }));
  const currencies = [...new Set(metrics.map((p) => p.currency ?? baseCurrency))];
  const fxMissing = currencies.filter((c) => {
    if (c === baseCurrency) return false;
    const p = metrics.find((x) => (x.currency ?? baseCurrency) === c);
    const rate = p?.fxToBase;
    return rate == null || !Number.isFinite(rate) || rate <= 0;
  });
  const mixedCurrencyUnconverted = currencies.length > 1 && fxMissing.length > 0;
  const fxOf = (p: (typeof metrics)[number]) => {
    const c = p.currency ?? baseCurrency;
    if (c === baseCurrency) return 1;
    const rate = p.fxToBase;
    return rate != null && Number.isFinite(rate) && rate > 0 ? rate : 1;
  };
  const totalValue = metrics.reduce((s, p) => s + p.metrics.marketValue * fxOf(p), 0);
  const totalCost = metrics.reduce((s, p) => s + p.metrics.costBasis * fxOf(p), 0);
  const totalPnL = totalValue - totalCost;
  const withDay = metrics.filter((p) => p.quantity > 0);
  const missingDay = withDay.filter((p) => p.metrics.dayPnL == null);
  const dayPnL = missingDay.length === 0 && withDay.length > 0
    ? withDay.reduce((s, p) => s + (p.metrics.dayPnL ?? 0), 0)
    : null;
  const previousValue = missingDay.length === 0 && withDay.length > 0
    ? withDay.reduce((s, p) => s + (p.quote?.previousClose ?? 0) * p.quantity, 0)
    : null;
  return {
    totalValue,
    totalCost,
    totalPnL,
    totalPnLPercent: totalCost > 0 ? (totalPnL / totalCost) * 100 : 0,
    dayPnL,
    dayPnLPercent: dayPnL != null && previousValue != null && previousValue > 0 ? (dayPnL / previousValue) * 100 : null,
    cash: input.cash,
    totalAssets: totalValue + input.cash,
    positionCount: input.positions.length,
    dayPnLUnavailable: dayPnL == null,
    dayPnLUnavailableReason: missingDay.length
      ? `${missingDay.length} 条持仓缺当日行情：${[...new Set(missingDay.flatMap((p) => p.metrics.missing))].slice(0, 2).join('；')}`
      : withDay.length === 0
        ? '没有持仓'
        : null,
    previousValue,
    mixedCurrencyUnconverted,
    fxMissingCurrencies: fxMissing,
    baseCurrency,
  };
}

export function realizedPnl(price: number, avgCost: number, quantity: number, fee: number): number {
  return (price - avgCost) * quantity - fee;
}
