import { memo } from 'react';
import { useAdviceStore } from '../../stores/useAdviceStore';

export const AdviceHistoryPanel = memo(function AdviceHistoryPanel() {
  const history = useAdviceStore((s) => s.history);
  const hitRate = useAdviceStore((s) => s.hitRate());
  const decided = history.filter((h) => h.outcome !== 'pending' && h.benchmarkAtCreate != null);

  if (decided.length < 2) {
    return (
      <div className="rounded-[5px] border border-[#1a1d26] bg-[#0f1118] px-3 py-2 text-[0.75rem] text-[#4d5364]">
        建议回看：累计 {history.length} 条，满 2 条可评价的建议后显示命中率。
      </div>
    );
  }

  return (
    <div className="rounded-[5px] border border-[#1a1d26] bg-[#0f1118] px-3 py-2">
      <div className="flex items-center justify-between">
        <span className="text-[0.8125rem] font-semibold text-[#d8dce6]">建议回看</span>
        <span className="font-mono text-[0.9375rem] text-[#4078ff]">命中率 {hitRate ?? '—'}%</span>
      </div>
      <div className="mt-1 text-[0.75rem] text-[#636878]">
        基于 {decided.length} 条有基准的历史建议；无基准的记录不计入，不显示 0。
      </div>
    </div>
  );
});
