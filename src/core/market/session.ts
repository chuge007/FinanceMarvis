/**
 * 盘前/盘中/盘后/周末：按市场时区与交易日近似判断，而不是只看本机钟点。
 *
 * 没有交易所节假日日历时，周末以外按工作日处理；这一点在 UI 中必须写“近似”。
 */
import type { AssistantMode } from '../assistant/contracts';

const MARKET_TZ: Record<'CN' | 'US', string> = {
  CN: 'Asia/Shanghai',
  US: 'America/New_York',
};

interface ClockParts {
  weekday: string;
  minutes: number;
  date: string;
}

function clockOf(timeZone: string, now = new Date()): ClockParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  return {
    weekday: parts.weekday ?? 'Mon',
    minutes: Number(parts.hour ?? 0) * 60 + Number(parts.minute ?? 0),
    date: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

export function resolveSessionMode(market: 'CN' | 'US', now = new Date()): AssistantMode {
  const tz = MARKET_TZ[market];
  const { weekday, minutes } = clockOf(tz, now);
  if (weekday === 'Sat' || weekday === 'Sun') return 'weekend';
  if (market === 'CN') {
    if (minutes < 9 * 60 + 30) return 'premarket';
    if (minutes <= 15 * 60) return 'intraday';
    return 'postclose';
  }
  // 美股常规时段 09:30–16:00 ET；盘前/盘后按同一时区近似。
  if (minutes < 9 * 60 + 30) return 'premarket';
  if (minutes <= 16 * 60) return 'intraday';
  return 'postclose';
}

export const SESSION_LABEL: Record<AssistantMode, string> = {
  premarket: '盘前',
  intraday: '盘中',
  postclose: '盘后',
  weekend: '周末',
};

export const SESSION_NOTE: Record<AssistantMode, string> = {
  premarket: '隔夜跨资产、今日事件与开盘前条件',
  intraday: '开盘以来变化、结构与观察触发',
  postclose: '当日归因、动作记录与复盘任务',
  weekend: '周度资金、研究假设与到期复查',
};

export function sessionMarketDate(market: 'CN' | 'US', now = new Date()): string {
  return clockOf(MARKET_TZ[market], now).date;
}
