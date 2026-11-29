import { memo } from 'react';
import { useProfileStore } from '../../../stores/useProfileStore';
import { useAdviceStore } from '../../../stores/useAdviceStore';

const POINTS = [
  '本产品是个人使用的市场信息整理与规则化建议工具，不是持牌投资咨询机构，不提供投资顾问服务，输出内容不构成投资建议。',
  '所有数据来自公开接口，可能延迟、缺失、错误或被限流；标注「缺」「模型」「演示」的数据不能用于实际决策。',
  '操作建议由公开规则自动生成，不针对你的个人情况作适当性判断，可能不适用于你；本产品不承诺收益，历史命中率不代表未来表现。',
  '本产品不代下单、不代执行、不保管资金。你依据建议所作的一切决策及后果由你自行承担。投资有风险，本金可能亏损。',
];

export const RiskDisclosure = memo(function RiskDisclosure() {
  const acknowledged = useProfileStore((s) => s.acknowledged);
  const acknowledge = useProfileStore((s) => s.acknowledge);
  const consent = useAdviceStore((s) => s.consent);
  const acknowledgeGlobal = useAdviceStore((s) => s.acknowledgeGlobal);

  const done = acknowledged && consent.global;

  if (done) {
    return (
      <div className="flex items-center gap-2 rounded-[0.3125rem] border border-[#30a46c]/30 bg-[#30a46c]/5 px-3 py-2">
        <span className="text-[0.75rem] text-[#30a46c]">已完成风险揭示确认</span>
        <span className="text-[0.75rem] text-[#636878]">建议仅供参考 · 不代下单 · 投资有风险</span>
      </div>
    );
  }

  const confirm = () => {
    acknowledge();
    acknowledgeGlobal();
  };

  return (
    <div className="rounded-[0.3125rem] border border-[#f5a524]/35 bg-[#f5a524]/5 p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-[0.875rem] font-bold text-[#f5a524]">风险揭示 · 查看操作建议前请先读完</h3>
          <ul className="mt-2 space-y-1.5">
            {POINTS.map((t, i) => (
              <li key={i} className="flex gap-2 text-[0.75rem] leading-relaxed text-[#b0b5c0]">
                <span className="shrink-0 text-[#f5a524]">{i + 1}.</span>
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </div>
        <button
          onClick={confirm}
          className="shrink-0 cursor-pointer rounded-[0.25rem] bg-[#f5a524] px-3 py-2 text-[0.75rem] font-bold text-[#1a1206] transition-colors hover:bg-[#ffb84d] active:bg-[#e0941a]"
        >
          我已阅读并理解
        </button>
      </div>
    </div>
  );
});
