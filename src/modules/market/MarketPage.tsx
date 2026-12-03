/**
 * 市场：从跨资产到单个标的。
 *
 * 只有三个视图 + 一个统一标的详情；点击任何资产都打开同一详情页，
 * 不再跳去孤立页面，也不保留没有数据的空壳页签。
 */
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAppStore } from '../../stores/useAppStore';
import { useAiContextStore } from '../../stores/useAiContextStore';
import { useMarketFacts } from '../../core/market/useMarketFacts';
import { factChange, factValue, type Fact } from '../../core/market/facts';
import { useRadar, useRefresh, useSnapshot } from '../../core/data/hooks';
import { BAND_LABEL } from '../../core/domain';
import { resolveSessionMode } from '../../core/market/session';
import { CrossAssetTable } from '../../shared/components/CrossAssetTable';
import { InstrumentDetail } from './InstrumentDetail';
import { WatchlistPanel } from './WatchlistPanel';
import { EvidenceDrawer } from '../../shared/components/EvidenceDrawer';
import {
  MarketStructureView,
  type BreadthSnap,
  type CotSnap,
  type ExpiriesSnap,
  type LimitPoolSnap,
  type MarginSnap,
  type MarketActivitySnap,
  type MarketSnapshot,
  type OptionsSnap,
  type SectorFlowSnap,
} from './MarketStructureView';
import { Button, Empty, PageHeader, Panel, Pill, inputCls } from '../../shared/ui';

type View = 'cross' | 'structure' | 'watchlist';

const VIEWS: Array<{ id: View; label: string; hint: string }> = [
  { id: 'cross', label: '跨资产', hint: '全球资产、国家与风格相对强弱' },
  { id: 'structure', label: '结构资金', hint: '板块、宽度、资金流、仓位与拥挤' },
  { id: 'watchlist', label: '观察列表', hint: '你真正关心的标的及触发状态' },
];

