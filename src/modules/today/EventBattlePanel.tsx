/**
 * 事件作战卡：把未来 5 天的重要事件拆成双情景、影响对象与复盘待办。
 * 不是预测；不点"写入"就只是检查表。
 */
import { useMemo, useState } from 'react';
import { buildEventCards, type CalendarEventInput } from '../../core/brief/eventCards';
import { useDecisionStore } from '../../stores/useDecisionStore';
import { useEvidenceStore } from '../../stores/useEvidenceStore';
import { Button, Panel, Pill } from '../../shared/ui';

interface PositionLike { symbol: string; name?: string; market?: string; sector?: string }
interface WatchLike { symbol: string; name?: string }

export function EventBattlePanel({
  events,
  positions,
  watch,
  asOf,
}: {
  events: CalendarEventInput[];
  positions: PositionLike[];
  watch: WatchLike[];
  asOf?: string | null;
}) {
  const addDecision = useDecisionStore((s) => s.add);
  const openEvidence = useEvidenceStore((s) => s.open);
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const cards = useMemo(() => buildEventCards(events, positions, watch), [events, positions, watch]);

  if (!cards.length) return null;

  async function record(cardId: string) {
    const card = cards.find((c) => c.id === cardId);
    if (!card) return;
    await addDecision({
      title: `事件作战：${card.title}`,
      object: card.affected.join('、') || '市场整体',
      action: card.scenarios.map((s) => `${s.label}：${s.action}`).join(' / '),
      kind: 'plan',
      basis: [
        { label: '事件日期', value: card.date, asOf: asOf ?? card.date, source: 'global:calendar' },
        { label: '时间口径', value: '仅日期（预约时点）；发布时刻与时区未提供', source: 'global:calendar' },
        { label: '预期', value: card.forecast ?? '—', source: 'global:calendar' },
        { label: '前值', value: card.previous ?? '—', source: 'global:calendar' },
        { label: '为何重要', value: card.why, source: 'compute:event-cards' },
      ],
      trigger: card.scenarios.map((s) => s.condition).join(' / '),
      invalidation: card.scenarios.map((s) => s.invalidation).join(' / '),
      risk: '事件结果可能与预期不同；只在条件被市场确认后行动。',
      status: 'pending',
      reviewAt: card.reviewAt,
    });
    setSaved((prev) => ({ ...prev, [cardId]: true }));
  }

  return (
    <Panel
      title="事件作战卡"
      subtitle="把重要事件变成「如果…就…」的检查表；写入后按事件当日进入复盘，不做点位预测。"
      actions={<Pill tone="info">{cards.length} 张卡</Pill>}
    >
      <div className="grid gap-2 xl:grid-cols-2">
        {cards.map((card) => (
          <div key={card.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[0.75rem] text-[#8fb0ff]">{card.date}</span>
              <span className="text-[0.8125rem] text-[#d8dce6]">{card.title}</span>
              <Pill tone={card.importance >= 3 ? 'bad' : 'warn'}>重要性 {card.importance}</Pill>
            </div>
            <p className="mt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">时间口径：仅日期、预约时点；发布时刻与时区未提供。</p>
            <p className="mt-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">{card.why}</p>
            {card.affected.length > 0 && (
              <p className="mt-1 text-[0.75rem] leading-relaxed text-[#aeb4c2]">影响对象：{card.affected.join('、')}</p>
            )}
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {card.scenarios.map((s) => (
                <div key={s.label} className="rounded border border-[#2a3040] p-2">
                  <div className="text-[0.75rem] font-semibold text-[#8fb0ff]">{s.label}</div>
                  <p className="mt-0.5 text-[0.75rem] leading-relaxed text-[#c4c9d6]">{s.condition}</p>
                  <p className="mt-0.5 text-[0.75rem] leading-relaxed text-[#aeb4c2]">{s.action}</p>
                  <p className="mt-0.5 text-[0.75rem] leading-relaxed text-[#6b7180]">否证：{s.invalidation}</p>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <Button tone="ghost" onClick={() => openEvidence({ id: 'global:calendar', label: card.title, value: card.forecast ?? '—', asOf: card.date, source: 'global:calendar', note: card.why })}>查看事件来源</Button>
              <Button tone="ghost" onClick={() => void record(card.id)}>
                {saved[card.id] ? '已写入决策日志' : '写入决策与复盘待办'}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}
