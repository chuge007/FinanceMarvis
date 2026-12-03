/**
 * 今日助理摘要：只从事实引擎、动作卡和真实持仓派生，不另算一套评分。
 *
 * 输出最多三件重要事、三个动作；没有证据的主线只能标“解释未验证”，
 * 不能因为页面需要一个摘要就编造一条。
 */
import type { AssistantBrief, AssistantBriefInput, AssistantMode, AssistantPortfolioImpact } from '../assistant/contracts';
import { concentrationLimit } from '../portfolio/risk';
import { sessionPlan } from './session';

type BriefAction = AssistantBrief['actions'][number];

/** 在 AssistantBrief 上补充时段要点；不改变既有字段的兼容性。 */
export interface SessionBrief extends AssistantBrief {
  sessionFocus: string[];
}

interface ModeRule {
  headlinePrefix: string;
  eventKeywords: string[];
  actionKeywords: string[];
  preferredTypes: BriefAction['type'][];
  preferredRules: string[];
}

const MODE_RULES: Record<AssistantMode, ModeRule> = {
  premarket: {
    headlinePrefix: '盘前先确认：',
    eventKeywords: ['隔夜', '开盘', '盘前', '事件', '议息', '数据', '财报', '到期', '外盘', '汇率', '利率'],
    actionKeywords: ['盘前', '事件', '开盘', '风险', '敞口', '确认'],
    preferredTypes: ['risk', 'observe'],
    preferredRules: ['R-RISK-EQUITY', 'R-WATCH', 'R-BREADTH'],
  },
  intraday: {
    headlinePrefix: '盘中先确认：',
    eventKeywords: ['异动', '盘中', '触发', '资金', '波动', '涨跌', '流动性'],
    actionKeywords: ['异动', '触发', '观察', '持仓', '集中度', '止损'],
    preferredTypes: ['observe', 'risk'],
    preferredRules: ['R-WATCH', 'R-BREADTH', 'R-SECTOR-40'],
  },
  postclose: {
    headlinePrefix: '盘后先归因：',
    eventKeywords: ['收盘', '归因', '复盘', '持仓', '盈亏', '净值', '当日'],
    actionKeywords: ['归因', '复盘', '净值', '偏离', '再平衡', '记录'],
    preferredTypes: ['portfolio', 'risk'],
    preferredRules: ['R-DRIFT-5', 'R-SECTOR-40', 'R-RISK-EQUITY'],
  },
  weekend: {
    headlinePrefix: '周末先复盘：',
    eventKeywords: ['周度', '资金', '研究', '假设', '到期', '政策', '财报'],
    actionKeywords: ['周度', '假设', '到期', '复盘', '研究', '偏离'],
    preferredTypes: ['portfolio', 'observe'],
    preferredRules: ['R-DRIFT-5', 'R-WATCH', 'R-HOLD'],
  },
};

function keywordHits(text: string, keywords: string[]): number {
  const lower = text.toLowerCase();
  return keywords.reduce((sum, keyword) => (lower.includes(keyword.toLowerCase()) ? sum + 1 : sum), 0);
}

function eventScore(event: AssistantBriefInput['events'][number], mode: AssistantMode): number {
  const text = [event.title, event.impact, event.catalyst.text, ...event.facts].join(' ');
  return keywordHits(text, MODE_RULES[mode].eventKeywords) * 10
    + event.severity * 2
    + (event.catalyst.kind === 'confirmed' ? 3 : 0);
}

function actionScore(action: BriefAction, mode: AssistantMode): number {
  const rule = MODE_RULES[mode];
  const text = [action.title, action.object, action.rationale, action.trigger, action.impact, action.ruleId].join(' ');
  return keywordHits(text, rule.actionKeywords) * 8
    + (rule.preferredTypes.includes(action.type) ? 6 : 0)
    + (rule.preferredRules.includes(action.ruleId) ? 5 : 0)
    + (action.severity === 'high' ? 3 : action.severity === 'medium' ? 1 : 0);
}

function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids.filter(Boolean))].slice(0, 8);
}

function portfolioImpacts(input: AssistantBriefInput): AssistantPortfolioImpact[] {
  const { positions, summary } = input;
  if (!positions.length) {
    return [{
      title: '还没有真实持仓',
      detail: '录入持仓后才能计算个人影响；当前不会生成虚拟组合或减仓建议。',
      positionIds: [],
      evidenceIds: [],
    }];
  }

  const byWeight = [...positions].sort((a, b) => b.weight - a.weight);
  const top = byWeight[0];
  const maxWeight = top?.weight ?? 0;
  const impacts: AssistantPortfolioImpact[] = [{
    title: `最大暴露：${top?.name ?? '—'} ${maxWeight.toFixed(1)}%`,
    detail: `组合市值 ${summary.totalValue.toFixed(0)}，现金 ${summary.cash.toFixed(0)}；当日盈亏 ${summary.dayPnL == null ? '不可得' : summary.dayPnL.toFixed(0)}。`,
    positionIds: top ? [top.id] : [],
    evidenceIds: top ? [`position:${top.id}`] : [],
  }];

  const limit = concentrationLimit({ targetWeight: top?.targetWeight });
  if (maxWeight > limit) {
    impacts.push({
      title: `单一标的权重超过 ${limit.toFixed(0)}%`,
      detail: `${top?.name ?? '最大持仓'} 权重 ${maxWeight.toFixed(1)}%，超过集中度检查阈值 ${limit.toFixed(0)}%；优先检查集中度，而不是追加。`,
      positionIds: top ? [top.id] : [],
      evidenceIds: top ? [`position:${top.id}`] : [],
    });
  } else if (summary.dayPnL == null) {
    impacts.push({
      title: '当日盈亏不可得',
      detail: summary.dayPnLUnavailableReason ?? '缺少当日行情或上一收盘，不能计算当日盈亏。',
      positionIds: [],
      evidenceIds: [],
    });
  }

  return impacts.slice(0, 2);
}

export function buildAssistantBrief(input: AssistantBriefInput): SessionBrief {
  const { mainline, events, actions, missing, mode } = input;
  const explained = uniqueIds(mainline.evidenceIds);
  const important = events
    .map((event, index) => ({ event, index, score: eventScore(event, mode) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 3)
    .map(({ event }) => ({
      title: event.title,
      impact: event.impact,
      evidenceIds: uniqueIds(event.evidenceIds),
    }));
  const orderedActions = actions
    .map((action, index) => ({ action, index, score: actionScore(action, mode) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ action }) => action);
  const plan = sessionPlan(mode);
  const sessionFocus = [
    ...plan.focus,
    ...(orderedActions[0] ? [`优先动作：${orderedActions[0].title}`] : []),
  ].slice(0, 4);

  const missingAll = [...new Set([
    ...missing,
    ...(explained.length ? [] : ['主线缺少可引用证据，按“解释未验证”处理']),
  ])];
  const available = Math.max(0, input.factCount - missing.length);

  return {
    market: input.market,
    mode,
    asOf: input.asOf,
    headline: {
      text: `${MODE_RULES[mode].headlinePrefix}${mainline.text}`,
      kind: mainline.kind,
      evidenceIds: explained,
    },
    important,
    portfolioImpacts: portfolioImpacts(input),
    actions: orderedActions.slice(0, 3),
    missing: missingAll,
    coverage: { available, required: input.factCount },
    sessionFocus,
  };
}
