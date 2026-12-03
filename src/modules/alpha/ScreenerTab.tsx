/**
 * 多因子选股：真实财务截面 + 真实价格因子 + 自定义权重 + 策略对比回测。
 *
 * 财务只有最新报告期，所以排序是当前截面；回测只使用每个调仓日之前可得的日线派生因子。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchTencentQuotes, type StockCandle } from '../../services/api';
import { OverlayChart } from '../../core/charts/OverlayChart';
import { Button, Empty, Field, Panel, Pill, inputCls } from '../../shared/ui';
import { QuickWatchButton } from '../../shared/components/QuickWatchButton';
import type { Market } from '../../stores/useAppStore';
import {
  BACKTEST_STRATEGIES,
  FACTOR_DEFS,
  FACTOR_KEYS,
  PRESETS,
  fetchBars,
  fetchUniverse,
  portfolioWeights,
  priceMetrics,
  rankRows,
  runBacktest,
  runWalkForward,
  scoreUniverse,
  type BacktestResult,
  type WalkForwardResult,
  type FactorKey,
  type ScoredRow,
  type UniverseResult,
  type WeightMap,
} from './data';

const COLORS = ['#4078ff', '#20c4d8', '#f59e4b', '#0ca678', '#9b6efb', '#e5484d', '#f7d44c'];
const fmt = (v: number | null | undefined, d = 2, suffix = '') => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(d)}${suffix}`);

interface CompareRow {
  id: string;
  label: string;
  result: BacktestResult;
  wf?: WalkForwardResult;
}

async function mapWithLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

export function ScreenerTab({ market, onOpenStock }: { market: Market; onOpenStock: (symbol: string) => void }) {
  const [scope, setScope] = useState<'hs300' | 'all'>('hs300');
  const [pitAsOf, setPitAsOf] = useState('');
  const [neutralizeIndustry, setNeutralizeIndustry] = useState(false);
  const [universe, setUniverse] = useState<UniverseResult | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loadingUniverse, setLoadingUniverse] = useState(false);
  const [weights, setWeights] = useState<WeightMap>({ ...PRESETS[0].weights });
  const [preset, setPreset] = useState('balanced');
  const [priceLimit, setPriceLimit] = useState(24);
  const [bars, setBars] = useState<Map<string, StockCandle[]>>(new Map());
  const [livePE, setLivePE] = useState<Map<string, number>>(new Map());
  const [priceLoading, setPriceLoading] = useState(false);
  const [priceNote, setPriceNote] = useState('');
  const [topN, setTopN] = useState(8);
  const [scheme, setScheme] = useState<'equal' | 'score' | 'risk'>('risk');
  const [rebalanceDays, setRebalanceDays] = useState(20);
  const [feeBps, setFeeBps] = useState(3);
  const [slippageBps, setSlippageBps] = useState(2);
  const [compare, setCompare] = useState<CompareRow[]>([]);
  const [btLoading, setBtLoading] = useState(false);
  const [btNote, setBtNote] = useState('');
  const [wfEnabled, setWfEnabled] = useState(false);
  const [wfFolds, setWfFolds] = useState(3);
  const [wfTrainRatio, setWfTrainRatio] = useState(0.7);
  const loadedKey = useRef('');

  useEffect(() => {
    let cancelled = false;
    setLoadingUniverse(true);
    setLoadError('');
    fetchUniverse(scope, market, 200, undefined, pitAsOf || undefined)
      .then((data) => { if (!cancelled) setUniverse(data); })
      .catch((err) => { if (!cancelled) setLoadError(err instanceof Error ? err.message : '股票池加载失败'); })
      .finally(() => { if (!cancelled) setLoadingUniverse(false); });
    return () => { cancelled = true; };
  }, [scope, market, pitAsOf]);

  const rows = universe?.rows ?? [];
  const prices = useMemo(() => {
    const map = new Map<string, ReturnType<typeof priceMetrics>>();
    for (const [symbol, list] of bars) map.set(symbol, priceMetrics(symbol, list));
    return map;
  }, [bars]);

  const scoredRows = useMemo(() => rows.map((r) => ({ ...r, pe: livePE.get(r.symbol) ?? r.pe })), [rows, livePE]);
  const scored = useMemo(
    () => scoreUniverse(scoredRows, weights, prices, { industryNeutral: neutralizeIndustry }),
    [scoredRows, weights, prices, neutralizeIndustry],
  );
  const industryCoverage = useMemo(() => scored.filter((r) => r.industry).length, [scored]);
  const ranked = useMemo(() => rankRows(scored), [scored]);
  const pool = ranked.slice(0, priceLimit);

  async function loadPrices() {
    if (!pool.length) return;
    setPriceLoading(true);
    setPriceNote('');
    try {
      const [lists, quotes] = await Promise.all([
        mapWithLimit(pool, 5, (r) => fetchBars(r.symbol, market, '2y').catch(() => [])),
        market === 'CN' ? fetchTencentQuotes(pool.map((r) => r.symbol)).catch(() => ({})) : Promise.resolve({}),
      ]);
      const peMap = new Map<string, number>();
      for (const [code, q] of Object.entries(quotes)) {
        if (q.pe != null && q.pe > 0) peMap.set(code, q.pe);
      }
      setLivePE(peMap);
      const next = new Map<string, StockCandle[]>();
      const failed: string[] = [];
      pool.forEach((r, i) => {
        if (lists[i]?.length) next.set(r.symbol, lists[i]);
        else failed.push(r.symbol);
      });
      setBars(next);
      setPriceNote(failed.length
        ? `已取 ${next.size} 只真实日线；未取到：${failed.join('、')}（这些标的的动量/低波标缺）`
        : `已取 ${next.size} 只真实日线`);
    } finally {
      setPriceLoading(false);
    }
  }

  useEffect(() => {
    const key = `${market}:${scope}:${universe?.asOf ?? ''}:${universe?.reportDate ?? ''}`;
    if (!universe?.available || market !== 'CN' || !pool.length || loadedKey.current === key) return;
    loadedKey.current = key;
    void loadPrices();
    // 只在股票池快照变化时自动取价；权重调整后的重新取价由按钮手动触发，避免循环。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [universe, market, scope]);

  function changeWeight(key: FactorKey, value: number) {
    setPreset('custom');
    setWeights((w) => ({ ...w, [key]: value }));
  }

  const holdings = portfolioWeights(ranked.slice(0, topN), scheme);

  async function runCompare() {
    if (bars.size < 2) {
      setBtNote('至少需要 2 只真实日线序列；先点「取真实日线」。');
      return;
    }
    setBtLoading(true);
    setBtNote('');
    try {
      const out: CompareRow[] = BACKTEST_STRATEGIES.map((s) => ({
        id: s.id,
        label: s.label,
        result: runBacktest(bars, {
          strategy: s.id as Parameters<typeof runBacktest>[1]['strategy'],
          weights,
          topN,
          rebalanceDays,
          feeBps,
          slippageBps,
        }),
      }));
      if (wfEnabled) {
        const wf = runWalkForward(bars, { weights, topN, feeBps, slippageBps }, { folds: wfFolds, trainRatio: wfTrainRatio });
        if (out[0]) out[0] = { ...out[0], wf };
      }
      const usable = out.filter((r) => r.result.dates.length > 30);
      setCompare(usable);
      if (!usable.length) setBtNote('真实日线样本不足，未生成回测；不生成模拟结果。');
    } finally {
      setBtLoading(false);
    }
  }

  const wfResult = compare.find((r) => r.wf)?.wf;

  const equitySeries = useMemo(() => compare.map((r, i) => ({
    id: r.id,
    label: r.label,
    values: r.result.equity,
    color: COLORS[i % COLORS.length],
    dash: r.id === 'equal' ? 'dashed' as const : 'solid' as const,
  })), [compare]);

  return (
    <div className="space-y-4">
      <Panel
        title="第一步 · 因子权重"
        subtitle="权重只在可用因子之间重新归一；缺失因子标缺，不记 0 分。价值/成长/质量为最新报告期截面，动量/低波为真实日线。"
        actions={<Pill tone={universe?.available ? 'good' : 'warn'}>{loadingUniverse ? '加载中' : universe?.available ? `覆盖 ${universe.coverage.covered}/${universe.coverage.total}` : '数据未接入'}</Pill>}
      >
        <div className="flex flex-wrap items-end gap-2">
          <Field label="股票池">
            <select className={inputCls} value={scope} onChange={(e) => setScope(e.target.value as 'hs300' | 'all')}>
              <option value="hs300">沪深300 当前成分</option>
              <option value="all">A股全市场（当日列表）</option>
            </select>
          </Field>
          <Field label="数据时点（PIT，可选）">
            <input className={inputCls} value={pitAsOf} onChange={(e) => setPitAsOf(e.target.value)} placeholder="YYYY-MM-DD" aria-label="财务可知时点" />
          </Field>
          <label className="flex items-center gap-2 text-[0.8125rem] text-[#aeb4c2]" title="只对少量手工静态行业标签生效；无标签的标的直接标缺，不参与排序。">
            <input type="checkbox" checked={neutralizeIndustry} onChange={(e) => setNeutralizeIndustry(e.target.checked)} className="accent-[#0ca678]" />
            行业内标准化（仅已有标签）
          </label>
          <Field label="策略模板">
            <select
              className={inputCls}
              value={preset}
              onChange={(e) => {
                setPreset(e.target.value);
                const hit = PRESETS.find((p) => p.id === e.target.value);
                if (hit) setWeights({ ...hit.weights });
              }}
            >
              {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              {preset === 'custom' && <option value="custom">自定义权重</option>}
            </select>
          </Field>
          <Field label="取价只数" hint="只能对已排序的前 N 只取真实日线，避免几千只并发拉行情">
            <select className={inputCls} value={priceLimit} onChange={(e) => setPriceLimit(Number(e.target.value))}>
              {[12, 24, 40].map((n) => <option key={n} value={n}>{n} 只</option>)}
            </select>
          </Field>
        </div>

        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          {FACTOR_KEYS.map((key) => (
            <label key={key} className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[0.8125rem] text-[#d8dce6]">{FACTOR_DEFS[key].label}</span>
                <span className="font-mono text-[0.8125rem] text-[#8fb0ff]">{weights[key]}</span>
              </div>
              <div className="mt-0.5 text-[0.75rem] text-[#7b8192]">{FACTOR_DEFS[key].short}</div>
              <input
                className="mt-2 w-full accent-[#4078ff]"
                type="range"
                min={0}
                max={60}
                step={5}
                value={weights[key]}
                onChange={(e) => changeWeight(key, Number(e.target.value))}
                aria-label={`${FACTOR_DEFS[key].label}权重`}
              />
              <div className="mt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">{FACTOR_DEFS[key].note}</div>
            </label>
          ))}
        </div>

        {loadError && <p className="mt-2 text-[0.75rem] text-[#f7b267]">{loadError}</p>}
        {universe && !universe.available && (
          <div className="mt-3 rounded border border-[#f59e4b]/30 bg-[#f59e4b]/5 p-3 text-[0.8125rem] leading-relaxed text-[#aeb4c2]">
            <p className="text-[#f7b267]">{universe.reason}</p>
            {universe.missing.length > 0 && <p className="mt-1">缺口：{universe.missing.join('；')}</p>}
            {universe.requirements.length > 0 && <p className="mt-1 text-[#7b8192]">启用条件：{universe.requirements.join('；')}</p>}
            <p className="mt-1 text-[#6b7180]">美股入口保留；当前只有 A 股批量财务，不能拿美股行情假装完成同一筛选。</p>
          </div>
        )}
      </Panel>

      {universe?.available && (
        <>
          <Panel
            title="第二步 · 真实日线与横截面得分"
            subtitle={`报告期 ${universe.reportDate ?? '—'} · 股票池 ${universe.universeSource ?? '—'} · 数据日期 ${universe.asOf ?? '—'}${universe.pitAsOf ? ` · PIT 可知时点 ${universe.pitAsOf}（pubDate ≤ 该日；首次抓取冻结）` : ' · 非 PIT（最新报告期）'}`}
            actions={
              <Button tone="primary" onClick={() => void loadPrices()} disabled={priceLoading || !pool.length}>
                {priceLoading ? '取价中…' : '取真实日线并打分'}
              </Button>
            }
          >
            {priceNote && <p className="mb-2 text-[0.75rem] text-[#8b91a1]">{priceNote}</p>}
            {ranked.length === 0 ? (
              <Empty>当前覆盖下没有可评分标的；换股票池或检查财务覆盖。</Empty>
            ) : (
              <div className="max-h-[30rem] overflow-auto">
                <table className="w-full min-w-[62rem] text-left text-[0.75rem]">
                  <thead className="sticky top-0 bg-[#0f1118] text-[#7b8192]">
                    <tr>
                      <th className="py-1.5 pr-2 font-normal">#</th>
                      <th className="py-1.5 pr-2 font-normal">标的</th>
                      <th className="py-1.5 pr-2 text-right font-normal">综合 Z</th>
                      {FACTOR_KEYS.map((k) => <th key={k} className="py-1.5 pr-2 text-right font-normal">{FACTOR_DEFS[k].label}</th>)}
                      <th className="py-1.5 pr-2 text-right font-normal">60日波动</th>
                      <th className="py-1.5 pr-2 text-right font-normal">PE / PB</th>
                      <th className="py-1.5 font-normal">缺口/剔除</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranked.slice(0, 60).map((r, i) => (
                      <tr key={r.symbol} className="border-t border-[#151823]">
                        <td className="py-1.5 pr-2 font-mono text-[#7b8192]">{i + 1}</td>
                        <td className="py-1.5 pr-2">
                          <button className="text-left text-[#d8dce6] hover:text-[#8fb0ff]" onClick={() => onOpenStock(r.symbol)} title="打开个股深度研究">
                            {r.name}
                          </button>
                          <div className="font-mono text-[0.75rem] text-[#6b7180]">{r.symbol}</div>
                          <QuickWatchButton symbol={r.symbol} name={r.name} />
                        </td>
                        <td className={`py-1.5 pr-2 text-right font-mono ${(r.score ?? 0) >= 0 ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}`}>{fmt(r.score, 2)}</td>
                        {FACTOR_KEYS.map((k) => (
                          <td key={k} className="py-1.5 pr-2 text-right font-mono text-[#aeb4c2]">{fmt(r.groupZ[k], 2)}</td>
                        ))}
                        <td className="py-1.5 pr-2 text-right font-mono text-[#aeb4c2]">{r.price?.vol60 == null ? '—' : `${(r.price.vol60 * 100).toFixed(1)}%`}</td>
                        <td className="py-1.5 pr-2 text-right font-mono text-[#aeb4c2]">{fmt(r.pe, 1)} / {fmt(r.pb, 1)}</td>
                        <td className="py-1.5 text-[#f7b267]">
                          {[...r.missingGroups, ...r.coverage.missing.map((m) => `财报缺${m}`)].join('；') || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <div className="grid gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]">
            <Panel title="第三步 · 组合构建" subtitle="从排名前 N 只里按方案配权；风险平价用真实 60 日波动率倒数，缺波动的标的退回等权。">
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="持仓数">
                  <select className={inputCls} value={topN} onChange={(e) => setTopN(Number(e.target.value))}>
                    {[5, 8, 12, 20].map((n) => <option key={n} value={n}>{n} 只</option>)}
                  </select>
                </Field>
                <Field label="配权方案">
                  <select className={inputCls} value={scheme} onChange={(e) => setScheme(e.target.value as typeof scheme)}>
                    <option value="equal">等权</option>
                    <option value="score">得分加权</option>
                    <option value="risk">风险平价（波动倒数）</option>
                  </select>
                </Field>
              </div>
              <div className="mt-3 space-y-1">
                {holdings.map((h) => (
                  <div key={h.symbol} className="flex items-center gap-2 border-b border-[#151823] py-1 last:border-0">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[0.8125rem] text-[#d8dce6]">{h.name}</div>
                      <div className="font-mono text-[0.75rem] text-[#6b7180]">{h.symbol} · 波动 {h.vol == null ? '缺' : `${(h.vol * 100).toFixed(1)}%`}</div>
                    </div>
                    <span className="font-mono text-[0.8125rem] text-[#8fb0ff]">{h.weight.toFixed(1)}%</span>
                  </div>
                ))}
                {!holdings.length && <Empty>还没有可持仓标的。</Empty>}
              </div>
              <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
                这是研究组合，不是推荐买入清单；集中度风险需要自行复核。
                {neutralizeIndustry
                  ? `已开启行业内标准化：仅 ${industryCoverage}/${scored.length} 只有手工静态行业标签，且同组需 ≥3 只才计算 z-score；其余全部标缺、不参与排序。这不是全市场行业中性化。`
                  : '未做行业/风格中性化；行业标签覆盖极低，开启后大多数标的会被标缺。'}
                {pitAsOf
                  ? `财务按 PIT 可知时点 ${pitAsOf} 构建（首次抓取冻结，非公告当日原始版本）。`
                  : '财务因子只有最新报告期、没有 PIT 历史回放；当前截面排序不能代表过去任一交易日的可得信息。'}
              </p>
            </Panel>

            <Panel
              title="第四步 · 策略对比回测"
              subtitle={`真实日线 · 每 ${rebalanceDays} 个交易日调仓 · 单边 ${feeBps + slippageBps}bps · 只做多 · t 日信号 t+1 日成交`}
              actions={<Button tone="primary" onClick={() => void runCompare()} disabled={btLoading}>{btLoading ? '回测中…' : '运行全部策略'}</Button>}
            >
              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="调仓周期">
                  <select className={inputCls} value={rebalanceDays} onChange={(e) => setRebalanceDays(Number(e.target.value))}>
                    {[10, 20, 40, 60].map((n) => <option key={n} value={n}>{n} 交易日</option>)}
                  </select>
                </Field>
                <Field label="费用 bps/边"><input className={inputCls} value={feeBps} onChange={(e) => setFeeBps(Number(e.target.value))} inputMode="numeric" /></Field>
                <Field label="滑点 bps/边"><input className={inputCls} value={slippageBps} onChange={(e) => setSlippageBps(Number(e.target.value))} inputMode="numeric" /></Field>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <label className="flex items-center gap-2 text-[0.8125rem] text-[#aeb4c2]">
                  <input type="checkbox" checked={wfEnabled} onChange={(e) => setWfEnabled(e.target.checked)} className="accent-[#0ca678]" />
                  Walk-forward（训练段选参，验证段冻结）
                </label>
                <Field label="折数">
                  <select className={inputCls} value={wfFolds} onChange={(e) => setWfFolds(Number(e.target.value))} disabled={!wfEnabled}>
                    {[2, 3, 4].map((n) => <option key={n} value={n}>{n} 折</option>)}
                  </select>
                </Field>
                <Field label="训练比例">
                  <select className={inputCls} value={wfTrainRatio} onChange={(e) => setWfTrainRatio(Number(e.target.value))} disabled={!wfEnabled}>
                    {[0.6, 0.7, 0.8].map((n) => <option key={n} value={n}>{Math.round(n * 100)}%</option>)}
                  </select>
                </Field>
              </div>
              {btNote && <p className="mt-2 text-[0.75rem] text-[#f7b267]">{btNote}</p>}
              {compare.length > 0 && (
                <>
                  <div className="mt-3 overflow-auto">
                    <table className="w-full min-w-[46rem] text-left text-[0.75rem]">
                      <thead className="text-[#7b8192]">
                        <tr>
                          <th className="py-1 pr-2 font-normal">策略</th>
                          <th className="py-1 pr-2 text-right font-normal">总收益</th>
                          <th className="py-1 pr-2 text-right font-normal">年化</th>
                          <th className="py-1 pr-2 text-right font-normal">最大回撤</th>
                          <th className="py-1 pr-2 text-right font-normal">夏普</th>
                          <th className="py-1 pr-2 text-right font-normal">年化波动</th>
                          <th className="py-1 pr-2 text-right font-normal">调仓</th>
                          <th className="py-1 text-right font-normal">平均换手</th>
                        </tr>
                      </thead>
                      <tbody>
                        {compare.map((r) => (
                          <tr key={r.id} className="border-t border-[#151823]">
                            <td className="py-1 pr-2 text-[#d8dce6]">{r.label}</td>
                            <td className={`py-1 pr-2 text-right font-mono ${(r.result.metrics.totalReturn ?? 0) >= 0 ? 'text-[#ff7b80]' : 'text-[#3dd9a4]'}`}>{fmt(r.result.metrics.totalReturn, 1, '%')}</td>
                            <td className="py-1 pr-2 text-right font-mono text-[#aeb4c2]">{fmt(r.result.metrics.annualizedReturn, 1, '%')}</td>
                            <td className="py-1 pr-2 text-right font-mono text-[#f7b267]">{fmt(r.result.metrics.maxDrawdown, 1, '%')}</td>
                            <td className="py-1 pr-2 text-right font-mono text-[#aeb4c2]">{fmt(r.result.metrics.sharpe)}</td>
                            <td className="py-1 pr-2 text-right font-mono text-[#aeb4c2]">{fmt(r.result.metrics.annualizedVol, 1, '%')}</td>
                            <td className="py-1 pr-2 text-right font-mono text-[#aeb4c2]">{r.result.rebalances}</td>
                            <td className="py-1 text-right font-mono text-[#aeb4c2]">{fmt(r.result.avgTurnover, 1, '%')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {wfResult && (
                    <div className="mt-3 rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                      <div className="text-[0.75rem] text-[#c4c9d6]">
                        Walk-forward 分段 · {wfResult.folds} 折 · 训练 {Math.round(wfResult.trainRatio * 100)}% · 验证段合计 {fmt(wfResult.oosMetrics.totalReturn, 1, '%')} / 夏普 {fmt(wfResult.oosMetrics.sharpe)}
                      </div>
                      {wfResult.perFold.length > 0 ? (
                        <div className="mt-2 overflow-auto">
                          <table className="w-full min-w-[44rem] text-left text-[0.75rem]">
                            <thead className="text-[#7b8192]">
                              <tr><th className="py-1 pr-2">折</th><th className="py-1 pr-2">训练区间</th><th className="py-1 pr-2">验证区间</th><th className="py-1 pr-2">选中参数</th><th className="py-1 pr-2 text-right">训练夏普</th><th className="py-1 pr-2 text-right">验证收益</th><th className="py-1 text-right">验证夏普</th></tr>
                            </thead>
                            <tbody>
                              {wfResult.perFold.map((f) => (
                                <tr key={f.fold} className="border-t border-[#151823]">
                                  <td className="py-1 pr-2">{f.fold}</td>
                                  <td className="py-1 pr-2 font-mono text-[#8b91a1]">{wfResult.splitDates.find((s) => s.fold === f.fold)?.train.join(' → ')}</td>
                                  <td className="py-1 pr-2 font-mono text-[#8b91a1]">{wfResult.splitDates.find((s) => s.fold === f.fold)?.test.join(' → ')}</td>
                                  <td className="py-1 pr-2 font-mono text-[#8fb0ff]">{f.chosen.strategy} / {f.chosen.rebalanceDays}日</td>
                                  <td className="py-1 pr-2 text-right font-mono">{fmt(f.trainSharpe)}</td>
                                  <td className="py-1 pr-2 text-right font-mono">{fmt(f.testReturn, 1, '%')}</td>
                                  <td className="py-1 text-right font-mono">{fmt(f.testSharpe)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : <p className="mt-2 text-[0.75rem] text-[#f7b267]">没有足够样本生成任何有效折。</p>}
                      <ul className="mt-2 space-y-0.5 text-[0.75rem] leading-relaxed text-[#f7b267]">
                        {wfResult.limitations.map((item) => <li key={item}>· {item}</li>)}
                      </ul>
                    </div>
                  )}
                  <div className="mt-3">
                    <OverlayChart
                      dates={compare[0].result.dates}
                      series={equitySeries}
                      height="20rem"
                      yLabel="净值（起点 100）"
                      initialHidden={equitySeries.slice(1, -1).map((s) => s.id)}
                      emptyText="回测样本不足；非 PIT、无样本外，不作为交易依据"
                    />
                  </div>
                  <p className="mt-2 text-[0.75rem] leading-relaxed text-[#6b7180]">
                    {compare[0].result.note} 样本 {compare[0].result.dates.length} 个交易日，数据截至 {compare[0].result.asOf ?? '—'}；
                    基准为同一批标的的等权买入持有。回测不含涨跌停无法成交、停牌与部分成交的精细撮合。
                    <span className="text-[#f7b267]"> 选池用当前排名、财务非 PIT；walk-forward 只在训练段选参、验证段冻结，属于参数选择层面的样本外，不是全流程真样本外。结果只用于研究对照，不作为交易依据。</span>
                  </p>
                </>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
