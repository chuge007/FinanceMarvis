import { create } from 'zustand';
import {
  DEFAULT_ROUTE,
  parseHash,
  pageOfLegacy,
  routeToHash,
  type AppRoute,
  type ChartRange,
  type LegacyTab,
  type PageId,
} from '../app/router';

export type Market = 'US' | 'CN';
export type PrimaryTab = PageId;
/** 迁移期保留旧 id，避免仍被引用的组件在编译期失败；导航只暴露五页。 */
export type ModuleTab = LegacyTab;
export type TimeFrame = '1D' | '5D' | '20D' | '60D';

export function groupOf(tab: ModuleTab): PrimaryTab {
  return pageOfLegacy(tab);
}

interface AppState {
  route: AppRoute;
  /** 兼容旧组件的只读镜像；新代码请用 route。 */
  activeTab: ModuleTab;
  timeframe: TimeFrame;
  market: Market;
  selectedSymbol: string | null;
  navigate: (patch: Partial<AppRoute> & { page: PageId }) => void;
  setTab: (tab: ModuleTab) => void;
  setTimeframe: (tf: TimeFrame) => void;
  setMarket: (m: Market) => void;
  setSelectedSymbol: (symbol: string | null) => void;
  openResearch: (ids: string[], range?: ChartRange, extra?: Partial<AppRoute>) => void;
  applyHash: (hash: string) => void;
}

const initial = parseHash();

export const useAppStore = create<AppState>((set, get) => ({
  route: initial,
  activeTab: initial.page,
  timeframe: '1D',
  market: 'US',
  selectedSymbol: initial.symbol,
  navigate: (patch) => {
    const next: AppRoute = { ...get().route, ...patch };
    set({ route: next, activeTab: next.page, selectedSymbol: next.symbol });
    const hash = routeToHash(next);
    if (window.location.hash !== hash) {
      // 用 pushState 让前进后退可用；同时派发 hashchange 由 App 统一回填状态。
      window.history.pushState(null, '', hash);
    }
  },
  setTab: (tab) => {
    const page = pageOfLegacy(tab);
    if (page === get().route.page) return;
    get().navigate({ page });
  },
  setTimeframe: (tf) => set({ timeframe: tf }),
  setMarket: (m) => set({ market: m, selectedSymbol: null }),
  setSelectedSymbol: (symbol) => set({ selectedSymbol: symbol }),
  openResearch: (ids, range = '1y', extra = {}) => {
    get().navigate({
      page: 'research',
      chartIds: [...new Set(ids)].slice(0, 8),
      chartRange: range,
      ...extra,
    });
  },
  applyHash: (hash) => {
    const parsed = parseHash(hash);
    const current = get().route;
    const same = routeToHash(parsed) === routeToHash(current);
    if (same) return;
    set({ route: parsed, activeTab: parsed.page, selectedSymbol: parsed.symbol });
  },
}));

/** 浏览器前进/后退与手工改 hash 都走这里；只在 App 挂载一次。 */
export function startHashSync() {
  const onPop = () => useAppStore.getState().applyHash(window.location.hash);
  window.addEventListener('popstate', onPop);
  window.addEventListener('hashchange', onPop);
  if (!window.location.hash) window.history.replaceState(null, '', routeToHash(DEFAULT_ROUTE));
  return () => {
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('hashchange', onPop);
  };
}
