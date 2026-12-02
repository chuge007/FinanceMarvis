/**
 * 异常事件库：本机 IndexedDB，独立数据库，不改 vault.ts 的 DB_VERSION。
 *
 * 原则：
 *  - 事件 id 稳定（seriesId + 起始日生成），同一事件重复扫描只覆盖不新增；
 *  - 不做虚假回填：库里只有真正扫描过的事件；
 *  - 隐私模式 / 配额满时静默降级为内存 Map，页面仍可用（只是关闭后丢失）；
 *  - 只存本机，不上传。
 */
import type { AnomalyDirection, AnomalyEvent, AnomalyLevel, AnomalyPhase } from '../analysis/anomalyScan';

const DB_NAME = 'MarvisAnomalyDB';
const DB_VERSION = 1;
const STORE = 'anomaly_events';

let dbPromise: Promise<IDBDatabase> | null = null;
/** 内存兜底：IndexedDB 不可用时至少保证本次会话的扫描结果可用。 */
const memory = new Map<string, AnomalyEvent>();

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'eventId' });
        store.createIndex('seriesId', 'seriesId', { unique: false });
        store.createIndex('startDate', 'startDate', { unique: false });
        store.createIndex('level', 'level', { unique: false });
        store.createIndex('phase', 'phase', { unique: false });
      }
    };
  });
  return dbPromise;
}

/** 写入/覆盖事件；按 eventId 去重。 */
export async function saveAnomalyEvents(events: AnomalyEvent[]): Promise<number> {
  if (!events.length) return 0;
  events.forEach((e) => memory.set(e.eventId, e));
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      events.forEach((e) => store.put(e));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return events.length;
  } catch {
    return events.length; // 已进内存兜底
  }
}

export interface EventQuery {
  seriesId?: string;
  level?: AnomalyLevel;
  direction?: AnomalyDirection;
  phase?: AnomalyPhase;
  from?: string;
  to?: string;
  limit?: number;
}

/** 查询事件；任何条件组合都支持，结果按峰值严重度降序。 */
export async function listAnomalyEvents(q: EventQuery = {}): Promise<AnomalyEvent[]> {
  const limit = q.limit ?? 500;
  let rows: AnomalyEvent[] = [];
  try {
    const db = await openDB();
    rows = await new Promise<AnomalyEvent[]>((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onerror = () => resolve([]);
      req.onsuccess = () => resolve((req.result ?? []) as AnomalyEvent[]);
    });
  } catch {
    rows = [...memory.values()];
  }
  if (!rows.length) rows = [...memory.values()];

  return rows
    .filter((e) => (q.seriesId ? e.seriesId === q.seriesId : true))
    .filter((e) => (q.level ? e.level === q.level : true))
    .filter((e) => (q.direction ? e.direction === q.direction : true))
    .filter((e) => (q.phase ? e.phase === q.phase : true))
    .filter((e) => (q.from ? e.endDate >= q.from : true))
    .filter((e) => (q.to ? e.startDate <= q.to : true))
    .sort((a, b) => b.peakSeverity - a.peakSeverity || b.endDate.localeCompare(a.endDate))
    .slice(0, limit);
}

/** 清空事件库（数据页的"清除本机异常记录"入口）。 */
export async function clearAnomalyEvents(): Promise<void> {
  memory.clear();
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* 降级：内存已清空 */
  }
}

export interface AnomalyVaultStats {
  count: number;
  first: string | null;
  last: string | null;
  severe: number;
  ongoing: number;
}

export async function anomalyVaultStats(): Promise<AnomalyVaultStats> {
  const rows = await listAnomalyEvents({ limit: 100000 });
  if (!rows.length) return { count: 0, first: null, last: null, severe: 0, ongoing: 0 };
  return {
    count: rows.length,
    first: rows.map((e) => e.startDate).sort()[0] ?? null,
    last: rows.map((e) => e.endDate).sort().at(-1) ?? null,
    severe: rows.filter((e) => e.level === 'severe').length,
    ongoing: rows.filter((e) => e.phase === 'ongoing').length,
  };
}
