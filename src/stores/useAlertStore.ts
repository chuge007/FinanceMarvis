/**
 * 观察列表：持久化到本机工作区，条件评估使用共享纯函数。
 *
 * 旧版 IndexedDB 记录会在首次加载时迁移；触发只代表需要复核，
 * 数据缺失/陈旧/不可评估时不触发，也不自动下单。
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import { dbService } from '../services/storage/indexedDB';
import { deleteWorkspace, listWorkspace, putWorkspace, workspaceStorageNote } from '../services/workspace';
import { resolveQuotes, type QuoteMarket } from '../services/marketPrice';
import { apiGet } from '../core/data/client';
import { useSnapshot } from '../core/data/hooks';
import type { SeriesResponse } from '../core/data/contracts';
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
  /** 告警闭环：触发→已复核→关闭；条件回归后自动重新 armed。 */
  status?: 'active' | 'acknowledged' | 'closed';
  acknowledgedAt?: number;
  closedAt?: number;
  createdAt: number;
  enabled: boolean;
  notifySound: boolean;
  notifyDesktop: boolean;
  /** 自选分组；缺省视为「未分组」。 */
  group?: string;
  schemaVersion?: 1;
}

interface AlertState {
  alerts: Alert[];
  loading: boolean;
  refreshing: boolean;
  storageNote: string;
  notificationPermission: NotificationPermission | 'unsupported';

  loadAlerts: () => Promise<void>;
  addAlert: (alert: Omit<Alert, 'id' | 'triggered' | 'createdAt' | 'triggeredAt'>) => Promise<void>;
  removeAlert: (id: string) => Promise<void>;
  updateAlert: (id: string, patch: Partial<Alert>) => Promise<void>;
  toggleAlert: (id: string) => Promise<void>;
  refreshTriggers: () => Promise<void>;
  checkAlert: (symbol: string, price: number, change: number, volume: number) => void;
  /** 确认复核：不再重复通知，但保留触发记录供复盘。 */
  acknowledgeAlert: (id: string) => Promise<void>;
  /** 关闭本次触发并标记条件重新生效。 */
  closeAlert: (id: string) => Promise<void>;
  syncNotificationPermission: () => void;
}

function inferMarket(symbol: string): QuoteMarket {
  if (/^cn:/i.test(symbol) || /^(sh|sz)\d{6}$/i.test(symbol) || /^\d{6}$/.test(symbol)) return 'CN';
  return 'US';
}

function conditionLabel(condition: AlertCondition): string {
  return WATCH_CONDITION_LABEL[condition] ?? condition;
}

function currentNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

const MA_FAST = 5;
const MA_SLOW = 20;
const RSI_PERIOD = 14;
const VOLUME_WINDOW = 20;

interface WatchExtra {
  volume: number | null;
  avgVolume: number | null;
  rsi: number | null;
  maFast: number | null;
  maSlow: number | null;
  prevMaFast: number | null;
  prevMaSlow: number | null;
}

function emptyExtra(): WatchExtra {
  return { volume: null, avgVolume: null, rsi: null, maFast: null, maSlow: null, prevMaFast: null, prevMaSlow: null };
}

function sma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const tail = values.slice(-period);
  return tail.reduce((sum, v) => sum + v, 0) / period;
}

/** Wilder RSI；历史不足时返回 null，由评估层标 unknown。 */
function rsiWilder(values: number[], period = RSI_PERIOD): number | null {
  if (values.length < period + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    gain += Math.max(diff, 0);
    loss += Math.max(-diff, 0);
  }
  gain /= period;
  loss /= period;
  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(diff, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-diff, 0)) / period;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

const CN_INDEX_ALIASES: Record<string, string> = {
  '000001': 'sh000001',
  '000010': 'sh000010',
  '000016': 'sh000016',
  '000300': 'sh000300',
  '000688': 'sh000688',
  '000852': 'sh000852',
  '000905': 'sh000905',
  '399001': 'sz399001',
  '399006': 'sz399006',
};

