/**
 * 观察列表：持久化到本机工作区，条件评估使用共享纯函数。
 *
 * 旧版 IndexedDB 记录会在首次加载时迁移；触发只代表需要复核，
 * 数据缺失/陈旧/不可评估时不触发，也不自动下单。
 */
import { create } from 'zustand';
import { dbService } from '../services/storage/indexedDB';
import { deleteWorkspace, listWorkspace, putWorkspace, workspaceStorageNote } from '../services/workspace';
import { resolveQuotes, type QuoteMarket } from '../services/marketPrice';
import { evaluateWatchCondition, WATCH_CONDITION_LABEL, type WatchQuote } from '../core/market/watchlist';

export type AlertCondition =
  | 'price_above'
  | 'price_below'
  | 'change_above'
  | 'change_below'
  | 'volume_spike'
  | 'ma_cross'
  | 'rsi_overbought'
  | 'rsi_oversold';

export interface AlertConditionSnapshot {
  price: number | null;
  changePct: number | null;
  volume: number | null;
  asOf: string | null;
  source: string;
  reason: string;
}

export interface Alert {
  id: string;
  symbol: string;
  name: string;
  condition: AlertCondition;
  targetValue: number;
  currentValue?: number;
  message: string;
  triggered: boolean;
  triggeredAt?: number;
  lastTriggeredAt?: number;
  cooldownMinutes?: number;
  conditionSnapshot?: AlertConditionSnapshot;
  createdAt: number;
  enabled: boolean;
  notifySound: boolean;
  notifyDesktop: boolean;
  schemaVersion?: 1;
}

interface AlertState {
  alerts: Alert[];
  loading: boolean;
  refreshing: boolean;
  storageNote: string;

  loadAlerts: () => Promise<void>;
  addAlert: (alert: Omit<Alert, 'id' | 'triggered' | 'createdAt' | 'triggeredAt'>) => Promise<void>;
  removeAlert: (id: string) => Promise<void>;
  toggleAlert: (id: string) => Promise<void>;
  refreshTriggers: () => Promise<void>;
  checkAlert: (symbol: string, price: number, change: number, volume: number) => void;
  dismissAlert: (id: string) => void;
}

function inferMarket(symbol: string): QuoteMarket {
  if (/^cn:/i.test(symbol) || /^(sh|sz)\d{6}$/i.test(symbol) || /^\d{6}$/.test(symbol)) return 'CN';
  return 'US';
}

function conditionLabel(condition: AlertCondition): string {
  return WATCH_CONDITION_LABEL[condition] ?? condition;
}

function toPayload(alert: Alert): Alert & { schemaVersion: 1 } {
  return { ...alert, schemaVersion: 1 };
}

