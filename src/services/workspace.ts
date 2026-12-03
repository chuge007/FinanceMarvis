/**
 * 用户工作区客户端。
 *
 * 正式数据（持仓、决策、研究视图、画像、偏好）写本地服务端 SQLite；
 * 服务不可达（纯静态预览、旧 exe）时自动降级到 localStorage，功能不中断。
 * 两条路径的数据结构完全一致，备份/恢复可以互导。
 *
 * 只在这里判断「在线/离线」：store 不需要知道存储在哪。
 */

export type WorkspaceKind =
  | 'position'
  | 'trade'
  | 'watchlist'
  | 'profile'
  | 'preference'
  | 'decision'
  | 'research-view'
  | 'plan'
  | 'review'
  | 'nav'
  | 'alert-event'
  | 'corporate-action'
  | 'audit';

export interface WorkspaceItem<T = unknown> {
  kind: WorkspaceKind;
  id: string;
  payload: T;
  updatedAt: number;
}

export class WorkspaceConflictError extends Error {
  status = 409;
  current: WorkspaceItem | null;

  constructor(message: string, current: WorkspaceItem | null = null) {
    super(message);
    this.name = 'WorkspaceConflictError';
    this.current = current;
  }
}

class WorkspaceRequestError extends Error {
  status: number;
  code: string;
  detail: unknown;

