import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { kvStorage } from '../../core/store/kvStorage';
import { DEFAULT_SHARED, type ShareCategory } from '../../lib/gymShare';

/** How a gym looks in the app. Every field is optional; the app's own look fills the gaps. */
export interface GymBrand {
  primary?: string;
  secondary?: string;
  background?: string | null;
  appearance?: 'dark' | 'light' | 'system';
  logo_url?: string;
  welcome?: string;
}

export interface GymInfo {
  id: string;
  name: string;
  city: string | null;
  code: string;
  branding: GymBrand;
  /** App features the gym starts its members with. */
  modules: string[] | null;
  privacyContact: string | null;
  /** Hours before a session after which cancelling uses a session from the pack. */
  cancelHours?: number;
}

/** A gym opened from a link, before the person has joined or signed in. */
export interface PendingGym extends GymInfo {
  /** The code from the link: the gym's, or a trainer's. */
  joinCode: string;
  trainerName: string | null;
}

export interface Coach {
  id: string;
  name: string;
  role: 'owner' | 'trainer';
}

export interface MemberPrefs {
  shared: ShareCategory[];
  backupAll: boolean;
  leaderboard: boolean;
  boardName: string | null;
  trainerId: string | null;
}

export interface CoachTargets {
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
  waterMl: number | null;
  steps: number | null;
  sessionsPerWeek: number | null;
  note: string | null;
  updatedAt: string;
  setBy: string | null;
}

export type SyncStatus = 'idle' | 'syncing' | 'error';

export interface GymState {
  pending: PendingGym | null;
  account: { userId: string; email: string; name: string } | null;
  gym: GymInfo | null;
  coaches: Coach[];
  prefs: MemberPrefs | null;
  targets: CoachTargets | null;
  /** Coach targets replace the app's calorie and macro targets as they arrive. */
  followCoachTargets: boolean;
  /** updatedAt of the coach targets last applied, so each change is applied once. */
  appliedTargetsAt: string | null;
  /** Use the gym's colours instead of the app's own. */
  gymTheme: boolean;
  unread: { messages: number; posts: number; replies: number };
  sync: { status: SyncStatus; error: string | null; lastSyncedAt: string | null };
}

const EMPTY = {
  pending: null,
  account: null,
  gym: null,
  coaches: [],
  prefs: null,
  targets: null,
  appliedTargetsAt: null,
  unread: { messages: 0, posts: 0, replies: 0 },
  sync: { status: 'idle' as SyncStatus, error: null, lastSyncedAt: null },
};

export const useGym = create<GymState & { set: (patch: Partial<GymState>) => void; reset: () => void }>()(
  persist(
    (set) => ({
      ...EMPTY,
      followCoachTargets: true,
      gymTheme: true,
      set: (patch) => set(patch),
      // Signing out keeps the person's own display choices.
      reset: () => set({ ...EMPTY }),
    }),
    {
      name: 'metakai.gym',
      storage: createJSONStorage(() => kvStorage),
      version: 1,
      // A sync in flight when the app closed is not still running when it opens.
      partialize: (s) => ({ ...s, sync: { ...s.sync, status: 'idle' as SyncStatus, error: null } }),
    },
  ),
);

export const DEFAULT_PREFS: MemberPrefs = { shared: DEFAULT_SHARED, backupAll: true, leaderboard: false, boardName: null, trainerId: null };

/** Signed in and in a gym. */
export const useInGym = () => useGym((s) => s.account != null && s.gym != null);

/**
 * The member's own coach. Members without one are coached by the gym's staff together, so there is no
 * single name to show; guessing one would credit the wrong person.
 */
export function primaryCoach(s: Pick<GymState, 'coaches' | 'prefs'>): Coach | null {
  return s.coaches.find((c) => c.id === s.prefs?.trainerId) ?? (s.coaches.length === 1 ? s.coaches[0] : null);
}

/** Who wrote something (a reply, a message), by id. */
export const coachName = (s: Pick<GymState, 'coaches'>, id: string | null | undefined) => s.coaches.find((c) => c.id === id)?.name ?? null;