export const useAlertStore = create<AlertState>((set, get) => ({
  alerts: [],
  loading: false,
  refreshing: false,
  storageNote: '',

  loadAlerts: async () => {
    set({ loading: true });
    try {
      const rows = await listWorkspace<Alert>('watchlist');
      if (rows.length) {
        const alerts = rows
          .map((r) => ({ ...r.payload, id: r.id }))
          .sort((a, b) => b.createdAt - a.createdAt);
        set({ alerts, loading: false, storageNote: workspaceStorageNote() });
        return;
      }

      // 一次性迁移：旧 IndexedDB → 工作区；迁移后删除旧记录，避免“清空工作区”复活。
      const legacy = await dbService.getAllAlerts();
      if (legacy.length) {
        const alerts = legacy.map((r) => {
          const condition = r.condition as AlertCondition;
          return {
            id: r.id,
            symbol: r.symbol,
            name: r.symbol,
            condition,
            targetValue: r.targetValue,
            message: generateAlertMessage(condition, r.symbol, r.targetValue),
            triggered: Boolean(r.triggered),
            triggeredAt: r.triggeredAt,
            lastTriggeredAt: r.triggeredAt,
            cooldownMinutes: 30,
            createdAt: r.createdAt,
            enabled: !r.triggered,
            notifySound: false,
            notifyDesktop: false,
            schemaVersion: 1 as const,
          };
        });
        for (const alert of alerts) {
          await putWorkspace('watchlist', alert.id, toPayload(alert));
          try {
            await dbService.deleteAlert(alert.id);
          } catch {
            /* 旧记录删除失败不影响已写入的工作区 */
          }
        }
        set({ alerts, loading: false, storageNote: workspaceStorageNote() });
        return;
      }

      set({ alerts: [], loading: false, storageNote: workspaceStorageNote() });
    } catch (err) {
      console.error('[Watchlist] Failed to load:', err);
      set({ loading: false });
    }
  },

  addAlert: async (alertData) => {
    const now = Date.now();
    const newAlert: Alert = {
      ...alertData,
      id: `alert_${now}_${Math.random().toString(36).slice(2, 9)}`,
      triggered: false,
      createdAt: now,
      cooldownMinutes: alertData.cooldownMinutes ?? 30,
      message: alertData.message || `${alertData.symbol}: ${conditionLabel(alertData.condition)} ${alertData.targetValue}`,
      schemaVersion: 1,
    };
    await putWorkspace('watchlist', newAlert.id, toPayload(newAlert));
    set((state) => ({ alerts: [newAlert, ...state.alerts] }));
  },

  removeAlert: async (id) => {
    await deleteWorkspace('watchlist', id);
    set((state) => ({ alerts: state.alerts.filter((a) => a.id !== id) }));
  },

  toggleAlert: async (id) => {
    const alert = get().alerts.find((a) => a.id === id);
    if (!alert) return;
    const updated: Alert = {
      ...alert,
      enabled: !alert.enabled,
      ...(!alert.enabled ? { triggered: false, triggeredAt: undefined } : {}),
    };
    await putWorkspace('watchlist', id, toPayload(updated));
    set((state) => ({ alerts: state.alerts.map((a) => (a.id === id ? updated : a)) }));
  },

  refreshTriggers: async () => {
    const alerts = get().alerts.filter((a) => a.enabled);
    if (!alerts.length) return;
    set({ refreshing: true });
    try {
      const map = await resolveQuotes(alerts.map((a) => ({ symbol: a.symbol, market: inferMarket(a.symbol) })));
      const now = Date.now();
      const changed: Alert[] = [];
      const next = get().alerts.map((alert) => {
        if (!alert.enabled) return alert;
        const q = map.get(`${inferMarket(alert.symbol)}:${alert.symbol}`);
        if (!q) return alert;
        const quote: WatchQuote = {
          price: q.price,
          changePct: q.changePct,
          volume: null,
          asOf: q.asOf,
          stale: q.stale,
          missing: q.missing,
        };
        const evaluation = evaluateWatchCondition(alert, quote, now);
        if (evaluation.state !== 'triggered') {
          return evaluation.currentValue != null && evaluation.currentValue !== alert.currentValue
            ? { ...alert, currentValue: evaluation.currentValue }
            : alert;
        }
        const updated: Alert = {
          ...alert,
          triggered: true,
          triggeredAt: now,
          lastTriggeredAt: now,
          currentValue: evaluation.currentValue ?? alert.currentValue,
          conditionSnapshot: {
            price: q.price,
            changePct: q.changePct,
            volume: null,
            asOf: q.asOf,
            source: q.source,
            reason: evaluation.reason,
          },
        };
        changed.push(updated);
        return updated;
      });
      set({ alerts: next, refreshing: false, storageNote: workspaceStorageNote() });
      for (const alert of changed) {
        await putWorkspace('watchlist', alert.id, toPayload(alert));
        // 自动轮询命中时同样推送通知，与 checkAlert 保持一致（触发只代表需要复核，不下单）。
        notifyTriggered(alert);
      }
    } catch (err) {
      console.error('[Watchlist] refreshTriggers failed:', err);
      set({ refreshing: false });
    }
  },

  checkAlert: (symbol, price, change, volume) => {
    const now = Date.now();
    void (async () => {
      for (const alert of get().alerts) {
        if (!alert.enabled || alert.symbol !== symbol) continue;
        const evaluation = evaluateWatchCondition(
          alert,
          { price, changePct: change, volume, asOf: new Date().toISOString(), stale: false },
          now,
        );
        if (evaluation.state !== 'triggered') continue;
        const updated: Alert = {
          ...alert,
          triggered: true,
          triggeredAt: now,
          lastTriggeredAt: now,
          currentValue: evaluation.currentValue ?? alert.currentValue,
          conditionSnapshot: {
            price,
            changePct: change,
            volume,
            asOf: new Date().toISOString(),
            source: 'runtime',
            reason: evaluation.reason,
          },
        };
        set((state) => ({ alerts: state.alerts.map((a) => (a.id === alert.id ? updated : a)) }));
        await putWorkspace('watchlist', alert.id, toPayload(updated));
        notifyTriggered(alert);
      }
    })();
  },

  dismissAlert: (id) => {
    set((state) => ({ alerts: state.alerts.filter((a) => a.id !== id) }));
  },
}));

function generateAlertMessage(condition: AlertCondition, symbol: string, value: number): string {
  switch (condition) {
    case 'price_above':
      return `价格突破 ¥${value.toFixed(2)}`;
    case 'price_below':
      return `价格跌破 ¥${value.toFixed(2)}`;
    case 'change_above':
      return `涨幅超过 ${value.toFixed(1)}%`;
    case 'change_below':
      return `跌幅超过 ${value.toFixed(1)}%`;
    case 'volume_spike':
      return `成交量突破 ${(value / 10000).toFixed(0)}万`;
    case 'ma_cross':
      return '均线金叉';
    case 'rsi_overbought':
      return `RSI超买 (>${value})`;
    case 'rsi_oversold':
      return `RSI超卖 (<${value})`;
    default:
      return `${symbol} 条件满足`;
  }
}

/** 触发推送：桌面通知 + 声音；权限未授予或不支持时静默降级。 */
function notifyTriggered(alert: Alert): void {
  if (alert.notifyDesktop && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification('交易告警', { body: `${alert.symbol}: ${alert.message}`, icon: '/icon.png' });
    } catch {
      /* 某些 WebView 不允许构造 Notification，静默 */
    }
  }
  if (alert.notifySound) playAlertSound();
}

function playAlertSound() {
  try {
    const audio = new Audio('/alert.mp3');
    audio.volume = 0.5;
    void audio.play().catch(() => undefined);
  } catch {
    /* 没有音频文件/自动播放被阻止时静默 */
  }
}

/** 自动轮询的单例句柄；启动后每 60 秒评估一次已启用的告警规则。 */
let alertPollTimer: ReturnType<typeof setInterval> | null = null;

export function startAlertPolling(intervalMs = 60_000): () => void {
  if (typeof window === 'undefined') return () => undefined;
  if (alertPollTimer) return () => undefined;
  const tick = () => {
    const store = useAlertStore.getState();
    if (store.alerts.length) void store.refreshTriggers();
  };
  alertPollTimer = setInterval(tick, intervalMs);
  return () => {
    if (alertPollTimer) clearInterval(alertPollTimer);
    alertPollTimer = null;
  };
}

/** 兼容旧页面：请求桌面通知权限；不支持时返回 unsupported。 */
export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}