  constructor(message: string, status: number, code = 'REQUEST_FAILED', detail?: unknown) {
    super(message);
    this.name = 'WorkspaceRequestError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

const BASE = '/api/v1/workspace';
const LOCAL_KEY = 'marvis.workspace.v1';
const LOCAL_NOTE = '服务端工作区不可用，当前为本机浏览器缓存';

type LocalAll = Record<string, Record<string, { payload: unknown; updatedAt: number }>>;

/** null = 尚未探测；false = 本次会话已确认服务端不可用。 */
let serverAvailable: boolean | null = null;
let fallbackReason = '';

function readLocal(): LocalAll {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as LocalAll;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocal(all: LocalAll) {
  try {
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(all));
  } catch {
    /* 隐私模式或配额不足：仅本次会话有效 */
  }
}

function localList<T>(kind: WorkspaceKind): WorkspaceItem<T>[] {
  const all = readLocal();
  return Object.entries(all[kind] ?? {})
    .map(([id, row]) => ({ kind, id, payload: row.payload as T, updatedAt: row.updatedAt }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function localPut<T>(kind: WorkspaceKind, id: string, payload: T, updatedAt = Date.now()) {
  const all = readLocal();
  all[kind] = all[kind] ?? {};
  all[kind][id] = { payload, updatedAt };
  writeLocal(all);
}

function localDelete(kind: WorkspaceKind, id: string) {
  const all = readLocal();
  if (all[kind]) {
    delete all[kind][id];
    writeLocal(all);
  }
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = 6000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(`${BASE}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}) },
    });
    const json = (await resp.json()) as {
      data: T;
      error?: { code?: string; message?: string; detail?: { current?: WorkspaceItem | null } };
    };
    if (!resp.ok) {
      throw new WorkspaceRequestError(
        json?.error?.message ?? `HTTP ${resp.status}`,
        resp.status,
        json?.error?.code ?? 'REQUEST_FAILED',
        json?.error?.detail,
      );
    }
    return json.data;
  } finally {
    clearTimeout(timer);
  }
}

function isConflict(err: unknown): err is WorkspaceRequestError {
  return err instanceof WorkspaceRequestError && err.status === 409;
}

async function ensureServer(): Promise<boolean> {
  if (serverAvailable != null) return serverAvailable;
  try {
    await request<{ items: WorkspaceItem[] }>('/preference', undefined, 3000);
    serverAvailable = true;
  } catch (err) {
    serverAvailable = false;
    fallbackReason = err instanceof Error && err.name === 'AbortError' ? '本地服务超时' : '本地服务不可达';
  }
  return serverAvailable;
}

export function workspaceStorageNote(): string {
  return serverAvailable === false ? `${LOCAL_NOTE}（${fallbackReason}）` : '本机工作区（SQLite/JSONL）';
}

export async function listWorkspace<T = unknown>(kind: WorkspaceKind): Promise<WorkspaceItem<T>[]> {
  if (await ensureServer()) {
    try {
      const data = await request<{ items: WorkspaceItem<T>[] }>(`/${kind}`);
      return data.items ?? [];
    } catch {
      serverAvailable = false;
    }
  }
  return localList<T>(kind);
}

export async function putWorkspace<T>(
  kind: WorkspaceKind,
  id: string,
  payload: T,
  options?: { expectedUpdatedAt?: number },
): Promise<WorkspaceItem<T>> {
  const updatedAt = Date.now();
  if (await ensureServer()) {
    try {
      return await request<WorkspaceItem<T>>(`/${kind}/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify({ payload, updatedAt, expectedUpdatedAt: options?.expectedUpdatedAt }),
      });
    } catch (err) {
      if (isConflict(err)) {
        const current = (err.detail as { current?: WorkspaceItem | null } | undefined)?.current ?? null;
        throw new WorkspaceConflictError(err.message, current);
      }
      if (err instanceof WorkspaceRequestError && err.status < 500) throw err;
      serverAvailable = false;
    }
  }
  localPut(kind, id, payload, updatedAt);
  return { kind, id, payload, updatedAt };
}

export async function deleteWorkspace(kind: WorkspaceKind, id: string): Promise<void> {
  if (await ensureServer()) {
    try {
      await request(`/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return;
    } catch {
      serverAvailable = false;
    }
  }
  localDelete(kind, id);
}

export interface WorkspaceBackup {
  version: 1;
  exportedAt: string;
  note: string;
  items: WorkspaceItem[];
  /** 32 位 FNV-1a，防止文件被截断或手改后静默恢复。 */
  checksum?: string;
  checksumAlgo?: 'fnv1a-32';
}

export function backupChecksum(items: WorkspaceItem[]): string {
  const text = JSON.stringify(items.map((i) => [i.kind, i.id, i.payload, i.updatedAt]));
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** 旧版备份无 checksum 时只警告不阻断；有 checksum 时必须一致。 */
export function verifyBackup(backup: { version?: number; items?: WorkspaceItem[]; checksum?: string }): { ok: boolean; reason?: string } {
  if (!Array.isArray(backup.items)) return { ok: false, reason: '文件缺少 items 数组' };
  if (backup.version && backup.version !== 1) return { ok: false, reason: `不支持的备份版本 ${backup.version}` };
  if (backup.checksum && backup.checksum !== backupChecksum(backup.items)) {
    return { ok: false, reason: '校验和不匹配：文件可能被改动或截断' };
  }
  return { ok: true };
}

export async function exportWorkspace(): Promise<WorkspaceBackup> {
  if (await ensureServer()) {
    try {
      const data = await request<{ items: WorkspaceItem[] }>('');
      const items = data.items ?? [];
      return {
        version: 1,
        exportedAt: new Date().toISOString(),
        note: workspaceStorageNote(),
        items,
        checksum: backupChecksum(items),
        checksumAlgo: 'fnv1a-32',
      };
    } catch {
      serverAvailable = false;
    }
  }
  const all = readLocal();
  const items: WorkspaceItem[] = [];
  for (const [kind, rows] of Object.entries(all)) {
    for (const [id, row] of Object.entries(rows)) {
      items.push({ kind: kind as WorkspaceKind, id, payload: row.payload, updatedAt: row.updatedAt });
    }
  }
  return { version: 1, exportedAt: new Date().toISOString(), note: workspaceStorageNote(), items, checksum: backupChecksum(items), checksumAlgo: 'fnv1a-32' };
}

export async function importWorkspace(items: WorkspaceItem[], replace = false): Promise<{ written: number; rejected: string[] }> {
  const clean = items.filter((i) => i && typeof i.kind === 'string' && typeof i.id === 'string');
  if (await ensureServer()) {
    try {
      return await request<{ written: number; rejected: string[] }>('/import', {
        method: 'POST',
        body: JSON.stringify({ items: clean, replace }),
      }, 20_000);
    } catch {
      serverAvailable = false;
    }
  }
  if (replace) {
    const kinds = new Set(clean.map((i) => i.kind));
    const all = readLocal();
    for (const kind of kinds) delete all[kind];
    writeLocal(all);
  }
  for (const item of clean) localPut(item.kind, item.id, item.payload, item.updatedAt);
  return { written: clean.length, rejected: [] };
}

/** 通知路由层重新探测（例如用户刚启动本地服务）。 */
export function resetWorkspaceProbe() {
  serverAvailable = null;
  fallbackReason = '';
}
