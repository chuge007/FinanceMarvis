/**
 * 五页产品壳：今日 / 市场 / 研究 / 组合 / 数据。
 *
 * 顶栏只保留：市场视角、全局搜索、数据健康、字号、AI 侧栏与设置入口。
 * 旧 14 个一级入口不再出现在正式导航；页面状态由 hash 路由承载。
 */
import { lazy, memo, Suspense, useEffect, useMemo, useState } from 'react';
import { PAGE_LABEL } from './app/router';
import { startHashSync, useAppStore, type Market } from './stores/useAppStore';
import { useCatalog, useHealth } from './core/data/hooks';
import { dbService } from './services/storage/indexedDB';
import { useProfileStore } from './stores/useProfileStore';
import { useMessageStore } from './stores/useMessageStore';
import { usePortfolioStore } from './stores/usePortfolioStore';
import { useAlertStore } from './stores/useAlertStore';
import { useDecisionStore } from './stores/useDecisionStore';
import { startAlertPolling } from './stores/useAlertStore';
import { TodayPage } from './modules/today/TodayPage';
import { UiScaleControl } from './shared/components/UiScaleControl';
import { MessageCenter } from './shared/components/MessageCenter';
import { MessageDrawer } from './shared/components/MessageDrawer';
import { GlobalAiContext } from './shared/components/GlobalAiContext';
import { GlobalEvidenceDrawer } from './shared/components/GlobalEvidenceDrawer';
import { DataHealthBar } from './shared/components/DataHealthBar';
import { useEvidenceStore } from './stores/useEvidenceStore';
import { Button, Pill, inputCls } from './shared/ui';

const MarketPage = lazy(() => import('./modules/market/MarketPage').then((m) => ({ default: m.MarketPage })));
const ChartWorkbench = lazy(() => import('./modules/research/ChartWorkbench').then((m) => ({ default: m.ChartWorkbench })));
const AlphaResearchPage = lazy(() => import('./modules/alpha/AlphaResearchPage').then((m) => ({ default: m.AlphaResearchPage })));
const AnomalyPage = lazy(() => import('./modules/anomaly/AnomalyPage').then((m) => ({ default: m.AnomalyPage })));
const PortfolioPage = lazy(() => import('./modules/portfolio/PortfolioPage').then((m) => ({ default: m.PortfolioPage })));
const DataPage = lazy(() => import('./modules/data/DataPage').then((m) => ({ default: m.DataPage })));
const AiPanel = lazy(() => import('./modules/ai/AiPanel').then((m) => ({ default: m.AiPanel })));

const NAV = [
  { id: 'today' as const, label: '今日', hint: '市场状态、主线、三件事与我的应对' },
  { id: 'market' as const, label: '市场', hint: '跨资产、结构资金、观察列表与标的详情' },
  { id: 'research' as const, label: '研究', hint: '多序列同图、长期历史、保存研究视图' },
  { id: 'alpha' as const, label: '选股', hint: '多因子选股、策略对比回测、个股深度研究与做T方法选择' },
  { id: 'anomaly' as const, label: '异常', hint: '历史异常监测、指数与期货异常对比、规律与相关性' },
  { id: 'portfolio' as const, label: '组合', hint: '持仓、风险、操作参考、决策日志与复盘' },
  { id: 'data' as const, label: '数据', hint: '序列目录、走势卡片、来源健康、配置备份' },
];

const MARKET_LABEL: Record<Market, string> = { US: '美股', CN: 'A股' };

function PageFallback() {
  return (
    <div className="flex min-h-[16rem] items-center justify-center text-[0.8125rem] text-[#8b91a1]">
      正在加载页面…
    </div>
  );
}

interface SearchResult {
  key: string;
  kind: '序列' | '持仓' | '观察' | '决策';
  label: string;
  detail: string;
  symbol?: string;
  route: { page: 'market' | 'portfolio'; symbol?: string; portfolioTab?: 'positions' | 'journal' };
}

