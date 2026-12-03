/**
 * 今日页顶部的时段聚焦条。
 * 只展示 sessionPlan 的面板顺序与 brief.sessionFocus 的要点，不生成任何买卖建议。
 */
import type { AssistantMode } from '../../core/assistant/contracts';
import { sessionPlan, SESSION_LABEL } from '../../core/market/session';

export interface SessionFocusBarProps {
  mode: AssistantMode;
  /** 来自 buildAssistantBrief 的 sessionFocus；缺省时回退到 sessionPlan 的静态要点。 */
  sessionFocus?: string[];
  defaultOpen?: boolean;
}

export function SessionFocusBar({ mode, sessionFocus, defaultOpen = false }: SessionFocusBarProps) {
  const plan = sessionPlan(mode);
  const focus = sessionFocus?.length ? sessionFocus : plan.focus;

  return (
    <details
      open={defaultOpen}
      className="rounded border border-[#1a1d26] bg-[#0b0d13] px-3 py-2 text-[0.75rem] text-[#aeb4c2]"
    >
      <summary className="cursor-pointer list-none text-[0.8125rem] text-[#d8dce6]">
        <span className="font-bold">{plan.question}</span>
        <span className="ml-2 rounded border border-[#2a2f3c] px-1.5 py-0.5 text-[0.75rem] text-[#8b91a1]">
          {SESSION_LABEL[mode]}
        </span>
        <span className="ml-2 text-[0.75rem] text-[#6b7180]">{focus.length} 条要点 · 点击展开</span>
      </summary>
      <ol className="mt-2 space-y-1 border-t border-[#1a1d26] pt-2">
        {focus.map((item, index) => (
          <li key={`${item}-${index}`} className="flex gap-2 leading-relaxed">
            <span className="font-mono text-[#6b7180]">{String(index + 1).padStart(2, '0')}</span>
            <span>{item}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 border-t border-[#1a1d26] pt-2 text-[0.75rem] leading-relaxed text-[#7b8192]">
        面板顺序：{plan.panels.map((panel) => panel.title).join(' → ')}。
        {plan.panels[0] ? `先看「${plan.panels[0].title}」：${plan.panels[0].hint}` : ''}
      </p>
    </details>
  );
}
