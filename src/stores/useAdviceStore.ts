import { create } from 'zustand';
import {
  CONSENT_VERSION,
  emptyConsent,
  type AdviceHistoryEntry,
  type ConsentRecord,
  type TargetAdvice,
} from '../types/advice';
import { readJSON, writeJSON } from '../shared/utils/localStore';

const CONSENT_KEY = 'marvis.consent.v1';
const HISTORY_KEY = 'marvis.advice-history.v1';

const savedConsent = readJSON<ConsentRecord | null>(CONSENT_KEY, null);
const startConsent: ConsentRecord =
  savedConsent && savedConsent.version === CONSENT_VERSION
    ? { ...emptyConsent(), ...savedConsent }
    : emptyConsent();
const startHistory = readJSON<AdviceHistoryEntry[]>(HISTORY_KEY, []);

function persistConsent(c: ConsentRecord) {
  writeJSON(CONSENT_KEY, c);
}

interface AdviceState {
  consent: ConsentRecord;
  advice: TargetAdvice[];
  history: AdviceHistoryEntry[];
  acknowledgeGlobal: () => void;
  confirmSignal: (adviceId: string) => void;
  isConfirmed: (adviceId: string) => boolean;
  setAdvice: (list: TargetAdvice[]) => void;
  recordHistory: (entries: AdviceHistoryEntry[]) => void;
  hitRate: () => number | null;
  reset: () => void;
}

export const useAdviceStore = create<AdviceState>((set, get) => ({
  consent: startConsent,
  advice: [],
  history: startHistory,

  acknowledgeGlobal: () => {
    const next: ConsentRecord = {
      ...get().consent,
      global: true,
      confirmedAt: new Date().toISOString(),
      version: CONSENT_VERSION,
    };
    persistConsent(next);
    set({ consent: next });
  },

  confirmSignal: (adviceId) => {
    const current = get().consent;
    const next: ConsentRecord = {
      ...current,
      perSignal: {
        ...current.perSignal,
        [adviceId]: { confirmed: true, at: new Date().toISOString(), version: CONSENT_VERSION },
      },
    };
    persistConsent(next);
    set({ consent: next });
  },

  isConfirmed: (adviceId) => {
    const record = get().consent.perSignal[adviceId];
    return !!record && record.confirmed && record.version === CONSENT_VERSION;
  },

  setAdvice: (list) => set({ advice: list }),

  recordHistory: (entries) => {
    const next = [...get().history, ...entries];
    writeJSON(HISTORY_KEY, next);
    set({ history: next });
  },

  hitRate: () => {
    const decided = get().history.filter((h) => h.outcome !== 'pending' && h.benchmarkAtCreate != null);
    if (decided.length < 2) return null;
    const hits = decided.filter((h) => h.outcome === 'hit').length;
    return Math.round((hits / decided.length) * 100);
  },

  reset: () => {
    const fresh = emptyConsent();
    persistConsent(fresh);
    writeJSON(HISTORY_KEY, []);
    set({ consent: fresh, advice: [], history: [] });
  },
}));
