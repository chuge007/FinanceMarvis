/** 全局证据抽屉：任意页面把数字的来源、asOf、公式或序列 ID 登记到这里。 */
import { create } from 'zustand';

export interface EvidenceRef {
  id: string;
  label: string;
  value?: string;
  asOf?: string | null;
  source?: string;
  note?: string;
  /** 可回溯序列 ID；有值时抽屉会加载历史曲线。 */
  seriesId?: string;
}

interface EvidenceState {
  ref: EvidenceRef | null;
  open: (ref: EvidenceRef) => void;
  close: () => void;
}

export const useEvidenceStore = create<EvidenceState>((set) => ({
  ref: null,
  open: (ref) => set({ ref }),
  close: () => set({ ref: null }),
}));
