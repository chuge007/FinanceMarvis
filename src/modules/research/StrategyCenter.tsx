import { useQuery } from '@tanstack/react-query';
import { useAppStore } from '../../stores/useAppStore';
import { apiGet } from '../../core/data/client';
import { useCatalog, useRegime } from '../../core/data/hooks';
import { BAND_LABEL } from '../../core/domain';
import { Button, Empty, Panel, Pill } from '../../shared/ui';

interface RunSummary {
  id: string;
  createdAt: string;
  seriesId: string;
  label: string;
  fast: number;
  slow: number;
  totalReturn: number;
  winRate: number | null;
  metrics?: { maxDrawdown?: number; sharpe?: number };
  sample?: { in?: number; out?: number };
  engine?: string;
  modelVersion?: number;
  trainRatio?: number;
}

const STATUS: Record<string, { label: string; tone: 'good' | 'warn' | 'neutral' }> = {
  active: { label: '可用', tone: 'good' },
  research: { label: '研究中', tone: 'warn' },
  disabled: { label: '降权/禁用', tone: 'neutral' },
};

export function StrategyCenter({ market = 'CN' }: { market?: 'CN' | 'US' }) {
  const navigate = useAppStore((s) => s.navigate);
  const regime = useRegime(market.toLowerCase());
  const catalog = useCatalog();
  const runs = useQuery({
    queryKey: ['strategy-runs'],
    queryFn: () => apiGet<{ runs: RunSummary[] }>('/strategy/runs'),
    staleTime: 60_000,
    select: (env) => env.data.runs ?? [],
  });

  const latestRun = runs.data?.[0];
  const band = regime.data?.band ? BAND_LABEL[regime.data.band].zh : '数据不足';
  const score = regime.data?.score;
  const drivers = (regime.data?.drivers ?? []).slice(0, 4);
  const sources = (catalog.data?.sources ?? []) as Array<{ id: string }>;
  const coverage = regime.data?.coverage ?? '—';

  function scrollTo(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const cards = [
    {
      id: 'quality',
      name: '质量价值',
      status: market === 'CN' ? 'active' : 'disabled',
      rule: 'ROE / 毛利率 / 负债率 / 净利润；覆盖至少 6/7 才评分。',
      evidence: market === 'CN' ? '全市场批量财务；未覆盖标“不可评分”。' : '股票池仅接入 A 股；美股不套用。',
      action: { label: '去选股', onClick: () => scrollTo('stock-screener') },
    },
    {
      id: 'growth',
      name: '成长趋势',
      status: market === 'CN' ? 'research' : 'disabled',
      rule: 'ROE / 营收增速 / 利润增速；同一股票池独立排名。',
      evidence: market === 'CN' ? '全市场因子排名；样本外未单独验证。' : '股票池仅接入 A 股。',
      action: { label: '去选股', onClick: () => scrollTo('stock-screener') },
    },
    {
      id: 'defensive',
      name: '防御低波',
      status: 'disabled',
      rule: '低波动 / 低负债 / 股息 / 低 β。',
      evidence: '批量财务只有负债率；波动率、股息、β 未接，暂不默认。',
      action: null,
    },
    {
      id: 'ma-cross',
      name: '趋势跟踪 MA',
      status: latestRun ? 'research' : 'research',
      rule: 'MA 10/20 金叉持有，次日收盘成交；含费用与滑点。',
      evidence: latestRun
        ? `${latestRun.label} MA${latestRun.fast}/${latestRun.slow} · 收益 ${latestRun.totalReturn.toFixed(1)}% · 最大回撤 ${(latestRun.metrics?.maxDrawdown ?? 0).toFixed(1)}% · ${latestRun.createdAt.slice(0, 10)}`
        : '本地还没有回测记录；去下方回测面板跑一次。',
      action: { label: '去回测', onClick: () => scrollTo('backtest-panel') },
    },
    {
      id: 't-manual',
      name: '手动做 T',
      status: 'active',
      rule: '底仓可卖数量 + 回合净收益 + 成本；腾讯实时 1 分钟，Baostock 5 分钟回落。',
      evidence: '只做手动台账，不接券商、不自动下单；不生成实时买卖信号。',
      action: { label: '去组合', onClick: () => navigate({ page: 'portfolio', portfolioTab: 'positions' }) },
    },
    {
      id: 'scenario',
      name: '长期情景估值',
      status: 'disabled',
      rule: '悲观 / 中性 / 乐观三情景，不使用单点目标价。',
      evidence: '尚未实现三情景模型；不拿短线盈亏比冒充长期收益。',
      action: null,
    },
    {
      id: 'momentum',
      name: '动量 / 反转',
      status: 'disabled',
      rule: '12-1 动量、20 日反转等独立模板。',
      evidence: '参数未做 A 股/美股样本外验证，不进入默认动作。',
      action: null,
    },
    {
      id: 'event',
      name: '事件研究',
      status: 'disabled',
      rule: 'FOMC / CPI / 非农 / 期权到期窗口对齐。',
      evidence: '尚无事件窗口与样本 N 的工具，先保留入口。',
      action: null,
    },
  ] as const;

  const preferred = market === 'CN'
    ? ['质量价值（默认排序）', '成长趋势（独立模板）', '手动做 T（只做回放/成本）']
    : ['跨资产与行业 ETF 相对强弱', '趋势跟踪 MA（研究）', 'COT / P-C 只做仓位观察'];

  return (
    <Panel
      title="策略中心"
      subtitle="先看体制与数据覆盖，再看哪些策略可用、哪些降权；结果只到研究计划，不生成买卖指令。"
      actions={<Pill tone={score == null ? 'warn' : 'info'}>{band}{score == null ? '' : ` ${score.toFixed(1)}`}</Pill>}
    >
      <div className="grid gap-3 xl:grid-cols-3">
        <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
          <div className="text-[0.75rem] text-[#8b91a1]">当前体制</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-[1.5rem] font-semibold text-[#d8dce6]">{score == null ? '—' : score.toFixed(1)}</span>
            <span className="text-[0.8125rem] text-[#8b91a1]">{band}</span>
          </div>
          <div className="mt-2 space-y-1.5">
            {drivers.length ? drivers.map((driver) => (
              <div key={driver.id} className="text-[0.75rem]">
                <div className="flex justify-between gap-2 text-[#8b91a1]">
                  <span>{driver.label}</span>
                  <span className="font-mono">{driver.health == null ? '样本不足' : `${driver.health}%`}</span>
                </div>
                <div className="mt-0.5 h-1 overflow-hidden rounded bg-[#151823]">
                  <div className="h-full bg-[#4078ff]" style={{ width: `${driver.health ?? 0}%` }} />
                </div>
              </div>
            )) : <Empty>体制驱动因子不可得。</Empty>}
          </div>
          <p className="mt-2 text-[0.75rem] text-[#6b7180]">覆盖 {coverage} · 数据日期 {regime.data?.asOf ?? '—'}</p>
        </div>

        <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
          <div className="text-[0.75rem] text-[#8b91a1]">数据覆盖与复核</div>
          <div className="mt-1 font-mono text-[1.5rem] font-semibold text-[#d8dce6]">{sources.length}</div>
          <p className="text-[0.75rem] text-[#8b91a1]">条已登记序列；历史点覆盖见数据页</p>
          <div className="mt-2 space-y-1 text-[0.75rem] text-[#8b91a1]">
            <div>股票池：A 股全市场 / HS300，覆盖见选股面板</div>
            <div>财务：最新报告期批量报表，非历史 PIT</div>
            <div>实时：腾讯报价 + 1 分钟；5 分钟回落</div>
            <div>
              最近复核：{latestRun ? latestRun.createdAt.slice(0, 16).replace('T', ' ') : '尚未运行回测'}
              {latestRun?.engine ? ` · 引擎 ${latestRun.engine} v${latestRun.modelVersion ?? '—'} · 样本内 ${Math.round((latestRun.trainRatio ?? 0.7) * 100)}%` : ''}
            </div>
          </div>
        </div>

        <div className="rounded border border-[#1a1d26] bg-[#0b0d13] p-3">
          <div className="text-[0.75rem] text-[#8b91a1]">当前优先</div>
          <ul className="mt-1 space-y-1 text-[0.8125rem] text-[#aeb4c2]">
            {preferred.map((item) => <li key={item}>· {item}</li>)}
          </ul>
          <p className="mt-2 text-[0.75rem] text-[#6b7180]">降权不等于永久禁用；数据补齐或样本外通过后恢复。</p>
        </div>
      </div>

      <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const status = STATUS[card.status];
          return (
            <div key={card.id} className="rounded border border-[#1a1d26] bg-[#0b0d13] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.8125rem] text-[#d8dce6]">{card.name}</span>
                <Pill tone={status.tone}>{status.label}</Pill>
              </div>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-[#8b91a1]">{card.rule}</p>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-[#6b7180]">{card.evidence}</p>
              {card.action && <Button tone="ghost" onClick={card.action.onClick}>{card.action.label}</Button>}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
