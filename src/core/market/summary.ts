/**
 * 今日助理摘要：只从事实引擎、动作卡和真实持仓派生，不另算一套评分。
 *
 * 输出最多三件重要事、三个动作；没有证据的主线只能标“解释未验证”，
 * 不能因为页面需要一个摘要就编造一条。
 */
import type { AssistantBrief, AssistantBriefInput, AssistantPortfolioImpact } from '../assistant/contracts';
import { concentrationLimit } from '../portfolio/risk';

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

export function buildAssistantBrief(input: AssistantBriefInput): AssistantBrief {
  const { mainline, events, actions, positions, missing } = input;
  const explained = uniqueIds(mainline.evidenceIds);
  const important = events.slice(0, 3).map((e) => ({
    title: e.title,
    impact: e.impact,
    evidenceIds: uniqueIds(e.evidenceIds),
  }));

  const missingAll = [...new Set([
    ...missing,
    ...(explained.length ? [] : ['主线缺少可引用证据，按“解释未验证”处理']),
  ])];
  const available = Math.max(0, input.factCount - missing.length);

  return {
    market: input.market,
    mode: input.mode,
    asOf: input.asOf,
    headline: {
      text: mainline.text,
      kind: mainline.kind,
      evidenceIds: explained,
    },
    important,
    portfolioImpacts: portfolioImpacts(input),
    actions: actions.slice(0, 3),
    missing: missingAll,
    coverage: { available, required: input.factCount },
  };
}
