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

/** 时段计划：只描述「先看什么」，不生成买卖建议。 */
export interface SessionPanel {
  id: string;
  title: string;
  hint: string;
}

export interface SessionPlan {
  mode: AssistantMode;
  label: string;
  /** 顶部紧凑清单的标题，例如「盘前 30 秒该看什么」。 */
  question: string;
  /** 按优先级排列的面板顺序。 */
  panels: SessionPanel[];
  /** 该时段要点，供摘要与今日页复用。 */
  focus: string[];
}

const SESSION_PLANS: Record<AssistantMode, Omit<SessionPlan, 'mode'>> = {
  premarket: {
    label: SESSION_LABEL.premarket,
    question: '盘前 30 秒该看什么',
    panels: [
      { id: 'crossAsset', title: '隔夜跨资产', hint: '美股、利率、汇率、商品与信用利差是否同向；不把单一涨跌当确认。' },
      { id: 'events', title: '今日事件', hint: '未来 2 个交易日的议息、数据、财报与到期；先写窗口再谈仓位。' },
      { id: 'openConditions', title: '开盘条件', hint: '价位、量能与失效条件写清楚；条件未出现前不新增敞口。' },
    ],
    focus: [
      '隔夜跨资产：先对齐利率、汇率、信用与外盘，再决定风险偏好。',
      '今日事件：确认 2 日事件窗口与财报/到期，标记会被验证的时间点。',
      '开盘条件：只按事先写好的触发与失效条件行动，不追集合竞价。',
    ],
  },
  intraday: {
    label: SESSION_LABEL.intraday,
    question: '盘中 30 秒该看什么',
    panels: [
      { id: 'anomaly', title: '盘中异动', hint: '先看异常是否超出自身波动尺度，再看是否有可引用证据。' },
      { id: 'watchTriggers', title: '观察触发', hint: '触发只代表复核，不代表下单；核对事件窗口与原计划。' },
      { id: 'holdings', title: '持仓与暴露', hint: '检查最大权重、相关押注与止损是否仍可执行。' },
    ],
    focus: [
      '盘中异动：以事实与阈值确认，不用涨幅替代理由。',
      '观察触发：复核预设条件、2 日事件窗口与计划一致性。',
      '持仓与暴露：检查集中度、相关押注与止损可执行性。',
    ],
  },
  postclose: {
    label: SESSION_LABEL.postclose,
    question: '盘后 30 秒该看什么',
    panels: [
      { id: 'attribution', title: '当日归因', hint: '区分市场、行业与个股贡献；没有逐日持仓收益时明确写不可得。' },
      { id: 'reviewQueue', title: '待复盘', hint: '把未按计划执行、触发未处理与证据失效的记录下来。' },
      { id: 'navRecord', title: 'NAV 记录', hint: '记录当日总资产，为回撤、波动与 Beta 累积真实样本。' },
    ],
    focus: [
      '当日归因：只在有逐日持仓收益时分解，不编造归因。',
      '待复盘：记录执行偏差、未处理触发与需要复查的假设。',
      'NAV 记录：每日一次总资产，累积真实回撤与波动样本。',
    ],
  },
  weekend: {
    label: SESSION_LABEL.weekend,
    question: '周末 30 秒该看什么',
    panels: [
      { id: 'weeklyFlow', title: '周度资金', hint: '看周度资金与持仓结构变化，不被单日噪声牵着走。' },
      { id: 'researchTheses', title: '研究假设', hint: '更新支持/反证，写出下周会被什么数据验证或推翻。' },
      { id: 'expiryReview', title: '到期复查', hint: '处理决策日志到期项，关闭失效假设并写下结论。' },
    ],
    focus: [
      '周度资金：用周度口径看资金与结构变化，忽略日内噪声。',
      '研究假设：为每条押注写下下周的验证数据与反证条件。',
      '到期复查：清理复盘到期项，关闭失效理由再开新仓。',
    ],
  },
};

/** 返回该时段应聚焦的面板顺序、标题与提示；不依赖任何行情请求。 */
export function sessionPlan(mode: AssistantMode): SessionPlan {
  return { mode, ...SESSION_PLANS[mode] };
}
