import { memo } from 'react';
import type { SignalReason } from '../../types/advice';

export const SignalEvidenceChain = memo(function SignalEvidenceChain({
  reasons, action, confidence, risks,
}: {
  reasons: SignalReason[];
  action: string;
  confidence: number;
  risks: string[];
}) {
  return (
    <div className="space-y-2 rounded-[5px] border border-[#1a1d26] bg-[#0b0e14] p-3">
      <div className="text-[0.8125rem] font-semibold text-[#4078ff]">依据链 · 事实 → 规则 → 结论 → 免责</div>

      <div>
        <div className="text-[0.75rem] text-[#636878]">① 事实</div>
        <div className="mt-1 space-y-1">
          {reasons.length === 0 && <div className="text-[0.75rem] text-[#4d5364]">无可用事实</div>}
          {reasons.map((r, i) => (
            <div key={i} className="flex flex-wrap items-baseline gap-x-2 text-[0.75rem] text-[#b0b5c0]">
              <span className="font-mono text-[#d8dce6]">{r.metric} = {r.value}</span>
              <span className="text-[#4d5364]">来源 {r.sourceId} · {r.asOf}</span>
              <span className="text-[#636878]">{r.caliber}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-[#151823] pt-2">
        <div className="text-[0.75rem] text-[#636878]">② 规则</div>
        <div className="mt-1 flex flex-wrap gap-2">
          {reasons.map((r, i) => (
            <span key={i} className="rounded border border-[#4078ff]/30 bg-[#4078ff]/10 px-2 py-0.5 font-mono text-[0.75rem] text-[#4078ff]">
              {r.ruleId} · 阈值 {r.threshold} · 实测 {r.actual}
            </span>
          ))}
        </div>
      </div>

      <div className="border-t border-[#151823] pt-2">
        <div className="text-[0.75rem] text-[#636878]">③ 结论</div>
        <div className="mt-1 text-[0.875rem] text-[#d8dce6]">
          动作 {action} · 置信度 {confidence}
        </div>
      </div>

      <div className="border-t border-[#151823] pt-2">
        <div className="text-[0.75rem] text-[#636878]">④ 风险提示</div>
        <ul className="mt-1 space-y-0.5">
          {risks.map((r, i) => (
            <li key={i} className="text-[0.75rem] text-[#f5a524]">· {r}</li>
          ))}
        </ul>
      </div>
    </div>
  );
});
