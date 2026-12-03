/**
 * 风险预算 → 仓位测算：把画像的 maxLossPct 变成可执行的股数、金额与风险占用。
 * 只算不执行；结果可以写入决策日志并进入到期复盘。
 */
import { useMemo, useState } from 'react';
import { useDecisionStore } from '../../stores/useDecisionStore';
import { computePositionSize, estimatePortfolioHeatPct } from '../../core/risk/positionSizing';
import { useEvidenceStore } from '../../stores/useEvidenceStore';
import type { PortfolioSummary, Position } from '../../stores/usePortfolioStore';
import { Button, KeyValue, Panel, Pill, inputCls } from '../../shared/ui';

function num(v: string): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const EMPTY_STOPS: Record<string, number | null> = {};

export function PositionSizingPanel({
  positions,
  summary,
  maxLossPct,
  currentHeatPct,
  stopBySymbol = EMPTY_STOPS,
}: {
  positions: Position[];
  summary: PortfolioSummary;
  maxLossPct: number | null;
  /** 主代理可传入已算好的真实 heat；未传时按持仓止损价从 store 数据估算。 */
  currentHeatPct?: number | null;
  stopBySymbol?: Record<string, number | null | undefined>;
}) {
  const addDecision = useDecisionStore((s) => s.add);
  const openEvidence = useEvidenceStore((s) => s.open);
  const [symbol, setSymbol] = useState(positions[0]?.symbol ?? '');
  const [entry, setEntry] = useState('');
  const [stop, setStop] = useState('');
  const [atr, setAtr] = useState('');
  const [corr, setCorr] = useState('0');
  const [savedPlanId, setSavedPlanId] = useState<string | null>(null);

  const chosen = positions.find((p) => p.symbol.toLowerCase() === symbol.toLowerCase());
  const defaultLot = chosen?.market === 'CN' ? 100 : 1;
  const [lot, setLot] = useState(String(defaultLot));

  const heat = useMemo(() => {
    if (currentHeatPct != null && Number.isFinite(currentHeatPct)) {
      return {
        heatPct: currentHeatPct as number,
        caliber: 'stop-risk' as const,
        reason: null as string | null,
        warnings: [] as string[],
      };
    }
    return estimatePortfolioHeatPct({
      positions: positions.map((p) => ({
        symbol: p.symbol,
        marketValue: p.marketValue,
        currentPrice: p.currentPrice,
        avgCost: p.avgCost,
      })),
      equity: summary.totalAssets,
      maxLossPct,
      stopBySymbol,
    });
  }, [currentHeatPct, positions, summary.totalAssets, maxLossPct, stopBySymbol]);

  const result = useMemo(() => computePositionSize({
    equity: summary.totalAssets,
    maxLossPct,
    entry: num(entry),
    stop: num(stop),
    atr: num(atr),
    correlationToPortfolio: num(corr),
    currentHeatPct: heat.heatPct,
    maxSinglePositionPct: 25,
    lotSize: num(lot) ?? 1,
  }), [summary.totalAssets, maxLossPct, entry, stop, atr, corr, lot, heat.heatPct]);

  function selectPosition(p: Position) {
    setSymbol(p.symbol);
    setEntry(String(p.currentPrice));
    setStop((p.currentPrice * 0.95).toFixed(2));
    setLot(String(p.market === 'CN' ? 100 : 1));
    setSavedPlanId(null);
  }

  async function record() {
    if (!result.ok || result.shares == null) return;
    const planId = `plan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await addDecision({
      planId,
      title: `${symbol} 仓位测算：${result.shares} 股`,
      object: symbol,
      action: `入场 ${entry} / 止损 ${stop} / 数量 ${result.shares} / 金额 ${result.notional?.toFixed(0)}`,
      kind: 'plan',
      basis: [
        { label: '账户资产', value: String(summary.totalAssets), asOf: new Date().toISOString().slice(0, 10), source: 'portfolio' },
        { label: '单次最大亏损', value: `${maxLossPct ?? '—'}%`, source: 'profile' },
        { label: '风险预算', value: result.riskBudget?.toFixed(0) ?? '—', source: 'compute' },
        { label: '每股风险', value: result.riskPerShare?.toFixed(2) ?? '—', source: 'compute' },
      ],
      trigger: '入场价到达且资金/价格证据未失效。',
      invalidation: `跌破止损 ${stop} 或资金结构转弱。`,
      risk: result.warnings.join('；') || '单笔风险受 maxLossPct 约束。',
      status: 'pending',
      reviewAt: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    });
    setSavedPlanId(planId);
  }

  return (
    <Panel
      title="风险预算 → 仓位测算"
      subtitle="用真实风险偏好与止损位算出数量和风险占用；只做测算，不代下单。结果可写入决策日志。"
      actions={<Pill tone={maxLossPct != null ? 'good' : 'missing'}>单次最大亏损 {maxLossPct == null ? '未设置' : `${maxLossPct}%`}</Pill>}
    >
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
        <label className="text-[0.75rem] text-[#8b91a1]">标的<select className={`${inputCls} mt-1`} value={symbol} onChange={(e) => { setSymbol(e.target.value); const p = positions.find((x) => x.symbol === e.target.value); if (p) selectPosition(p); }}>
          <option value="">选择持仓</option>
          {positions.map((p) => <option key={p.id} value={p.symbol}>{p.symbol} · {p.name}</option>)}
        </select></label>
        <label className="text-[0.75rem] text-[#8b91a1]">入场价<input className={`${inputCls} mt-1`} value={entry} onChange={(e) => setEntry(e.target.value)} placeholder="如 100" /></label>
        <label className="text-[0.75rem] text-[#8b91a1]">止损价<input className={`${inputCls} mt-1`} value={stop} onChange={(e) => setStop(e.target.value)} placeholder="必须低于入场" /></label>
        <label className="text-[0.75rem] text-[#8b91a1]">ATR（可选）<input className={`${inputCls} mt-1`} value={atr} onChange={(e) => setAtr(e.target.value)} placeholder="检查止损距离" /></label>
        <label className="text-[0.75rem] text-[#8b91a1]">与组合相关性<select className={`${inputCls} mt-1`} value={corr} onChange={(e) => setCorr(e.target.value)}>
          <option value="0">低（&lt;0.3）</option><option value="0.4">中（0.4）</option><option value="0.7">高（0.7）</option><option value="0.9">极高（0.9）</option>
        </select></label>
        <label className="text-[0.75rem] text-[#8b91a1]">每手股数<input className={`${inputCls} mt-1`} value={lot} onChange={(e) => setLot(e.target.value)} /></label>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <KeyValue label="风险预算" value={result.riskBudget == null ? '—' : `${result.riskBudget.toFixed(0)}`} />
        <KeyValue label="可执行股数" value={result.shares == null ? '—' : `${result.shares} 股`} tone={result.ok ? 'good' : 'warn'} />
        <KeyValue label="名义金额" value={result.notional == null ? '—' : result.notional.toFixed(0)} />
        <KeyValue label="单票权重" value={result.weightPct == null ? '—' : `${result.weightPct.toFixed(1)}%`} />
        <KeyValue
          label="组合热度"
          value={heat.heatPct == null ? '不可得' : `${heat.heatPct.toFixed(2)}%`}
          tone={heat.heatPct == null ? 'warn' : heat.heatPct > 6 ? 'bad' : 'good'}
        />
      </div>
      <p className="mt-2 text-[0.75rem] leading-relaxed text-[#8b91a1]">{result.reason ?? result.formula}</p>
      {heat.heatPct == null && (
        <p className="mt-1 text-[0.75rem] leading-relaxed text-[#f7b267]">
          组合热度不可得，未做热度检查。{heat.reason ?? '缺少持仓止损价，不能用浮亏或权重代替 heat。'}
        </p>
      )}
      {heat.warnings.map((w) => <p key={w} className="mt-1 text-[0.75rem] leading-relaxed text-[#f7b267]">· {w}</p>)}
      {result.warnings.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-[0.75rem] leading-relaxed text-[#f7b267]">
          {result.warnings.map((w) => <li key={w}>· {w}</li>)}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button tone="primary" disabled={!result.ok} onClick={() => void record()}>{savedPlanId ? '已写入决策日志' : '写入决策日志'}</Button>
        <Button tone="ghost" onClick={() => openEvidence({ id: 'compute:position-sizing', label: '仓位测算依据', value: result.shares == null ? '—' : `${result.shares} 股`, source: 'compute', note: result.formula + (result.warnings.length ? '；警告：' + result.warnings.join('；') : '') })}>查看测算依据</Button>
        <span className="text-[0.75rem] text-[#6b7180]">写入后按 7 天到期进入「组合 → 复盘」。</span>
        {savedPlanId && <code className="rounded bg-[#151823] px-1.5 py-0.5 font-mono text-[0.75rem] text-[#8fb0ff]">计划 ID {savedPlanId}</code>}
      </div>
    </Panel>
  );
}
