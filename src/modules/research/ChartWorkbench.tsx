/**
 * 研究：以叠加图为中心的三栏工作台。
 *
 * 默认只做一件事：把用户选的序列放到同一张图、同一时间轴上，看原始走势。
 * 归一化、Z-score、相关性都在「高级」里，由用户主动开启。
 * 状态（序列、区间、开关）写进 URL，刷新和前进后退都不会丢。
 */
import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import type { ChartRange } from '../../app/router';
import { useCatalog, useSeries } from '../../core/data/hooks';
import { buildAxis, alignToAxis } from '../../core/analysis/series';
import { OverlayChart } from '../../core/charts/OverlayChart';
import { useResearchViewStore, dueResearchViews, type ResearchView } from '../../stores/useResearchViewStore';
import { useAiContextStore } from '../../stores/useAiContextStore';
import { BacktestPanel } from './BacktestPanel';
import { StockScreenerPanel } from './StockScreenerPanel';
import { StrategyCenter } from './StrategyCenter';
import { Button, Empty, Field, PageHeader, Panel, Pill, inputCls } from '../../shared/ui';

const PALETTE = ['#4078ff', '#20c4d8', '#f59e4b', '#0ca678', '#9b6efb', '#e5484d', '#f7d44c', '#ff922b'];
const MAX_LINES = 6;

const RANGES: Array<{ id: ChartRange; label: string; points: number }> = [
  { id: '1y', label: '1 年', points: 260 },
  { id: '3y', label: '3 年', points: 780 },
  { id: '5y', label: '5 年', points: 1300 },
  { id: 'max', label: '全部', points: 100000 },
];

const PRESETS: Array<{ label: string; note: string; ids: string[] }> = [
  { label: '利率 × 成长', note: '实际利率与纳指/标普：看估值分母', ids: ['fred:DFII10', 'yahoo:^IXIC', 'yahoo:^GSPC'] },
  { label: '信用 × 波动', note: 'HY OAS 与 VIX：谁先定价风险', ids: ['fred:BAMLH0A0HYM2', 'fred:VIXCLS', 'fred:BAMLC0A0CM'] },
  { label: '美元 × 黄金', note: '美元与黄金：实际利率的镜像', ids: ['yahoo:DX-Y.NYB', 'yahoo:GC=F'] },
  { label: 'A 股风格', note: '沪深300 / 创业板 / 科创50', ids: ['cn:index:sh000300', 'cn:index:sz399006', 'cn:index:sh000688'] },
  { label: '流动性管道', note: 'RRP、准备金与标普', ids: ['fred:RRPONTSYD', 'fred:WRESBAL', 'yahoo:^GSPC'] },
];

interface SeriesDef {
  id: string;
  label: string;
  source: string;
  dataset: string;
  market: string;
  freq: string;
  unit?: string;
  caliber?: string;
  first?: string | null;
  last?: string | null;
  points?: number;
  latest?: number | null;
}

function hashColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function pearson(a: number[], b: number[]): number | null {
  if (a.length !== b.length || a.length < 8) return null;
  const ma = a.reduce((s, v) => s + v, 0) / a.length;
  const mb = b.reduce((s, v) => s + v, 0) / b.length;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  if (da <= 0 || db <= 0) return null;
  return num / Math.sqrt(da * db);
}

/** 用变化率算相关，避免水平值趋势造成的虚假高相关。 */
function corrOf(a: Array<{ date: string; value: number }>, b: Array<{ date: string; value: number }>, window = 60): number | null {
  const bm = new Map(b.map((p) => [p.date, p.value]));
  const dates: string[] = [];
  const av: number[] = [];
  const bv: number[] = [];
  for (const p of a) {
    const other = bm.get(p.date);
    if (other == null || !Number.isFinite(p.value) || !Number.isFinite(other)) continue;
    dates.push(p.date);
    av.push(p.value);
    bv.push(other);
  }
  if (dates.length < 20) return null;
  const ra: number[] = [];
  const rb: number[] = [];
  for (let i = 1; i < dates.length; i++) {
    if (av[i - 1] === 0 || bv[i - 1] === 0) continue;
    ra.push(av[i] / av[i - 1] - 1);
    rb.push(bv[i] / bv[i - 1] - 1);
  }
  const n = Math.min(window, ra.length);
  return pearson(ra.slice(-n), rb.slice(-n));
}

