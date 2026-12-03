/**
 * 决策日志与复盘。
 *
 * 一条决策 = 当时的事实快照 + 判断 + 动作 + 失效条件 + 复查日期。
 * 复盘只做分类（判断错误 / 执行偏差 / 数据问题 / 随机结果），
 * 不拿一次盈亏反推规则好坏。
 */
import { create } from 'zustand';
import { deleteWorkspace, listWorkspace, putWorkspace, workspaceStorageNote } from '../services/workspace';

async function auditDecision(action: string, target: string): Promise<void> {
  try {
    const id = `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await putWorkspace('audit', id, { id, action, target, detail: null, at: Date.now(), schemaVersion: 1 });
  } catch {
    /* 审计失败不阻断决策主流程 */
  }
}

export type DecisionOutcome = 'correct' | 'judgment_error' | 'execution_error' | 'data_issue' | 'random';
export type DecisionStatus = 'pending' | 'adopted' | 'ignored' | 'done';

export interface DecisionBasis {
  label: string;
  value: string;
  asOf?: string | null;
  source?: string;
}

export interface DecisionEntry {
  id: string;
  createdAt: string;
  title: string;
  object: string;
  action: string;
  kind: 'action' | 'manual' | 'plan';
  ruleId?: string;
  planId?: string;
  basis: DecisionBasis[];
  trigger: string;
  invalidation: string;
  risk: string;
  impact?: string;
  snapshot: DecisionBasis[];
  status: DecisionStatus;
  reviewAt: string;
  outcome?: DecisionOutcome;
  reviewNote?: string;
  reviewedAt?: string;
}

export interface DecisionDraft {
  title: string;
  object: string;
  action: string;
  kind?: DecisionEntry['kind'];
  ruleId?: string;
  planId?: string;
  basis: DecisionBasis[];
  trigger: string;
  invalidation: string;
  risk: string;
  impact?: string;
  status?: DecisionStatus;
  reviewAt?: string;
}

interface DecisionState {
  entries: DecisionEntry[];
  loading: boolean;
  error: string | null;
  storageNote: string;
  load: () => Promise<void>;
  add: (draft: DecisionDraft) => Promise<DecisionEntry>;
  update: (id: string, patch: Partial<DecisionEntry>) => Promise<void>;
  remove: (id: string) => Promise<void>;
  setStatus: (id: string, status: DecisionStatus) => Promise<void>;
  review: (id: string, outcome: DecisionOutcome, note: string) => Promise<void>;
}

export const OUTCOME_LABEL: Record<DecisionOutcome, string> = {
  correct: '判断成立',
  judgment_error: '判断错误',
  execution_error: '执行偏差',
  data_issue: '数据问题',
  random: '随机结果',
};

const today = () => new Date().toISOString().slice(0, 10);

function inDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

export const useDecisionStore = create<DecisionState>((set, get) => ({
  entries: [],
  loading: false,
  error: null,
  storageNote: '',

  load: async () => {
    set({ loading: true, error: null });
    try {
      const rows = await listWorkspace<DecisionEntry>('decision');
      const entries = rows
        .map((r) => ({ ...r.payload, id: r.id }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      set({ entries, loading: false, storageNote: workspaceStorageNote() });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '决策日志读取失败' });
    }
  },

  add: async (draft) => {
    const now = new Date().toISOString();
    const entry: DecisionEntry = {
      id: `dec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      createdAt: now,
      title: draft.title,
      object: draft.object,
      action: draft.action,
      kind: draft.kind ?? 'manual',
      ruleId: draft.ruleId,
      planId: draft.planId,
      basis: draft.basis.map((b) => ({ ...b })),
      trigger: draft.trigger,
      invalidation: draft.invalidation,
      risk: draft.risk,
      impact: draft.impact,
      snapshot: draft.basis.map((b) => ({ ...b })),
      status: draft.status ?? 'pending',
      reviewAt: draft.reviewAt ?? inDays(7),
    };
    await putWorkspace('decision', entry.id, entry);
    void auditDecision('decision.add', entry.title);
    set({ entries: [entry, ...get().entries] });
    return entry;
  },

  update: async (id, patch) => {
    const current = get().entries.find((e) => e.id === id);
    if (!current) return;
    const next = { ...current, ...patch, id };
    await putWorkspace('decision', id, next);
    set({ entries: get().entries.map((e) => (e.id === id ? next : e)) });
  },

  remove: async (id) => {
    await deleteWorkspace('decision', id);
    set({ entries: get().entries.filter((e) => e.id !== id) });
  },

  setStatus: async (id, status) => {
    await get().update(id, { status });
  },

  review: async (id, outcome, note) => {
    await get().update(id, { outcome, reviewNote: note, reviewedAt: today(), status: 'done' });
    void auditDecision('decision.review', `${id} · ${outcome}`);
  },
}));

export function dueForReview(entries: DecisionEntry[], date = today()): DecisionEntry[] {
  return entries.filter((e) => !e.outcome && e.reviewAt <= date);
}

export function outcomeStats(entries: DecisionEntry[]) {
  const reviewed = entries.filter((e) => e.outcome);
  const byOutcome: Record<DecisionOutcome, number> = {
    correct: 0,
    judgment_error: 0,
    execution_error: 0,
    data_issue: 0,
    random: 0,
  };
  for (const e of reviewed) if (e.outcome) byOutcome[e.outcome] += 1;
  return { reviewed: reviewed.length, total: entries.length, byOutcome };
}