function GlobalSearch() {
  const navigate = useAppStore((s) => s.navigate);
  const catalog = useCatalog();
  const positions = usePortfolioStore((s) => s.positions);
  const alerts = useAlertStore((s) => s.alerts);
  const decisions = useDecisionStore((s) => s.entries);
  const loadPositions = usePortfolioStore((s) => s.loadPositions);
  const loadAlerts = useAlertStore((s) => s.loadAlerts);
  const loadDecisions = useDecisionStore((s) => s.load);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    void loadPositions();
    void loadAlerts();
    void loadDecisions();
  }, [loadPositions, loadAlerts, loadDecisions]);

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hit = (...fields: Array<string | null | undefined>) => fields.some((f) => (f ?? '').toLowerCase().includes(q));
    const out: SearchResult[] = [];
    for (const d of catalog.data?.sources ?? []) {
      if (hit(d.id, d.label)) {
        out.push({
          key: `series:${d.id}`,
          kind: '序列',
          label: d.label,
          detail: `${d.id} · ${d.source}`,
          symbol: d.id,
          route: { page: 'market', symbol: d.id },
        });
      }
    }
    for (const p of positions) {
      if (hit(p.symbol, p.name)) {
        out.push({
          key: `position:${p.id}`,
          kind: '持仓',
          label: `${p.name || p.symbol} · ${p.quantity} 股`,
          detail: `${p.symbol} · ${p.market} · 成本 ${p.avgCost}`,
          symbol: p.symbol,
          route: { page: 'portfolio', portfolioTab: 'positions' },
        });
      }
    }
    for (const a of alerts) {
      if (hit(a.symbol, a.message, a.group)) {
        out.push({
          key: `alert:${a.id}`,
          kind: '观察',
          label: `${a.symbol} · ${a.message}`,
          detail: `阈值 ${a.targetValue}${a.group ? ` · ${a.group}` : ''}`,
          symbol: a.symbol,
          route: { page: 'market', symbol: a.symbol },
        });
      }
    }
    for (const d of decisions) {
      if (hit(d.title, d.object, d.action)) {
        out.push({
          key: `decision:${d.id}`,
          kind: '决策',
          label: d.title,
          detail: `${d.object} · ${d.status} · ${d.createdAt.slice(0, 10)}`,
          route: { page: 'portfolio', portfolioTab: 'journal' },
        });
      }
    }
    const order: SearchResult['kind'][] = ['持仓', '观察', '决策', '序列'];
    return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).slice(0, 12);
  }, [catalog.data, decisions, alerts, positions, query]);

  function go(r: SearchResult) {
    setOpen(false);
    setQuery('');
    navigate({ page: r.route.page, symbol: r.route.symbol, portfolioTab: r.route.portfolioTab } as Parameters<typeof navigate>[0]);
  }

  return (
    <div className="relative hidden min-w-0 flex-1 xl:block">
      <input
        className={`${inputCls} h-8 py-1 text-[0.8125rem]`}
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          const first = results[0];
          if (first) go(first);
        }}
        placeholder="搜索持仓 / 观察 / 决策 / 序列"
        aria-label="全局搜索"
      />
      {open && results.length > 0 && (
        <div className="absolute left-0 right-0 top-9 z-[70] max-h-[22rem] overflow-y-auto rounded border border-[#2a3040] bg-[#0f1118] shadow-2xl">
          {results.map((r) => (
            <button
              key={r.key}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(r)}
              className="block w-full border-b border-[#151823] px-2.5 py-2 text-left last:border-0 hover:bg-[rgba(64,120,255,0.08)]"
            >
              <div className="flex items-center gap-2">
                <span className="shrink-0 rounded bg-[rgba(64,120,255,0.16)] px-1.5 py-0.5 text-[0.75rem] text-[#8fb0ff]">{r.kind}</span>
                <span className="truncate text-[0.8125rem] text-[#d8dce6]">{r.label}</span>
              </div>
              <div className="font-mono text-[0.75rem] text-[#6b7180]">{r.detail}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function HealthChip() {
  const navigate = useAppStore((s) => s.navigate);
  const health = useHealth();
  const sources = health.data?.sources ?? [];
  const ok = sources.filter((s) => s.ok).length;
  const failed = sources.length - ok;
  const db = health.data?.db;
  return (
    <button
      type="button"
      onClick={() => navigate({ page: 'data', dataTab: 'health' })}
      title={failed ? `${failed} 个数据源失败；点击查看健康与冷却状态` : '数据源健康'}
      className="flex items-center gap-1 rounded border border-[#2a3040] bg-[#151823] px-2 py-1 text-[0.75rem] text-[#aeb4c2] hover:border-[#3a4254]"
    >
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${failed ? 'bg-[#f59e4b]' : 'bg-[#0ca678]'}`} />
      <span>数据 {ok}/{sources.length || '—'}</span>
      {db && <span className="hidden text-[#6b7180] lg:inline">· {db.seriesCount} 序列</span>}
    </button>
  );
}

export const App = memo(function App() {
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const market = useAppStore((s) => s.market);
  const setMarket = useAppStore((s) => s.setMarket);
  const [aiOpen, setAiOpen] = useState(false);
  const [messageOpen, setMessageOpen] = useState(false);
  const messageItems = useMessageStore((s) => s.items);
  const readIds = useMessageStore((s) => s.readIds);
  const unreadMessages = messageItems.filter((item) => !readIds.includes(item.id)).length;
  const loadProfile = useProfileStore((s) => s.loadProfile);
  const openEvidence = useEvidenceStore((s) => s.open);

  useEffect(() => {
    dbService.init().catch((err) => console.error('IndexedDB init failed:', err));
    void loadProfile();
    const stopHashSync = startHashSync();
    const stopPolling = startAlertPolling();
    return () => {
      stopPolling();
      stopHashSync();
    };
  }, [loadProfile]);

  useEffect(() => {
    document.title = `Marvis · ${PAGE_LABEL[route.page]}`;
  }, [route.page]);

  return (
    <div className="flex min-h-screen flex-col bg-[#090b0f] font-['Inter','PingFang_SC','Microsoft_YaHei',sans-serif] text-[0.9375rem] text-[#b0b5c0]">
      <MessageCenter />
      <GlobalAiContext />
      <header className="sticky top-0 z-50 border-b border-[#1a1d26] bg-[#0f1118]">
        <div className="flex min-h-[3.25rem] flex-wrap items-center gap-2 px-3 py-1.5">
          <button
            type="button"
            onClick={() => navigate({ page: 'today' })}
            className="flex shrink-0 items-baseline gap-2"
            title="回到今日"
          >
            <span className="text-[1.0625rem] font-bold text-[#e4e8f0]">Marvis</span>
            <span className="hidden text-[0.75rem] text-[#6b7180] sm:inline">本地优先 · 跨资产投研</span>
          </button>

          <nav className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="一级导航">
            {NAV.map((n) => (
              <button
                key={n.id}
                onClick={() => navigate({ page: n.id })}
                title={n.hint}
                className={`shrink-0 rounded px-3 py-1.5 text-[0.8125rem] transition-colors ${
                  route.page === n.id
                    ? 'bg-[rgba(64,120,255,0.16)] text-[#e4e8f0]'
                    : 'text-[#8b91a1] hover:bg-[rgba(255,255,255,0.03)] hover:text-[#e4e8f0]'
                }`}
              >
                {n.label}
              </button>
            ))}
          </nav>

          <GlobalSearch />

          <div className="ml-auto flex shrink-0 flex-wrap items-center gap-1.5">
            <button
              onClick={() => setMessageOpen(true)}
              title="市场异常、个人触发、事件风险与数据故障"
              className="relative rounded border border-[#2a3040] bg-[#151823] px-2.5 py-1.5 text-[0.8125rem] text-[#b0b5c0] hover:border-[#3a4254]"
            >
              消息
              {unreadMessages > 0 && (
                <span className="ml-1 rounded bg-[#e5484d] px-1 text-[0.75rem] text-white">{unreadMessages > 99 ? '99+' : unreadMessages}</span>
              )}
            </button>
            <HealthChip />
            <button
              onClick={() => openEvidence({ id: 'evidence:search', label: '全局证据查询', source: '用户查询', note: '输入序列 ID 查看原始历史、来源与数据日期。' })}
              title="任意数字的证据：来源、asOf、原始序列"
              className="rounded border border-[#2a3040] bg-[#151823] px-2 py-1 text-[0.75rem] text-[#aeb4c2] hover:border-[#3a4254]"
            >
              证据
            </button>
            <UiScaleControl />
            <button
              onClick={() => setAiOpen(true)}
              title="AI 只能基于当前页面可见数据回答，并引用数据"
              className="rounded bg-[rgba(64,120,255,0.16)] px-2.5 py-1.5 text-[0.8125rem] text-[#cfd6e4] transition-colors hover:bg-[rgba(64,120,255,0.28)]"
            >
              AI 分析
            </button>
            <button
              onClick={() => setMarket(market === 'US' ? 'CN' : 'US')}
              className="rounded bg-[rgba(255,255,255,0.05)] px-2.5 py-1.5 text-[0.8125rem] text-[#b0b5c0] transition-colors hover:bg-[rgba(255,255,255,0.08)]"
              title="切换市场视角；不会混合两个市场的状态"
            >
              {MARKET_LABEL[market]}
            </button>
            <Button onClick={() => navigate({ page: 'data', dataTab: 'advanced' })} title="Key、代理、导入导出">设置</Button>
          </div>
        </div>
      </header>
      <DataHealthBar />

      <main className="flex-1">
        <Suspense fallback={<PageFallback />}>
          {route.page === 'today' && <TodayPage />}
          {route.page === 'market' && <MarketPage />}
          {route.page === 'research' && <ChartWorkbench />}
          {route.page === 'alpha' && <AlphaResearchPage />}
          {route.page === 'anomaly' && <AnomalyPage />}
          {route.page === 'portfolio' && <PortfolioPage />}
          {route.page === 'data' && <DataPage />}
        </Suspense>
      </main>

      <footer className="border-t border-[#1a1d26] px-3 py-2 text-center text-[0.75rem] leading-relaxed text-[#6b7180]">
        市场信息仅供参考 · 操作参考由规则生成，不构成投资建议 · 不代下单 · 投资有风险 · 数据日期与来源随每个数字标注
        <span className="ml-2 text-[#4d5364]">字号在 1920 下实际 ≥12px</span>
      </footer>

      <Suspense fallback={null}>
        <AiPanel open={aiOpen} onClose={() => setAiOpen(false)} />
      </Suspense>
      <MessageDrawer open={messageOpen} onClose={() => setMessageOpen(false)} />
      <GlobalEvidenceDrawer />
    </div>
  );
});
