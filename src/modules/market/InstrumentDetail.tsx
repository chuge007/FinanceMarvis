/**
 * 标的详情：左侧长期行情，右侧当前事实与我的状态，下方按资产类型展示专有数据。
 *
 * 数据只从本地历史库与已有快照来；没有该标的序列时明确写缺，
 * 不生成空壳页签，也不把市场级数据冒充成个股数据。
 */
import { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { usePortfolioStore } from '../../stores/usePortfolioStore';
import { useDecisionStore } from '../../stores/useDecisionStore';
import { useAlertStore } from '../../stores/useAlertStore';
import { useAiContextStore } from '../../stores/useAiContextStore';
import { useCatalog, useSeries, useSnapshot } from '../../core/data/hooks';
import { FACT_BY_ID } from '../../core/market/facts';
import { OverlayChart } from '../../core/charts/OverlayChart';
import { TradePlanCard } from './TradePlanCard';
import { MicrostructurePanel } from './MicrostructurePanel';
import { OptionBattlePanel } from './OptionBattlePanel';
import { Button, Empty, KeyValue, PageHeader, Panel, Pill, SourceLine } from '../../shared/ui';

type Tab = 'series' | 'financials' | 'plan' | 'micro' | 'options';

const RANGES = [
  { id: '1y', label: '1 年', days: 366 },
  { id: '3y', label: '3 年', days: 1096 },
  { id: '5y', label: '5 年', days: 1827 },
  { id: 'max', label: '全部', days: 0 },
] as const;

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

interface Stats {
  latest: number | null;
  date: string | null;
  d1: number | null;
  d5: number | null;
  d20: number | null;
  percentile: number | null;
}

function statsOf(points: Array<{ date: string; value: number }>, bp: boolean): Stats {
  const values = points.map((p) => Number(p.value)).filter((v) => Number.isFinite(v));
  if (!values.length) return { latest: null, date: null, d1: null, d5: null, d20: null, percentile: null };
  const latest = values[values.length - 1];
  const ch = (n: number) => {
    if (values.length <= n) return null;
    const prev = values[values.length - 1 - n];
    if (!Number.isFinite(prev) || prev === 0) return null;
    return bp ? (latest - prev) * 100 : (latest / prev - 1) * 100;
  };
  const sample = values.slice(-252);
  const below = sample.filter((v) => v < latest).length;
  return {
    latest,
    date: points[points.length - 1].date,
    d1: ch(1),
    d5: ch(5),
    d20: ch(20),
    percentile: sample.length >= 20 ? Math.round((below / sample.length) * 100) : null,
  };
}

function assetKind(def: SeriesDef | null): string {
  if (!def) return '未识别';
  if (def.id.includes('BTC') || def.id.includes('ETH')) return '加密';
  if (def.id.includes('=F')) return '期货';
  if (def.dataset?.includes('etf') || def.id.includes('SPY') || def.id.includes('QQQ')) return 'ETF';
  if (def.dataset?.includes('index')) return '指数';
  if (def.id.startsWith('fred:') || def.id.startsWith('treasury:')) return '宏观 / 利率';
  if (def.id.startsWith('cn:')) return 'A 股 / 港股';
  return '行情序列';
}

export function InstrumentDetail({ symbol }: { symbol: string }) {
  const navigate = useAppStore((s) => s.navigate);
  const market = useAppStore((s) => s.market);
  const openResearch = useAppStore((s) => s.openResearch);
  const catalog = useCatalog();
  const positions = usePortfolioStore((s) => s.positions);
  const loadPositions = usePortfolioStore((s) => s.loadPositions);
  const alerts = useAlertStore((s) => s.alerts);
  const loadAlerts = useAlertStore((s) => s.loadAlerts);
  const addDecision = useDecisionStore((s) => s.add);
  const loadDecisions = useDecisionStore((s) => s.load);
  const setAiContext = useAiContextStore((s) => s.set);
  const snap = useSnapshot(['us:income-fmp', 'us:filings', 'us:options-expirations']);
  const [tab, setTab] = useState<Tab>('series');
  const [range, setRange] = useState<(typeof RANGES)[number]['id']>('3y');
  const [selectedId, setSelectedId] = useState('');
  const [savedNote, setSavedNote] = useState('');

  useEffect(() => {
    void loadPositions();
    void loadAlerts();
    void loadDecisions();
  }, [loadPositions, loadAlerts, loadDecisions]);

  const matched = useMemo<SeriesDef[]>(() => {
    const defs = (catalog.data?.sources ?? []) as SeriesDef[];
    const q = symbol.trim().toLowerCase();
    if (!q) return [];
    const exact = defs.filter((d) => d.id.toLowerCase() === q);
    if (exact.length) return exact;
    return defs
      .filter((d) => d.id.toLowerCase().endsWith(`:${q}`) || d.id.toLowerCase().includes(q) || d.label.toLowerCase().includes(q))
      .slice(0, 12);
  }, [catalog.data, symbol]);

  const ids = useMemo(() => matched.slice(0, 12).map((d) => d.id), [matched]);
  const series = useSeries(ids, 'max');

  useEffect(() => {
    if (!ids.length) {
      setSelectedId('');
      return;
    }
    if (!ids.includes(selectedId)) setSelectedId(ids[0]);
  }, [ids, selectedId]);

  const pointsById = useMemo(() => {
    const map = new Map<string, Array<{ date: string; value: number }>>();
    for (const bundle of series.data?.series ?? []) map.set(bundle.id, bundle.points ?? []);
    return map;
  }, [series.data]);

  const primaryDef = matched.find((d) => d.id === selectedId) ?? matched[0] ?? null;
  const primaryPoints = primaryDef ? pointsById.get(primaryDef.id) ?? [] : [];
  const bp = Boolean(primaryDef && (primaryDef.unit === '%' || /OAS|DGS|DFII|T10Y|T5Y/.test(primaryDef.id)));
  const stats = useMemo(() => statsOf(primaryPoints, bp), [primaryPoints, bp]);

  const sliced = useMemo(() => {
    const cfg = RANGES.find((r) => r.id === range) ?? RANGES[0];
    if (!cfg.days) return primaryPoints;
    const cutoff = Date.now() - cfg.days * 86_400_000;
    return primaryPoints.filter((p) => Date.parse(`${p.date}T00:00:00Z`) >= cutoff);
  }, [primaryPoints, range]);

  const position = positions.find((p) => p.symbol.toLowerCase() === symbol.toLowerCase() || p.symbol === primaryDef?.id);
  const alert = alerts.find((a) => a.symbol.toLowerCase() === symbol.toLowerCase() || a.symbol === primaryDef?.id);

  const financial = snap.data?.snapshots?.['us:income-fmp'] as
    | { available?: boolean; rows?: Array<Record<string, unknown>> }
    | undefined;
  const filings = snap.data?.snapshots?.['us:filings'] as { available?: boolean; reason?: string; rows?: unknown[] } | undefined;
  const expiries = snap.data?.snapshots?.['us:options-expirations'] as
    | { available?: boolean; rows?: Array<{ category: string; expiries: string[] }> }
    | undefined;

  const financialRows = (financial?.rows ?? []).filter((r) => String(r.symbol ?? '').toUpperCase() === symbol.toUpperCase());
  const latestFinancial = financialRows[0];

  const displayName = primaryDef?.label ?? symbol;
  const unit = primaryDef?.unit ?? '';
  const color = (stats.d1 ?? 0) >= 0 ? '#ff7b80' : '#3dd9a4';

  useEffect(() => {
    const lines = [
      `标的：${displayName}（${symbol}），类型 ${assetKind(primaryDef)}。`,
      `最新 ${stats.latest == null ? '缺' : `${stats.latest.toFixed(2)} ${unit}`}；当日 ${stats.d1 == null ? '—' : stats.d1.toFixed(2)}；5日 ${stats.d5 == null ? '—' : stats.d5.toFixed(2)}；20日 ${stats.d20 == null ? '—' : stats.d20.toFixed(2)}；近一年位置 ${stats.percentile == null ? '—' : `${stats.percentile}%`}。`,
      `数据日期 ${stats.date ?? '—'}；来源 ${primaryDef?.source ?? '—'}；覆盖 ${primaryDef?.first ?? '—'} → ${primaryDef?.last ?? '—'}（${primaryDef?.points ?? 0} 点）；口径 ${primaryDef?.caliber ?? '未标注'}。`,
      matched.length ? `相关序列：${matched.slice(0, 6).map((d) => d.id).join('、')}` : '本地历史库没有该标的序列，不要用估算行情补价格。',
      position ? `我的持仓：${position.quantity} 股，成本 ${position.avgCost}，现价 ${position.currentPrice}，浮动盈亏 ${position.pnl.toFixed(0)}（${position.pnlPercent.toFixed(2)}%），组合权重 ${position.weight.toFixed(1)}%。` : '未持有该标的。',
      alert ? `观察条件：${alert.condition} ${alert.targetValue}（${alert.enabled ? '启用' : '停用'}）。` : '未加入观察列表。',
    ];
    setAiContext({
      page: 'instrument',
      label: `标的详情 · ${symbol}`,
      asOf: stats.date ?? undefined,
      lines,
      evidenceIds: [primaryDef?.id, ...matched.map((d) => d.id)].filter((v): v is string => Boolean(v)),
    });
  }, [displayName, symbol, primaryDef, stats, matched, position, alert, unit, setAiContext]);

  async function recordObservation() {
    await addDecision({
      title: `复核 ${displayName}（${symbol}）`,
      object: symbol,
      action: '观察，等待触发条件',
      kind: 'manual',
      basis: [
        { label: '最新', value: stats.latest == null ? '缺' : `${stats.latest.toFixed(2)} ${unit}`, asOf: stats.date, source: primaryDef?.source },
        { label: '当日变化', value: stats.d1 == null ? '—' : `${stats.d1.toFixed(2)}${bp ? 'bp' : '%'}`, asOf: stats.date, source: primaryDef?.source },
        { label: '近一年位置', value: stats.percentile == null ? '—' : `${stats.percentile}%`, asOf: stats.date, source: primaryDef?.source },
      ],
      trigger: '价格或相关宏观数据达到预设阈值',
      invalidation: '标的序列缺失或投资假设被否定',
      risk: '本地历史可能不是实时；财务与事件数据覆盖有限。',
      status: 'pending',
      reviewAt: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    });
    setSavedNote('已写入决策日志');
  }

  return (
    <div className="space-y-4 p-4">
      <PageHeader
        title={`${displayName} · ${symbol}`}
        question="左侧是长期真实走势，右侧是当前事实与我的持仓/观察状态；下方按数据可得性展示财务、事件与交易微观。"
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="info">{assetKind(primaryDef)}</Pill>
            {primaryDef && <Pill tone="neutral">{primaryDef.source}</Pill>}
            <Button tone="ghost" onClick={() => navigate({ page: 'market', marketView: 'cross' })}>返回跨资产</Button>
          </div>
        }
      />

      {!matched.length && !catalog.isLoading && (
        <div className="rounded border border-[#f59e4b]/30 bg-[#f59e4b]/5 px-4 py-3">
          <div className="text-[0.875rem] text-[#f7b267]">本地历史库没有「{symbol}」的序列</div>
          <p className="mt-1 text-[0.8125rem] leading-relaxed text-[#8b91a1]">
            这可能是标的未接入、代码写法不同，或该数据源本轮不可达。可以改用序列 id 搜索（例如 <code className="rounded bg-black/30 px-1">yahoo:SPY</code>），
            或到「数据 → 序列目录」确认已有数据。交易计划仍可用，但不会用模拟行情补价格。
          </p>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Panel
          title="长期行情"
          subtitle={primaryDef ? `${primaryDef.label} · ${primaryDef.freq ?? '—'} · ${primaryDef.caliber ?? '口径未标注'}` : '无序列'}
          actions={
            <div className="flex flex-wrap gap-1">
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setRange(r.id)}
                  className={`rounded px-2 py-1 text-[0.75rem] ${range === r.id ? 'bg-[#4078ff] text-white' : 'border border-[#2a3040] text-[#aeb4c2]'}`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          }
        >
          {primaryPoints.length ? (
            <>
              <OverlayChart
                dates={sliced.map((p) => p.date)}
                series={[{ id: primaryDef?.id ?? symbol, label: displayName, values: sliced.map((p) => Number(p.value)), color }]}
                height="22rem"
                yLabel={`${displayName}（${unit}）`}
                emptyText="当前区间没有数据点"
              />
              <div className="mt-2">
                <SourceLine
                  source={primaryDef?.source}
                  asOf={stats.date}
                  coverage={primaryDef ? `${primaryDef.first ?? '—'} → ${primaryDef.last ?? '—'}（${primaryDef.points ?? 0} 点）` : undefined}
                  note={primaryDef?.caliber}
                />
              </div>
            </>
          ) : (
            <Empty>{series.isLoading ? '正在读取历史序列…' : '该标的没有可画的历史点。'}</Empty>
          )}
        </Panel>

        <div className="space-y-4">
          <Panel title="当前事实" subtitle="数据日期与来源随每个数字标注；分位按近 252 个观测计算。">
            <KeyValue label="最新" value={stats.latest == null ? '缺' : `${stats.latest.toFixed(2)} ${unit}`} />
            <KeyValue label="当日" value={stats.d1 == null ? '—' : `${stats.d1 >= 0 ? '+' : ''}${stats.d1.toFixed(bp ? 0 : 2)}${bp ? 'bp' : '%'}`} tone={stats.d1 == null ? 'missing' : stats.d1 >= 0 ? 'bad' : 'good'} />
            <KeyValue label="5 日" value={stats.d5 == null ? '—' : `${stats.d5 >= 0 ? '+' : ''}${stats.d5.toFixed(bp ? 0 : 2)}${bp ? 'bp' : '%'}`} />
            <KeyValue label="20 日" value={stats.d20 == null ? '—' : `${stats.d20 >= 0 ? '+' : ''}${stats.d20.toFixed(bp ? 0 : 2)}${bp ? 'bp' : '%'}`} />
            <KeyValue label="近一年位置" value={stats.percentile == null ? '—' : `${stats.percentile}%`} />
            <KeyValue label="数据日期" value={stats.date ?? '—'} />
            <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
              {FACT_BY_ID[primaryDef?.id ?? '']?.note ?? primaryDef?.caliber ?? '该序列的口径说明尚未登记。'}
            </p>
          </Panel>

          <Panel title="我的状态" subtitle="持仓来自本机台账；观察条件来自本机观察列表。">
            {position ? (
              <div className="space-y-1">
                <KeyValue label="持仓数量" value={String(position.quantity)} />
                <KeyValue label="成本 / 现价" value={`${position.avgCost.toFixed(2)} / ${position.currentPrice.toFixed(2)}`} />
                <KeyValue label="浮动盈亏" value={`${position.pnl >= 0 ? '+' : ''}${position.pnl.toFixed(0)}（${position.pnlPercent.toFixed(2)}%）`} tone={position.pnl >= 0 ? 'good' : 'bad'} />
                <KeyValue label="组合权重" value={`${position.weight.toFixed(1)}%`} />
                <Button tone="ghost" onClick={() => navigate({ page: 'portfolio', portfolioTab: 'positions' })}>去组合管理</Button>
              </div>
            ) : (
              <p className="text-[0.8125rem] text-[#8b91a1]">未持有该标的。没有持仓时不会生成减仓/加仓建议。</p>
            )}
            <div className="mt-2 border-t border-[#151823] pt-2">
              {alert ? (
                <p className="text-[0.8125rem] text-[#aeb4c2]">观察条件：{alert.condition} {alert.targetValue}（{alert.enabled ? '启用' : '停用'}）</p>
              ) : (
                <p className="text-[0.8125rem] text-[#8b91a1]">未加入观察列表。</p>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button tone="primary" onClick={() => openResearch(matched.length ? matched.slice(0, 4).map((d) => d.id) : [symbol])}>在研究中打开</Button>
              <Button onClick={() => navigate({ page: 'market', marketView: 'watchlist' })}>去观察列表</Button>
              <Button onClick={() => void recordObservation()}>记录观察</Button>
            </div>
            {savedNote && <p className="mt-2 text-[0.75rem] text-[#3dd9a4]">{savedNote}</p>}
          </Panel>
        </div>
      </div>

      <Panel bodyClassName="p-0">
        <div className="flex flex-wrap gap-1 border-b border-[#1a1d26] px-3 pt-2">
          {[
            { id: 'series' as const, label: '相关序列' },
            { id: 'financials' as const, label: '财务与事件' },
            { id: 'plan' as const, label: '交易计划' },
            { id: 'micro' as const, label: '交易微观' },
            { id: 'options' as const, label: '期权战场' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`border-b-2 px-3 py-2 text-[0.8125rem] ${tab === t.id ? 'border-[#4078ff] text-[#8fb0ff]' : 'border-transparent text-[#8b91a1] hover:text-[#d8dce6]'}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-4">
          {tab === 'series' && (
            matched.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[48rem] border-collapse text-[0.8125rem]">
                  <thead>
                    <tr className="border-b border-[#2a3040] text-left text-[0.75rem] text-[#7b8192]">
                      <th className="py-1.5 pr-3 font-normal">序列</th>
                      <th className="py-1.5 pr-3 font-normal">最新</th>
                      <th className="py-1.5 pr-3 font-normal">覆盖</th>
                      <th className="py-1.5 pr-3 font-normal">来源</th>
                      <th className="py-1.5 font-normal">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matched.map((def) => {
                      const pts = pointsById.get(def.id) ?? [];
                      const last = pts[pts.length - 1];
                      return (
                        <tr key={def.id} className="border-b border-[#151823] last:border-0">
                          <td className="py-2 pr-3">
                            <button type="button" onClick={() => setSelectedId(def.id)} className="text-left text-[#d8dce6] hover:text-[#8fb0ff]">{def.label}</button>
                            <div className="font-mono text-[0.75rem] text-[#6b7180]">{def.id}</div>
                          </td>
                          <td className="py-2 pr-3 font-mono text-[#e4e8f0]">{last ? Number(last.value).toFixed(2) : '缺'}</td>
                          <td className="py-2 pr-3 font-mono text-[0.75rem] text-[#8b91a1]">{def.first ?? '—'} → {def.last ?? '—'}（{def.points ?? 0}）</td>
                          <td className="py-2 pr-3 text-[0.75rem] text-[#8b91a1]">{def.source}</td>
                          <td className="py-2">
                            <div className="flex gap-1">
                              <Button tone="ghost" onClick={() => setSelectedId(def.id)}>看图</Button>
                              <Button tone="ghost" onClick={() => openResearch([def.id])}>研究</Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>没有相关序列。可到「数据 → 序列目录」查看已接入的标的。</Empty>
            )
          )}

          {tab === 'financials' && (
            <div className="space-y-3">
              {latestFinancial ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[36rem] border-collapse text-[0.8125rem]">
                    <tbody>
                      {[
                        ['报告期', latestFinancial.date],
                        ['公告日', latestFinancial.filingDate],
                        ['币种', latestFinancial.reportedCurrency],
                        ['营业收入', latestFinancial.revenue],
                        ['毛利润', latestFinancial.grossProfit],
                        ['营业利润', latestFinancial.operatingIncome],
                        ['净利润', latestFinancial.netIncome],
                        ['经营现金流', latestFinancial.operatingCashFlow],
                        ['自由现金流', latestFinancial.freeCashFlow],
                      ].map(([k, v]) => (
                        <tr key={String(k)} className="border-b border-[#151823] last:border-0">
                          <td className="w-[10rem] py-1.5 pr-3 text-[0.75rem] text-[#8b91a1]">{String(k)}</td>
                          <td className="py-1.5 font-mono text-[#d8dce6]">
                            {typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : String(v ?? '—')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-[0.75rem] text-[#6b7180]">来源 us:income-fmp · 快照当前仅覆盖 {String(financialRows[0]?.symbol ?? '有限标的')}；不是全市场财务库。</p>
                </div>
              ) : (
                <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                  <p className="text-[0.8125rem] text-[#f7b267]">该标的财务数据不可得</p>
                  <p className="mt-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">
                    本地财务快照目前覆盖 {Array.from(new Set((financial?.rows ?? []).map((r) => String(r.symbol)))).join('、') || '—'}；
                    未覆盖的标的不会用行业均值或估算值顶替。
                  </p>
                </div>
              )}

              <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">事件与到期</h3>
                <p className="mt-1 text-[0.8125rem] text-[#8b91a1]">
                  最新文件：{filings?.available ? `${filings.rows?.length ?? 0} 条` : (filings?.reason ?? '不可得')}
                </p>
                <p className="mt-1 text-[0.8125rem] text-[#8b91a1]">
                  CBOE 到期日：{expiries?.available ? (expiries.rows?.[0]?.expiries?.slice(0, 4).join('、') ?? '—') : '不可得'}
                  <span className="ml-1 text-[0.75rem] text-[#6b7180]">（市场级日历，不是该标的专属）</span>
                </p>
              </div>
            </div>
          )}

          {tab === 'plan' && (
            <TradePlanCard
              symbol={symbol}
              name={displayName}
              price={stats.latest}
              currency={position?.currency ?? (primaryDef?.market === 'cn' ? 'CNY' : 'USD')}
              holdingQuantity={position?.quantity ?? 0}
            />
          )}

          {tab === 'micro' && <MicrostructurePanel symbol={primaryDef?.id ?? symbol} />}
          {tab === 'options' && (
            market === 'US' ? (
              <OptionBattlePanel symbol={(primaryDef?.id ?? symbol).replace(/^yahoo:/, '')} />
            ) : (
              <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-4">
                <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">A 股个股没有场内期权</h3>
                <p className="mt-2 text-[0.8125rem] leading-relaxed text-[#8b91a1]">
                  A 股目前只有 50ETF、300ETF、500ETF、创业板ETF、科创50ETF 等 ETF 期权和指数期权，没有单只股票的场内期权。
                  这里不伪造个股期权链；个股的多空结构请看「结构资金」页的融资/融券与行业资金四象限。
                </p>
              </div>
            )
          )}
        </div>
      </Panel>
    </div>
  );
}