export function MarketPage() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const market = useAppStore((s) => s.market);
  const openResearch = useAppStore((s) => s.openResearch);
  const setAiContext = useAiContextStore((s) => s.set);
  const { facts, loading, missing } = useMarketFacts();
  const refresh = useRefresh('snapshots');
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const snap = useSnapshot<MarketSnapshot>([
    'cn:breadth',
    'cn:sector-flow',
    'cn:concept-flow',
    'cn:market-activity',
    'cn:limit-pool',
    'cn:margin-summary',
    'us:options-sentiment',
    'us:options-expirations',
    'positioning:cot',
  ]);
  const radar = useRadar();
  const [evidence, setEvidence] = useState<Fact | null>(null);
  const [query, setQuery] = useState('');

  const breadth = snap.data?.snapshots?.['cn:breadth'] as BreadthSnap | undefined;
  const sectorFlow = snap.data?.snapshots?.['cn:sector-flow'] as SectorFlowSnap | undefined;
  const conceptFlow = snap.data?.snapshots?.['cn:concept-flow'] as SectorFlowSnap | undefined;
  const options = snap.data?.snapshots?.['us:options-sentiment'] as OptionsSnap | undefined;
  const cot = snap.data?.snapshots?.['positioning:cot'] as CotSnap | undefined;
  const activity = snap.data?.snapshots?.['cn:market-activity'] as MarketActivitySnap | undefined;
  const limitPool = snap.data?.snapshots?.['cn:limit-pool'] as LimitPoolSnap | undefined;
  const margin = snap.data?.snapshots?.['cn:margin-summary'] as MarginSnap | undefined;
  const expiries = snap.data?.snapshots?.['us:options-expirations'] as ExpiriesSnap | undefined;

  useEffect(() => {
    if (route.symbol) return;
    const lines = [
      `视图：${route.marketView === 'cross' ? '跨资产' : route.marketView === 'structure' ? '结构资金' : '观察列表'}。`,
      ...facts.slice(0, 24).map((f) => `事实：${f.def.label} 最新 ${factValue(f)}，当日 ${factChange(f, 'd1')}，5日 ${factChange(f, 'd5')}，20日 ${factChange(f, 'd20')}，数据日期 ${f.latestDate ?? '—'}，来源 ${f.source}`),
      breadth?.up != null ? `A股行业宽度：${breadth.up} 涨 / ${breadth.down ?? 0} 跌（31 行业口径），数据日期 ${breadth.asOf ?? '—'}。` : 'A股行业宽度不可得。',
      sectorFlow?.rows?.length ? `板块主力净流入合计 ${sectorFlow.rows.reduce((s, r) => s + (r.mainNetInflow ?? 0), 0).toFixed(1)} 亿元；上涨但资金流出的行业 ${sectorFlow.rows.filter((r) => (r.changePct ?? 0) > 0.5 && (r.mainNetInflow ?? 0) < 0).map((r) => r.name).join('、') || '无'}。` : '板块资金不可得。',
      margin?.rows?.length
        ? (() => {
          const rows = margin.rows ?? [];
          const last = rows[rows.length - 1];
          const prev = rows[Math.max(0, rows.length - 21)];
          const fin = last?.financingBalance != null && prev?.financingBalance ? ((last.financingBalance / prev.financingBalance - 1) * 100) : null;
          const short = last?.shortBalance != null && prev?.shortBalance ? ((last.shortBalance / prev.shortBalance - 1) * 100) : null;
          return `A股两融：融资余额 ${last?.financingBalance ?? '—'} 亿（20日 ${fin == null ? '—' : `${fin >= 0 ? '+' : ''}${fin.toFixed(2)}%`}），融券余额 ${last?.shortBalance ?? '—'} 亿（20日 ${short == null ? '—' : `${short >= 0 ? '+' : ''}${short.toFixed(2)}%`}），数据日期 ${last?.date ?? '—'}。`;
        })()
        : 'A股两融汇总不可得。',
      options?.categories
        ? (() => {
          const c = options.categories ?? {};
          const total = c.total;
          const index = c.index;
          const equity = c.equity;
          const tilt = index?.pcOi != null && equity?.pcOi != null && equity.pcOi > 0 ? index.pcOi / equity.pcOi : null;
          return `美股期权：全市场 P/C 持仓 ${total?.pcOi ?? '—'}、成交 ${total?.pcVolume ?? '—'}；指数 P/C ${index?.pcOi ?? '—'}，股票 P/C ${equity?.pcOi ?? '—'}，机构对冲倾斜 ${tilt == null ? '—' : tilt.toFixed(2)}，数据日期 ${options.asOf ?? '—'}。`;
        })()
        : '美股期权持仓不可得。',
      radar.data?.markets?.length ? `市场环境分数：${radar.data.markets.map((m) => `${m.label} ${m.score ?? '—'}（${m.band ?? '数据不足'}）`).join('；')}。` : '雷达分数不可得。',
    ];
    setAiContext({
      page: 'market',
      label: '市场',
      asOf: undefined,
      lines,
      evidenceIds: facts.slice(0, 24).map((f) => f.def.id),
    });
  }, [route.symbol, route.marketView, facts, breadth, sectorFlow, margin, options, radar.data, setAiContext]);

  /** 盘中每 60 秒重取快照与序列，盘前/盘后/周末不轮询。 */
  useEffect(() => {
    if (resolveSessionMode(market) !== 'intraday') return;
    const refetchSnap = snap.refetch;
    const timer = window.setInterval(() => {
      void refetchSnap();
      void queryClient.invalidateQueries({ queryKey: ['series'] });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [market, snap.refetch, queryClient]);

  if (route.symbol) {
    return (
      <InstrumentDetail symbol={route.symbol} />
    );
  }

  const view: View = route.marketView;

  async function refreshAll() {
    setRefreshing(true);
    try {
      await refresh();
      await snap.refetch();
      await queryClient.invalidateQueries({ queryKey: ['series'] });
      await queryClient.invalidateQueries({ queryKey: ['option-chain'] });
    } finally {
      setRefreshing(false);
    }
  }

  const freshness = market === 'US'
    ? (options?._fetchedAt ? new Date(options._fetchedAt).toLocaleTimeString('zh-CN', { hour12: false }) : '未取到')
    : (sectorFlow?._fetchedAt ? new Date(sectorFlow._fetchedAt).toLocaleTimeString('zh-CN', { hour12: false }) : '未取到');

  const timeOf = (iso?: string) => (iso ? new Date(iso).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
  const cotDate = Object.values(cot?.markets ?? {}).map((m) => m.date).filter(Boolean).sort().at(-1);
  const optionsHasOi = options?.available !== false && Object.keys(options?.categories ?? {}).length > 0;
  const sectorFlowOk = sectorFlow?.available !== false && (sectorFlow?.rows?.length ?? 0) > 0;
  const marginOk = margin?.available !== false && Boolean(margin?.asOf);
  const limitOk = limitPool?.available !== false && Boolean(limitPool?.asOf || limitPool?.up?.length || limitPool?.down?.length);
  const freshnessItems = market === 'US'
    ? [
      {
        label: 'CBOE 期权',
        value: optionsHasOi
          ? `${options?.asOf ?? '—'} · ${timeOf(options?._fetchedAt)}`
          : options?._fetchedAt ? `已采集但缺 OI · ${timeOf(options._fetchedAt)}` : '未取到',
        tone: optionsHasOi ? ('good' as const) : ('warn' as const),
      },
      {
        label: 'COT',
        value: cotDate ? `${cotDate}（周度）` : '未取到',
        tone: cotDate ? ('good' as const) : ('warn' as const),
      },
      {
        label: '期权到期日历',
        value: expiries?.rows?.length ? '已取到（周度）' : '未取到',
        tone: expiries?.rows?.length ? ('good' as const) : ('warn' as const),
      },
    ]
    : [
      {
        label: '行业资金/宽度',
        value: sectorFlowOk ? timeOf(sectorFlow?._fetchedAt) : '未取到',
        tone: sectorFlowOk ? ('good' as const) : ('warn' as const),
      },
      {
        label: '两融',
        value: marginOk ? `${margin?.asOf}${margin?._fetchedAt ? ` · ${timeOf(margin._fetchedAt)}` : ''}` : '未取到',
        tone: marginOk ? ('good' as const) : ('warn' as const),
      },
      {
        label: '涨跌停',
        value: limitOk ? timeOf(limitPool?._fetchedAt) : '未取到',
        tone: limitOk ? ('good' as const) : ('warn' as const),
      },
    ];

  function submitSearch() {
    const q = query.trim();
    if (!q) return;
    navigate({ page: 'market', symbol: q });
  }

  return (
    <div className="space-y-4 p-4">
      <PageHeader
        title="市场 · 资金往哪流，强弱与多空仓位怎样"
        question="从跨资产到行业资金、情绪阶段与期权仓位：每个分数都能回到原始读数、公式与数据日期；缺失就写缺失，不补 0。"
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 whitespace-nowrap">
              <input
                className={`${inputCls} w-[12rem]`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') submitSearch(); }}
                placeholder="搜索代码或序列 id"
                aria-label="搜索标的"
              />
              <Button onClick={submitSearch}>打开</Button>
            </div>
            <span className="text-[0.75rem] text-[#7b8192]">{market === 'US' ? 'CBOE' : '行业'} {freshness}</span>
            <Button tone="ghost" onClick={() => void refreshAll()} disabled={refreshing}>{refreshing ? '刷新中…' : '刷新数据'}</Button>
            <Pill tone={loading ? 'warn' : 'good'}>{loading ? '加载中' : `事实 ${facts.length} 项`}</Pill>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-1 border-b border-[#1a1d26] pb-2">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            onClick={() => navigate({ page: 'market', marketView: v.id })}
            title={v.hint}
            className={`rounded px-3 py-1.5 text-[0.8125rem] transition-colors ${
              view === v.id ? 'bg-[#4078ff] text-white' : 'text-[#aeb4c2] hover:bg-[rgba(255,255,255,0.04)] hover:text-[#e4e8f0]'
            }`}
          >
            {v.label}
          </button>
        ))}
        <span className="ml-2 text-[0.75rem] text-[#7b8192]">{VIEWS.find((v) => v.id === view)?.hint}</span>
      </div>

      {view === 'cross' && (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Panel
              title="全球资产表"
              subtitle="股指、利率、信用、外汇、商品、加密同表。默认按异常程度排序，点名称看证据。"
            >
              <CrossAssetTable
                facts={facts}
                onEvidence={setEvidence}
                onResearch={(id) => openResearch([id])}
                onInstrument={(id) => navigate({ page: 'market', symbol: id })}
              />
            </Panel>

            <div className="space-y-4">
              <Panel title="市场环境分数" subtitle="服务端按定价锚、信用、波动与本地动量计算；分数只描述环境。">
                {radar.data?.markets?.length ? (
                  <div className="space-y-2">
                    {radar.data.markets.map((m) => (
                      <div key={m.code} className="rounded border border-[#1a1d26] bg-[#0b0d13] px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[0.8125rem] text-[#d8dce6]">{m.label}</span>
                          <span className="font-mono text-[1.125rem] text-[#e4e8f0]">{m.score == null ? '—' : m.score.toFixed(0)}</span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[0.75rem] text-[#8b91a1]">
                          <span>{m.band ? `${BAND_LABEL[m.band].zh} · ${BAND_LABEL[m.band].action}` : '数据不足'} · 覆盖 {m.coverage}</span>
                          <span>20日 {m.momentum20d == null ? '—' : `${m.momentum20d.toFixed(2)}%`}</span>
                        </div>
                      </div>
                    ))}
                    <p className="text-[0.75rem] text-[#6b7180]">来源 {radar.data.source} · 数据日期 {radar.data.asOf ?? '—'}。第三方分数未混入本地排序。</p>
                  </div>
                ) : (
                  <Empty>雷达数据未就绪；等待历史库回填。</Empty>
                )}
              </Panel>

              <RelativeStrength facts={facts} onOpen={(id) => navigate({ page: 'market', symbol: id })} />
            </div>
          </div>
          {missing.length > 0 && (
            <p className="text-[0.75rem] text-[#f7b267]">缺失序列：{missing.slice(0, 10).join('、')}{missing.length > 10 ? '…' : ''}</p>
          )}
        </div>
      )}

      {view === 'structure' && (
        <MarketStructureView
          market={market}
          breadth={breadth}
          sectorFlow={sectorFlow}
          conceptFlow={conceptFlow}
          activity={activity}
          limitPool={limitPool}
          options={options}
          cot={cot}
          margin={margin}
          expiries={expiries}
          freshness={freshnessItems}
        />
      )}

      {view === 'watchlist' && <WatchlistPanel />}

      <EvidenceDrawer
        fact={evidence}
        onClose={() => setEvidence(null)}
        onResearch={(id) => { setEvidence(null); openResearch([id]); }}
        onInstrument={(id) => { setEvidence(null); navigate({ page: 'market', symbol: id }); }}
      />
    </div>
  );
}

function RelativeStrength({ facts, onOpen }: { facts: Fact[]; onOpen: (id: string) => void }) {
  const indices = facts.filter((f) => f.def.group === 'indices').sort((a, b) => (b.d20 ?? 0) - (a.d20 ?? 0));
  const max = Math.max(1, ...indices.map((f) => Math.abs(f.d20 ?? 0)));
  return (
    <Panel title="国家 / 风格相对强弱" subtitle="按 20 日涨跌幅排序；只比较价格，不含汇率折算。">
      {indices.map((f) => {
        const v = f.d20 ?? 0;
        const width = (Math.abs(v) / max) * 50;
        return (
          <button
            key={f.def.id}
            type="button"
            onClick={() => onOpen(f.def.id)}
            className="block w-full border-b border-[#151823] py-1.5 text-left last:border-0"
            title={`${f.def.label} · 20日 ${factChange(f, 'd20')}`}
          >
            <div className="flex items-center justify-between gap-2 text-[0.75rem]">
              <span className="truncate text-[#aeb4c2]">{f.def.short}</span>
              <span className={v >= 0 ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}>{factChange(f, 'd20')}</span>
            </div>
            <div className="mt-1 flex h-1.5 items-center rounded bg-[#151823]">
              <div className="relative h-full w-full">
                <div
                  className={`absolute top-0 h-full rounded ${v >= 0 ? 'bg-[#e5484d]' : 'bg-[#0ca678]'}`}
                  style={v >= 0 ? { left: '50%', width: `${width}%` } : { right: '50%', width: `${width}%` }}
                />
                <div className="absolute left-1/2 top-0 h-full w-px bg-[#3a4254]" />
              </div>
            </div>
          </button>
        );
      })}
    </Panel>
  );
}
