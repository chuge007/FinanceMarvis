/**
 * 消息中心状态：只保存“已读 ID”和由页面计算出的消息列表。
 *
 * 消息本身不落库：它由当前行情、观察触发、日历和数据健康实时派生；
 * 已读状态是界面偏好，放 localStorage。
 */
import { create } from 'zustand';

export type MessageCategory = 'market' | 'personal' | 'event' | 'data';

export interface MessageItem {
  id: string;
  category: MessageCategory;
  title: string;
  detail: string;
  asOf: string | null;
  source: string;
  severity: 'high' | 'medium' | 'low';
  link?: { page: 'today' | 'market' | 'portfolio' | 'data'; view?: string; symbol?: string };
}

const READ_KEY = 'marvis.messages.read.v1';

function loadRead(): string[] {
  try {
    const raw = window.localStorage.getItem(READ_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveRead(ids: string[]) {
  try {
    window.localStorage.setItem(READ_KEY, JSON.stringify(ids.slice(-500)));
  } catch {
    /* 隐私模式/配额不足时只保留本次会话 */
  }
}

interface MessageState {
  items: MessageItem[];
  readIds: string[];
  setItems: (items: MessageItem[]) => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  unreadCount: () => number;
}

export const useMessageStore = create<MessageState>((set, get) => ({
  items: [],
  readIds: loadRead(),
  setItems: (items) => set({ items }),
  markRead: (id) => {
    const readIds = [...new Set([...get().readIds, id])];
    saveRead(readIds);
    set({ readIds });
  },
  markAllRead: () => {
    const readIds = [...new Set([...get().readIds, ...get().items.map((i) => i.id)])];
    saveRead(readIds);
    set({ readIds });
  },
  unreadCount: () => {
    const read = new Set(get().readIds);
    return get().items.filter((i) => !read.has(i.id)).length;
  },
}));

export const CATEGORY_LABEL: Record<MessageCategory, string> = {
  market: '市场异常',
  personal: '个人触发',
  event: '事件风险',
  data: '数据故障',
};
