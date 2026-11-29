import { memo, useState } from 'react';
import { SourceBadge } from '../../shared/components/SourceBadge';
import { useFactors } from '../../core/data/hooks';

type Tab = 'trade' | 'flow' | 'position' | 'evidence';

const TABS: { id: Tab; label: string }[] = [
  { id: 'trade', label: '交易明细' },
  { id: 'flow', label: '资金流' },
  { id: 'position', label: '仓位 / OI' },
  { id: 'evidence', label: '依据链' },
];

const FACTOR_IDS = ['cn:sector-flow', 'cn:index:sh000300', 'fred:DGS10', 'cn:breadth'];

export const InstrumentDetailPage = memo(function InstrumentDetailPage() {
  const [tab, setTab] = useState<Tab>('trade');
  const factors = useFactors(FACTOR_IDS);
  const values = FACTOR_IDS.map((id) => ({
    id,
    value: factors.data?.factors.find((f) => f.id === id)?.value ?? null,
    asOf: factors.data?.factors.find((f) => f.id === id)?.asOf,
  }));

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-[1.125rem] font-semibold text-[#d8dce6]">标的穿透</h2>
        <p className="mt-1 text-[0.75rem] text-[#636878]">
          从矩阵格子进入；每个数值带来源、口径与数据日期。
        </p>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-[#1a1d26]">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`cursor-pointer border-b-2 px-3 py-2 text-[0.8125rem] transition-colors ${
              tab === t.id
                ? 'border-[#4078ff] text-[#4078ff]'
                : 'border-transparent text-[#636878] hover:text-[#b0b5c0]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="rounded-[5px] border border-[#1a1d26] bg-[#0f1118] p-3">
        {tab === 'evidence' ? (
          <div className="py-6 text-center text-[0.8125rem] text-[#4d5364]">
            当前标的暂无建议依据链；请在「建议」Tab 查看已生成的建议。
          </div>
        ) : (
          <div className="space-y-2">
            {values.map((v) => (
              <div key={v.id} className="flex items-center justify-between gap-2 border-b border-[#151823] py-2 last:border-0">
                <div className="min-w-0">
                  <div className="font-mono text-[0.8125rem] text-[#b0b5c0]">{v.id}</div>
                  <div className="text-[0.75rem] text-[#4d5364]">{v.asOf ?? '不可得'}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[0.9375rem] text-[#d8dce6]">
                    {v.value == null ? '缺' : v.value.toFixed(2)}
                  </span>
                  <SourceBadge kind={v.value == null ? 'missing' : 'real'} />
                </div>
              </div>
            ))}
            <div className="pt-2 text-[0.75rem] text-[#4d5364]">
              {tab === 'trade' && '逐笔、买卖盘与经纪队列需本机 OpenD + LV1 权限；未配置时显示「缺」。'}
              {tab === 'flow' && '四级资金流需富途侧车；板块主力净流入走腾讯行业榜。'}
              {tab === 'position' && 'COT 需 CFTC_APP_TOKEN；期权 OI 走 CBOE 当日统计；均不做历史分位。'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
