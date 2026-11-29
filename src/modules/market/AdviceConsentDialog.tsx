import { memo } from 'react';
import { useAdviceStore } from '../../stores/useAdviceStore';
import type { TargetAdvice } from '../../types/advice';

export const AdviceConsentDialog = memo(function AdviceConsentDialog({ advice }: { advice: TargetAdvice }) {
  const consent = useAdviceStore((s) => s.consent);
  const confirmSignal = useAdviceStore((s) => s.confirmSignal);
  const confirmed = useAdviceStore((s) => s.isConfirmed(advice.id));

  if (confirmed) {
    return (
      <div className="rounded-[0.3125rem] border border-[#30a46c]/20 bg-[#30a46c]/5 px-3 py-2 text-[0.75rem] text-[#30a46c]">
        已确认本条依据与风险
      </div>
    );
  }

  const disabled = !consent.global;

  return (
    <div className="rounded-[0.3125rem] border border-[#f5a524]/30 bg-[#f5a524]/5 p-3">
      <p className="text-[0.75rem] leading-relaxed text-[#b0b5c0]">
        本建议由规则 {advice.reasons.map((r) => r.ruleId).filter((v, i, a) => a.indexOf(v) === i).join('、')}
        {' '}基于公开数据自动生成，仅供参考，不构成投资建议。数据可能滞后或缺失，请自行核实并决策。
      </p>
      <button
        onClick={() => confirmSignal(advice.id)}
        disabled={disabled}
        title={disabled ? '请先完成全局风险揭示' : undefined}
        className={`mt-2 rounded-[0.25rem] px-3 py-1.5 text-[0.75rem] font-bold transition-colors ${
          disabled
            ? 'cursor-not-allowed bg-[#1a1d26] text-[#4d5364]'
            : 'cursor-pointer bg-[#f5a524] text-[#1a1206] hover:bg-[#ffb84d]'
        }`}
      >
        我已阅读本条依据与风险
      </button>
    </div>
  );
});