const US_INDEX_ALIASES: Record<string, string> = {
  '^GSPC': 'usINX',
  SPX: 'usINX',
  SPY: 'usINX',
  USINX: 'usINX',
  '^IXIC': 'usIXIC',
  IXIC: 'usIXIC',
  QQQ: 'usIXIC',
  USIXIC: 'usIXIC',
  '^DJI': 'usDJI',
  DJI: 'usDJI',
  USDJI: 'usDJI',
};

/** 快照键候选：优先原符号，其次剥前缀与常见指数别名。 */
function snapshotKeys(symbol: string): string[] {
  const raw = symbol.trim();
  const bare = raw.replace(/^cn:index:/i, '').replace(/^cn:/i, '').replace(/^yahoo:/i, '');
  const candidates = [raw, bare];
  if (CN_INDEX_ALIASES[bare]) candidates.push(CN_INDEX_ALIASES[bare]);
  if (US_INDEX_ALIASES[bare.toUpperCase()]) candidates.push(US_INDEX_ALIASES[bare.toUpperCase()]);
  if (/^(sh|sz)\d{6}$/i.test(bare)) candidates.push(bare.toLowerCase());
  return [...new Set(candidates.map((s) => s.toLowerCase()))];
}

function catalogSeriesId(sources: Array<{ id: string; label?: string }>, symbol: string): string | null {
  const key = symbol.trim().toLowerCase();
  if (!key) return null;
  return (
    sources.find((s) => s.id.toLowerCase() === key)?.id ??
    sources.find((s) => s.id.toLowerCase().endsWith(`:${key}`))?.id ??
    sources.find((s) => s.id.toLowerCase().includes(key))?.id ??
    sources.find((s) => (s.label ?? '').toLowerCase() === key)?.id ??
    null
  );
}

/**
 * 从本地目录 + 日线 + 快照补齐 volume 与指标；任何一环失败只保留能取到的部分，
 * 取不到就写 null（交给 evaluateWatchCondition 标 unknown），不填 0。
 */
async function loadWatchExtras(alerts: Alert[]): Promise<Map<string, WatchExtra>> {
  const out = new Map<string, WatchExtra>();
  if (!alerts.length) return out;

  let sources: Array<{ id: string; label?: string }> = [];
  try {
    const env = await apiGet<{ sources: Array<{ id: string; label?: string }> }>('/catalog');
    sources = env.data.sources ?? [];
  } catch {
    /* 目录不可达时仍可尝试快照成交量 */
  }

  const seriesIds = new Map<string, string>();
  for (const alert of alerts) {
    const id = catalogSeriesId(sources, alert.symbol);
    if (id) seriesIds.set(alert.symbol, id);
  }

  if (seriesIds.size) {
    try {
      const unique = [...new Set(seriesIds.values())];
      const env = await apiGet<SeriesResponse>('/series', { ids: unique.join(','), range: '1y' });
      const byId = new Map(env.data.series.map((bundle) => [bundle.id, bundle]));
      for (const alert of alerts) {
        const bundle = byId.get(seriesIds.get(alert.symbol) ?? '');
        if (!bundle?.points?.length) continue;
        const points = bundle.points
          .map((p) => ({ date: p.date, value: Number(p.value), volume: Number(p.extra?.volume) }))
          .filter((p) => Number.isFinite(p.value))
          .sort((a, b) => a.date.localeCompare(b.date));
        if (!points.length) continue;
        const closes = points.map((p) => p.value);
        const volumes = points.map((p) => p.volume).filter((v) => Number.isFinite(v));
        const lastVolume = points[points.length - 1].volume;
        const extra: WatchExtra = {
          volume: Number.isFinite(lastVolume) ? lastVolume : null,
          avgVolume: volumes.length ? volumes.slice(-VOLUME_WINDOW).reduce((s, v) => s + v, 0) / Math.min(VOLUME_WINDOW, volumes.length) : null,
          rsi: rsiWilder(closes),
          maFast: sma(closes, MA_FAST),
          maSlow: sma(closes, MA_SLOW),
          prevMaFast: sma(closes.slice(0, -1), MA_FAST),
          prevMaSlow: sma(closes.slice(0, -1), MA_SLOW),
        };
        out.set(alert.symbol, extra);
      }
    } catch {
      /* 序列不可用：指标保持 null，评估层会标历史不足 */
    }
  }

  try {
    const env = await apiGet<{
      snapshots: Record<string, { quotes?: Array<{ symbol?: string; volume?: number }> }>;
    }>('/snapshot', { ids: 'cn:quote-batch,us:quotes' });
    const rows = [
      ...(env.data.snapshots?.['cn:quote-batch']?.quotes ?? []),
      ...(env.data.snapshots?.['us:quotes']?.quotes ?? []),
    ];
    const volumes = new Map<string, number>();
    for (const row of rows) {
      const value = Number(row.volume);
      if (row.symbol && Number.isFinite(value) && value >= 0) volumes.set(row.symbol.toLowerCase(), value);
    }
    for (const alert of alerts) {
      const hit = snapshotKeys(alert.symbol).map((key) => volumes.get(key)).find((v) => v != null);
      if (hit == null) continue;
      const extra = out.get(alert.symbol) ?? emptyExtra();
      out.set(alert.symbol, { ...extra, volume: hit });
    }
  } catch {
    /* 快照不可达：保留日线成交量 */
  }

  return out;
}

