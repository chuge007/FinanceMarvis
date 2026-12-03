/**
 * 数据：序列目录、走势卡片、来源健康、配置与备份。
 *
 * 四件事分开：看有哪些数据、看历史长什么样、看数据是否可信、看本机配置与恢复。
 * 走势卡片只按当前页加载有限区间；只有用户点开大图才读取单条序列的完整历史。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { useCatalog, useHealth, useSeries } from '../../core/data/hooks';
import { buildAxis, alignToAxis } from '../../core/analysis/series';
import { factChange, factValue } from '../../core/market/facts';
import { OverlayChart } from '../../core/charts/OverlayChart';
import { usePortfolioStore } from '../../stores/usePortfolioStore';
import { useDecisionStore } from '../../stores/useDecisionStore';
import { useResearchViewStore } from '../../stores/useResearchViewStore';
import { useAiContextStore } from '../../stores/useAiContextStore';
import { deleteWorkspace, exportWorkspace, importWorkspace, listWorkspace, verifyBackup, workspaceStorageNote, type WorkspaceItem } from '../../services/workspace';
import { SettingsPage } from '../settings/SettingsPage';
import { Button, Empty, MiniSpark, PageHeader, Panel, Pill, inputCls } from '../../shared/ui';

type DataTab = 'series' | 'cards' | 'health' | 'advanced';

const TABS: Array<{ id: DataTab; label: string; hint: string }> = [
  { id: 'series', label: '序列目录', hint: '名称、市场、频率、来源、最新值、历史覆盖' },
  { id: 'cards', label: '走势卡片', hint: '每个子项一张历史预览；大图按需加载完整历史' },
  { id: 'health', label: '数据源与健康', hint: '主备源、失败原因、覆盖、最近抓取' },
  { id: 'advanced', label: '配置与备份', hint: 'Key、代理、导入导出、高级诊断' },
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

function fmtLatest(d: SeriesDef): string {
  if (d.latest == null) return '缺';
  const digits = Math.abs(d.latest) >= 1000 ? 0 : Math.abs(d.latest) >= 10 ? 2 : 4;
  const suffix = d.unit === '%' ? '%' : d.unit === 'pt' || d.unit === 'idx' || !d.unit ? '' : ` ${d.unit}`;
  return `${d.latest.toLocaleString('en-US', { maximumFractionDigits: digits })}${suffix}`;
}

export function DataPage() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const openResearch = useAppStore((s) => s.openResearch);
  const catalog = useCatalog();
  const tab = (route.dataTab as DataTab) ?? 'series';
  const setAiContext = useAiContextStore((s) => s.set);

  const sources = (catalog.data?.sources ?? []) as SeriesDef[];
  const snapshots = catalog.data?.snapshots ?? [];
  const [query, setQuery] = useState('');
  const [source, setSource] = useState('');
  const [dataset, setDataset] = useState('');
  const [onlyHistory, setOnlyHistory] = useState(true);
  const [detailId, setDetailId] = useState<string | null>(null);

  const sourceOptions = useMemo(() => [...new Set(sources.map((s) => s.source))].sort(), [sources]);
  const datasetOptions = useMemo(() => [...new Set(sources.map((s) => s.dataset))].sort(), [sources]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sources.filter((d) => {
      const hasHistory = (d.points ?? 0) > 0;
      return (
        (!q || d.label.toLowerCase().includes(q) || d.id.toLowerCase().includes(q) || d.dataset.toLowerCase().includes(q)) &&
        (!source || d.source === source) &&
        (!dataset || d.dataset === dataset) &&
        (!onlyHistory || hasHistory)
      );
    });
  }, [sources, query, source, dataset, onlyHistory]);

  useEffect(() => {
    const noHistory = sources.filter((d) => !(d.points && d.points > 0));
    setAiContext({
      page: 'data',
      label: `数据 · ${tab === 'series' ? '序列目录' : tab === 'cards' ? '走势卡片' : tab === 'health' ? '数据源健康' : '配置与备份'}`,
      asOf: catalog.data?.meta?.asOf ?? undefined,
      lines: [
        `已登记序列 ${sources.length} 条，其中有历史 ${sources.length - noHistory.length} 条，无历史 ${noHistory.length} 条；快照 ${snapshots.length} 个。`,
        `当前筛选后 ${filtered.length} 条${query ? `（搜索“${query}”）` : ''}。`,
        noHistory.length ? `无历史序列：${noHistory.slice(0, 12).map((d) => d.id).join('、')}${noHistory.length > 12 ? '…' : ''}` : '所有已登记序列都有历史点。',
        '数据页不生成市场结论；只能说明有哪些序列、覆盖区间与来源。',
      ],
      evidenceIds: sources.slice(0, 24).map((d) => d.id),
    });
  }, [sources, snapshots.length, tab, filtered.length, query, catalog.data?.meta?.asOf, setAiContext]);

  return (
    <div className="space-y-4 p-4">
      <PageHeader
        title="数据 · 从哪来，是否完整可信"
        question="所有序列、快照与来源状态都在这里。卡片预览是明确标注的抽样；只有点开大图才读取单条完整历史。"
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="info">{sources.length} 条序列</Pill>
            <Pill tone="neutral">{snapshots.length} 个快照</Pill>
            <Pill tone="neutral">{workspaceStorageNote()}</Pill>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-1 border-b border-[#1a1d26] pb-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => navigate({ page: 'data', dataTab: t.id })}
            title={t.hint}
            className={`rounded px-3 py-1.5 text-[0.8125rem] transition-colors ${
              tab === t.id ? 'bg-[#4078ff] text-white' : 'text-[#aeb4c2] hover:bg-[rgba(255,255,255,0.04)] hover:text-[#e4e8f0]'
            }`}
          >
            {t.label}
          </button>
        ))}
        <span className="ml-2 text-[0.75rem] text-[#7b8192]">{TABS.find((t) => t.id === tab)?.hint}</span>
      </div>

      {tab === 'series' && (
        <>
          <Panel bodyClassName="p-3">
            <div className="flex flex-wrap items-center gap-2">
              <input className={`${inputCls} min-w-[16rem] flex-1`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索名称 / id / 数据域" />
              <select className={inputCls + ' w-auto'} value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">全部来源</option>
                {sourceOptions.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select className={inputCls + ' w-auto'} value={dataset} onChange={(e) => setDataset(e.target.value)}>
                <option value="">全部数据集</option>
                {datasetOptions.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <label className="flex items-center gap-1 text-[0.8125rem] text-[#aeb4c2]">
                <input type="checkbox" checked={onlyHistory} onChange={(e) => setOnlyHistory(e.target.checked)} />
                只看有历史
              </label>
              <span className="text-[0.75rem] text-[#7b8192]">{filtered.length} 项</span>
            </div>
          </Panel>

          <Panel title="序列目录" subtitle="每行都可以加入研究图或查看大图；最新值来自本地历史库。">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[58rem] border-collapse text-[0.8125rem]">
                <thead>
                  <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                    <th className="py-1.5 pr-3 font-normal">名称</th>
                    <th className="py-1.5 pr-3 font-normal">市场 / 频率</th>
                    <th className="py-1.5 pr-3 font-normal">来源</th>
                    <th className="py-1.5 pr-3 text-right font-normal">最新</th>
                    <th className="py-1.5 pr-3 font-normal">历史覆盖</th>
                    <th className="py-1.5 font-normal">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((d) => (
                    <tr key={d.id} className="border-b border-[#151823] last:border-0 hover:bg-[rgba(255,255,255,0.02)]">
                      <td className="py-2 pr-3">
                        <div className="max-w-[22rem] truncate text-[#d8dce6]" title={d.label}>{d.label}</div>
                        <div className="max-w-[22rem] truncate font-mono text-[0.75rem] text-[#6b7180]" title={d.id}>{d.id}</div>
                      </td>
                      <td className="py-2 pr-3 text-[0.75rem] text-[#8b91a1]">{d.market || '—'} · {d.freq || '—'}</td>
                      <td className="py-2 pr-3 text-[0.75rem] text-[#8b91a1]">{d.source}</td>
                      <td className="py-2 pr-3 text-right font-mono text-[#e4e8f0]">{fmtLatest(d)}</td>
                      <td className="py-2 pr-3 font-mono text-[0.75rem] text-[#8b91a1]">
                        {d.first ?? '—'} → {d.last ?? '—'}
                        <div className="text-[#6b7180]">{d.points ?? 0} 点</div>
                      </td>
                      <td className="py-2">
                        <div className="flex flex-wrap gap-1">
                          <Button tone="ghost" onClick={() => openResearch([d.id], '3y')}>加入研究</Button>
                          <Button tone="ghost" onClick={() => setDetailId(d.id)}>大图</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filtered.length === 0 && <Empty>没有匹配的序列。</Empty>}
          </Panel>

          <Panel title="快照数据" subtitle="单时点文件/事件/截面，没有可回溯的时间序列；不画折线，避免伪造走势。">
            <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
              {snapshots.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2 border-b border-[#151823] py-1.5 text-[0.75rem]">
                  <span className="min-w-0 truncate text-[#aeb4c2]" title={s.id}>{s.label}</span>
                  <span className="shrink-0 font-mono text-[#6b7180]">{s.source}</span>
                </div>
              ))}
            </div>
          </Panel>
        </>
      )}

      {tab === 'cards' && <CardsView sources={filtered} onDetail={setDetailId} onResearch={(id) => openResearch([id], '3y')} />}

      {tab === 'health' && <HealthView />}

      {tab === 'advanced' && <AdvancedView />}

      {detailId && <SeriesDetail id={detailId} def={sources.find((s) => s.id === detailId)} onClose={() => setDetailId(null)} onResearch={() => openResearch([detailId])} />}
    </div>
  );
}

function CardsView({
  sources,
  onDetail,
  onResearch,
}: {
  sources: SeriesDef[];
  onDetail: (id: string) => void;
  onResearch: (id: string) => void;
}) {
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  const pageSize = 24;

  useEffect(() => {
    setPage(0);
  }, [query, sources.length]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? sources.filter((d) => d.label.toLowerCase().includes(q) || d.id.toLowerCase().includes(q)) : sources;
  }, [sources, query]);

  const pageDefs = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const pageIds = pageDefs.map((d) => d.id);
  const series = useSeries(pageIds, '3y', pageIds.length > 0);
  const pointsMap = useMemo(() => {
    const map = new Map<string, Array<{ date: string; value: number }>>();
    for (const bundle of series.data?.series ?? []) map.set(bundle.id, bundle.points ?? []);
    return map;
  }, [series.data]);

  return (
    <Panel
      title="走势卡片"
      subtitle={`当前页 ${pageDefs.length} 条 · 预览使用近 3 年、最多 300 点的抽样；大图才读取全部历史。`}
      actions={<input className={inputCls + ' w-[16rem]'} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="在当前列表里搜索" />}
    >
      {sources.length === 0 ? (
        <Empty>没有可展示的序列。</Empty>
      ) : (
        <>
          <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(16rem,1fr))]">
            {pageDefs.map((d) => {
              const points = pointsMap.get(d.id) ?? [];
              const sampled = points.length > 300 ? points.filter((_, i) => i % Math.ceil(points.length / 300) === 0) : points;
              const last = points[points.length - 1];
              const color = (points.length && Number(points[points.length - 1].value) >= Number(points[0].value)) ? '#ff7b80' : '#3dd9a4';
              return (
                <div key={d.id} className="min-w-0 rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[0.8125rem] font-semibold text-[#d8dce6]" title={d.label}>{d.label}</div>
                      <div className="truncate font-mono text-[0.75rem] text-[#6b7180]" title={d.id}>{d.id}</div>
                    </div>
                    <Pill tone={points.length ? 'good' : 'missing'}>{points.length ? '有历史' : '缺'}</Pill>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[0.75rem] text-[#7b8192]">
                    <span>{d.source} · {d.freq}</span>
                    <span>{d.first ?? '—'} → {d.last ?? '—'}</span>
                  </div>
                  <div className="mt-2">
                    {sampled.length >= 2 ? (
                      <MiniSpark values={sampled.map((p) => Number(p.value))} color={color} width={260} height={44} title={`${d.label} 抽样预览 ${sampled.length} 点`} />
                    ) : (
                      <div className="flex h-[44px] items-center text-[0.75rem] text-[#6b7180]">没有足够的数据点</div>
                    )}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-[0.75rem]">
                    <span className="font-mono text-[#aeb4c2]">{last ? Number(last.value).toFixed(2) : fmtLatest(d)}</span>
                    <span className="text-[#6b7180]">抽样预览</span>
                  </div>
                  <div className="mt-2 flex gap-1">
                    <Button tone="ghost" onClick={() => onDetail(d.id)}>看大图</Button>
                    <Button tone="ghost" onClick={() => onResearch(d.id)}>加入叠加</Button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[0.75rem] text-[#7b8192]">
              第 {page + 1} / {Math.max(1, Math.ceil(filtered.length / pageSize))} 页 · 共 {filtered.length} 项
            </span>
            <div className="flex gap-1">
              <Button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}>上一页</Button>
              <Button onClick={() => setPage((p) => p + 1)} disabled={(page + 1) * pageSize >= filtered.length}>下一页</Button>
            </div>
          </div>
          {series.isLoading && <p className="mt-2 text-[0.75rem] text-[#8b91a1]">正在加载当前页的预览序列…</p>}
        </>
      )}
    </Panel>
  );
}

function HealthView() {
  const health = useHealth();
  const sources = health.data?.sources ?? [];
  const db = health.data?.db;
  const capabilities = health.data?.capabilities ?? [];
  const scheduler = health.data?.scheduler;

  return (
    <div className="space-y-4">
      <Panel
        title="数据源健康"
        subtitle="失败、冷却与连续失败轮数都显式列出；单个源失败不阻塞核心页面。"
        actions={<Pill tone={sources.some((s) => !s.ok) ? 'warn' : 'good'}>{sources.filter((s) => s.ok).length}/{sources.length} 正常</Pill>}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[52rem] border-collapse text-[0.8125rem]">
            <thead>
              <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                <th className="py-1.5 pr-3 font-normal">来源</th>
                <th className="py-1.5 pr-3 font-normal">状态</th>
                <th className="py-1.5 pr-3 text-right font-normal">延迟</th>
                <th className="py-1.5 pr-3 font-normal">覆盖</th>
                <th className="py-1.5 pr-3 text-right font-normal">序列</th>
                <th className="py-1.5 font-normal">最近错误 / 冷却</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((s) => (
                <tr key={s.id} className="border-b border-[#151823] last:border-0">
                  <td className="py-2 pr-3 font-mono text-[#d8dce6]">{s.id}</td>
                  <td className="py-2 pr-3">
                    <Pill tone={s.ok ? 'good' : (s.consecutiveFailures ?? 0) >= 2 ? 'bad' : 'warn'}>
                      {s.ok ? '正常' : (s.consecutiveFailures ?? 0) >= 2 ? '连续失败' : '失败'}
                    </Pill>
                  </td>
                  <td className="py-2 pr-3 text-right font-mono text-[#aeb4c2]">{s.latencyMs == null ? '—' : `${s.latencyMs}ms`}</td>
                  <td className="py-2 pr-3 font-mono text-[0.75rem] text-[#8b91a1]">
                    {s.coverage ? `${s.coverage.first ?? '—'} → ${s.coverage.last ?? '—'}（${s.coverage.points}）` : '—'}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono text-[#aeb4c2]">{s.seriesCount ?? '—'}</td>
                  <td className="py-2 text-[0.75rem] text-[#8b91a1]">
                    <div className="max-w-[24rem] truncate" title={s.error ?? ''}>{s.error ?? '—'}</div>
                    {s.cooldownUntil && <div className="text-[#f7b267]">冷却至 {s.cooldownUntil}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[0.75rem] text-[#6b7180]">
          历史库 {db?.driver ?? '—'} · {db?.seriesCount ?? 0} 条序列 · {db?.pointCount ?? 0} 点 · 路径 {db?.path ?? '—'}
          {scheduler ? ` · 调度 ${scheduler.running ? '运行中' : '未运行'}` : ''}
        </p>
      </Panel>

      <Panel title="能力与凭据" subtitle="只列出本机真实可用或缺失的能力；缺失项会写如何启用，不放点了没反应的开关。">
        <div className="grid gap-2 sm:grid-cols-2">
          {capabilities.map((c) => (
            <div key={c.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.8125rem] text-[#d8dce6]">{c.label}</span>
                <Pill tone={c.available ? 'good' : 'warn'}>{c.available ? '可用' : '未启用'}</Pill>
              </div>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">{c.hint}</p>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

function AdvancedView() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [replace, setReplace] = useState(false);
  const loadPositions = usePortfolioStore((s) => s.loadPositions);
  const loadDecisions = useDecisionStore((s) => s.load);
  const loadViews = useResearchViewStore((s) => s.load);

  async function doExport() {
    setBusy('export');
    setNote('');
    try {
      const backup = await exportWorkspace();
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `marvis-workspace-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNote(`已导出 ${backup.items.length} 条工作区记录（${backup.note}）`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : '导出失败');
    } finally {
      setBusy('');
    }
  }

  async function doImport(file: File) {
    setBusy('import');
    setNote('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { version?: number; items?: WorkspaceItem[]; checksum?: string };
      const check = verifyBackup(parsed);
      if (!check.ok) throw new Error(check.reason ?? '备份校验失败');
      const result = await importWorkspace(parsed.items!, replace);
      await Promise.all([loadPositions(), loadDecisions(), loadViews()]);
      setNote(`已导入 ${result.written} 条${result.rejected.length ? `，拒绝 ${result.rejected.length} 条` : ''}`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : '导入失败');
    } finally {
      setBusy('');
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function clearWorkspace() {
    if (!window.confirm('确定清空本机工作区里的持仓、决策与研究视图吗？此操作不可撤销，建议先导出备份。')) return;
    setBusy('clear');
    setNote('');
    try {
      const backup = await exportWorkspace();
      for (const item of backup.items) await deleteWorkspace(item.kind, item.id);
      await Promise.all([loadPositions(), loadDecisions(), loadViews()]);
      setNote(`已清空 ${backup.items.length} 条记录`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : '清空失败');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-4">
      <Panel title="工作区备份与恢复" subtitle="持仓、决策日志、研究视图、画像与偏好统一导出为 JSON；恢复后可跨机器搬迁。">
        <div className="flex flex-wrap items-center gap-2">
          <Button tone="primary" onClick={() => void doExport()} disabled={busy === 'export'}>
            {busy === 'export' ? '导出中…' : '导出全部工作区'}
          </Button>
          <Button onClick={() => fileRef.current?.click()} disabled={busy === 'import'}>
            {busy === 'import' ? '导入中…' : '从 JSON 恢复'}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void doImport(file);
            }}
          />
          <label className="flex items-center gap-1 text-[0.8125rem] text-[#aeb4c2]">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            整类替换（否则按 id 覆盖）
          </label>
          <Button tone="danger" onClick={() => void clearWorkspace()} disabled={busy === 'clear'}>清空工作区</Button>
        </div>
        {note && <p className="mt-2 text-[0.8125rem] text-[#8fb0ff]">{note}</p>}
        <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
          存储：{workspaceStorageNote()}。localStorage 只保留界面偏好；清空工作区不会删除历史行情库。
        </p>
      </Panel>

      <Panel title="数据源与凭据配置" subtitle="Key 保存在本机服务端配置中，掩码显示；保存后重启应用生效。">
        <SettingsPage />
      </Panel>

      <AuditPanel />
    </div>
  );
}

function AuditPanel() {
  const [rows, setRows] = useState<Array<WorkspaceItem<{ action: string; target?: string | null; detail?: string | null; at: number }>>>([]);
  useEffect(() => {
    let alive = true;
    void listWorkspace<{ action: string; target?: string | null; detail?: string | null; at: number }>('audit')
      .then((items) => { if (alive) setRows(items.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 50)); })
      .catch(() => { if (alive) setRows([]); });
    return () => { alive = false; };
  }, []);
  return (
    <Panel title="操作审计" subtitle="持仓、成交、公司行动与导入的本地留痕；随工作区一起备份，不记录行情查询。">
      {rows.length === 0 ? (
        <Empty>还没有操作记录。</Empty>
      ) : (
        <ul className="space-y-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap gap-2">
              <span className="font-mono text-[#6b7180]">{new Date(row.payload.at || row.updatedAt).toLocaleString('zh-CN')}</span>
              <span className="text-[#d8dce6]">{row.payload.action}</span>
              {row.payload.target && <span className="font-mono text-[#8fb0ff]">{row.payload.target}</span>}
              {row.payload.detail && <span>{row.payload.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function SeriesDetail({
  id,
  def,
  onClose,
  onResearch,
}: {
  id: string;
  def?: SeriesDef;
  onClose: () => void;
  onResearch: () => void;
}) {
  const series = useSeries([id], 'max');
  const bundle = series.data?.series?.[0];
  const points = bundle?.points ?? [];
  const axis = useMemo(() => buildAxis([points], 100000), [points]);
  const values = useMemo(() => alignToAxis(points, axis, 'value'), [points, axis]);
  const latest = points[points.length - 1];
  const first = points[0];
  const last20 = points.slice(-20).reverse();
  const loading = series.isLoading;

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto bg-black/70 p-4" onClick={onClose}>
      <section className="my-4 w-full max-w-6xl rounded border border-[#2a3040] bg-[#0f1118] p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[1.125rem] font-bold text-[#e4e8f0]">{def?.label ?? id}</h2>
            <p className="mt-1 break-all font-mono text-[0.75rem] text-[#7b8192]">{id} · {def?.source ?? bundle?.meta?.source ?? '—'} · {def?.freq ?? '—'}</p>
          </div>
          <div className="flex gap-2">
            <Button tone="primary" onClick={onResearch}>加入研究</Button>
            <Button onClick={onClose}>关闭</Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[0.8125rem] text-[#aeb4c2]">
          <span>历史点数 <b className="font-mono text-[#e4e8f0]">{loading ? '加载中…' : points.length}</b></span>
          <span>区间 <b className="font-mono text-[#e4e8f0]">{loading ? '加载中…' : `${first?.date ?? '—'} → ${latest?.date ?? '—'}`}</b></span>
          <span>最新 <b className="font-mono text-[#e4e8f0]">{loading ? '加载中…' : latest ? Number(latest.value).toFixed(2) : '缺'}</b></span>
          <span>口径 <b className="text-[#e4e8f0]">{def?.caliber ?? bundle?.meta?.caliber ?? '未标注'}</b></span>
        </div>

        <div className="mt-3">
          <OverlayChart
            dates={axis}
            series={[{ id, label: def?.label ?? id, values, color: '#4078ff' }]}
            height="24rem"
            yLabel={`${def?.label ?? id}（${def?.unit ?? ''}）`}
            emptyText={loading ? '正在读取完整历史…' : '该序列没有历史点'}
          />
        </div>

        <div className="mt-3 grid gap-4 lg:grid-cols-[1fr_1fr]">
          <div>
            <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">最近 20 个数据点</h3>
            <div className="mt-2 max-h-[16rem] overflow-y-auto">
              <table className="w-full border-collapse text-[0.8125rem]">
                <thead>
                  <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                    <th className="py-1 pr-3 font-normal">日期</th>
                    <th className="py-1 font-normal">数值</th>
                  </tr>
                </thead>
                <tbody>
                  {last20.map((p) => (
                    <tr key={p.date} className="border-b border-[#151823]">
                      <td className="py-1 pr-3 font-mono text-[#8b91a1]">{p.date}</td>
                      <td className="py-1 font-mono text-[#e4e8f0]">{Number(p.value).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3 text-[0.75rem] leading-relaxed text-[#8b91a1]">
            <p>来源：{bundle?.meta?.source ?? def?.source ?? '—'} · 数据日期：{bundle?.meta?.asOf ?? latest?.date ?? '—'}</p>
            <p className="mt-1">口径：{def?.caliber ?? bundle?.meta?.caliber ?? '未提供'}</p>
            <p className="mt-1">覆盖：{def?.first ?? first?.date ?? '—'} → {def?.last ?? latest?.date ?? '—'}（{points.length} 点）</p>
            <p className="mt-1">缺失说明：{bundle?.meta?.missing?.length ? bundle.meta.missing.join('；') : '无'}</p>
            <p className="mt-2 text-[#6b7180]">大图按当前单条序列加载完整历史，不影响其它序列；预览卡片仍然只加载近 3 年。</p>
          </div>
        </div>
      </section>
    </div>
  );
}
