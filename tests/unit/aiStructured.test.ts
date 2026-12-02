import { describe, expect, it } from 'vitest';
import { parseAiResponse } from '../../src/modules/ai/structured';
import { contextText } from '../../src/stores/useAiContextStore';

const text = [
  '## 结论',
  '实际利率上行，但指数仍上涨。',
  '## 证据',
  '- 10Y 实际利率上行 [EV:fred:DFII10]',
  '- 标普上涨 [EV:yahoo:^GSPC]',
  '## 反证与分歧',
  '- 信用利差走阔 [EV:fred:BAMLH0A0HYM2]',
  '- 编造项 [EV:fake:id]',
  '## 缺失',
  '- 美股宽度未接入。',
  '## 观察点',
  '- 观察信用利差。',
].join('\n');

describe('parseAiResponse', () => {
  it('拆出五段并区分有效/无效引用', () => {
    const parsed = parseAiResponse(text, ['fred:DFII10', 'yahoo:^GSPC', 'fred:BAMLH0A0HYM2']);
    expect(parsed.structured).toBe(true);
    expect(parsed.sections).toHaveLength(5);
    expect(parsed.citations.sort()).toEqual(['fred:BAMLH0A0HYM2', 'fred:DFII10', 'yahoo:^GSPC'].sort());
    expect(parsed.invalidCitations).toEqual(['fake:id']);
    expect(parsed.hasEvidenceSection).toBe(true);
    expect(parsed.hasGapSection).toBe(true);
  });

  it('没有允许 ID 时全部标为未验证', () => {
    const parsed = parseAiResponse(text, []);
    expect(parsed.citations).toEqual([]);
    expect(parsed.invalidCitations.length).toBeGreaterThan(0);
  });

  it('自由文本不假装有结构', () => {
    const parsed = parseAiResponse('直接给一句结论。', []);
    expect(parsed.structured).toBe(false);
    expect(parsed.hasEvidenceSection).toBe(false);
  });
});

describe('global AI context', () => {
  it('全局上下文与页面上下文都进入提示词且证据ID合并', () => {
    const text = contextText(
      { page: 'today', label: '今日', lines: ['主线：利率上行'], evidenceIds: ['fred:DFII10'] },
      { page: 'global', label: '全局助理上下文', lines: ['持仓：0 笔'], evidenceIds: ['portfolio:summary'] },
    );
    expect(text).toContain('全局助理上下文');
    expect(text).toContain('持仓：0 笔');
    expect(text).toContain('【当前页面】今日');
    expect(text).toContain('fred:DFII10');
    expect(text).toContain('portfolio:summary');
  });
});
