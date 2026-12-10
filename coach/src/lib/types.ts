/** Shapes of the platform's data, as the dashboard reads them. */
import type { Overview } from './studio';

export type Role = 'owner' | 'trainer' | 'member';

export interface Branding {
  primary?: string;
  secondary?: string;
  background?: string | null;
  appearance?: 'dark' | 'light' | 'system';
  logo_url?: string;
  welcome?: string;
}

export interface Gym {
  id: string;
  name: string;
  join_code: string;
  city: string | null;
  branding: Branding;
  features: { modules?: string[]; booking?: Partial<import('./studio').BookingRules> };
  is_demo?: boolean;
  trainers_see_all: boolean;
  privacy_contact: string | null;
  suspended: boolean;
}

export interface Profile {
  id: string;
  gym_id: string | null;
  role: Role;
  display_name: string;
  username: string | null;
  invite_code: string | null;
  platform_admin: boolean;
  /** For platform admins: another gym they have open. */
  viewing_gym?: string | null;
  created_at: string;
}

export interface MemberLink {
  member_id: string;
  trainer_id: string | null;
  shared: string[];
  backup_all: boolean;
  leaderboard: boolean;
  board_name: string | null;
  last_sync_at: string | null;
  joined_at: string;
}

/** What the member app works out and uploads (app/src/lib/memberSummary.ts). */
export interface SummaryDay {
  d: string;
  kcal?: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  water?: number;
  kg?: number;
  trend?: number;
  sessions?: number;
  sets?: number;
  volume?: number;
  cardioMin?: number;
  cardioKm?: number;
  readiness?: number;
  sleepH?: number;
  steps?: number;
  habits?: number;
}

export interface Summary {
  v: 1;
  today: string;
  app: { version: string; platform: string };
  lastActiveAt: string | null;
  shared: string[];
  modules: string[];
  profile: { name: string | null; sex: string; age: number; heightCm: number; experience: string } | null;
  goal: { type: string; title: string; startDate: string; startKg: number; targetKg: number | null; ratePctWeek: number; etaDate: string | null; progress: number | null } | null;
  targets: { kcal: number; protein: number; carbs: number; fat: number; fiber: number; tdee: number | null; source: 'app' | 'custom' | 'coach' } | null;
  body?: { currentKg: number | null; latestKg: number | null; weeklyChange: number | null; plannedWeeklyKg: number | null; bodyFatPct: number | null };
  nutrition?: { loggedDays7: number; avgKcal7: number | null; avgProtein7: number | null; kcalOnTarget7: number; proteinHit7: number; avgWater7: number | null };
  training?: { sessions7: number; sessions28: number; plannedPerWeek: number; volume7: number; volumePrev7: number; cardioMin7: number; lastSession: string | null; lifts: { name: string; best: number; previous: number | null }[] };
  recovery?: { readiness: number | null; readinessAvg7: number | null; sleepAvg7: number | null; steps7: number | null };
  habits?: { completion7: number | null };
  days: SummaryDay[];
}

export interface CoachTargets {
  member_id: string;
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
  water_ml: number | null;
  steps: number | null;
  sessions_per_week: number | null;
  note: string | null;
  updated_at: string;
}

/** One row of the members list: who they are, their link to the gym and their latest summary. */
export interface Member {
  profile: Profile;
  link: MemberLink | null;
  summary: Summary | null;
  summaryAt: string | null;
  /** Check-ins waiting for a reply. */
  openCheckins: number;
  /** Messages from the member nobody has read. */
  unread: number;
  coachTargets: CoachTargets | null;
  /** Sessions, packs, assessments and health flags at the studio. */
  studio: Overview | null;
}

export interface ProgramItem {
  exerciseId: string;
  sets: number;
  repMin: number;
  repMax: number;
  restS: number | null;
  note?: string;
}

export interface Program {
  id: string;
  gym_id: string;
  member_id: string | null;
  author_id: string | null;
  name: string;
  notes: string | null;
  weekdays: number[];
  items: ProgramItem[];
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  member_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

export interface Checkin {
  id: string;
  member_id: string;
  week_start: string;
  answers: Record<string, string | null>;
  stats: Record<string, unknown>;
  created_at: string;
  reply: string | null;
  replied_by: string | null;
  replied_at: string | null;
}

export interface Note {
  id: string;
  member_id: string;
  author_id: string;
  body: string;
  pinned: boolean;
  created_at: string;
}

export type PostKind = 'news' | 'event' | 'competition';
export type Metric = 'sessions' | 'volume' | 'cardio_km' | 'active_days' | 'steps';

export interface Post {
  id: string;
  gym_id: string;
  author_id: string | null;
  kind: PostKind;
  title: string;
  body: string;
  starts_at: string | null;
  ends_at: string | null;
  location: string | null;
  metric: Metric | null;
  pinned: boolean;
  created_at: string;
}

export interface BoardRow {
  rank: number;
  member_id: string;
  name: string;
  value: number;
  is_me: boolean;
}

/** A synced row from a member's app: the table it lives in and its columns as the app stores them. */
export interface MemberRow {
  tbl: string;
  id: string;
  data: Record<string, string | number | null>;
  deleted: boolean;
}
