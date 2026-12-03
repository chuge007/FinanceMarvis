/**
 * 研究页回测入口：只调用本地真实日线 + MA 执行内核。
 *
 * 结果强制展示净收益、成本、样本外与基准；样本外不足时明确写“无结论”，
 * 不把全样本收益当可交易结果，也不把回测放进动作区。
 */
import { useEffect, useMemo, useState } from 'react';
import { apiGet, apiPost } from '../../core/data/client';
import { Button, Empty, Field, KeyValue, Panel, Pill, inputCls } from '../../shared/ui';

interface Target {
  id: string;
  label: string;
  source: string;
  market: string;
  unit?: string;
  points: number;
  first: string | null;
  last: string | null;
}

interface Metrics {
  annualizedReturn: number | null;
  annualizedVol: number | null;
  maxDrawdown: number | null;
  sharpe: number | null;
  sortino: number | null;
  calmar: number | null;
}

interface SampleSlice {
  days: number;
  totalReturn: number;
  metrics: Metrics;
}

interface BacktestRun {
  id: string;
  seriesId: string;
  label: string;
  days: number;
  trades: number;
  winRate: number | null;
  totalReturn: number;
  grossTotalReturn: number;
  metrics: Metrics;
  benchmark: { totalReturn: number; metrics: Metrics };
  sample: {
    trainRatio: number;
    splitDate: string | null;
    inSample: SampleSlice | null;
    outOfSample: SampleSlice | null;
    isTrueOutOfSample?: boolean;
    note?: string;
  };
  sensitivity?: {
    grid: Array<{ fast: number; slow: number; inSampleReturn: number; outOfSampleReturn: number; inSampleSharpe: number | null }>;
    note: string;
  };
  costs: { feeBps: number; slippageBps: number; perSideBps: number; transitions: number; note: string };
  assumptions: Record<string, string | boolean>;
  skipped: number;
  range?: { start: string | null; end: string | null };
  tradesLog: Array<{ entryDate: string | null; exitDate: string | null; ret: number; open?: boolean }>;
  allTrades?: Array<{ entryDate: string | null; exitDate: string | null; ret: number; open?: boolean }>;
}

