/**
 * 消息抽屉：四类消息统一入口。数据故障只进健康页，不伪装成交易信号。
 */
import { useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { CATEGORY_LABEL, useMessageStore, type MessageCategory } from '../../stores/useMessageStore';
import { Button, Pill } from '../ui';

type Filter = 'all' | MessageCategory;

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'market', label: '市场异常' },
  { id: 'personal', label: '个人触发' },
  { id: 'event', label: '事件风险' },
  { id: 'data', label: '数据故障' },
];

export function MessageDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useAppStore((s) => s.navigate);
  const items = useMessageStore((s) => s.items);
  const readIds = useMessageStore((s) => s.readIds);
  const markRead = useMessageStore((s) => s.markRead);
  const markAllRead = useMessageStore((s) => s.markAllRead);
  const [filter, setFilter] = useState<Filter>('all');

  if (!open) return null;
  const read = new Set(readIds);
  const filtered = filter === 'all' ? items : items.filter((i) => i.category === filter);
  const unread = items.filter((i) => !read.has(i.id)).length;

  function openItem(id: string, link?: { page: 'today' | 'market' | 'portfolio' | 'data'; view?: string; symbol?: string }) {
    markRead(id);
    if (!link) return;
    if (link.page === 'market' && link.symbol) navigate({ page: 'market', symbol: link.symbol });
    else if (link.page === 'data') navigate({ page: 'data', dataTab: (link.view as 'health' | 'series' | 'cards' | 'advanced') ?? 'health' });
    else if (link.page === 'portfolio') navigate({ page: 'portfolio' });
    else navigate({ page: 'today' });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-[95] flex justify-end bg-black/60" onClick={onClose}>
      <aside
        className="h-full w-full max-w-[34rem] overflow-y-auto border-l border-[#2a3040] bg-[#0b0d13] p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="消息中心"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[1.125rem] font-bold text-[#e4e8f0]">消息中心</h2>
            <p className="mt-1 text-[0.75rem] text-[#7b8192]">
              {items.length} 条 · {unread} 条未读 · 同类消息已去重
            </p>
          </div>
          <div className="flex gap-2">
            <Button tone="ghost" onClick={markAllRead} disabled={!unread}>全部已读</Button>
            <Button onClick={onClose}>关闭</Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`rounded px-2.5 py-1 text-[0.75rem] ${
                filter === f.id ? 'bg-[#4078ff] text-white' : 'border border-[#2a3040] text-[#aeb4c2]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-[0.8125rem] text-[#7b8192]">当前没有需要处理的消息。</div>
        ) : (
          <div className="mt-3 space-y-2">
            {filtered.map((item) => {
              const isRead = read.has(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openItem(item.id, item.link)}
                  className={`block w-full rounded border px-3 py-2 text-left transition-colors ${
                    isRead ? 'border-[#1a1d26] bg-[#0b0d13] opacity-70' : 'border-[#2a3040] bg-[#11141c] hover:border-[#4078ff]/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={item.category === 'data' ? 'warn' : item.category === 'personal' ? 'bad' : item.category === 'market' ? 'info' : 'neutral'}>
                      {CATEGORY_LABEL[item.category]}
                    </Pill>
                    <Pill tone={item.severity === 'high' ? 'bad' : item.severity === 'medium' ? 'warn' : 'neutral'}>
                      {item.severity === 'high' ? '高' : item.severity === 'medium' ? '中' : '低'}
                    </Pill>
                    {!isRead && <span className="h-1.5 w-1.5 rounded-full bg-[#4078ff]" aria-label="未读" />}
                  </div>
                  <div className="mt-1 text-[0.875rem] leading-relaxed text-[#d8dce6]">{item.title}</div>
                  <div className="mt-0.5 text-[0.75rem] leading-relaxed text-[#8b91a1]">{item.detail}</div>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-[0.75rem] text-[#6b7180]">
                    <span>{item.source}</span>
                    {item.asOf && <span>数据 {item.asOf}</span>}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </aside>
    </div>
  );
}
