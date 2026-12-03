/**
 * 观察条件评估：今日页、观察列表和提醒共用同一纯函数。
 *
 * 触发只代表“需要复核”，不代表交易信号；数据缺失/陈旧/不可评估时不触发。
 */
export interface WatchCondition {
  condition: string;
  targetValue: number;
  cooldownMinutes?: number;
  lastTriggeredAt?: number;
}

export interface WatchQuote {
  price: number | null;
  changePct: number | null;
  /** 当前成交量；没有成交量来源时必须为 null/undefined，不能填 0。 */
  volume?: number | null;
  /** 近期均量，仅作为 volume_spike 在阈值未给出时的基准。 */
  avgVolume?: number | null;
  /** 指标条件所需的历史收盘序列（可选：已算好 rsi/ma 时可省略）。 */
  closeSeries?: number[] | null;
  /** 已计算好的指标值；由 refreshTriggers 从本地日线算出后传入。 */
  rsi?: number | null;
  maFast?: number | null;
  maSlow?: number | null;
  prevMaFast?: number | null;
  prevMaSlow?: number | null;
  asOf: string | null;
  stale: boolean;
  missing?: string[];
}

export interface WatchEvaluation {
  state: 'triggered' | 'waiting' | 'unknown';
  currentValue: number | null;
  reason: string;
  asOf: string | null;
  cooldownUntil: number | null;
}

export const WATCH_CONDITION_LABEL: Record<string, string> = {
  price_above: '价格突破',
  price_below: '价格跌破',
  change_above: '涨幅超过',
  change_below: '跌幅超过',
  volume_spike: '成交量突破',
  ma_cross: '均线交叉',
  rsi_overbought: 'RSI 超买',
  rsi_oversold: 'RSI 超卖',
};

export function evaluateWatchCondition(
  alert: WatchCondition,
  quote: WatchQuote,
  now = Date.now(),
): WatchEvaluation {
  const missing = quote.missing ?? [];
  if (quote.price == null) {
    return {
      state: 'unknown',
      currentValue: null,
      reason: missing[0] ?? '行情不可得',
      asOf: quote.asOf,
      cooldownUntil: null,
    };
  }
  if (quote.stale) {
    return {
      state: 'unknown',
      currentValue: quote.price,
      reason: '行情陈旧，不能用于触发判断',
      asOf: quote.asOf,
      cooldownUntil: null,
    };
  }

  const cooldownMs = Math.max(0, Number(alert.cooldownMinutes) || 0) * 60_000;
  const cooldownUntil = alert.lastTriggeredAt ? alert.lastTriggeredAt + cooldownMs : null;
  if (cooldownUntil != null && now < cooldownUntil) {
    return {
      state: 'waiting',
      currentValue: quote.price,
      reason: `冷却中，${new Date(cooldownUntil).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 后可再次触发`,
      asOf: quote.asOf,
      cooldownUntil,
    };
  }

  let currentValue: number | null = quote.price;
  let hit = false;
  switch (alert.condition) {
    case 'price_above':
      hit = quote.price >= alert.targetValue;
      break;
    case 'price_below':
      hit = quote.price <= alert.targetValue;
      break;
    case 'change_above':
      currentValue = quote.changePct;
      if (quote.changePct == null) {
        return { state: 'unknown', currentValue: null, reason: '缺上一收盘，无法计算涨跌幅', asOf: quote.asOf, cooldownUntil: null };
      }
      hit = quote.changePct >= alert.targetValue;
      break;
    case 'change_below':
      currentValue = quote.changePct;
      if (quote.changePct == null) {
        return { state: 'unknown', currentValue: null, reason: '缺上一收盘，无法计算涨跌幅', asOf: quote.asOf, cooldownUntil: null };
      }
      hit = quote.changePct <= -Math.abs(alert.targetValue);
      break;
    case 'volume_spike': {
      currentValue = quote.volume ?? null;
      if (currentValue == null) {
        return { state: 'unknown', currentValue: null, reason: '缺成交量数据，无法判断放量', asOf: quote.asOf, cooldownUntil: null };
      }
      // 阈值优先；阈值未给出时用均量作基准，仍缺则诚实标不可评估。
      const baseline = alert.targetValue > 0 ? alert.targetValue : quote.avgVolume ?? null;
      if (baseline == null || !Number.isFinite(baseline)) {
        return { state: 'unknown', currentValue, reason: '缺均量基准，无法判断放量', asOf: quote.asOf, cooldownUntil: null };
      }
      hit = currentValue >= baseline;
      break;
    }
    case 'ma_cross': {
      const fast = quote.maFast;
      const slow = quote.maSlow;
      const prevFast = quote.prevMaFast;
      const prevSlow = quote.prevMaSlow;
      if ([fast, slow, prevFast, prevSlow].some((v) => v == null || !Number.isFinite(v as number))) {
        return { state: 'unknown', currentValue: null, reason: '指标所需历史不足', asOf: quote.asOf, cooldownUntil: null };
      }
      currentValue = (fast as number) - (slow as number);
      hit = (prevFast as number) <= (prevSlow as number) && (fast as number) > (slow as number);
      break;
    }
    case 'rsi_overbought':
    case 'rsi_oversold': {
      const rsi = quote.rsi;
      if (rsi == null || !Number.isFinite(rsi)) {
        return { state: 'unknown', currentValue: null, reason: '指标所需历史不足', asOf: quote.asOf, cooldownUntil: null };
      }
      currentValue = rsi;
      hit = alert.condition === 'rsi_overbought' ? rsi >= alert.targetValue : rsi <= alert.targetValue;
      break;
    }
    default:
      return { state: 'unknown', currentValue, reason: '未知条件', asOf: quote.asOf, cooldownUntil: null };
  }

  return {
    state: hit ? 'triggered' : 'waiting',
    currentValue,
    reason: hit ? '条件达到' : '未达到阈值',
    asOf: quote.asOf,
    cooldownUntil,
  };
}
