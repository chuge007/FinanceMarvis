/**
 * A 股 ETF 对冲代理：期权链当前不可得，先用真实 ETF 价格做线性对冲数量测算。
 * 不伪造 Greeks / IV / Max Pain；这些必须等真实期权链接入。
 */
import { useMemo } from 'react';
import { usePortfolioStore } from '../../stores/usePortfolioStore';
import { useSnapshot } from '../../core/data/hooks';
import { KeyValue, Panel, Pill } from '../../shared/ui';

interface EtfQuote { symbol: string; name?: string; price?: number; changePct?: number; asOf?: string }
interface EtfSnap { available?: boolean; quotes?: EtfQuote[]; asOf?: string }

export function HedgeProxyPanel() {
  const positions = usePortfolioStore((s) => s.positions);
  const summary = usePortfolioStore((s) => s.summary);
  const snap = useSnapshot(['cn:etf-quotes']);
  const etf = snap.data?.snapshots?.['cn:etf-quotes'] as EtfSnap | undefined;
  const quotes = etf?.quotes ?? [];
  const q300 = quotes.find((q) => q.symbol.includes('510300'));
  const q50 = quotes.find((q) => q.symbol.includes('510050'));

  const cnExposure = useMemo(
    () => positions.filter((p) => p.market === 'CN').reduce((s, p) => s + p.marketValue, 0),
    [positions],
  );
  const usExposure = useMemo(
    () => positions.filter((p) => p.market === 'US').reduce((s, p) => s + p.marketValue, 0),
    [positions],
  );

  const shares300 = q300?.price ? cnExposure / q300.price : null;
  const lots300 = shares300 == null ? null : shares300 / 100;
  const optionContracts = q300?.price ? cnExposure / (q300.price * 10000) : null;

  return (
    <Panel
      title="A 股 ETF 对冲代理"
      subtitle="宽基 ETF 价格来自腾讯真实快照；期权链与希腊值当前不可得，只做线性对冲数量代理，不冒充期权分析。"
      actions={<Pill tone={q300?.price ? 'good' : 'missing'}>{q300?.price ? 'ETF 已接入' : 'ETF 不可得'}</Pill>}
    >
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <KeyValue label="A 股权益敞口" value={cnExposure > 0 ? cnExposure.toFixed(0) : '—'} />
        <KeyValue label="300ETF 价格" value={q300?.price == null ? '—' : `${q300.price.toFixed(3)}（${q300.changePct == null ? '—' : `${q300.changePct.toFixed(2)}%`}）`} />
        <KeyValue label="线性 ETF 份额" value={shares300 == null ? '—' : `${shares300.toFixed(0)} 份 / ${lots300?.toFixed(0) ?? '—'} 手`} />
        <KeyValue label="等名义期权张数（若 10000 份/张）" value={optionContracts == null ? '—' : `${optionContracts.toFixed(1)} 张`} />
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2 text-[0.75rem] leading-relaxed text-[#8b91a1]">
          50ETF：{q50?.price == null ? '—' : `${q50.price.toFixed(3)}（${q50.changePct == null ? '—' : `${q50.changePct.toFixed(2)}%`}）`}
          <span className="block text-[#6b7180]">数据日期 {etf?.asOf ?? '—'}；只做数量参考，不含基差、IV 与 Gamma。</span>
        </div>
        <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2 text-[0.75rem] leading-relaxed text-[#8b91a1]">
          美股权益敞口：{usExposure > 0 ? usExposure.toFixed(0) : '—'}；美股对冲执行用 SPY/个股期权链，见「市场 → 期权战场」。
          <span className="block text-[#6b7180]">A 股 ETF 期权链在当前网络不可得（东财连接失败、Yahoo 429），故不生成 IV/Max Pain。</span>
        </div>
      </div>
    </Panel>
  );
}
