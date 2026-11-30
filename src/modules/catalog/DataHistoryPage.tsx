/**
 * 走势库：把本地历史库中的每条序列都画成历史走势卡片。
 *
 * 数据纪律：
 *  - 只画 /api/v1/series 返回的真实点，不插值、不补零；
 *  - range=max，一次拿全历史；卡片 sparkline 为可读性做等距抽样，点开大图仍用完整点；
 *  - 快照无时间序列，单列展示并明确标注，不伪造曲线。
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiGet } from '../../core/data/client';
import { useCatalog, useSnapshot } from '../../core/data/hooks';
import type { SeriesBundle, SeriesResponse } from '../../core/data/contracts';
import { OverlayChart } from '../../core/charts/OverlayChart';

type SourceDef = {
  id: string;
  label: string;
  source: string;
  dataset: string;
  market: string;
  freq: string;
  unit?: string;
  caliber?: string;
};

const PALETTE = ['#4078ff', '#20c4d8', '#f59e4b', '#0ca678', '#9b6efb', '#e5484d'];

function downsample<T>(list: T[], max = 260): T[] {
  if (list.length <= max) return list;
  const step = Math.ceil(list.length / max);
  const out: T[] = [];
  for (let i = 0; i < list.length; i += step) out.push(list[i]);
  const last = list[list.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

function fmt(value: number, unit?: string): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 0 : abs >= 10 ? 2 : 4;
  return value.toLocaleString('en-US', { maximumFractionDigits: digits }) + (unit ? ` ${unit}` : '');
}

function Sparkline({ points, color }: { points: SeriesBundle['points']; color: string }) {
  const values = downsample(points, 260).map((p) => p.value).filter((v) => Number.isFinite(v));
  if (values.length < 2) {
    return <div className="flex h-[3.5rem] items-center justify-center text-[0.75rem] text-[#4d5364]">点不足，无法绘制</div>;
  }
  const w = 260;
  const h = 56;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const path = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - 3 - ((v - min) / span) * (h - 6);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(' ');
  const area = `${path} L${w},${h} L0,${h} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-[3.5rem] w-full" aria-hidden="true">
      <path d={area} fill={color} opacity="0.08" />
      <path d={path} fill="none" stroke={color} strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Detail({ def, bundle, onClose }: { def: SourceDef; bundle: SeriesBundle; onClose: () => void }) {
  const points = bundle.points;
  const values = points.map((p) => p.value).filter((v) => Number.isFinite(v));
  const last = points[points.length - 1];
  const first = points[0];
  const color = PALETTE[Math.abs([...def.id].reduce((a, c) => a + c.charCodeAt(0), 0)) % PALETTE.length];
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-[rgba(0,0,0,0.72)] p-4" onClick={onClose}>
      <section
        className="my-4 w-full max-w-6xl rounded-[6px] border border-[#222633] bg-[#0f1118] p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[1.0625rem] font-bold text-[#d8dce6]">{def.label}</h3>
            <div className="mt-1 truncate font-mono text-[0.75rem] text-[#636878]">
              {def.id} · {def.source} · {def.dataset} · {def.freq}
            </div>
          </div>
          <button
            onClick={onClose}
            className="shrink-0 rounded border border-[#222633] px-2.5 py-1 text-[0.8125rem] text-[#b0b5c0] hover:bg-[rgba(255,255,255,0.06)]"
          >
            关闭
          </button>
        </div>

        <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[0.8125rem] text-[#b0b5c0]">
          <span>历史点数 <b className="font-mono text-[#d8dce6]">{points.length.toLocaleString()}</b></span>
          <span>区间 <b className="font-mono text-[#d8dce6]">{first?.date ?? '—'} → {last?.date ?? '—'}</b></span>
          <span>最新 <b className="font-mono text-[#d8dce6]">{last ? fmt(last.value, def.unit) : '—'}</b></span>
          <span>最小 <b className="font-mono text-[#d8dce6]">{values.length ? fmt(Math.min(...values), def.unit) : '—'}</b></span>
          <span>最大 <b className="font-mono text-[#d8dce6]">{values.length ? fmt(Math.max(...values), def.unit) : '—'}</b></span>
        </div>

        <OverlayChart
          dates={points.map((p) => p.date)}
          series={[{ id: def.id, label: def.label, values: points.map((p) => p.value), color }]}
          height="22rem"
          emptyText="该序列没有历史点"
        />

        <div className="mt-3 rounded-[5px] border border-[#1a1d26] bg-[#0b0d13] p-3 text-[0.75rem] leading-relaxed text-[#8b91a1]">
          {def.caliber || '未提供口径说明'} · 数据来源：{bundle.meta?.source ?? def.source} · 数据日期：{bundle.meta?.asOf ?? '—'}
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-[0.75rem]">
            <thead className="text-[#636878]">
              <tr><th className="py-1">日期</th><th>数值</th></tr>
            </thead>
            <tbody className="font-mono text-[#b0b5c0]">
              {points.slice(-20).reverse().map((p) => (
                <tr key={p.date} className="border-t border-[#151823]">
                  <td className="py-1">{p.date}</td><td>{fmt(p.value, def.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function DataHistoryPage() {
  const catalog = useCatalog();
  const snapshots = useSnapshot();
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [dataset, setDataset] = useState('');
  const [onlyHistory, setOnlyHistory] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const defs = useMemo<SourceDef[]>(() => catalog.data?.sources ?? [], [catalog.data]);

  const history = useQuery({
    queryKey: ['all-history', defs.map((d) => d.id).join(',')],
    enabled: defs.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const out: Record<string, SeriesBundle> = {};
      const ids = defs.map((d) => d.id);
      for (let i = 0; i < ids.length; i += 24) {
        const batch = ids.slice(i, i + 24);
        const env = await apiGet<SeriesResponse>('/series', {
          ids: batch.join(','),
          range: 'max',
        }, 30_000);
        for (const s of env.data.series) out[s.id] = s;
      }
      return out;
    },
  });

  const sourceOptions = useMemo(() => [...new Set(defs.map((d) => d.source))].sort(), [defs]);
  const datasetOptions = useMemo(() => [...new Set(defs.map((d) => d.dataset))].sort(), [defs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return defs.filter((d) => {
      const hasHistory = (history.data?.[d.id]?.points.length ?? 0) > 0;
      return (
        (!q || d.label.toLowerCase().includes(q) || d.id.toLowerCase().includes(q) || d.dataset.toLowerCase().includes(q)) &&
        (!source || d.source === source) &&
        (!dataset || d.dataset === dataset) &&
        (!onlyHistory || hasHistory)
      );
    });
  }, [defs, query, source, dataset, onlyHistory, history.data]);

  const selectedDef = defs.find((d) => d.id === selectedId) ?? null;
  const selectedBundle = selectedId ? history.data?.[selectedId] ?? null : null;
  const loaded = Object.values(history.data ?? {}).filter((s) => s.points.length > 0).length;

  return (
    <div className="space-y-3 p-3">
      <div>
        <h2 className="text-[1.0625rem] font-bold text-[#d8dce6]">走势库 · 全部可取数据的历史曲线</h2>
        <p className="mt-1 text-[0.8125rem] text-[#636878]">
          共 {defs.length} 条序列，其中 {loaded} 条有本地历史；每张卡片画全历史，点开看大图与最近 20 个数据点。快照类数据无时间序列，单列在下方。
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-[5px] border border-[#1a1d26] bg-[#0f1118] p-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索指标名 / id / 数据域"
          className="min-w-[16rem] flex-1 rounded border border-[#1a1d26] bg-[#0b0d13] px-2.5 py-1.5 text-[0.8125rem] text-[#d8dce6] outline-none focus:border-[#4078ff]"
        />
        <select value={source} onChange={(e) => setSource(e.target.value)} className="rounded border border-[#1a1d26] bg-[#0b0d13] px-2 py-1.5 text-[0.8125rem] text-[#d8dce6]">
          <option value="">全部来源</option>
          {sourceOptions.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={dataset} onChange={(e) => setDataset(e.target.value)} className="rounded border border-[#1a1d26] bg-[#0b0d13] px-2 py-1.5 text-[0.8125rem] text-[#d8dce6]">
          <option value="">全部数据集</option>
          {datasetOptions.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <label className="flex items-center gap-1 text-[0.8125rem] text-[#8b91a1]">
          <input type="checkbox" checked={onlyHistory} onChange={(e) => setOnlyHistory(e.target.checked)} />
          只看有历史
        </label>
        <span className="text-[0.75rem] text-[#4d5364]">{filtered.length} 项</span>
      </div>

      {history.isLoading && <div className="p-6 text-center text-[0.8125rem] text-[#636878]">正在加载全部历史序列…</div>}
      {history.isError && <div className="p-6 text-center text-[0.8125rem] text-[#e5484d]">历史库读取失败：{String(history.error)}</div>}

      <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(15rem,1fr))]">
        {filtered.map((def) => {
          const bundle = history.data?.[def.id];
          const points = bundle?.points ?? [];
          const last = points[points.length - 1];
          const color = PALETTE[Math.abs([...def.id].reduce((a, c) => a + c.charCodeAt(0), 0)) % PALETTE.length];
          return (
            <button
              key={def.id}
              type="button"
              disabled={!points.length}
              onClick={() => setSelectedId(def.id)}
              className="min-w-0 rounded-[5px] border border-[#1a1d26] bg-[#0f1118] p-3 text-left transition-colors hover:border-[#4078ff] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <div className="mb-1 flex items-start justify-between gap-2">
                <span className="min-w-0 truncate text-[0.8125rem] font-semibold text-[#d8dce6]" title={def.id}>{def.label}</span>
                <span className="shrink-0 text-[0.75rem] text-[#636878]">{def.freq}</span>
              </div>
              <div className="mb-2 truncate font-mono text-[0.75rem] text-[#636878]">{def.id} · {def.source}</div>
              {points.length ? <Sparkline points={points} color={color} /> : <div className="flex h-[3.5rem] items-center justify-center text-[0.75rem] text-[#4d5364]">无历史点</div>}
              <div className="mt-2 flex items-center justify-between gap-2 text-[0.75rem]">
                <span className="font-mono text-[#b0b5c0]">{last ? fmt(last.value, def.unit) : '—'}</span>
                <span className="text-[#4d5364]">{points.length.toLocaleString()} 点 · {last?.date ?? '—'}</span>
              </div>
            </button>
          );
        })}
      </div>

      <section className="rounded-[5px] border border-[#1a1d26] bg-[#0f1118] p-3">
        <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">快照数据（仅最新值，无历史曲线）</h3>
        <p className="mt-1 text-[0.75rem] text-[#636878]">这些数据是单时点文件/事件/截面，没有可回溯的时间序列；不画折线，避免伪造走势。</p>
        <div className="mt-2 grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
          {(catalog.data?.snapshots ?? []).map((s) => {
            const snap = snapshots.data?.snapshots?.[s.id] as { available?: boolean; asOf?: string } | undefined;
            return (
              <div key={s.id} className="flex justify-between gap-2 border-b border-[#151823] py-1.5 text-[0.75rem]">
                <span className="min-w-0 truncate text-[#b0b5c0]" title={s.id}>{s.label}</span>
                <span className="shrink-0 text-[#4d5364]">{snap?.available === false ? '不可得' : snap?.asOf ?? '最新'}</span>
              </div>
            );
          })}
        </div>
      </section>

      {selectedDef && selectedBundle && (
        <Detail def={selectedDef} bundle={selectedBundle} onClose={() => setSelectedId(null)} />
      )}
    </div>
  );
}