function statsOf(points: Array<{ date: string; value: number }>) {
  if (!points.length) return { latest: null, date: null };
  return {
    latest: Number(points[points.length - 1].value),
    date: points[points.length - 1].date,
  };
}

export function ChartWorkbench() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const market = useAppStore((s) => s.market);
  const catalog = useCatalog();
  const views = useResearchViewStore((s) => s.views);
  const loadViews = useResearchViewStore((s) => s.load);
  const saveView = useResearchViewStore((s) => s.save);
  const removeView = useResearchViewStore((s) => s.remove);
  const setAiContext = useAiContextStore((s) => s.set);

  const [selected, setSelected] = useState<string[]>(route.chartIds);
  const [range, setRange] = useState<ChartRange>(route.chartRange);
  const [normalize, setNormalize] = useState(route.chartNorm);
  const [zScore, setZScore] = useState(route.chartZ);
  const [showCorr, setShowCorr] = useState(route.chartCorr);
  const [query, setQuery] = useState('');
  const [onlyHistory, setOnlyHistory] = useState(true);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveNote, setSaveNote] = useState('');
  const [form, setForm] = useState({
    name: '',
    hypothesis: '',
    support: '',
    against: '',
    trigger: '',
    invalidation: '',
    reviewAt: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10),
  });

  useEffect(() => {
    void loadViews();
  }, [loadViews]);

  // 从今日异常/数据页跳进来时，用 URL 里的上下文覆盖本地状态。
  const routeKey = `${route.chartIds.join('|')}::${route.chartRange}::${route.chartNorm}::${route.chartZ}::${route.chartCorr}`;
  useEffect(() => {
    setSelected(route.chartIds);
    setRange(route.chartRange);
    setNormalize(route.chartNorm);
    setZScore(route.chartZ);
    setShowCorr(route.chartCorr);
  }, [routeKey]);

  const series = useSeries(selected, range, selected.length > 0);

  const allSources = useMemo(() => (catalog.data?.sources ?? []) as SeriesDef[], [catalog.data]);
  const defs = useMemo(() => new Map(allSources.map((d) => [d.id, d])), [allSources]);
  const bundles = series.data?.series ?? [];
  const pointsMap = useMemo(() => {
    const map = new Map<string, Array<{ date: string; value: number }>>();
    for (const bundle of bundles) map.set(bundle.id, bundle.points ?? []);
    return map;
  }, [bundles]);

  const axis = useMemo(() => {
    const cfg = RANGES.find((r) => r.id === range) ?? RANGES[0];
    return buildAxis(selected.map((id) => pointsMap.get(id) ?? []), cfg.points);
  }, [selected, pointsMap, range]);

  const chartSeries = useMemo(() => {
    return selected
      .map((id) => {
        const def = defs.get(id);
        const points = pointsMap.get(id) ?? [];
        const raw = alignToAxis(points, axis, 'value');
        const usable = raw.filter((v): v is number => v != null);
        let values = raw;
        if (zScore && usable.length >= 20) {
          const mean = usable.reduce((s, v) => s + v, 0) / usable.length;
          const sd = Math.sqrt(usable.reduce((s, v) => s + (v - mean) ** 2, 0) / (usable.length - 1));
          values = raw.map((v) => (v == null || sd === 0 ? null : (v - mean) / sd));
        } else if (normalize && usable.length) {
          const base = usable[0];
          values = raw.map((v) => (v == null || base === 0 ? null : (v / base) * 100));
        }
        return {
          id,
          label: `${def?.label ?? id}${def?.unit ? `（${def.unit}）` : ''}`,
          values,
          color: hashColor(id),
          dash: 'solid' as const,
        };
      })
      .filter((s) => s.values.some((v) => v != null));
  }, [selected, defs, pointsMap, axis, normalize, zScore]);

  const missing = useMemo(
    () =>
      selected
        .map((id) => {
          const bundle = bundles.find((b) => b.id === id);
          const def = defs.get(id);
          if (!bundle) return { id, label: def?.label ?? id, reason: series.isLoading ? '正在读取…' : '请求未返回该序列' };
          if (!bundle.points?.length) {
            const reason = bundle.meta?.missing?.length ? bundle.meta.missing.join('；') : '本地历史库没有数据点';
            return { id, label: def?.label ?? id, reason };
          }
          return null;
        })
        .filter((x): x is { id: string; label: string; reason: string } => Boolean(x)),
    [selected, bundles, defs, series.isLoading],
  );

  const units = new Set(selected.map((id) => defs.get(id)?.unit).filter(Boolean));
  const mixedUnits = units.size > 1 && !normalize && !zScore;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = allSources.filter((d) => {
      if (onlyHistory && !(d.points && d.points > 0)) return false;
      if (!q) return true;
      return d.label.toLowerCase().includes(q) || d.id.toLowerCase().includes(q) || d.dataset.toLowerCase().includes(q);
    });
    return list
      .sort((a, b) => {
        const aq = a.label.toLowerCase().startsWith(q) || a.id.toLowerCase().startsWith(q) ? 1 : 0;
        const bq = b.label.toLowerCase().startsWith(q) || b.id.toLowerCase().startsWith(q) ? 1 : 0;
        return bq - aq || a.label.localeCompare(b.label);
      })
      .slice(0, 60);
  }, [allSources, query, onlyHistory]);

  function commit(patch: { ids?: string[]; range?: ChartRange; norm?: boolean; z?: boolean; corr?: boolean }) {
    const ids = patch.ids ?? selected;
    const nextRange = patch.range ?? range;
    const nextNorm = patch.norm ?? normalize;
    const nextZ = patch.z ?? zScore;
    const nextCorr = patch.corr ?? showCorr;
    navigate({
      page: 'research',
      chartIds: ids,
      chartRange: nextRange,
      chartNorm: nextNorm,
      chartZ: nextZ,
      chartCorr: nextCorr,
    });
  }

  function add(id: string) {
    if (selected.includes(id) || selected.length >= MAX_LINES) return;
    const next = [...selected, id];
    setSelected(next);
    commit({ ids: next });
  }

  function remove(id: string) {
    const next = selected.filter((x) => x !== id);
    setSelected(next);
    commit({ ids: next });
  }

  function applyPreset(ids: string[]) {
    setSelected(ids);
    commit({ ids });
  }

  async function saveCurrent() {
    if (!form.name.trim() || !selected.length) return;
    await saveView({
      name: form.name.trim(),
      hypothesis: form.hypothesis,
      support: form.support,
      against: form.against,
      trigger: form.trigger,
      invalidation: form.invalidation,
      reviewAt: form.reviewAt,
      ids: selected,
      range,
      normalize,
      z: zScore,
      corr: showCorr,
    });
    setSaveNote('研究视图已保存到本机工作区');
    setForm({ ...form, name: '' });
  }

  function loadSaved(view: ResearchView) {
    setSelected(view.ids);
    setRange(view.range);
    setNormalize(view.normalize);
    setZScore(view.z);
    setShowCorr(view.corr);
    commit({ ids: view.ids, range: view.range, norm: view.normalize, z: view.z, corr: view.corr });
    setSaveNote(`已载入视图「${view.name}」`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function exportCsv() {
    if (!axis.length || !selected.length) return;
    const rows: string[] = [];
    rows.push(['date', ...selected.map((id) => `"${(defs.get(id)?.label ?? id).replace(/"/g, '""')}"`)].join(','));
    const aligned = selected.map((id) => alignToAxis(pointsMap.get(id) ?? [], axis, 'value'));
    axis.forEach((date, i) => {
      rows.push([date, ...aligned.map((arr) => (arr[i] == null ? '' : String(arr[i])))].join(','));
    });
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `marvis-research-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const due = dueResearchViews(views);

  useEffect(() => {
    const lines = [
      `区间 ${range}；模式 ${zScore ? 'Z-score' : normalize ? '归一化（起点=100）' : '原始值'}；共同交易日 ${axis.length} 个。`,
      ...selected.map((id) => {
        const def = defs.get(id);
        const stats = statsOf(pointsMap.get(id) ?? []);
        const bundle = bundles.find((b) => b.id === id);
        return `序列：${def?.label ?? id}（${id}）最新 ${stats.latest == null ? '缺' : stats.latest.toFixed(2)} ${def?.unit ?? ''}，数据日期 ${stats.date ?? '—'}，来源 ${bundle?.meta?.source ?? def?.source ?? '—'}，覆盖 ${def?.first ?? '—'} → ${def?.last ?? '—'}`;
      }),
      missing.length ? `未取到：${missing.map((m) => `${m.label}（${m.reason}）`).join('；')}` : '所选序列均有数据。',
      '相关性是变化率相关，不代表因果；若为原始值同图，单位不同不能直接比较幅度。',
    ];
    setAiContext({
      page: 'research',
      label: '研究工作台',
      asOf: series.data?.meta?.asOf ?? undefined,
      lines,
      evidenceIds: selected,
    });
  }, [selected, range, normalize, zScore, defs, pointsMap, missing, axis.length, bundles, series.data?.meta?.asOf, setAiContext]);

  return (
    <div className="space-y-4 p-4">
      <PageHeader
        title="研究 · 把多条线放到同一张图"
        question="先看原始走势，再决定是否需要归一化、Z-score 或相关性。每一条未取到的线都会点名，不插值、不补零。"
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={selected.length ? 'info' : 'neutral'}>已选 {selected.length}/{MAX_LINES}</Pill>
            <Button onClick={exportCsv} disabled={!selected.length}>导出 CSV</Button>
            <Button tone="primary" onClick={() => setSaveOpen((v) => !v)} disabled={!selected.length}>{saveOpen ? '收起保存' : '保存研究视图'}</Button>
          </div>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[19rem_minmax(0,1fr)_21rem]">
        {/* 左：序列搜索 */}
        <Panel title="序列搜索" subtitle="135 条已登记序列；点「加入」放进同图，最多 6 条。" bodyClassName="p-3">
          <input className={inputCls} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索指标名 / id / 数据域" />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1 text-[0.75rem] text-[#8b91a1]">
              <input type="checkbox" checked={onlyHistory} onChange={(e) => setOnlyHistory(e.target.checked)} />
              只看有历史
            </label>
            <span className="text-[0.75rem] text-[#6b7180]">{filtered.length} 项</span>
          </div>

          <div className="mt-2 flex flex-wrap gap-1">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                onClick={() => applyPreset(p.ids)}
                title={p.note}
                className="rounded border border-[#2a3040] px-2 py-1 text-[0.75rem] text-[#aeb4c2] hover:border-[#4078ff] hover:text-[#e4e8f0]"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="mt-2 max-h-[36rem] space-y-1 overflow-y-auto pr-1">
            {filtered.map((d) => {
              const on = selected.includes(d.id);
              return (
                <div key={d.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] px-2 py-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[0.8125rem] text-[#d8dce6]" title={d.label}>{d.label}</div>
                      <div className="truncate font-mono text-[0.75rem] text-[#6b7180]" title={d.id}>{d.id}</div>
                      <div className="text-[0.75rem] text-[#6b7180]">
                        {d.freq} · {d.source} · {d.points ?? 0} 点
                      </div>
                    </div>
                    <button
                      onClick={() => (on ? remove(d.id) : add(d.id))}
                      disabled={!on && selected.length >= MAX_LINES}
                      className={`shrink-0 rounded border px-2 py-0.5 text-[0.75rem] ${
                        on ? 'border-[#0ca678]/40 text-[#3dd9a4]' : 'border-[#2a3040] text-[#8fb0ff] disabled:opacity-40'
                      }`}
                    >
                      {on ? '移除' : '加入'}
                    </button>
                  </div>
                </div>
              );
            })}
            {filtered.length === 0 && <Empty>没有匹配的序列。</Empty>}
          </div>
        </Panel>

        {/* 中：图 */}
        <div className="min-w-0 space-y-4">
          <Panel
            title="同图走势"
            subtitle={`${axis.length} 个共同交易日 · 数据日期 ${series.data?.meta?.asOf ?? '—'} · 来源 ${series.data?.meta?.source ?? '—'}`}
            actions={
              <div className="flex flex-wrap items-center gap-1">
                {RANGES.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => { setRange(r.id); commit({ range: r.id }); }}
                    className={`rounded px-2 py-1 text-[0.75rem] ${range === r.id ? 'bg-[#4078ff] text-white' : 'border border-[#2a3040] text-[#aeb4c2]'}`}
                  >
                    {r.label}
                  </button>
                ))}
                <span className="mx-1 text-[#2a3040]">|</span>
                <button
                  onClick={() => { setNormalize(!normalize); setZScore(false); commit({ norm: !normalize, z: false }); }}
                  className={`rounded px-2 py-1 text-[0.75rem] ${normalize ? 'bg-[#4078ff] text-white' : 'border border-[#2a3040] text-[#aeb4c2]'}`}
                  title="以区间起点为 100 重定基"
                >
                  归一化比较
                </button>
                <button
                  onClick={() => { setZScore(!zScore); setNormalize(false); commit({ z: !zScore, norm: false }); }}
                  className={`rounded px-2 py-1 text-[0.75rem] ${zScore ? 'bg-[#4078ff] text-white' : 'border border-[#2a3040] text-[#aeb4c2]'}`}
                  title="高级：滚动标准分，便于横向比较波动"
                >
                  Z-score（高级）
                </button>
                <button
                  onClick={() => { setShowCorr(!showCorr); commit({ corr: !showCorr }); }}
                  className={`rounded px-2 py-1 text-[0.75rem] ${showCorr ? 'bg-[#4078ff] text-white' : 'border border-[#2a3040] text-[#aeb4c2]'}`}
                  title="高级：变化率相关，不拿水平值硬算"
                >
                  相关性（高级）
                </button>
              </div>
            }
          >
            {selected.length === 0 ? (
              <Empty>
                从左侧搜索并「加入」任意序列，或用上方的预设开始。也可以从今日页的异常 / 数据页的序列卡片一键带过来。
              </Empty>
            ) : series.isLoading ? (
              <Empty>正在读取 {selected.length} 条序列…</Empty>
            ) : chartSeries.length === 0 ? (
              <Empty>所选序列在当前区间都没有数据点。</Empty>
            ) : (
              <>
                <OverlayChart
                  dates={axis}
                  series={chartSeries}
                  height="24rem"
                  yLabel={zScore ? 'Z-score（跨序列统一纵轴）' : normalize ? '起点 = 100（归一化）' : '原始值（单位见序列名）'}
                  emptyText="所选序列没有共同日期"
                />
                {mixedUnits && (
                  <p className="mt-1 text-[0.75rem] leading-relaxed text-[#f7b267]">
                    所选序列单位不同（{[...units].join('、')}）。原始值同轴时，数值小的序列可能被压扁；需要横向比较请主动开启「归一化比较」。
                  </p>
                )}
                {missing.length > 0 && (
                  <p className="mt-1 text-[0.75rem] leading-relaxed text-[#f7b267]">
                    未画入图中的线：{missing.map((m) => `${m.label}（${m.reason}）`).join('；')}
                  </p>
                )}
              </>
            )}
          </Panel>

          {showCorr && selected.length >= 2 && (
            <Panel title="相关性（变化率，60 个观测）" subtitle="价格用涨跌幅，利率/利差同样用变化率；样本不足写「—」，不强行给数。">
              <CorrMatrix selected={selected} pointsMap={pointsMap} defs={defs} />
            </Panel>
          )}

          <Panel title="数据点与口径" subtitle="每行都给出最新值、数据日期、来源与覆盖区间；导出 CSV 按共同交易日对齐。">
            {selected.length === 0 ? (
              <Empty>还没有选择序列。</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[46rem] border-collapse text-[0.8125rem]">
                  <thead>
                    <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                      <th className="py-1.5 pr-3 font-normal">序列</th>
                      <th className="py-1.5 pr-3 text-right font-normal">最新</th>
                      <th className="py-1.5 pr-3 font-normal">数据日期</th>
                      <th className="py-1.5 pr-3 font-normal">来源</th>
                      <th className="py-1.5 pr-3 font-normal">覆盖</th>
                      <th className="py-1.5 font-normal">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.map((id) => {
                      const def = defs.get(id);
                      const stats = statsOf(pointsMap.get(id) ?? []);
                      const bundle = bundles.find((b) => b.id === id);
                      return (
                        <tr key={id} className="border-b border-[#151823] last:border-0">
                          <td className="py-1.5 pr-3">
                            <div className="text-[#d8dce6]">{def?.label ?? id}</div>
                            <div className="font-mono text-[0.75rem] text-[#6b7180]">{id}</div>
                          </td>
                          <td className="py-1.5 pr-3 text-right font-mono text-[#e4e8f0]">
                            {stats.latest == null ? '缺' : stats.latest.toFixed(2)}
                            {def?.unit ? <span className="ml-1 text-[0.75rem] text-[#7b8192]">{def.unit}</span> : null}
                          </td>
                          <td className="py-1.5 pr-3 font-mono text-[0.75rem] text-[#8b91a1]">{stats.date ?? '—'}</td>
                          <td className="py-1.5 pr-3 text-[0.75rem] text-[#8b91a1]">{bundle?.meta?.source ?? def?.source ?? '—'}</td>
                          <td className="py-1.5 pr-3 font-mono text-[0.75rem] text-[#8b91a1]">{def?.first ?? '—'} → {def?.last ?? '—'}</td>
                          <td className="py-1.5">
                            <div className="flex gap-1">
                              <Button tone="ghost" onClick={() => { setSelected([id]); commit({ ids: [id] }); }}>仅看这条</Button>
                              <Button tone="ghost" onClick={() => remove(id)}>移除</Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {selected.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-[0.75rem] text-[#8fb0ff]">查看最近 12 个共同交易日的数据点</summary>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[40rem] border-collapse text-[0.75rem]">
                    <thead>
                      <tr className="border-b border-[#2a3040] text-left text-[#7b8192]">
                        <th className="py-1 pr-2 font-normal">日期</th>
                        {selected.map((id) => (
                          <th key={id} className="py-1 pr-2 text-right font-normal">{defs.get(id)?.label ?? id}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {axis.slice(-12).map((date, idx) => {
                        const globalIdx = axis.length - Math.min(12, axis.length) + idx;
                        return (
                          <tr key={date} className="border-b border-[#151823]">
                            <td className="py-1 pr-2 font-mono text-[#8b91a1]">{date}</td>
                            {selected.map((id) => {
                              const values = alignToAxis(pointsMap.get(id) ?? [], axis, 'value');
                              const v = values[globalIdx];
                              return <td key={id} className="py-1 pr-2 text-right font-mono text-[#aeb4c2]">{v == null ? '缺' : v.toFixed(2)}</td>;
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
            <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
              同图只使用真实共同交易日；节假日单点缺口最多连 2 个，不做长段插值。保存研究视图会同时记住序列、区间与图表开关。
            </p>
          </Panel>
        </div>

        {/* 右：已选与保存 */}
        <div className="space-y-4">
          <Panel title="已选序列" subtitle="点颜色胶囊可移除；图例本身也能点击隐藏/显示。">
            {selected.length === 0 ? (
              <Empty>还没有选择。</Empty>
            ) : (
              <div className="space-y-1.5">
                {selected.map((id) => {
                  const def = defs.get(id);
                  const stats = statsOf(pointsMap.get(id) ?? []);
                  return (
                    <div key={id} className="flex items-start justify-between gap-2 rounded border border-[#1a1d26] bg-[#0b0d13] px-2 py-1.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: hashColor(id) }} />
                          <span className="truncate text-[0.8125rem] text-[#d8dce6]" title={def?.label}>{def?.label ?? id}</span>
                        </div>
                        <div className="mt-0.5 text-[0.75rem] text-[#7b8192]">
                          最新 {stats.latest == null ? '缺' : stats.latest.toFixed(2)} · {stats.date ?? '—'}
                        </div>
                      </div>
                      <button onClick={() => remove(id)} className="shrink-0 text-[0.75rem] text-[#8fb0ff] hover:text-[#ff7b80]">移除</button>
                    </div>
                  );
                })}
                {!series.isFetching && missing.length > 0 && (
                  <p className="text-[0.75rem] text-[#f7b267]">有 {missing.length} 条未取到，已在图下点名。</p>
                )}
              </div>
            )}
          </Panel>

          {saveOpen && (
            <Panel title="保存研究视图" subtitle="把假设、支持/反对证据、触发与失效条件一起保存，到期在今日页或组合页复查。">
              <div className="space-y-2">
                <Field label="视图名称"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="例如：实际利率主导成长股" /></Field>
                <Field label="假设"><input className={inputCls} value={form.hypothesis} onChange={(e) => setForm({ ...form, hypothesis: e.target.value })} placeholder="一句话写出你认为的因果链" /></Field>
                <Field label="支持指标"><input className={inputCls} value={form.support} onChange={(e) => setForm({ ...form, support: e.target.value })} placeholder="哪些线支持这个假设" /></Field>
                <Field label="反对指标"><input className={inputCls} value={form.against} onChange={(e) => setForm({ ...form, against: e.target.value })} placeholder="哪些线可能证伪" /></Field>
                <Field label="触发条件"><input className={inputCls} value={form.trigger} onChange={(e) => setForm({ ...form, trigger: e.target.value })} /></Field>
                <Field label="失效条件"><input className={inputCls} value={form.invalidation} onChange={(e) => setForm({ ...form, invalidation: e.target.value })} /></Field>
                <Field label="复查日期"><input type="date" className={inputCls} value={form.reviewAt} onChange={(e) => setForm({ ...form, reviewAt: e.target.value })} /></Field>
                <Button tone="primary" onClick={() => void saveCurrent()} disabled={!form.name.trim() || !selected.length}>保存</Button>
                {saveNote && <p className="text-[0.75rem] text-[#3dd9a4]">{saveNote}</p>}
              </div>
            </Panel>
          )}

          <Panel title="已保存视图" subtitle={`${views.length} 个${due.length ? ` · ${due.length} 个到期复查` : ''}`}>
            {views.length === 0 ? (
              <Empty>还没有保存。先选几条线，再写下假设与失效条件。</Empty>
            ) : (
              <div className="space-y-2">
                {views.map((v) => (
                  <div key={v.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] px-2.5 py-2">
                    <div className="flex items-start justify-between gap-2">
                      <button onClick={() => loadSaved(v)} className="min-w-0 text-left text-[0.8125rem] text-[#d8dce6] hover:text-[#8fb0ff]">{v.name}</button>
                      {v.reviewAt && v.reviewAt <= new Date().toISOString().slice(0, 10) && <Pill tone="warn">复查</Pill>}
                    </div>
                    {v.hypothesis && <p className="mt-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">{v.hypothesis}</p>}
                    <div className="mt-1 text-[0.75rem] text-[#6b7180]">{v.ids.length} 条 · {v.range} · 复查 {v.reviewAt || '未设'}</div>
                    <div className="mt-1 flex gap-1">
                      <Button tone="ghost" onClick={() => loadSaved(v)}>载入</Button>
                      <Button tone="ghost" onClick={() => void removeView(v.id)}>删除</Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>

      <StrategyCenter market={market} />
      <div id="backtest-panel">
        <BacktestPanel defaultSeriesId={selected[0]} />
      </div>
      <div id="stock-screener">
        <StockScreenerPanel />
      </div>
    </div>
  );
}

function CorrMatrix({
  selected,
  pointsMap,
  defs,
}: {
  selected: string[];
  pointsMap: Map<string, Array<{ date: string; value: number }>>;
  defs: Map<string, SeriesDef>;
}) {
  const pairs = useMemo(() => {
    const out: Array<{ a: string; b: string; v: number | null }> = [];
    for (let i = 0; i < selected.length; i++) {
      for (let j = i + 1; j < selected.length; j++) {
        out.push({
          a: selected[i],
          b: selected[j],
          v: corrOf(pointsMap.get(selected[i]) ?? [], pointsMap.get(selected[j]) ?? [], 60),
        });
      }
    }
    return out;
  }, [selected, pointsMap]);

  return (
    <div className="space-y-2">
      {pairs.map((p) => (
        <div key={`${p.a}-${p.b}`} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#151823] py-1.5 last:border-0">
          <span className="text-[0.8125rem] text-[#aeb4c2]">
            {defs.get(p.a)?.label ?? p.a} ↔ {defs.get(p.b)?.label ?? p.b}
          </span>
          <span className={`font-mono text-[0.8125rem] ${p.v == null ? 'text-[#7b8192]' : p.v > 0.3 ? 'text-[#ff7b80]' : p.v < -0.3 ? 'text-[#3dd9a4]' : 'text-[#aeb4c2]'}`}>
            {p.v == null ? '样本不足' : p.v.toFixed(2)}
          </span>
        </div>
      ))}
      <p className="text-[0.75rem] leading-relaxed text-[#6b7180]">
        相关用共同交易日的变化率计算，窗口 60 个观测；负相关不代表因果，正相关也可能来自共同驱动。样本不足时不显示数字。
      </p>
    </div>
  );
}
