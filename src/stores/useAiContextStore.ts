/**
 * 当前页面上下文：页面把「用户此刻看得见的事实」登记到这里，
 * AI 侧栏只能用这些内容回答，并引用数据日期与来源。
 *
 * 只存文本行，不存组件状态；页面切换时覆盖，关闭页面不清理也无妨。
 */
import { create } from 'zustand';

export interface AiPageContext {
  page: string;
  label: string;
  asOf?: string;
  lines: string[];
  /** 当前页允许 AI 引用的证据 ID；模型只能使用这些 ID。 */
  evidenceIds?: string[];
}

interface AiContextState {
  context: AiPageContext | null;
  /** 跨页助理上下文：持仓、提醒、事件与市场结构，仍逐条带来源/asOf。 */
  global: AiPageContext | null;
  set: (ctx: AiPageContext) => void;
  setGlobal: (ctx: AiPageContext) => void;
  clear: () => void;
}

export const useAiContextStore = create<AiContextState>((set) => ({
  context: null,
  global: null,
  set: (ctx) => set({ context: ctx }),
  setGlobal: (ctx) => set({ global: ctx }),
  clear: () => set({ context: null }),
}));

export function contextText(ctx: AiPageContext | null, global?: AiPageContext | null): string {
  const parts: string[] = [];
  if (global) {
    parts.push(
      `【全局助理上下文】${global.label}${global.asOf ? ` · 数据时点 ${global.asOf}` : ''}`,
      ...global.lines,
      `【全局可引用证据ID】${global.evidenceIds?.join('、') || '无'}`,
    );
  }
  if (!ctx) {
    parts.push('【当前页面上下文】页面未登记；不要假设用户正在看什么，只回答能由下方数据证明的内容。');
  } else {
    parts.push(
      `【当前页面】${ctx.label}（${ctx.page}）${ctx.asOf ? ` · 数据时点 ${ctx.asOf}` : ''}`,
      ...ctx.lines,
      `【当前页可引用证据ID】${ctx.evidenceIds?.length ? ctx.evidenceIds.join('、') : '本页未登记；回答必须标注“无当前页证据”'}`,
    );
  }
  const allIds = [...new Set([...(global?.evidenceIds ?? []), ...(ctx?.evidenceIds ?? [])])];
  parts.push(
    `【总可引用证据ID】${allIds.length ? allIds.join('、') : '无证据；不得编造'}`,
    '【上下文结束】只能使用以上带来源与数据日期的内容；不得补充未登记的数据。',
  );
  return parts.join('\n');
}
