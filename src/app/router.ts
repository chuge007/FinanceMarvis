/**
 * 正式前端路由。
 *
 * 五页壳（今日 / 市场 / 研究 / 组合 / 数据）全部通过 hash 表达，
 * 好处是桌面 exe 的 file/静态托管都不需要服务端重写规则，刷新和深链天然可用。
 *
 * 研究上下文（序列、区间、归一化、高级开关）直接进 URL：
 * 从今日异常跳到研究、再刷新或前进后退，图和选中序列都不会丢。
 */

export type PageId = 'today' | 'market' | 'research' | 'alpha' | 'anomaly' | 'portfolio' | 'data';
export type AlphaTab = 'screen' | 'stock' | 't';
export type MarketView = 'cross' | 'structure' | 'watchlist';
export type PortfolioTab = 'positions' | 'risk' | 'actions' | 'journal' | 'review';
export type DataTab = 'series' | 'cards' | 'health' | 'advanced';
export type ChartRange = '1y' | '3y' | '5y' | 'max';

export interface AppRoute {
  page: PageId;
  marketView: MarketView;
  symbol: string | null;
  portfolioTab: PortfolioTab;
  dataTab: DataTab;
  alphaTab: AlphaTab;
  chartIds: string[];
  chartRange: ChartRange;
  chartNorm: boolean;
  chartZ: boolean;
  chartCorr: boolean;
}

export const DEFAULT_ROUTE: AppRoute = {
  page: 'today',
  marketView: 'cross',
  symbol: null,
  portfolioTab: 'positions',
  dataTab: 'series',
  alphaTab: 'screen',
  chartIds: [],
  chartRange: '1y',
  chartNorm: false,
  chartZ: false,
  chartCorr: false,
};

export const PAGE_LABEL: Record<PageId, string> = {
  today: '今日',
  market: '市场',
  research: '研究',
  alpha: '选股研究',
  anomaly: '异常监测',
  portfolio: '组合',
  data: '数据',
};

const PAGES = new Set<PageId>(['today', 'market', 'research', 'alpha', 'anomaly', 'portfolio', 'data']);
const ALPHA_TABS = new Set<AlphaTab>(['screen', 'stock', 't']);
const MARKET_VIEWS = new Set<MarketView>(['cross', 'structure', 'watchlist']);
const PORTFOLIO_TABS = new Set<PortfolioTab>(['positions', 'risk', 'actions', 'journal', 'review']);
const DATA_TABS = new Set<DataTab>(['series', 'cards', 'health', 'advanced']);
const RANGES = new Set<ChartRange>(['1y', '3y', '5y', 'max']);

function oneOf<T extends string>(value: string | null | undefined, allowed: Set<T>, fallback: T): T {
  return value && allowed.has(value as T) ? (value as T) : fallback;
}

function flag(params: URLSearchParams, key: string): boolean {
  const v = params.get(key);
  return v === '1' || v === 'true';
}

/** 解析 `#/research?ids=a,b&range=3y&norm=1`；任何不合法段都退回默认值。 */
export function parseHash(hash = window.location.hash): AppRoute {
  const raw = (hash || '').replace(/^#\/?/, '');
  if (!raw) return { ...DEFAULT_ROUTE };
  const qIndex = raw.indexOf('?');
  const path = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const params = new URLSearchParams(qIndex >= 0 ? raw.slice(qIndex + 1) : '');

  const parts = path.split('/').filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  const page = oneOf(parts[0], PAGES, 'today');

  let marketView: MarketView = 'cross';
  let symbol: string | null = null;
  let portfolioTab: PortfolioTab = 'positions';
  let dataTab: DataTab = 'series';
  let alphaTab: AlphaTab = 'screen';

  if (page === 'alpha') {
    alphaTab = oneOf(parts[1], ALPHA_TABS, 'screen');
    symbol = params.get('symbol') || null;
  }
  if (page === 'market') {
    if (parts[1] === 'instrument' && parts[2]) {
      symbol = parts.slice(2).join('/');
    } else {
      marketView = oneOf(parts[1], MARKET_VIEWS, 'cross');
    }
  }
  if (page === 'portfolio') portfolioTab = oneOf(parts[1], PORTFOLIO_TABS, 'positions');
  if (page === 'data') dataTab = oneOf(parts[1], DATA_TABS, 'series');

  const ids = (params.get('ids') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);

  return {
    page,
    marketView,
    symbol,
    portfolioTab,
    dataTab,
    alphaTab,
    chartIds: ids,
    chartRange: oneOf(params.get('range'), RANGES, '1y'),
    chartNorm: flag(params, 'norm'),
    chartZ: flag(params, 'z'),
    chartCorr: flag(params, 'corr'),
  };
}

/** 把路由写回 hash；空值参数不写入，保持链接可读。 */
export function routeToHash(route: AppRoute): string {
  let path = `/${route.page}`;
  if (route.page === 'market') {
    path = route.symbol ? `/market/instrument/${encodeURIComponent(route.symbol)}` : `/market/${route.marketView}`;
  } else if (route.page === 'alpha') {
    path = `/alpha/${route.alphaTab}`;
  } else if (route.page === 'portfolio') {
    path = `/portfolio/${route.portfolioTab}`;
  } else if (route.page === 'data') {
    path = `/data/${route.dataTab}`;
  }

  const params = new URLSearchParams();
  if (route.page === 'alpha') {
    if (route.symbol) params.set('symbol', route.symbol);
  }
  if (route.page === 'research') {
    if (route.chartIds.length) params.set('ids', route.chartIds.join(','));
    if (route.chartRange !== '1y') params.set('range', route.chartRange);
    if (route.chartNorm) params.set('norm', '1');
    if (route.chartZ) params.set('z', '1');
    if (route.chartCorr) params.set('corr', '1');
  }
  const q = params.toString();
  return `#${path}${q ? `?${q}` : ''}`;
}

/** 旧模块 id → 新页面的映射，供迁移期组件继续调用 setTab。 */
export type LegacyTab =
  | PageId
  | 'brief'
  | 'home'
  | 'map'
  | 'rhythm'
  | 'radar'
  | 'terminal'
  | 'research-lab'
  | 'strategy-lab'
  | 'strategy'
  | 'macro'
  | 'sentiment'
  | 'fundflow'
  | 'technical'
  | 'rotation'
  | 'decide'
  | 'discipline'
  | 'alerts'
  | 'catalog'
  | 'history'
  | 'universe'
  | 'archive';

export function pageOfLegacy(tab: LegacyTab): PageId {
  switch (tab) {
    case 'today':
    case 'brief':
      return 'today';
    case 'market':
    case 'home':
    case 'map':
    case 'rhythm':
    case 'radar':
    case 'terminal':
      return 'market';
    case 'research':
    case 'research-lab':
    case 'strategy-lab':
    case 'strategy':
    case 'macro':
    case 'sentiment':
    case 'fundflow':
    case 'technical':
    case 'rotation':
      return 'research';
    case 'decide':
    case 'portfolio':
    case 'discipline':
    case 'alerts':
      return 'portfolio';
    case 'data':
    case 'catalog':
    case 'history':
    case 'universe':
    case 'archive':
      return 'data';
    default:
      return 'today';
  }
}

export function legacyTabOf(page: PageId): LegacyTab {
  return page;
}
