import { memo, useState } from 'react';
import type { RegimeResult } from '../services/rhythm';
import { Panel } from '../../../shared/components/Panel';
import { readJSON, writeJSON, todayKey } from '../../../shared/utils/localStore';

interface CheckState { date: string; checked: boolean[] }

const KEY = 'marvis.today.v1';
const CHECK_KEY = 'marvis.pretrade.v1';

const TITLES = ['① 今天做什么', '② 等什么确认', '③ 明确不做什么'];

/** 下单前 6 问：恢复自纪律页，措辞保持与历史版本一致。 */
const QUESTIONS = [
  '① 我依据的是领先 / 同步 / 滞后 / 情绪哪一类？「信号」和「已确认事实」是否分开写了？',
  '② 这个动作与事先写好的计划一致吗？还是因为刚刚看到一根涨跌才临时决定的？',
  '③ 未来 2 个交易日是否有事件窗口（议息、CPI/非农、期权到期、财报披露）？',
  '④ 组合总敞口是否超上限？多笔各 1% 的风险，是不是其实押着同一件事？',
  '⑤ 止损价是否明确且可执行？跳空、跌停、流动性不足会不会让亏损超过预算？',
  '⑥ 我是否写下了决策理由，并约定了复盘时间？',
];

function loadState(key: string, size: number): CheckState {
  const date = todayKey();
  const saved = readJSON<CheckState | null>(key, null);
  const checked = Array.isArray(saved?.checked) ? saved.checked : [];
  return {
    date,
    checked: Array.from({ length: size }, (_, i) => (saved?.date === date && checked[i] === true)),
  };
}

/** 独立可挂载的下单前 6 问，供今日页与旧三件事页共用；按日期存本机。 */
export const PreTradeChecklist = memo(function PreTradeChecklist({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [checkState, setCheckState] = useState<CheckState>(() => loadState(CHECK_KEY, QUESTIONS.length));
  const toggleCheck = (i: number) => {
    const next: CheckState = { date: todayKey(), checked: checkState.checked.map((c, idx) => (idx === i ? !c : c)) };
    setCheckState(next);
    writeJSON(CHECK_KEY, next);
  };
  const checkDone = checkState.checked.filter(Boolean).length;

  return (
    <details open={defaultOpen} className="mt-3 rounded-[0.25rem] border border-[#1a1d26] px-3 py-2">
      <summary className="cursor-pointer text-[0.6875rem] text-[#d8dce6]">
        下单前检查（6 问） · {checkDone}/{QUESTIONS.length} · 点击展开
      </summary>
      <div className="mt-2 space-y-1.5 border-t border-[#1a1d26] pt-2">
        {QUESTIONS.map((q, i) => (
          <label key={i} className="flex gap-2 text-[0.6875rem] leading-relaxed cursor-pointer">
            <input type="checkbox" checked={checkState.checked[i]} onChange={() => toggleCheck(i)} className="mt-0.5 accent-[#0ca678]" />
            <span style={{ color: checkState.checked[i] ? '#636878' : '#b0b5c0' }}>{q}</span>
          </label>
        ))}
      </div>
      <div
        className="mt-3 rounded-[0.25rem] px-3 py-2 text-[0.6875rem] leading-relaxed"
        style={{ background: checkDone === QUESTIONS.length ? 'rgba(12,166,120,0.08)' : 'rgba(247,212,76,0.07)', color: checkDone === QUESTIONS.length ? '#0ca678' : '#f7d44c' }}
      >
        {checkDone === QUESTIONS.length
          ? '6 问已完成。仍建议对显著偏离原计划的操作隔夜再确认一次。'
          : `还有 ${QUESTIONS.length - checkDone} 项未确认。刻意摩擦用来对抗近因偏差与过度交易；未完成前不建议下单。`}
      </div>
      <p className="text-[0.625rem] leading-relaxed text-[#636878] mt-2">
        设计依据：普通投资者的「收益缺口」多来自业绩追逐与过度交易；清单与冷却期是产品层面的对抗设计，也可能带来提示疲劳，可自行决定是否使用。
      </p>
    </details>
  );
});

export const TodayThree = memo(function TodayThree({ regime }: { regime: RegimeResult | null }) {
  const [state, setState] = useState<CheckState>(() => loadState(KEY, 3));

  const items = regime
    ? [regime.action, regime.confirm, regime.avoid]
    : ['等待真实数据加载完成。', '等待真实数据加载完成。', '数据不足时不做临场决策。'];

  const toggle = (i: number) => {
    const next: CheckState = { date: todayKey(), checked: state.checked.map((c, idx) => (idx === i ? !c : c)) };
    setState(next);
    writeJSON(KEY, next);
  };

  const done = state.checked.filter(Boolean).length;

  return (
    <Panel title="今日三件事 · 下单前 6 问" hint="计划 vs 执行 · 按日期存本机" extra={<span className="text-[0.625rem] text-[#636878]">{todayKey()}</span>}>
      <div className="space-y-2">
        {items.map((text, i) => (
          <label
            key={i}
            className="flex gap-2.5 border border-[#1a1d26] rounded-[0.25rem] px-3 py-2.5 cursor-pointer hover:bg-[rgba(255,255,255,0.02)]"
            style={{ background: state.checked[i] ? 'rgba(12,166,120,0.05)' : 'rgba(255,255,255,0.015)' }}
          >
            <input
              type="checkbox"
              checked={state.checked[i]}
              onChange={() => toggle(i)}
              className="mt-0.5 accent-[#0ca678]"
            />
            <span>
              <span className="block text-[0.6875rem] font-bold text-[#d8dce6] mb-1">{TITLES[i]}</span>
              <span className="block text-[0.6875rem] leading-relaxed" style={{ color: state.checked[i] ? '#636878' : '#b0b5c0' }}>
                {text}
              </span>
            </span>
          </label>
        ))}
      </div>

      {regime && (
        <p className="text-[0.625rem] leading-relaxed text-[#636878] mt-3 border-t border-[#1a1d26] pt-2">
          风险预算：{regime.riskBudget}
        </p>
      )}

      <div
        className="mt-3 rounded-[0.25rem] px-3 py-2 text-[0.6875rem] leading-relaxed"
        style={{ background: done === 3 ? 'rgba(12,166,120,0.08)' : 'rgba(247,212,76,0.07)', color: done === 3 ? '#0ca678' : '#f7d44c' }}
      >
        {done === 3
          ? '每日三件事已确认（3/3）。仍请按事先写好的止损执行，不要临场放宽。'
          : `每日三件事还有 ${3 - done} 项未确认。刻意保留一步「隔夜再决定」，用来对抗追涨杀跌与过度交易；未完成前不建议新增敞口。`}
      </div>

      <PreTradeChecklist />

      <p className="text-[0.625rem] text-[#636878] mt-3">
        每日三件事沿用旧 key（marvis.today.v1），6 问独立存于 marvis.pretrade.v1；勾选状态按日期保存，只存本机浏览器。
      </p>
    </Panel>
  );
});
