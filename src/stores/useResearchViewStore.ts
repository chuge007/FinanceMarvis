/**
 * 保存的研究视图：序列组合 + 假设 + 触发/失效条件 + 复查日期。
 *
 * 视图保存在本机工作区，今日页的异常、数据页的序列卡片都能一键打开，
 * 让「看到异常 → 验证 → 保存判断 → 到期复查」连成一条线。
 */
import { create } from 'zustand';
import { deleteWorkspace, listWorkspace, putWorkspace, workspaceStorageNote } from '../services/workspace';
import type { ChartRange } from '../app/router';

export interface ResearchView {
  id: string;
  name: string;
  hypothesis: string;
  support: string;
  against: string;
  trigger: string;
  invalidation: string;
  reviewAt: string;
  ids: string[];
  range: ChartRange;
  normalize: boolean;
  z: boolean;
  corr: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ResearchViewDraft {
  name: string;
  hypothesis: string;
  support: string;
  against: string;
  trigger: string;
  invalidation: string;
  reviewAt: string;
  ids: string[];
  range: ChartRange;
  normalize: boolean;
  z: boolean;
  corr: boolean;
}

interface ResearchViewState {
  views: ResearchView[];
  loading: boolean;
  storageNote: string;
  load: () => Promise<void>;
  save: (draft: ResearchViewDraft) => Promise<ResearchView>;
  remove: (id: string) => Promise<void>;
}

const today = () => new Date().toISOString().slice(0, 10);

export const useResearchViewStore = create<ResearchViewState>((set, get) => ({
  views: [],
  loading: false,
  storageNote: '',

  load: async () => {
    set({ loading: true });
    try {
      const rows = await listWorkspace<ResearchView>('research-view');
      const views = rows
        .map((r) => ({ ...r.payload, id: r.id }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      set({ views, loading: false, storageNote: workspaceStorageNote() });
    } catch {
      set({ loading: false });
    }
  },

  save: async (draft) => {
    const now = new Date().toISOString();
    const view: ResearchView = {
      ...draft,
      id: `view_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      createdAt: now,
      updatedAt: now,
    };
    await putWorkspace('research-view', view.id, view);
    set({ views: [view, ...get().views] });
    return view;
  },

  remove: async (id) => {
    await deleteWorkspace('research-view', id);
    set({ views: get().views.filter((v) => v.id !== id) });
  },
}));

export function dueResearchViews(views: ResearchView[]): ResearchView[] {
  const day = today();
  return views.filter((v) => v.reviewAt && v.reviewAt <= day);
}
