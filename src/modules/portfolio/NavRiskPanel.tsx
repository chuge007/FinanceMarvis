/**
 * 组合净值归档与风险指标。
 * 净值来自本机手工记录（position/cash 快照），不伪造历史；样本不足时明确写不可计算。
 */
import { useMemo, useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { usePortfolioStore } from '../../stores/usePortfolioStore';
import { useCatalog, useSeries } from '../../core/data/hooks';
import { annualizedVolPct, computeNavRisk, riskContributionProxy } from '../../core/risk/portfolioRisk';
import { useEvidenceStore } from '../../stores/useEvidenceStore';
import { OverlayChart } from '../../core/charts/OverlayChart';
import { Button, KeyValue, Panel, Pill } from '../../shared/ui';

function pct(v: number | null | undefined, digits = 1): string {
  return v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

/** 与行情解析保持同样的目录匹配口径：先精确 id，再后缀，再标签；优先同市场。 */
function matchSeriesId(
  sources: Array<{ id: string; label: string; market?: string }>,
  symbol: string,
  market: string,
): string | null {
  const text = symbol.trim().toLowerCase();
  if (!text) return null;
  const sameMarket = sources.filter((s) => String(s.market ?? '').toUpperCase() === market.toUpperCase());
  const pool = sameMarket.length ? sameMarket : sources;
  return pool.find((s) => s.id.toLowerCase() === text)?.id
    ?? pool.find((s) => s.id.toLowerCase().endsWith(`:${text}`))?.id
    ?? pool.find((s) => s.label.toLowerCase() === text)?.id
    ?? null;
}

export function NavRiskPanel() {
  const market = useAppStore((s) => s.market);
  const nav = usePortfolioStore((s) => s.nav);
  const positions = usePortfolioStore((s) => s.positions);
  const recordNav = usePortfolioStore((s) => s.recordNav);
  const openEvidence = useEvidenceStore((s) => s.open);
  const [message, setMessage] = useState('');
  const benchmarkId = market === 'CN' ? 'cn:index:sh000300' : 'yahoo:SPY';
  const catalog = useCatalog();
  const bench = useSeries([benchmarkId], '1y', true);
  const benchmark = useMemo(
    () => (bench.data?.series?.[0]?.points ?? []).map((p) => ({ date: p.date, value: Number(p.value) })).filter((p) => Number.isFinite(p.value)),
    [bench.data],
  );
  const risk = useMemo(() => computeNavRisk(nav, benchmark), [nav, benchmark]);

  // 持仓日线按目录匹配 symbol → seriesId，react-query 按相同 key 缓存，不会因重渲染重复请求。
  const { seriesIds, seriesBySymbol } = useMemo(() => {
    const sources = catalog.data?.sources ?? [];
    const idBySymbol: Record<string, string> = {};
    for (const p of positions) {
      if (idBySymbol[p.symbol]) continue;
      const id = matchSeriesId(sources, p.symbol, p.market);
      if (id) idBySymbol[p.symbol] = id;
    }
    return { seriesIds: [...new Set(Object.values(idBySymbol))], seriesBySymbol: idBySymbol };
  }, [positions, catalog.data]);
  const holdingSeries = useSeries(seriesIds, '1y', seriesIds.length > 0);
  const volBySymbol = useMemo(() => {
    const out: Record<string, number | null> = {};
    const bundles = holdingSeries.data?.series ?? [];
    for (const [symbol, id] of Object.entries(seriesBySymbol)) {
      const bundle = bundles.find((s) => s.id === id);
      out[symbol] = annualizedVolPct(bundle?.points ?? []);
    }
    return out;
  }, [holdingSeries.data, seriesBySymbol]);
  const contrib = useMemo(
    () => riskContributionProxy(
      positions.map((p) => ({ symbol: p.symbol, weight: p.weight })),
      volBySymbol,
      { volBySymbol },
    ),
    [positions, volBySymbol],
  );
  const volUnavailable = contrib.length > 0 && contrib.every((r) => r.contribution == null);

  async function record() {
    const out = await recordNav();
    setMessage(out.ok ? '已记录今日净值。' : out.reason ?? '记录失败');
  }

  return (
    <Panel
      title="组合净值与风险指标"
      subtitle="每天记录一次总资产，才能算自己的回撤/波动/Beta；样本不足时写“不可计算”，不用沪深300替代组合收益。"
      actions={<Pill tone={risk.count >= 2 ? 'good' : 'missing'}>{risk.count} 个净值观测</Pill>}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button tone="primary" onClick={() => void record()}>记录今日净值</Button>
        <Button tone="ghost" onClick={() => openEvidence({ id: 'workspace:nav', label: '组合净值来源', value: risk.lastDate ?? '—', asOf: risk.lastDate, source: 'local:workspace/nav', note: '净值=持仓市值+手工现金；行情来自真实报价或手工估值。逐日持仓权重未归档，所以不做持仓级风险归因。' })}>查看净值来源</Button>
        <span className="text-[0.75rem] text-[#6b7180]">{message || '记录的是当前总资产 = 持仓市值 + 手工现金；行情缺失时用手工估值并标注。'}</span>
      </div>

      {risk.count >= 2 ? (
        <div className="mt-3">
          <OverlayChart
            dates={nav.map((p) => p.date)}
            series={[{ id: 'nav', label: '组合净值', values: nav.map((p) => p.value), color: '#8fb0ff' }]}
            height="14rem"
            yLabel="总资产"
            emptyText="净值样本不足"
          />
        </div>
      ) : <p className="mt-2 text-[0.8125rem] text-[#f7b267]">当前只有 {risk.count} 个净值观测，至少 2 个才能画走势。</p>}

      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <KeyValue label="累计收益" value={pct(risk.totalReturnPct)} />
        <KeyValue label="最大回撤" value={pct(risk.maxDrawdownPct)} tone={risk.maxDrawdownPct != null && risk.maxDrawdownPct > 15 ? 'bad' : 'neutral'} />
        <KeyValue label="年化波动（样本）" value={pct(risk.annVolPct)} />
        <KeyValue label="下行波动（样本）" value={pct(risk.downsideVolPct)} />
        <KeyValue label="VaR 95%（历史法）" value={pct(risk.var95Pct)} />
        <KeyValue label="CVaR 95%（历史法）" value={pct(risk.cvar95Pct)} />
        <KeyValue label="Sharpe（样本）" value={risk.sharpe == null ? '—' : risk.sharpe.toFixed(2)} />
        <KeyValue label="Beta vs 基准" value={risk.beta == null ? '—' : risk.beta.toFixed(2)} />
        <KeyValue label="与基准相关性" value={risk.correlation == null ? '—' : risk.correlation.toFixed(2)} />
        <KeyValue label="最好 / 最差日" value={`${pct(risk.bestDayPct)} / ${pct(risk.worstDayPct)}`} />
      </div>

      {risk.unavailable.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[0.75rem] leading-relaxed text-[#7b8192]">
          {risk.unavailable.map((u) => <li key={u}>· {u}</li>)}
        </ul>
      )}

      {contrib.length > 0 && (
        <div className="mt-3 rounded border border-[#1a1d26] bg-[#0b0d13] p-2">
          <div className="mb-1 text-[0.8125rem] text-[#c4c9d6]">风险贡献代理（权重 × 年化波动 · caliber=proxy）</div>
          {volUnavailable && (
            <p className="mb-1 text-[0.75rem] text-[#f7b267]">波动序列不可得：目录未匹配到持仓日线或有效样本不足，风险贡献未计算。</p>
          )}
          <div className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">
            {contrib.slice(0, 12).map((r) => (
              <div key={r.symbol} className="flex items-center justify-between gap-2 text-[0.75rem]">
                <span className="truncate text-[#aeb4c2]">{r.symbol}</span>
                <span className="font-mono text-[#d8dce6]">权重 {r.weight.toFixed(1)}% · {r.contribution == null ? '波动序列不可得' : pct(r.contribution)}</span>
              </div>
            ))}
          </div>
          <p className="mt-1 text-[0.75rem] text-[#6b7180]">这是权重×波动的排序代理，不是真实风险分解；逐日持仓收益不足时不做归因。</p>
        </div>
      )}
    </Panel>
  );
}
