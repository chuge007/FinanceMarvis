import { memo, useEffect, useMemo } from 'react';
import { useAdviceStore } from '../../stores/useAdviceStore';
import { usePortfolioStore } from '../../stores/usePortfolioStore';
import { useProfileStore } from '../../stores/useProfileStore';
import { usePositioningStore } from '../../stores/usePositioningStore';
import { useFactors } from '../../core/data/hooks';
import { buildAdvice } from '../../services/adviceService';
import { RiskDisclosure } from '../map/components/RiskDisclosure';
import { SignalEvidenceChain } from './SignalEvidenceChain';
import { AdviceConsentDialog } from './AdviceConsentDialog';
import { AdviceHistoryPanel } from './AdviceHistoryPanel';

const SIGNAL_FACTORS = [
  'fred:DGS10', 'fred:DFII10', 'fred:BAMLH0A0HYM2', 'fred:VIXCLS',
  'cn:sector-flow', 'cn:breadth',
];

const ACTION_LABEL: Record<string, string> = {
  buy: '买入', add: '加仓', reduce: '减仓', hold: '持有', watch: '观察',
};

export const AdvicePanel = memo(function AdvicePanel() {
  const consent = useAdviceStore((s) => s.consent);
  const advice = useAdviceStore((s) => s.advice);
  const setAdvice = useAdviceStore((s) => s.setAdvice);
  const positions = usePortfolioStore((s) => s.positions);
  const profile = useProfileStore((s) => s.profile);
  const options = usePositioningStore((s) => s.options);
  const factors = useFactors(SIGNAL_FACTORS);

  const generated = useMemo(() => {
    if (!consent.global) return [];
    const list = factors.data?.factors ?? [];
    const factorValue = (id: string) => list.find((f) => f.id === id)?.value ?? null;
    const pcr = options?.ratios.find((r) => r.key === 'TOTAL PUT/CALL RATIO')?.value ?? null;
    const maxWeight = Math.max(0, ...positions.map((p) => p.weight / 100));

    const out = positions.slice(0, 3).map((p) => buildAdvice(
      {
        factors: list.map((f) => ({ id: f.id, value: f.value, asOf: f.asOf ?? null, source: f.source })),
        pcrTotal: pcr,
        pcrAsOf: options?.generatedAt?.slice(0, 10) ?? null,
        vixTermRatio: null,
        breadth: factorValue('cn:breadth'),
        sectorFlow: factorValue('cn:sector-flow'),
        portfolio: positions.length ? {
          totalValue: positions.reduce((sum, x) => sum + x.marketValue, 0),
          equityPct: positions.reduce((sum, x) => sum + x.weight, 0),
          concentration: maxWeight,
          targetEquityPct: 0,
        } : null,
      },
      {
        symbol: p.symbol,
        name: p.name,
        market: p.market as 'US' | 'CN',
        assetClass: 'stock',
        profileComplete: profile.horizonYears > 0,
        equityBlocked: profile.emergencyMonths < 3 || profile.highInterestDebt > profile.investableAssets,
      },
    )).flat();

    return out;
  }, [consent.global, factors.data, options, positions, profile]);

  useEffect(() => {
    if (generated.length) setAdvice(generated);
  }, [generated, setAdvice]);

  const visible = consent.global && generated.length ? generated : advice;

  if (!consent.global) {
    return (
      <div className="space-y-3">
        <div className="rounded-[5px] border border-[#1a1d26] bg-[#0f1118] p-4">
          <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">操作建议</h3>
          <p className="mt-2 text-[0.8125rem] text-[#636878]">
            完成风险揭示后，这里会显示带依据链、置信度与风险提示的具体标的建议。
          </p>
          <div className="mt-3 rounded border border-[#1a1d26] bg-[#0b0e14] px-3 py-2 font-mono text-[0.875rem] text-[#4d5364]">
            标的 ··· 方向 ··· 置信度 ···
          </div>
        </div>
        <RiskDisclosure />
      </div>
    );
  }

  if (visible.length === 0) {
    return (
      <div className="rounded-[5px] border border-[#1a1d26] bg-[#0f1118] p-4">
        <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">操作建议</h3>
        <p className="mt-2 text-[0.8125rem] text-[#636878]">
          暂无满足条件的建议。建议由规则引擎在数据充分且通过适当性校验后生成。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <h3 className="text-[0.875rem] font-semibold text-[#d8dce6]">操作建议 · 共 {visible.length} 条</h3>
      {visible.slice(0, 3).map((a) => (
        <div key={a.id} className="rounded-[5px] border border-[#1a1d26] bg-[#0f1118] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-[0.9375rem] font-bold text-[#d8dce6]">
              {a.symbol} <span className="ml-2 text-[0.8125rem] text-[#636878]">{a.name}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded border border-[#4078ff]/30 bg-[#4078ff]/10 px-2 py-0.5 text-[0.75rem] text-[#4078ff]">
                {ACTION_LABEL[a.action] ?? a.action}
              </span>
              <span className="font-mono text-[0.8125rem] text-[#b0b5c0]">置信度 {a.confidence}</span>
            </div>
          </div>
          <div className="mt-1 text-[0.75rem] text-[#4d5364]">
            {a.market} · {a.assetClass} · 数据日期 {a.asOf} · {a.budgetImpact}
          </div>
          <div className="mt-2">
            <SignalEvidenceChain reasons={a.reasons} action={a.action} confidence={a.confidence} risks={a.risks} />
          </div>
          <div className="mt-2">
            <AdviceConsentDialog advice={a} />
          </div>
        </div>
      ))}
      {visible.length > 3 && (
        <div className="text-center text-[0.75rem] text-[#636878]">另有 {visible.length - 3} 条，建议聚焦执行优先级最高的 3 条</div>
      )}
      <AdviceHistoryPanel />
    </div>
  );
});
