import { memo } from 'react';
import { SourceBadge } from '../../shared/components/SourceBadge';
import { useRegime, useFactors, useRatios, useHealth } from '../../core/data/hooks';
import { asOfLabel, missingOf } from '../../core/data/client';
import { usePositioningStore } from '../../stores/usePositioningStore';
import { usePortfolioStore } from '../../stores/usePortfolioStore';

const OVERVIEW_IDS = [
  'fred:DGS10', 'fred:DFII10', 'fred:BAMLH0A0HYM2', 'fred:DTWEXBGS',
  'cn:sector-flow', 'cn:margin', 'us:pcr-total',
];

function Reading({ title, value, note, quality, asOf }: {
  title: string; value: string; note: string; quality: 'real' | 'missing' | 'model'; asOf?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col justify-between rounded-[5px] border border-[#1a1d26] bg-[#0f1118] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.75rem] text-[#636878]">{title}</span>
        <SourceBadge kind={quality} />
      </div>
      <div className={`mt-2 font-mono text-[1.0625rem] font-bold ${quality === 'missing' ? 'text-[#f5a524]' : 'text-[#d8dce6]'}`}>
        {value}
      </div>
      <div className="mt-1 truncate text-[0.75rem] text-[#4d5364]" title={note}>{note}</div>
      <div className="mt-1 text-[0.75rem] text-[#636878]">{asOf ? `数据日期 ${asOf}` : '—'}</div>
    </div>
  );
}

export const MarketOverviewPage = memo(function MarketOverviewPage() {
  const regime = useRegime('cn');
  const factors = useFactors(OVERVIEW_IDS);
  const ratios = useRatios();
  const health = useHealth();
  const options = usePositioningStore((s) => s.options);
  const summary = usePortfolioStore((s) => s.summary);

  const gapList = Array.from(new Set([
    ...missingOf(regime.data?.meta),
    ...missingOf(factors.data?.meta),
    ...missingOf(ratios.data?.meta),
    ...missingOf(health.data?.meta),
  ]));

  const factor = (id: string) => factors.data?.factors.find((f) => f.id === id);
  const envScore = regime.data?.score ?? null;
  const totalPcr = options?.ratios.find((r) => r.key === 'TOTAL PUT/CALL RATIO')?.value ?? null;
  const meta = regime.data?.meta;

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-[1.125rem] font-semibold text-[#d8dce6]">市场全景 · 一屏五读数</h2>
        <p className="mt-1 text-[0.75rem] text-[#636878]">
          宏观定环境，微观验真假；同向才提示确认，背离只提示留意。所有数值带来源与数据日期。
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        <Reading
          title="环境"
          value={envScore == null ? '缺' : envScore.toFixed(0)}
          note={envScore == null ? '环境分数未回填' : (regime.data?.band ?? '—')}
          quality={envScore == null ? 'missing' : 'real'}
          asOf={asOfLabel(meta)}
        />
        <Reading
          title="资金"
          value={factor('cn:sector-flow')?.value != null ? factor('cn:sector-flow')!.value!.toFixed(2) : '缺'}
          note="板块主力净流入（亿元）"
          quality={factor('cn:sector-flow')?.value == null ? 'missing' : 'real'}
          asOf={factor('cn:sector-flow')?.asOf ?? undefined}
        />
        <Reading
          title="多空"
          value={totalPcr == null ? '缺' : totalPcr.toFixed(2)}
          note="CBOE 全市场 P/C · 仅当日值无历史"
          quality={totalPcr == null ? 'missing' : 'real'}
          asOf={options?.generatedAt?.slice(0, 10)}
        />
        <Reading
          title="结构"
          value={factor('fred:BAMLH0A0HYM2')?.value != null ? factor('fred:BAMLH0A0HYM2')!.value!.toFixed(0) : '缺'}
          note="HY 信用利差（bp）· 领先指标"
          quality={factor('fred:BAMLH0A0HYM2')?.value == null ? 'missing' : 'real'}
          asOf={factor('fred:BAMLH0A0HYM2')?.asOf ?? undefined}
        />
        <Reading
          title="我方"
          value={summary ? summary.totalValue.toLocaleString() : '缺'}
          note={summary ? `浮盈亏 ${summary.totalPnL.toLocaleString()}` : '录入手动持仓后显示'}
          quality={summary ? 'real' : 'missing'}
          asOf={summary ? '本地台账' : undefined}
        />
      </div>

      {gapList.length > 0 && (
        <div className="rounded-[5px] border border-[#f5a524]/30 bg-[#f5a524]/5 px-3 py-2 text-[0.75rem] text-[#f5a524]">
          数据缺口：{gapList.slice(0, 6).join('、')}{gapList.length > 6 ? ` 等 ${gapList.length} 项` : ''}
        </div>
      )}
    </div>
  );
});