function toPayload(alert: Alert): Alert & { schemaVersion: 1 } {
  return { ...alert, schemaVersion: 1 };
}

export const useAlertStore = create<AlertState>((set, get) => ({
  alerts: [],
  loading: false,
  refreshing: false,
  storageNote: '',
  notificationPermission: currentNotificationPermission(),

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

  updateAlert: async (id, patch) => {
    const alert = get().alerts.find((a) => a.id === id);
    if (!alert) return;
    // id / createdAt 由系统管理；其余字段允许 patch（改条件时会清掉旧触发态）。
    const updated: Alert = {
      ...alert,
      ...patch,
      id: alert.id,
      createdAt: alert.createdAt,
      schemaVersion: 1,
    };
    await putWorkspace('watchlist', id, toPayload(updated));
    set((state) => ({ alerts: state.alerts.map((a) => (a.id === id ? updated : a)) }));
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
      const [map, extras] = await Promise.all([
        resolveQuotes(alerts.map((a) => ({ symbol: a.symbol, market: inferMarket(a.symbol) }))),
        loadWatchExtras(alerts),
      ]);
      const now = Date.now();
      const changed: Alert[] = [];
      const persisted: Alert[] = [];
      const next = get().alerts.map((alert) => {
        if (!alert.enabled) return alert;
        const q = map.get(`${inferMarket(alert.symbol)}:${alert.symbol}`);
        if (!q) return alert;
        const extra = extras.get(alert.symbol) ?? emptyExtra();
        const quote: WatchQuote = {
          price: q.price,
          changePct: q.changePct,
          volume: extra.volume,
          avgVolume: extra.avgVolume,
          rsi: extra.rsi,
          maFast: extra.maFast,
          maSlow: extra.maSlow,
          prevMaFast: extra.prevMaFast,
          prevMaSlow: extra.prevMaSlow,
          asOf: q.asOf,
          stale: q.stale,
          missing: q.missing,
        };
        const evaluation = evaluateWatchCondition(alert, quote, now);
        const snapshot = {
          price: q.price,
          changePct: q.changePct,
          volume: extra.volume,
          asOf: q.asOf,
          source: q.source,
          reason: evaluation.reason,
        };
        if (evaluation.state !== 'triggered') {
          // 条件回到未触发侧：本次告警自动失效，下一次越界可重新提醒。
          const rearm = alert.triggered
            ? {
                triggered: false,
                triggeredAt: undefined,
                status: 'active' as const,
                acknowledgedAt: undefined,
                closedAt: undefined,
              }
            : {};
          const updated: Alert = {
            ...alert,
            ...rearm,
            currentValue: evaluation.currentValue ?? alert.currentValue,
            conditionSnapshot: snapshot,
          };
          if (alert.triggered) persisted.push(updated);
          return updated;
        }
        const handled = alert.status === 'acknowledged' || alert.status === 'closed';
        const updated: Alert = {
          ...alert,
          triggered: true,
          triggeredAt: handled ? alert.triggeredAt : now,
          lastTriggeredAt: now,
          status: alert.status ?? 'active',
          currentValue: evaluation.currentValue ?? alert.currentValue,
          conditionSnapshot: snapshot,
        };
        if (handled) persisted.push(updated);
        else changed.push(updated);
        return updated;
      });
      set({ alerts: next, refreshing: false, storageNote: workspaceStorageNote() });
      for (const alert of [...persisted, ...changed]) {
        await putWorkspace('watchlist', alert.id, toPayload(alert));
      }
      for (const alert of changed) {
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
          status: alert.status ?? 'active',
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

  acknowledgeAlert: async (id) => {
    const alert = get().alerts.find((a) => a.id === id);
    if (!alert) return;
    const updated: Alert = { ...alert, status: 'acknowledged', acknowledgedAt: Date.now() };
    await putWorkspace('watchlist', id, toPayload(updated));
    set((state) => ({ alerts: state.alerts.map((a) => (a.id === id ? updated : a)) }));
  },

  closeAlert: async (id) => {
    const alert = get().alerts.find((a) => a.id === id);
    if (!alert) return;
    const updated: Alert = {
      ...alert,
      status: 'closed',
      closedAt: Date.now(),
      triggered: false,
      triggeredAt: undefined,
    };
    await putWorkspace('watchlist', id, toPayload(updated));
    set((state) => ({ alerts: state.alerts.map((a) => (a.id === id ? updated : a)) }));
  },

  syncNotificationPermission: () => {
    set({ notificationPermission: currentNotificationPermission() });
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
let autoPermissionAttempted = false;

/** 只在存在桌面通知需求时尝试一次；浏览器要求手势时会被拒，UI 仍保留手动授权按钮。 */
function maybeAutoRequestPermission(): void {
  if (autoPermissionAttempted || currentNotificationPermission() !== 'default') return;
  const wantsDesktop = useAlertStore.getState().alerts.some((a) => a.enabled && a.notifyDesktop);
  if (!wantsDesktop) return;
  autoPermissionAttempted = true;
  void requestNotificationPermission();
}

export function startAlertPolling(intervalMs = 60_000): () => void {
  if (typeof window === 'undefined') return () => undefined;
  if (alertPollTimer) return () => undefined;
  const tick = () => {
    const store = useAlertStore.getState();
    maybeAutoRequestPermission();
    if (store.alerts.length) void store.refreshTriggers();
  };
  maybeAutoRequestPermission();
  alertPollTimer = setInterval(tick, intervalMs);
  return () => {
    if (alertPollTimer) clearInterval(alertPollTimer);
    alertPollTimer = null;
  };
}

/** 请求桌面通知权限并同步到 store；不支持时返回 unsupported。 */
export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  const permission = currentNotificationPermission();
  if (permission === 'unsupported') {
    useAlertStore.getState().syncNotificationPermission();
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    useAlertStore.getState().syncNotificationPermission();
    return result;
  } catch {
    useAlertStore.getState().syncNotificationPermission();
    return 'denied';
  }
}

/* ------------------------------------------------------------------ *
 * 盘中异动数据入口：只读 /api/v1/snapshot 的 cn:breadth / cn:sector-flow。
 * 这里只判断「结构是否突变」，不给买卖建议；消息中心直接消费 items。
 * ------------------------------------------------------------------ */

interface BreadthSnap {
  available?: boolean;
  up?: number;
  down?: number;
  flat?: number;
  total?: number;
  asOf?: string;
}

interface SectorFlowRow {
  name: string;
  changePct: number | null;
  mainNetInflow: number | null;
}

interface SectorFlowSnap {
  available?: boolean;
  rows?: SectorFlowRow[];
  asOf?: string;
}

export interface IntradayAnomaly {
  id: string;
  category: 'market';
  title: string;
  detail: string;
  asOf: string | null;
  source: string;
  severity: 'high' | 'medium' | 'low';
}

/** 纯函数：便于单测，也让 hook 与判定规则解耦。 */
export function detectIntradayAnomalies(
  breadth: BreadthSnap | null | undefined,
  sectorFlow: SectorFlowSnap | null | undefined,
): IntradayAnomaly[] {
  const out: IntradayAnomaly[] = [];
  const breadthAsOf = breadth?.asOf ?? null;
  const flowAsOf = sectorFlow?.asOf ?? null;

  if (breadth?.available && breadth.up != null && breadth.down != null && breadth.up + breadth.down > 0) {
    const ratio = breadth.up / (breadth.up + breadth.down);
    if (ratio <= 0.25) {
      out.push({
        id: `intraday:breadth:shrink:${breadthAsOf ?? 'na'}`,
        category: 'market',
        title: '盘中异动：行业宽度急缩',
        detail: `${breadth.up} 涨 / ${breadth.down} 跌，上涨占比 ${(ratio * 100).toFixed(0)}%（腾讯 31 行业口径）`,
        asOf: breadthAsOf,
        source: 'cn:breadth',
        severity: 'high',
      });
    } else if (ratio >= 0.85) {
      out.push({
        id: `intraday:breadth:wide:${breadthAsOf ?? 'na'}`,
        category: 'market',
        title: '盘中异动：行业宽度极度扩散',
        detail: `${breadth.up} 涨 / ${breadth.down} 跌，上涨占比 ${(ratio * 100).toFixed(0)}%（腾讯 31 行业口径），追高需资金确认`,
        asOf: breadthAsOf,
        source: 'cn:breadth',
        severity: 'medium',
      });
    }
  }

  const rows = sectorFlow?.available ? sectorFlow.rows ?? [] : [];
  const surge = rows
    .filter((r) => Number.isFinite(r.changePct) && Number.isFinite(r.mainNetInflow) && (r.mainNetInflow as number) >= 10 && (r.changePct as number) >= 2)
    .sort((a, b) => (b.mainNetInflow as number) - (a.mainNetInflow as number))
    .slice(0, 3);
  if (surge.length) {
    out.push({
      id: `intraday:sector:surge:${flowAsOf ?? 'na'}`,
      category: 'market',
      title: '盘中异动：板块资金快速流入',
      detail: surge.map((r) => `${r.name} 涨 ${(r.changePct as number).toFixed(1)}% / 主力净流入 ${(r.mainNetInflow as number).toFixed(1)} 亿`).join('；'),
      asOf: flowAsOf,
      source: 'cn:sector-flow',
      severity: 'medium',
    });
  }

  const divergence = rows
    .filter((r) => Number.isFinite(r.changePct) && Number.isFinite(r.mainNetInflow) && (r.changePct as number) >= 1 && (r.mainNetInflow as number) <= -2)
    .sort((a, b) => (a.mainNetInflow as number) - (b.mainNetInflow as number))
    .slice(0, 3);
  if (divergence.length >= 2) {
    out.push({
      id: `intraday:sector:divergence:${flowAsOf ?? 'na'}`,
      category: 'market',
      title: '盘中异动：上涨板块主力净流出',
      detail: divergence.map((r) => `${r.name} 涨 ${(r.changePct as number).toFixed(1)}% / 主力 ${(r.mainNetInflow as number).toFixed(1)} 亿`).join('；'),
      asOf: flowAsOf,
      source: 'cn:sector-flow',
      severity: 'high',
    });
  }

  return out.slice(0, 5);
}

/** 供消息中心挂载：结构化盘中异动，数据不可得时只返回空数组。 */
export function useIntradayAnomalies(): {
  items: IntradayAnomaly[];
  loading: boolean;
  asOf: string | null;
} {
  const snap = useSnapshot<BreadthSnap | SectorFlowSnap>(['cn:breadth', 'cn:sector-flow']);
  const breadth = snap.data?.snapshots?.['cn:breadth'] as BreadthSnap | undefined;
  const sectorFlow = snap.data?.snapshots?.['cn:sector-flow'] as SectorFlowSnap | undefined;
  const items = useMemo(() => detectIntradayAnomalies(breadth, sectorFlow), [breadth, sectorFlow]);
  return {
    items,
    loading: snap.isLoading,
    asOf: breadth?.asOf ?? sectorFlow?.asOf ?? null,
  };
}
