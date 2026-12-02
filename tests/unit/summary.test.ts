import { describe, expect, it } from 'vitest';
import { buildAssistantBrief } from '../../src/core/market/summary';
import type { AssistantBriefInput } from '../../src/core/assistant/contracts';

function event(index: number) {
  return {
    id: `evt-${index}`,
    title: `重要事件 ${index}`,
    severity: 2,
    facts: [`事实 ${index}`],
    catalyst: { kind: 'candidate' as const, text: '候选解释' },
    verification: [{ label: '信用', verdict: 'support' as const, detail: '利差走阔' }],
    impact: '影响组合',
    evidenceIds: [`ev:${index}`],
  };
}

function action(index: number) {
  return {
    id: `action-${index}`,
    type: 'observe' as const,
    title: `动作 ${index}`,
    object: '组合',
    rationale: '依据',
    basis: [{ label: 'HY OAS', value: '+20bp', asOf: '2026-12-01', source: 'FRED' }],
    trigger: '触发',
    invalidation: '失效',
    risk: '风险',
    impact: '影响',
    severity: 'medium' as const,
    ruleId: `E${index}`,
  };
}

function makeInput(overrides: Partial<AssistantBriefInput> = {}): AssistantBriefInput {
  return {
    market: 'CN',
    mode: 'premarket',
    asOf: '2026-12-01',
    state: {
      rows: [],
      confirmation: '中',
      confirmationReason: '数据部分可用',
      riskLabel: '中性',
      riskTone: 'neutral',
    },
    mainline: {
      text: '信用走阔但波动未跟',
      kind: 'candidate',
      supports: ['HY OAS 上行'],
      againsts: ['VIX 未动'],
      evidenceIds: ['ev:0'],
    },
    events: [event(1), event(2), event(3), event(4)],
    actions: [action(1), action(2), action(3), action(4)],
    positions: [],
    summary: {
      totalValue: 0,
      totalCost: 0,
      totalPnL: 0,
      totalPnLPercent: 0,
      dayPnL: null,
      dayPnLPercent: null,
      cash: 0,
      totalAssets: 0,
      positionCount: 0,
      winRate: 0,
      dayPnLUnavailable: true,
      dayPnLUnavailableReason: '无持仓',
      winRateUnavailable: true,
    },
    factCount: 6,
    missing: ['美股宽度未接入'],
    ...overrides,
  };
}

describe('buildAssistantBrief', () => {
  it('最多三件重要事、三个动作', () => {
    const brief = buildAssistantBrief(makeInput());
    expect(brief.important).toHaveLength(3);
    expect(brief.actions).toHaveLength(3);
  });

  it('无持仓不生成虚拟组合或减仓建议', () => {
    const brief = buildAssistantBrief(makeInput());
    expect(brief.portfolioImpacts[0].title).toContain('还没有真实持仓');
    expect(brief.portfolioImpacts[0].detail).toContain('不会生成虚拟组合');
  });

  it('主线无证据时降级为未验证并写入 missing', () => {
    const brief = buildAssistantBrief(makeInput({
      mainline: { text: '无来源的主线', kind: 'confirmed', supports: [], againsts: [], evidenceIds: [] },
    }));
    expect(brief.headline.evidenceIds).toEqual([]);
    expect(brief.missing.join('')).toContain('解释未验证');
  });

  it('覆盖度按可用/必需计算，缺失项不凑数', () => {
    const brief = buildAssistantBrief(makeInput({ factCount: 10, missing: ['a', 'b', 'c'] }));
    expect(brief.coverage).toEqual({ available: 7, required: 10 });
  });

  it('有持仓时给出个人影响，并保持“缺数据不写 0”', () => {
    const brief = buildAssistantBrief(makeInput({
      positions: [{ id: 'p1', name: '测试持仓', weight: 40 } as never],
      summary: {
        totalValue: 100000,
        totalCost: 90000,
        totalPnL: 10000,
        totalPnLPercent: 11.1,
        dayPnL: null,
        dayPnLPercent: null,
        cash: 20000,
        totalAssets: 120000,
        positionCount: 1,
        winRate: 0,
        dayPnLUnavailable: true,
        dayPnLUnavailableReason: '缺上一收盘',
        winRateUnavailable: true,
      },
    }));
    expect(brief.portfolioImpacts.length).toBeGreaterThanOrEqual(2);
    expect(brief.portfolioImpacts.some((item) => item.title.includes('权重') || item.title.includes('集中'))).toBe(true);
  });
});