function fmt(v: number | null | undefined, digits = 2, suffix = ''): string {
  return v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(digits)}${suffix}`;
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function tradesCsv(run: BacktestRun): string {
  const header = 'entryDate,exitDate,returnPct,open';
  const rows = (run.allTrades ?? run.tradesLog).map((trade) => [
    trade.entryDate ?? '',
    trade.exitDate ?? '',
    (trade.ret * 100).toFixed(4),
    trade.open ? 'true' : 'false',
  ].join(','));
  return [header, ...rows].join('\n');
}

export function BacktestPanel({ defaultSeriesId }: { defaultSeriesId?: string }) {
  const [targets, setTargets] = useState<Target[]>([]);
  const [seriesId, setSeriesId] = useState(defaultSeriesId ?? '');
  const [fast, setFast] = useState(10);
  const [slow, setSlow] = useState(30);
  const [feeBps, setFeeBps] = useState(3);
  const [slippageBps, setSlippageBps] = useState(2);
  const [trainRatio, setTrainRatio] = useState(0.7);
  const [run, setRun] = useState<BacktestRun | null>(null);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    void apiGet<{ targets: Target[] }>('/strategy/targets')
      .then((env) => {
        const list = env.data.targets.filter((t) => t.points > 0);
        setTargets(list);
        setSeriesId((prev) => prev || (defaultSeriesId && list.some((t) => t.id === defaultSeriesId) ? defaultSeriesId : list[0]?.id ?? ''));
      })
      .catch((err) => setNote(err instanceof Error ? err.message : '回测标的加载失败'));
  }, [defaultSeriesId]);

  const selected = useMemo(() => targets.find((t) => t.id === seriesId), [targets, seriesId]);
  const canRun = Boolean(seriesId) && !loading && fast >= 2 && slow > fast;

  async function execute() {
    setLoading(true);
    setNote('');
    setRun(null);
    try {
      const env = await apiPost<{ run: BacktestRun | null }>('/strategy/backtest', {
        engine: 'ma-cross',
        seriesId,
        fast,
        slow,
        feeBps,
        slippageBps,
        trainRatio,
      });
      if (!env.data.run) {
        setNote((env.meta.missing ?? ['本地样本不足，未生成回测']).join('；'));
      } else {
        setRun({ ...env.data.run, tradesLog: env.data.run.tradesLog ?? [] });
      }
    } catch (err) {
      setNote(err instanceof Error ? err.message : '回测失败');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Panel
      title="回测 · 先看成本后看收益"
      subtitle="本地真实价格日线，MA 交叉，t 日收盘信号、t+1 日收盘成交；只做多。选股未接入：本地没有点时股票池/财务覆盖，不生成候选股。结果不进入动作区，不构成投资建议。"
      actions={<Pill tone="warn">研究原型 · 非实盘</Pill>}
    >
      {targets.length === 0 ? (
        <Empty>本地没有可回测的日频序列。先在「数据」页回填历史。</Empty>
      ) : (
        <>
          <div className="grid gap-2 md:grid-cols-6">
            <Field label="标的" className="md:col-span-2">
              <select className={inputCls} value={seriesId} onChange={(e) => setSeriesId(e.target.value)}>
                {targets.map((t) => (
                  <option key={t.id} value={t.id}>{t.label} · {t.points} 点</option>
                ))}
              </select>
            </Field>
            <Field label="快线"><input className={inputCls} value={fast} onChange={(e) => setFast(Number(e.target.value))} inputMode="numeric" /></Field>
            <Field label="慢线"><input className={inputCls} value={slow} onChange={(e) => setSlow(Number(e.target.value))} inputMode="numeric" /></Field>
            <Field label="费用 bps/边"><input className={inputCls} value={feeBps} onChange={(e) => setFeeBps(Number(e.target.value))} inputMode="decimal" /></Field>
            <Field label="滑点 bps/边"><input className={inputCls} value={slippageBps} onChange={(e) => setSlippageBps(Number(e.target.value))} inputMode="decimal" /></Field>
          </div>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <Field label="样本内比例">
              <select className={inputCls} value={trainRatio} onChange={(e) => setTrainRatio(Number(e.target.value))}>
                <option value={0.6}>60% / 40%</option>
                <option value={0.7}>70% / 30%</option>
                <option value={0.8}>80% / 20%</option>
              </select>
            </Field>
            <Button tone="primary" onClick={() => void execute()} disabled={!canRun}>{loading ? '回测中…' : '运行回测'}</Button>
            {selected && <span className="pb-1 text-[0.75rem] text-[#6b7180]">{selected.id} · {selected.first ?? '—'} → {selected.last ?? '—'} · {selected.source}</span>}
          </div>
          {note && <p className="mt-2 text-[0.75rem] text-[#f7b267]">{note}</p>}

          {run && (
            <div className="mt-4 space-y-3">
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <KeyValue label="净收益" value={fmt(run.totalReturn, 2, '%')} tone={run.totalReturn >= 0 ? 'good' : 'bad'} />
                <KeyValue label="毛收益" value={fmt(run.grossTotalReturn, 2, '%')} />
                <KeyValue label="买入持有基准" value={fmt(run.benchmark.totalReturn, 2, '%')} />
                <KeyValue label="单边成本" value={`${run.costs.perSideBps} bps`} />
              </div>

              <div className="grid gap-3 lg:grid-cols-3">
                <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                  <div className="text-[0.75rem] text-[#8b91a1]">全样本</div>
                  <KeyValue label="交易日" value={String(run.days)} />
                  <KeyValue label="交易次数" value={String(run.trades)} />
                  <KeyValue label="胜率" value={run.winRate == null ? '—' : `${run.winRate}%`} />
                  <KeyValue label="年化" value={fmt(run.metrics.annualizedReturn == null ? null : run.metrics.annualizedReturn * 100, 2, '%')} />
                  <KeyValue label="最大回撤" value={fmt(run.metrics.maxDrawdown, 2, '%')} />
                </div>
                <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                  <div className="text-[0.75rem] text-[#8b91a1]">样本内 {Math.round(run.sample.trainRatio * 100)}%</div>
                  {run.sample.inSample ? (
                    <>
                      <KeyValue label="天数" value={String(run.sample.inSample.days)} />
                      <KeyValue label="收益" value={fmt(run.sample.inSample.totalReturn, 2, '%')} />
                      <KeyValue label="夏普" value={fmt(run.sample.inSample.metrics.sharpe)} />
                    </>
                  ) : <p className="mt-1 text-[0.75rem] text-[#f7b267]">样本不足 20 日，不生成样本内结论。</p>}
                </div>
                <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                  <div className="text-[0.75rem] text-[#8b91a1]">样本外 {100 - Math.round(run.sample.trainRatio * 100)}%</div>
                  {run.sample.outOfSample ? (
                    <>
                      <KeyValue label="天数" value={String(run.sample.outOfSample.days)} />
                      <KeyValue label="收益" value={fmt(run.sample.outOfSample.totalReturn, 2, '%')} />
                      <KeyValue label="夏普" value={fmt(run.sample.outOfSample.metrics.sharpe)} />
                    </>
                  ) : <p className="mt-1 text-[0.75rem] text-[#f7b267]">样本外不足 20 日，不能据此判断策略有效。</p>}
                </div>
              </div>

              <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3 text-[0.75rem] leading-relaxed text-[#8b91a1]">
                <p>成本：{run.costs.note} 换仓 {run.costs.transitions} 次；跳过非正价/缺失点 {run.skipped} 个。</p>
                <p className="mt-1">成交假设：{String(run.assumptions.execution)}；同日成交 {String(run.assumptions.sameBar)}；T+1 约束 {String(run.assumptions.tPlusOne)}；强制平仓 {String(run.assumptions.forcedExit)}。</p>
                <p className="mt-1 text-[#f7b267]">回测只用于验证规则在历史样本上的行为；不提供目标价、买卖点，也不代表未来收益。</p>
                {run.sample.note && <p className="mt-1 text-[#f7b267]">{run.sample.note}</p>}
              </div>

              {run.sensitivity && run.sensitivity.grid.length > 0 && (
                <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
                  <div className="text-[0.75rem] text-[#c4c9d6]">参数敏感性（{run.sensitivity.grid.length} 组）</div>
                  <p className="mt-1 text-[0.75rem] text-[#6b7180]">{run.sensitivity.note}</p>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-left text-[0.75rem]">
                      <thead className="text-[#7b8192]">
                        <tr><th className="py-1 pr-3">快/慢线</th><th className="py-1 pr-3 text-right">前段收益</th><th className="py-1 pr-3 text-right">后段收益</th><th className="py-1 text-right">前段夏普</th></tr>
                      </thead>
                      <tbody>
                        {run.sensitivity.grid.slice(0, 8).map((row) => (
                          <tr key={`${row.fast}-${row.slow}`} className="border-t border-[#151823]">
                            <td className="py-1 pr-3 font-mono">{row.fast}/{row.slow}</td>
                            <td className="py-1 pr-3 text-right font-mono">{fmt(row.inSampleReturn, 1, '%')}</td>
                            <td className="py-1 pr-3 text-right font-mono">{fmt(row.outOfSampleReturn, 1, '%')}</td>
                            <td className="py-1 text-right font-mono">{fmt(row.inSampleSharpe)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div data-testid="backtest-trades">
                <Panel
                  title="逐笔明细"
                  subtitle={`最近 ${run.tradesLog.length} 笔（最多 30）；未平仓交易标“持仓中”，收益按最后一天市值计。`}
                  actions={<Button onClick={() => downloadCsv(`${run.seriesId.replace(/[^\w.-]/g, '_')}-trades.csv`, tradesCsv(run))} disabled={!run.tradesLog.length}>导出 CSV</Button>}
                >
                  {run.tradesLog.length === 0 ? (
                    <Empty>这段区间没有闭合交易。</Empty>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[0.75rem]">
                        <thead className="text-[#7b8192]">
                          <tr>
                            <th className="py-1 pr-3 font-medium">入场</th>
                            <th className="py-1 pr-3 font-medium">出场</th>
                            <th className="py-1 pr-3 font-medium">收益</th>
                            <th className="py-1 font-medium">状态</th>
                          </tr>
                        </thead>
                        <tbody>
                          {run.tradesLog.map((trade, index) => (
                            <tr key={`${trade.entryDate ?? 'open'}-${index}`} className="border-t border-[#151823]">
                              <td className="py-1 pr-3 font-mono text-[#aeb4c2]">{trade.entryDate ?? '—'}</td>
                              <td className="py-1 pr-3 font-mono text-[#aeb4c2]">{trade.exitDate ?? '—'}</td>
                              <td className={`py-1 pr-3 font-mono ${trade.ret >= 0 ? 'text-[#3dd9a4]' : 'text-[#ff7b80]'}`}>{(trade.ret * 100).toFixed(2)}%</td>
                              <td className="py-1 text-[#7b8192]">{trade.open ? '持仓中' : '已闭合'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Panel>
              </div>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
