/**
 * 选股研究：多因子选股 / 个股深度研究 / 做T方法选择。
 *
 * 三个标签共享同一个市场视角与标的上下文；标签与标的都写进 hash，刷新不丢。
 * 页面只呈现真实取到的数据；任何缺口都在面板内点名，不用模拟值补齐。
 */
import { useAppStore } from '../../stores/useAppStore';
import type { AlphaTab } from '../../app/router';
import { PageHeader, Pill } from '../../shared/ui';
import { ScreenerTab } from './ScreenerTab';
import { StockResearchTab } from './StockResearchTab';
import { TTradingTab } from './TTradingTab';

const TABS: Array<{ id: AlphaTab; label: string; hint: string }> = [
  { id: 'screen', label: '多因子选股', hint: '自定义因子权重、横截面打分、策略对比与真实价格回测' },
  { id: 'stock', label: '个股深度研究', hint: '财务、估值、资金流、新闻情绪、多空力量与趋势信号' },
  { id: 't', label: '做T方法选择', hint: '按真实流动性/波动/趋势选方法；分钟数据门禁与可卖底仓约束' },
];

export function AlphaResearchPage() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const market = useAppStore((s) => s.market);
  const tab = route.alphaTab;
  const symbol = route.symbol ?? '';

  function go(next: AlphaTab, nextSymbol = symbol) {
    navigate({ page: 'alpha', alphaTab: next, symbol: nextSymbol || null });
  }

  return (
    <div className="space-y-4 p-4">
      <PageHeader
        title="选股研究 · 从因子到个股，再到做T方法"
        question="先按真实财务与价格因子做横截面排序，再对个股做穿透；回测只用当时可得的价格数据，财务因子不做历史 PIT 回放。"
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="info">{market === 'CN' ? 'A股' : '美股'}</Pill>
            <Pill tone={symbol ? 'good' : 'neutral'}>{symbol ? `标的 ${symbol}` : '未选标的'}</Pill>
          </div>
        }
      />

      <nav className="flex flex-wrap gap-1 border-b border-[#1a1d26] pb-2" aria-label="选股研究标签">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            title={t.hint}
            onClick={() => go(t.id)}
            className={`rounded px-3 py-1.5 text-[0.8125rem] transition-colors ${
              tab === t.id
                ? 'bg-[rgba(64,120,255,0.16)] text-[#e4e8f0]'
                : 'text-[#8b91a1] hover:bg-[rgba(255,255,255,0.03)] hover:text-[#e4e8f0]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'screen' && <ScreenerTab market={market} onOpenStock={(s) => go('stock', s)} />}
      {tab === 'stock' && <StockResearchTab market={market} symbol={symbol} onSymbolChange={(s) => go('stock', s)} />}
      {tab === 't' && <TTradingTab market={market} symbol={symbol} onSymbolChange={(s) => go('t', s)} />}

      <p className="text-[0.75rem] leading-relaxed text-[#6b7180]">
        本页面只做研究与规则验证：不荐股、不给目标价、不代下单。财务为最新报告期批量口径，不是历史逐点数据；策略收益不代表未来表现。
      </p>
    </div>
  );
}
