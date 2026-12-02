/**
 * 事件作战卡：把日历事件映射到真实持仓/观察对象，给双情景与失效条件。
 * 不做点位预测；只准备「如果…就…」的检查表，并在事件当天生成复盘待办。
 */

export interface CalendarEventInput {
  publicDate: string;
  country: string;
  title: string;
  importance: number;
  actual?: string | null;
  forecast?: string | null;
  previous?: string | null;
  unit?: string;
}

export interface EventCard {
  id: string;
  date: string;
  title: string;
  importance: number;
  forecast: string | null;
  previous: string | null;
  affected: string[];
  why: string;
  scenarios: Array<{ label: string; condition: string; action: string; invalidation: string }>;
  reviewAt: string;
}

const RATE_WORDS = /CPI|PCE|FOMC|联储|利率|降息|加息|非农|失业|PMI|LPR|央行|通胀/i;
const CN_WORDS = /中国|央行|LPR|PMI|社融|人民币|国内/i;

function affectedSymbols(
  event: CalendarEventInput,
  positions: Array<{ symbol: string; name?: string; market?: string; sector?: string }>,
  watch: Array<{ symbol: string; name?: string }>,
): string[] {
  const title = event.title.toLowerCase();
  const hit = (x: string) => Boolean(x) && title.includes(x.toLowerCase());
  const matched = [...positions, ...watch]
    .filter((p) => hit(p.symbol) || hit(p.name ?? '') || hit(String((p as { sector?: unknown }).sector ?? '')))
    .map((p) => p.symbol);
  if (matched.length) return [...new Set(matched)];

  const cn = CN_WORDS.test(event.title) || event.country === 'CN' || event.country === '中国';
  const market = cn ? 'CN' : 'US';
  return [...new Set(positions.filter((p) => (p.market ?? '').toUpperCase() === market).map((p) => p.symbol))];
}

export function buildEventCards(
  events: CalendarEventInput[] | null | undefined,
  positions: Array<{ symbol: string; name?: string; market?: string; sector?: string }>,
  watch: Array<{ symbol: string; name?: string }>,
  today = new Date().toISOString().slice(0, 10),
): EventCard[] {
  const soon = [...(events ?? [])]
    .filter((e) => e && e.importance >= 2 && e.publicDate >= today && e.publicDate <= new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10))
    .sort((a, b) => a.publicDate.localeCompare(b.publicDate) || b.importance - a.importance)
    .slice(0, 6);

  return soon.map((e) => {
    const affected = affectedSymbols(e, positions, watch);
    const isRate = RATE_WORDS.test(e.title);
    const why = affected.length
      ? `与 ${affected.join('、')} 相关；${isRate ? '利率/宏观事件会同时影响估值分母与风险偏好。' : '事件结果可能改变该标的的盈利预期或风险定价。'}`
      : isRate ? '利率/宏观事件影响全市场风险偏好；当前没有直接匹配持仓。' : '未匹配到具体持仓，只作市场背景。';

    const scenarios: EventCard['scenarios'] = [
      {
        label: '高于预期',
        condition: `${e.title} 实际 > 预期${e.forecast ? `（预期 ${e.forecast}${e.unit ?? ''}）` : ''}`,
        action: isRate
          ? '先检查高估值成长/长久期仓位的事前止损与事件后流动性；不追开盘第一波。'
          : '检查相关标的量价与资金是否确认；不把单一好消息当趋势。',
        invalidation: '价格冲高但成交量/资金未确认，或 30 分钟内回吐。',
      },
      {
        label: '低于预期',
        condition: `${e.title} 实际 < 预期${e.forecast ? `（预期 ${e.forecast}${e.unit ?? ''}）` : ''}`,
        action: isRate
          ? '检查防守仓与现金比例；若波动率同时抬升，先降杠杆再判断方向。'
          : '检查相关标的是否跌破事前止损/支撑；不接飞刀。',
        invalidation: '快速收复关键位且资金回流，说明利空被消化。',
      },
    ];

    return {
      id: `${e.publicDate}:${e.title}`,
      date: e.publicDate,
      title: e.title,
      importance: e.importance,
      forecast: e.forecast ?? null,
      previous: e.previous ?? null,
      affected,
      why,
      scenarios,
      reviewAt: e.publicDate,
    };
  });
}
