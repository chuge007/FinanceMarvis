/**
 * 证据抽屉：任意事实点开后，两次点击内看到原始序列、口径、来源与覆盖区间。
 * 只读取已加载的事实，不在这里重新请求或补数。
 */
import { useEffect } from 'react';
import type { Fact } from '../../core/market/facts';
import { factChange, factValue, factPercentile } from '../../core/market/facts';
import { OverlayChart } from '../../core/charts/OverlayChart';
import { Button, Divider, KeyValue, Pill, SourceLine } from '../ui';

export function EvidenceDrawer({
  fact,
  onClose,
  onResearch,
  onInstrument,
}: {
  fact: Fact | null;
  onClose: () => void;
  onResearch: (id: string) => void;
  onInstrument: (id: string) => void;
}) {
  useEffect(() => {
    if (!fact) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fact, onClose]);

  if (!fact) return null;

  const points = fact.points;
  const color =
    fact.status === 'stale' || fact.status === 'missing'
      ? '#8b91a1'
      : (fact.d1 ?? 0) >= 0
        ? '#ff7b80'
        : '#3dd9a4';

  return (
    <div className="fixed inset-0 z-[90] flex justify-end bg-black/60" onClick={onClose}>
      <aside
        className="h-full w-full max-w-[46rem] overflow-y-auto border-l border-[#2a3040] bg-[#0b0d13] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={`${fact.def.label} 证据`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[1.125rem] font-bold text-[#e4e8f0]">{fact.def.label}</h2>
              <Pill tone={fact.status === 'missing' ? 'missing' : fact.status === 'stale' ? 'warn' : fact.status === 'abnormal' ? 'bad' : 'good'}>
                {fact.status === 'missing' ? '缺失' : fact.status === 'stale' ? '陈旧' : fact.status === 'abnormal' ? '异常' : '正常'}
              </Pill>
            </div>
            <p className="mt-1 break-all font-mono text-[0.75rem] text-[#7b8192]">{fact.def.id}</p>
          </div>
          <Button tone="ghost" onClick={onClose}>关闭</Button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr]">
          <div className="rounded border border-[#1a1d26] bg-[#0f1118] p-3">
            <div className="text-[0.75rem] text-[#8b91a1]">最新值</div>
            <div className="mt-1 font-mono text-[1.75rem] font-bold leading-none text-[#e4e8f0]">{factValue(fact)}</div>
            <div className="mt-1 text-[0.75rem] text-[#7b8192]">数据日期 {fact.latestDate ?? '—'}</div>
          </div>
          <div className="rounded border border-[#1a1d26] bg-[#0f1118] p-3">
            <KeyValue label="当日" value={factChange(fact, 'd1')} />
            <KeyValue label="5 日" value={factChange(fact, 'd5')} />
            <KeyValue label="20 日" value={factChange(fact, 'd20')} />
            <KeyValue label="近一年位置" value={factPercentile(fact)} />
            <KeyValue label="60 日 Z" value={fact.z60 == null ? '—' : fact.z60.toFixed(2)} />
          </div>
        </div>

        <div className="mt-4 rounded border border-[#1a1d26] bg-[#0f1118] p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">历史走势</h3>
            <span className="text-[0.75rem] text-[#7b8192]">{points.length} 个原始点 · 不插值</span>
          </div>
          <OverlayChart
            dates={points.map((p) => p.date)}
            series={[{ id: fact.def.id, label: fact.def.short, values: points.map((p) => Number(p.value)), color }]}
            height="18rem"
            yLabel={`${fact.def.short}（${fact.def.unit}）`}
            emptyText="这条序列没有历史点"
          />
          <div className="mt-2">
            <SourceLine source={fact.source} asOf={fact.latestDate} coverage={`${fact.coverage.first ?? '—'} → ${fact.coverage.last ?? '—'}（${fact.coverage.points} 点）`} />
            <p className="mt-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">口径：{fact.def.note}</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <Button tone="primary" onClick={() => onResearch(fact.def.id)}>在研究中打开</Button>
          <Button onClick={() => onInstrument(fact.def.id)}>查看标的详情</Button>
        </div>

        <Divider />
        <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">最近 12 个数据点</h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[20rem] border-collapse text-[0.8125rem]">
            <thead>
              <tr className="border-b border-[#1a1d26] text-left text-[0.75rem] text-[#7b8192]">
                <th className="py-1.5 pr-3 font-normal">日期</th>
                <th className="py-1.5 pr-3 font-normal">数值</th>
                <th className="py-1.5 font-normal">附加字段</th>
              </tr>
            </thead>
            <tbody>
              {points.slice(-12).reverse().map((p) => (
                <tr key={p.date} className="border-b border-[#151823] last:border-0">
                  <td className="py-1.5 pr-3 font-mono text-[#aeb4c2]">{p.date}</td>
                  <td className="py-1.5 pr-3 font-mono text-[#e4e8f0]">{Number(p.value).toFixed(fact.def.digits)}</td>
                  <td className="py-1.5 font-mono text-[0.75rem] text-[#7b8192]">
                    {p.extra ? Object.entries(p.extra).map(([k, v]) => `${k}=${v ?? '—'}`).join(' · ') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </aside>
    </div>
  );
}
