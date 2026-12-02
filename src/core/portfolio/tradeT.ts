/**
 * 做 T 纯函数：只算“可卖数量、成本与净收益”，不生成实时信号。
 *
 * A 股：普通股票当日买入份额交收前不可卖，可卖数量必须从总持仓中扣除；
 * 美股：整数股/零股由调用方传入 lotSize；不做空，不生成日内买卖点。
 */
export interface SellableInput {
  total: number;
  todayBuys: number;
  frozen: number;
  pendingSell: number;
}

export function computeSellableQuantity(input: SellableInput): number {
  const total = Number(input.total) || 0;
  const todayBuys = Number(input.todayBuys) || 0;
  const frozen = Number(input.frozen) || 0;
  const pendingSell = Number(input.pendingSell) || 0;
  return Math.max(0, total - todayBuys - frozen - pendingSell);
}

export interface TPlanInput {
  market: 'CN' | 'US';
  side: 'buy_first' | 'sell_first';
  sellable: number;
  buyPrice: number | null;
  sellPrice: number | null;
  quantity: number | null;
  fees: number;
  slippageBps?: number;
  lotSize?: number;
  availableCash?: number;
}

export interface TPlanResult {
  problems: string[];
  quantity: number | null;
  gross: number | null;
  costs: number | null;
  net: number | null;
  perShare: number | null;
  complete: boolean;
}

function roundLot(quantity: number, lotSize: number): number {
  if (!Number.isFinite(lotSize) || lotSize <= 1) return Math.floor(quantity);
  return Math.floor(quantity / lotSize) * lotSize;
}

export function computeTRoundPnl(input: {
  buyPrice: number;
  sellPrice: number;
  quantity: number;
  fees: number;
  slippageBps?: number;
  fx?: number;
}) {
  const fx = Number.isFinite(Number(input.fx)) && Number(input.fx) > 0 ? Number(input.fx) : 1;
  const gross = (input.sellPrice - input.buyPrice) * input.quantity * fx;
  const slippage = (input.buyPrice + input.sellPrice) * input.quantity * fx
    * (Number(input.slippageBps) || 0) / 10000;
  const costs = Math.max(0, Number(input.fees) || 0) + slippage;
  const net = gross - costs;
  return {
    gross,
    slippage,
    costs,
    net,
    perShare: input.quantity > 0 ? net / input.quantity : null,
  };
}

export function validateTPlan(input: TPlanInput): TPlanResult {
  const problems: string[] = [];
  const sellable = Math.max(0, Number(input.sellable) || 0);
  const lotSize = input.lotSize ?? (input.market === 'CN' ? 100 : 1);

  if (sellable <= 0) problems.push('没有可卖底仓，不能做 T');
  if (input.buyPrice == null || !Number.isFinite(Number(input.buyPrice)) || Number(input.buyPrice) <= 0) {
    problems.push('缺少有效买入价');
  }
  if (input.sellPrice == null || !Number.isFinite(Number(input.sellPrice)) || Number(input.sellPrice) <= 0) {
    problems.push('缺少有效卖出价');
  }
  if (input.quantity == null || !Number.isFinite(Number(input.quantity)) || Number(input.quantity) <= 0) {
    problems.push('缺少有效数量');
  }

  let quantity: number | null = null;
  if (input.quantity != null && Number.isFinite(Number(input.quantity))) {
    quantity = roundLot(Number(input.quantity), lotSize);
    if (quantity <= 0) {
      problems.push(`数量不足一个交易单位（${lotSize}）`);
      quantity = null;
    } else if (quantity > sellable) {
      problems.push(`数量超过可卖底仓 ${sellable}`);
    }
  }

  if (quantity != null && input.side === 'buy_first' && input.availableCash != null) {
    const cashNeed = Number(input.buyPrice) * quantity + Math.max(0, Number(input.fees) || 0);
    if (cashNeed > Number(input.availableCash)) problems.push('可用现金不足以先买后卖');
  }

  const canCalc = quantity != null
    && input.buyPrice != null
    && input.sellPrice != null
    && Number.isFinite(Number(input.buyPrice))
    && Number.isFinite(Number(input.sellPrice));

  const pnl = canCalc
    ? computeTRoundPnl({
      buyPrice: Number(input.buyPrice),
      sellPrice: Number(input.sellPrice),
      quantity: Number(quantity),
      fees: Number(input.fees) || 0,
      slippageBps: input.slippageBps,
    })
    : null;

  return {
    problems,
    quantity,
    gross: pnl?.gross ?? null,
    costs: pnl?.costs ?? null,
    net: pnl?.net ?? null,
    perShare: pnl?.perShare ?? null,
    complete: problems.length === 0 && quantity != null,
  };
}
