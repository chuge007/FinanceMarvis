/**
 * 组合流动性（ADV20）与持仓相关矩阵。
 *
 * 只用真实个股日线；取不到就显式标不可得，不用指数或行业代理冒充持仓流动性。
 * 相关性按日期交集 + 对数收益计算，样本不足返回 null。
 */
import { useMemo } from 'react';
import { useHoldingBars } from '../../core/data/hooks';
import { logReturns } from '../../core/analysis/series';
import { pearson } from '../../shared/utils/seriesStats';
import { Empty, Panel } from '../../shared/ui';
import type { Position } from '../../stores/usePortfolioStore';

interface DatedClose { date: string; value: number }

function closesOf(bars: Array<{ time: string; close: number }> | undefined): DatedClose[] {
  return (bars ?? [])
    .map((b) => ({ date: String(b.time).slice(0, 10), value: Number(b.close) }))
    .filter((p) => Number.isFinite(p.value) && p.value > 0 && Boolean(p.date));
}

function correlation(a: DatedClose[], b: DatedClose[], window = 60): number | null {
  const bm = new Map(b.map((p) => [p.date, p.value]));
  const dates: string[] = [];
  const av: number[] = [];
  const bv: number[] = [];
  for (const p of a) {
    const other = bm.get(p.date);
    if (other == null) continue;
    dates.push(p.date);
    av.push(p.value);
    bv.push(other);
  }
  const tailDates = dates.slice(-(window + 1));
  const ra = logReturns(av.slice(-(window + 1)));
  const rb = logReturns(bv.slice(-(window + 1)));
  if (tailDates.length < 20 || ra.length < 19 || rb.length < 19) return null;
  return pearson(ra, rb);
}

function cellColor(v: number | null): string {
  if (v == null) return 'text-[#6b7180]';
  if (v >= 0.8) return 'text-[#f87171]';
  if (v >= 0.5) return 'text-[#f7b267]';
  if (v <= -0.5) return 'text-[#3dd9a4]';
  return 'text-[#aeb4c2]';
}

export function LiquidityCorrelationPanel({ positions }: { positions: Position[] }) {
  const holdings = useMemo(
    () => positions
      .filter((p) => (p.market === 'CN' || p.market === 'US') && /^[0-9a-zA-Z.]+$/.test(p.symbol))
      .slice(0, 12)
      .map((p) => ({ symbol: p.symbol.trim().toUpperCase(), market: p.market as 'CN' | 'US' })),
    [positions],
  );
  const { data, isLoading, error } = useHoldingBars(holdings, '1y');
  const symbols = useMemo(() => [...new Set(holdings.map((h) => h.symbol))], [holdings]);
  const closes = useMemo(() => {
    const map = new Map<string, DatedClose[]>();
    for (const s of symbols) map.set(s, closesOf(data?.bars.get(s)));
    return map;
  }, [symbols, data]);

  const advRows = useMemo(() => symbols.map((symbol) => {
    const bars = data?.bars.get(symbol) ?? [];
    const volumes = bars.slice(-20).map((b) => Number((b as { volume?: number }).volume)).filter((v) => Number.isFinite(v) && v > 0);
    return {
      symbol,
      adv20: volumes.length >= 20 ? volumes.reduce((a, b) => a + b, 0) / volumes.length : null,
      asOf: bars.at(-1)?.time.slice(0, 10) ?? null,
      points: bars.length,
    };
  }), [symbols, data]);

  const matrix = useMemo(() => symbols.map((row) => symbols.map((col) => {
    if (row === col) return 1;
    return correlation(closes.get(row) ?? [], closes.get(col) ?? []);
  })), [symbols, closes]);

  const missing = data?.missing ?? [];
  const unsupported = positions.filter((p) => p.market !== 'CN' && p.market !== 'US').map((p) => p.symbol);

  return (
    <Panel
      title="流动性与相关矩阵"
      subtitle="ADV20 用真实个股日线成交量；相关性用 60 个共同交易日的对数收益。缺数据显式标不可得。"
    >
      {holdings.length === 0 ? (
        <Empty>没有可计算的美股/A 股持仓；港股与加密暂不纳入流动性口径。</Empty>
      ) : isLoading ? (
        <p className="text-[0.8125rem] text-[#8b91a1]">正在读取持仓日线…</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] text-left text-[0.75rem]">
              <thead className="text-[#7b8192]">
                <tr><th className="py-1 pr-3">标的</th><th className="py-1 pr-3 text-right">ADV20</th><th className="py-1 pr-3 text-right">日线点数</th><th className="py-1 text-right">数据日期</th></tr>
              </thead>
              <tbody>
                {advRows.map((row) => (
                  <tr key={row.symbol} className="border-t border-[#151823]">
                    <td className="py-1 pr-3 font-mono text-[#d8dce6]">{row.symbol}</td>
                    <td className="py-1 pr-3 text-right font-mono">{row.adv20 == null ? '不可得' : Math.round(row.adv20).toLocaleString('en-US')}</td>
                    <td className="py-1 pr-3 text-right font-mono">{row.points || '—'}</td>
                    <td className="py-1 text-right font-mono text-[#6b7180]">{row.asOf ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[32rem] text-center text-[0.75rem]">
              <thead className="text-[#7b8192]">
                <tr><th className="py-1 pr-2 text-left">相关</th>{symbols.map((s) => <th key={s} className="py-1 pr-2 font-mono font-normal">{s}</th>)}</tr>
              </thead>
              <tbody>
                {symbols.map((row, i) => (
                  <tr key={row} className="border-t border-[#151823]">
                    <td className="py-1 pr-2 text-left font-mono text-[#d8dce6]">{row}</td>
                    {symbols.map((col, j) => (
                      <td key={col} className={`py-1 pr-2 font-mono ${i === j ? 'text-[#6b7180]' : cellColor(matrix[i]?.[j] ?? null)}`}>
                        {matrix[i]?.[j] == null ? '—' : matrix[i][j].toFixed(2)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {(missing.length > 0 || unsupported.length > 0 || error) && (
            <div className="mt-2 space-y-1 text-[0.75rem] leading-relaxed text-[#f7b267]">
              {error && <p>· 日线读取失败：{error instanceof Error ? error.message : '未知错误'}</p>}
              {missing.length > 0 && <p>· 无真实日线：{missing.join('、')}（不填 0，不用指数代理）</p>}
              {unsupported.length > 0 && <p>· 未纳入流动性口径：{unsupported.join('、')}</p>}
            </div>
          )}
          <p className="mt-2 text-[0.75rem] text-[#6b7180]">
            口径：未复权收盘 · 对数收益 · 共同交易日不足 20 个显示「—」；A 股与美股成交量单位不同，不可直接相加。
          </p>
        </>
      )}
    </Panel>
  );
}
