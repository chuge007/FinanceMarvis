import { create } from 'zustand';
import { emptyProfile, assessRisk, type Profile, type RiskAnswers } from '../services/investmentPlan';
import { listWorkspace, putWorkspace, workspaceStorageNote } from '../services/workspace';
import { readJSON } from '../shared/utils/localStore';

const KEY = 'marvis.profile.v1';
const WORKSPACE_ID = 'profile.default';

export const DEFAULT_ANSWERS: RiskAnswers = {
  experience: 1,
  maxLossPct: 20,
  incomeStability: 2,
  reaction: 2,
  goal: 'growth',
};

interface Stored {
  profile: Profile;
  answers: RiskAnswers;
  acknowledged: boolean;
}

type ProfilePayload = Stored & { schemaVersion: 1 };

function initial(): Stored {
  const base = emptyProfile();
  const risk = assessRisk(DEFAULT_ANSWERS);
  return {
    profile: { ...base, riskScore: risk.score, maxLossPct: DEFAULT_ANSWERS.maxLossPct },
    answers: DEFAULT_ANSWERS,
    acknowledged: false,
  };
}

const saved = readJSON<Stored | null>(KEY, null);
const start: Stored = saved && saved.profile ? { ...initial(), ...saved } : initial();

interface ProfileState extends Stored {
  loading: boolean;
  saving: boolean;
  storageNote: string;
  error: string | null;
  loadProfile: () => Promise<void>;
  setProfile: (patch: Partial<Profile>) => void;
  setAnswers: (a: RiskAnswers) => void;
  acknowledge: () => void;
  reset: () => void;
}

function payloadOf(s: Stored): ProfilePayload {
  return { profile: s.profile, answers: s.answers, acknowledged: s.acknowledged, schemaVersion: 1 };
}

export const useProfileStore = create<ProfileState>((set, get) => {
  async function persist(next: Stored) {
    set({ saving: true, error: null });
    try {
      await putWorkspace('profile', WORKSPACE_ID, payloadOf(next));
      set({ saving: false, storageNote: workspaceStorageNote() });
    } catch (err) {
      set({
        saving: false,
        error: err instanceof Error ? err.message : '画像保存失败',
        storageNote: workspaceStorageNote(),
      });
    }
  }

  return {
    ...start,
    loading: false,
    saving: false,
    storageNote: '',
    error: null,

    loadProfile: async () => {
      set({ loading: true, error: null });
      try {
        const rows = await listWorkspace<ProfilePayload>('profile');
        const row = rows.find((r) => r.id === WORKSPACE_ID) ?? rows[0];
        if (row?.payload?.profile) {
          try {
            window.localStorage.removeItem(KEY);
          } catch {
            /* 隐私模式/配额不足时忽略 */
          }
          set({
            profile: { ...initial().profile, ...row.payload.profile },
            answers: row.payload.answers ?? DEFAULT_ANSWERS,
            acknowledged: Boolean(row.payload.acknowledged),
            loading: false,
            storageNote: workspaceStorageNote(),
          });
          return;
        }

        // 一次性迁移：旧 localStorage 画像 → 工作区。迁移成功后再删除旧 key。
        if (saved?.profile) {
          await putWorkspace('profile', WORKSPACE_ID, payloadOf(saved));
          try {
            window.localStorage.removeItem(KEY);
          } catch {
            /* 隐私模式/配额不足时保留旧值，不阻塞 */
          }
          set({
            profile: { ...initial().profile, ...saved.profile },
            answers: saved.answers ?? DEFAULT_ANSWERS,
            acknowledged: Boolean(saved.acknowledged),
            loading: false,
            storageNote: workspaceStorageNote(),
          });
          return;
        }

        set({ loading: false, storageNote: workspaceStorageNote() });
      } catch (err) {
        set({
          loading: false,
          error: err instanceof Error ? err.message : '画像读取失败',
          storageNote: workspaceStorageNote(),
        });
      }
    },

    setProfile: (patch) => {
      const profile = { ...get().profile, ...patch };
      const next = { profile, answers: get().answers, acknowledged: get().acknowledged };
      set({ profile });
      void persist(next);
    },

    setAnswers: (answers) => {
      const risk = assessRisk(answers);
      const profile = { ...get().profile, riskScore: risk.score, maxLossPct: answers.maxLossPct, goal: answers.goal };
      const next = { profile, answers, acknowledged: get().acknowledged };
      set({ answers, profile });
      void persist(next);
    },

    acknowledge: () => {
      const next = { profile: get().profile, answers: get().answers, acknowledged: true };
      set({ acknowledged: true });
      void persist(next);
    },

    reset: () => {
      const fresh = initial();
      set(fresh);
      void persist(fresh);
    },
  };
});
