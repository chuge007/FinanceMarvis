/**
 * 全局证据抽屉：从任意页面打开，显示来源、asOf、原始序列与公式。
 * 没有序列 ID 时只显示登记的证据说明；不伪造历史。
 */
import { useEffect, useMemo, useState } from 'react';
import { useEvidenceStore } from '../../stores/useEvidenceStore';
import { useAppStore } from '../../stores/useAppStore';
import { useSeries } from '../../core/data/hooks';
import { OverlayChart } from '../../core/charts/OverlayChart';
import { Button, Divider, KeyValue, Pill, inputCls } from '../ui';

export function GlobalEvidenceDrawer() {
  const ref = useEvidenceStore((s) => s.ref);
  const close = useEvidenceStore((s) => s.close);
  const open = useEvidenceStore((s) => s.open);
  const openResearch = useAppStore((s) => s.openResearch);
  const [query, setQuery] = useState('');
  const activeSeriesId = ref?.seriesId ?? null;
  const series = useSeries(activeSeriesId ? [activeSeriesId] : [], '5y', true);
  const bundle = useMemo(
    () => (series.data?.series ?? []).find((s) => s.id === activeSeriesId) ?? null,
    [series.data, activeSeriesId],
  );

  useEffect(() => {
    if (!ref) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ref, close]);

  useEffect(() => {
    if (ref?.seriesId) setQuery(ref.seriesId);
  }, [ref?.seriesId]);

  if (!ref) return null;

  const latest = bundle?.points?.[bundle.points.length - 1];
  const points = (bundle?.points ?? []).map((p) => ({ date: p.date, value: Number(p.value) }));

  return (
    <div className="fixed inset-0 z-[95] flex justify-end bg-black/60" onClick={close}>
      <aside
        className="h-full w-full max-w-[46rem] overflow-y-auto border-l border-[#2a3040] bg-[#0b0d13] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={`${ref.label} 证据`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[1.125rem] font-bold text-[#e4e8f0]">{ref.label}</h2>
              <Pill tone={ref.seriesId ? 'good' : 'info'}>{ref.seriesId ? '可回溯序列' : '证据说明'}</Pill>
            </div>
            <p className="mt-1 break-all font-mono text-[0.75rem] text-[#7b8192]">{ref.id}</p>
          </div>
          <Button tone="ghost" onClick={close}>关闭</Button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded border border-[#1a1d26] bg-[#0f1118] p-3">
            <div className="text-[0.75rem] text-[#8b91a1]">登记值</div>
            <div className="mt-1 font-mono text-[1.5rem] font-bold leading-none text-[#e4e8f0]">{ref.value ?? (latest ? String(latest.value) : '—')}</div>
            <div className="mt-1 text-[0.75rem] text-[#7b8192]">数据日期 {ref.asOf ?? latest?.date ?? '—'}</div>
          </div>
          <div className="rounded border border-[#1a1d26] bg-[#0f1118] p-3">
            <KeyValue label="来源" value={ref.source ?? bundle?.meta?.source ?? '—'} />
            <KeyValue label="序列 ID" value={ref.seriesId ?? '—'} />
            <KeyValue label="原始点数" value={bundle ? String(bundle.points.length) : '—'} />
          </div>
        </div>

        {ref.note && <p className="mt-3 rounded border border-[#1a1d26] bg-[#0f1118] p-3 text-[0.8125rem] leading-relaxed text-[#aeb4c2]">{ref.note}</p>}

        {bundle && points.length >= 2 ? (
          <div className="mt-4">
            <div className="mb-1 flex items-center justify-between text-[0.75rem] text-[#7b8192]">
              <span>历史走势（全量，可滚轮缩放/拖拽）</span>
              <span>{bundle.points.length} 点 · 来源 {bundle.meta?.source ?? '—'}</span>
            </div>
            <OverlayChart
              dates={points.map((p) => p.date)}
              series={[{ id: bundle.id, label: bundle.label, values: points.map((p) => p.value), color: '#8fb0ff' }]}
              height="16rem"
              yLabel={bundle.unit ?? ''}
              emptyText="序列不足"
            />
          </div>
        ) : (
          <p className="mt-3 text-[0.75rem] text-[#6b7180]">这个证据没有可直接画图的序列；用下方输入框查一个序列 ID。</p>
        )}

        <Divider />
        <div className="text-[0.75rem] text-[#8b91a1]">按序列 ID 查证据</div>
        <div className="mt-1 flex flex-wrap gap-2">
          <input
            className={`${inputCls} min-w-[16rem] flex-1`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="如 fred:DFII10 / yahoo:SPY / cn:index:sh000300"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim()) {
                open({ id: query.trim(), label: query.trim(), seriesId: query.trim(), source: '用户查询' });
              }
            }}
          />
          <Button
            tone="primary"
            disabled={!query.trim()}
            onClick={() => open({ id: query.trim(), label: query.trim(), seriesId: query.trim(), source: '用户查询' })}
          >查看</Button>
          {ref.seriesId && (
            <Button tone="ghost" onClick={() => { close(); openResearch([ref.seriesId as string]); }}>在研究页打开</Button>
          )}
        </div>
      </aside>
    </div>
  );
}
