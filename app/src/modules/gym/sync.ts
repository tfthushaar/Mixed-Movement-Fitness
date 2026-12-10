import { AppState } from 'react-native';

import { useAiKeys } from '../../core/aiKey';
import { clearAllData, getDb, notify, nowIso, subscribe, SYNCED_TABLES, type TableName } from '../../core/db/database';
import { getActivePhase, getProfile, updatePhase } from '../../core/db/repo';
import Storage from '../../core/store/kv';
import { MODULES, withDependencies, type ModuleId } from '../../core/features/registry';
import { useSettings } from '../../core/store/settings';
import { uploads, type ShareCategory } from '../../lib/gymShare';
import { allExercises } from '../workouts/repo';
import { adoptSession, currentSession, fn, GymError, rest, rpc, signIn, signInName, signOut, whenSignedOut, write, type Session } from './api';
import { buildSummary } from './summary';
import { DEFAULT_PREFS, useGym, type Coach, type CoachTargets, type GymBrand, type GymInfo, type MemberPrefs, type PendingGym } from './store';

/**
 * Keeps the member's data in their gym account. The device stays the main copy and works offline:
 * changed rows go up a few seconds after each edit, and rows changed on another device (or by the
 * coach) come down. The newer edit of a row wins, on the server and here.
 */

/** Photos stay on the device that took them; their files can't follow a row to another device. */
const SYNCED: TableName[] = SYNCED_TABLES.filter((t) => t !== 'progress_photos');
const PUSH_DEBOUNCE_MS = 6_000;
const BATCH = 300;
const PULLED_KEY = 'metakai.gymPulledAt';
const OWNER_KEY = 'metakai.gymOwner';
const SUMMARY_KEY = 'metakai.gymSummary';

type Row = Record<string, string | number | null>;

const db = () => getDb();
const state = () => useGym.getState();
const setGym = (patch: Parameters<ReturnType<typeof useGym.getState>['set']>[0]) => state().set(patch);

const columns = new Map<string, string[]>();
function columnsOf(table: string): string[] {
  if (!columns.has(table)) columns.set(table, db().getAllSync<{ name: string }>(`PRAGMA table_info(${table})`).map((c) => c.name));
  return columns.get(table)!;
}

/* ---------------- push ---------------- */

async function push(userId: string, prefs: MemberPrefs): Promise<number> {
  let sent = 0;
  for (const table of SYNCED) {
    if (!uploads(table, prefs.shared, prefs.backupAll)) continue;
    for (;;) {
      const rows = db().getAllSync<Row>(`SELECT * FROM ${table} WHERE synced_at IS NULL OR synced_at <> updated_at LIMIT ${BATCH}`);
      if (rows.length === 0) break;
      const payload = rows.map(({ synced_at: _s, user_id: _u, ...data }) => ({
        member_id: userId,
        tbl: table,
        id: String(data.id),
        data,
        updated_at: data.updated_at,
        deleted: data.deleted_at != null,
      }));
      await write('POST', 'member_rows', payload, 'member_id,tbl,id');
      // Mark only rows that weren't edited again while they were being sent.
      db().withTransactionSync(() => {
        for (const r of rows) db().runSync(`UPDATE ${table} SET synced_at = updated_at WHERE id = ? AND updated_at = ?`, [r.id, r.updated_at]);
      });
      sent += rows.length;
      if (rows.length < BATCH) break;
    }
  }
  return sent;
}

/* ---------------- pull ---------------- */

/** Merges rows from the server: a row is replaced only by a newer copy of itself. */
export function applyRows(rows: { tbl: string; data: Row }[]): TableName[] {
  const touched = new Set<TableName>();
  db().withTransactionSync(() => {
    for (const { tbl, data } of rows) {
      if (!SYNCED.includes(tbl as TableName) || typeof data?.id !== 'string' || typeof data.updated_at !== 'string') continue;
      const local = db().getFirstSync<{ updated_at: string }>(`SELECT updated_at FROM ${tbl} WHERE id = ?`, [data.id]);
      if (local && local.updated_at >= data.updated_at) continue;
      // Rows from an older app version may lack newer columns' values; created_at falls back to the edit time.
      const row: Row = { ...data, created_at: data.created_at ?? data.updated_at };
      const keys = columnsOf(tbl).filter((c) => c in row && c !== 'synced_at' && c !== 'user_id');
      try {
        db().runSync(
          `INSERT INTO ${tbl} (${keys.join(', ')}, synced_at) VALUES (${keys.map(() => '?').join(', ')}, ?)
           ON CONFLICT(id) DO UPDATE SET ${keys.map((k) => `${k} = excluded.${k}`).join(', ')}, synced_at = excluded.synced_at`,
          [...keys.map((k) => row[k] ?? null), data.updated_at],
        );
        touched.add(tbl as TableName);
      } catch {
        // One row this device can't store (missing required values) never stops the rest from arriving.
      }
    }
    // Two devices that each made a profile and a goal before syncing: keep the newest of each.
    const profiles = db().getAllSync<{ id: string }>('SELECT id FROM profile WHERE deleted_at IS NULL ORDER BY updated_at DESC');
    const now = nowIso();
    for (const p of profiles.slice(1)) db().runSync('UPDATE profile SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, p.id]);
    const active = db().getAllSync<{ id: string }>("SELECT id FROM phases WHERE status = 'active' AND deleted_at IS NULL ORDER BY updated_at DESC");
    for (const p of active.slice(1)) db().runSync("UPDATE phases SET status = 'completed', end_date = COALESCE(end_date, date('now')), updated_at = ? WHERE id = ?", [now, p.id]);
  });
  return [...touched];
}

async function pull(userId: string): Promise<void> {
  // Start a little before the last pull: a slow upload from another device may land just behind it.
  const last = Storage.getItemSync(PULLED_KEY);
  let cursor = last ? new Date(new Date(last).getTime() - 120_000).toISOString() : '1970-01-01T00:00:00Z';
  const touched = new Set<TableName>();
  for (let page = 0; page < 200; page++) {
    const rows = await rest<{ tbl: string; data: Row; server_at: string }[]>(
      `member_rows?select=tbl,data,server_at&member_id=eq.${userId}&server_at=gt.${encodeURIComponent(cursor)}&order=server_at.asc&limit=500`,
    );
    if (rows.length === 0) break;
    applyRows(rows).forEach((t) => touched.add(t));
    cursor = rows[rows.length - 1].server_at;
    Storage.setItemSync(PULLED_KEY, cursor);
    if (rows.length < 500) break;
  }
  if (touched.size) notify(...touched);
}

/* ---------------- what the gym sends ---------------- */

interface ProfileRow {
  id: string;
  gym_id: string | null;
  role: 'owner' | 'trainer' | 'member';
  display_name: string;
}
interface GymRow {
  id: string;
  name: string;
  city: string | null;
  join_code: string;
  branding: GymBrand | null;
  features: { modules?: string[]; booking?: { cancelHours?: number } } | null;
  privacy_contact: string | null;
}

export const gymInfo = (g: GymRow): GymInfo => ({
  id: g.id,
  name: g.name,
  city: g.city,
  code: g.join_code,
  branding: g.branding ?? {},
  modules: Array.isArray(g.features?.modules) ? g.features!.modules : null,
  privacyContact: g.privacy_contact,
  cancelHours: typeof g.features?.booking?.cancelHours === 'number' ? g.features.booking.cancelHours : 24,
});

/** Who the member is at the gym, the gym itself, its coaches and the member's choices. */
async function refreshAccount(userId: string): Promise<boolean> {
  const [me] = await rest<ProfileRow[]>(`profiles?select=id,gym_id,role,display_name&id=eq.${userId}`);
  if (!me) throw new GymError('This account no longer exists.', 401);
  if (me.role !== 'member') throw new GymError('This is a staff account. Staff use the gym dashboard, not the member app.', 403);
  const account = { userId, email: currentSession()?.email ?? '', name: me.display_name };
  if (!me.gym_id) {
    setGym({ account, gym: null, coaches: [], prefs: null, targets: null });
    useAiKeys.setState({ gym: false });
    return false;
  }
  const [[gym], staff, [prefs]] = await Promise.all([
    rest<GymRow[]>(`gyms?select=id,name,city,join_code,branding,features,privacy_contact&id=eq.${me.gym_id}`),
    rest<{ id: string; display_name: string; role: 'owner' | 'trainer' }[]>('profiles?select=id,display_name,role&role=in.(owner,trainer)&order=created_at.asc'),
    rest<{ shared: ShareCategory[]; backup_all: boolean; leaderboard: boolean; board_name: string | null; trainer_id: string | null }[]>(
      `members?select=shared,backup_all,leaderboard,board_name,trainer_id&member_id=eq.${userId}`,
    ),
  ]);
  setGym({
    account,
    gym: gym ? gymInfo(gym) : null,
    coaches: staff.map((c): Coach => ({ id: c.id, name: c.display_name || (c.role === 'owner' ? 'Gym owner' : 'Coach'), role: c.role })),
    prefs: prefs ? { shared: prefs.shared, backupAll: prefs.backup_all, leaderboard: prefs.leaderboard, boardName: prefs.board_name, trainerId: prefs.trainer_id } : DEFAULT_PREFS,
  });
  useAiKeys.setState({ gym: gym != null });
  return gym != null;
}

/** Coach targets replace the app's calorie and macro targets, once per change, while the member follows them. */
function applyTargets(t: CoachTargets | null) {
  const s = state();
  if (!t || !s.followCoachTargets || s.appliedTargetsAt === t.updatedAt) return;
  const phase = getActivePhase();
  if (phase) {
    const overrides = { ...phase.overrides };
    for (const k of ['kcal', 'protein', 'carbs', 'fat', 'fiber'] as const) {
      if (t[k] != null) overrides[k] = t[k]!;
    }
    updatePhase(phase.id, { overrides });
  }
  if (t.waterMl != null && t.waterMl > 0) useSettings.getState().set({ waterGoalMl: t.waterMl });
  // Without a goal yet there is nothing to apply to; try again once there is one.
  if (phase) setGym({ appliedTargetsAt: t.updatedAt });
}

interface ProgramRow {
  id: string;
  name: string;
  notes: string | null;
  weekdays: number[];
  items: { exerciseId: string; sets?: number; repMin?: number; repMax?: number; restS?: number | null }[];
  active: boolean;
  updated_at: string;
}

/**
 * Programs the coach assigned become routines in Train, scheduled on the coach's days. A coach's
 * update replaces the routine; a program the coach removes leaves Train.
 */
export function applyPrograms(programs: ProgramRow[]) {
  const known = new Set(allExercises().map((e) => e.id));
  const now = nowIso();
  const live = programs.filter((p) => p.active);
  let changed = false;
  db().withTransactionSync(() => {
    for (const p of live) {
      const routine = db().getFirstSync<{ notes: string | null; deleted_at: string | null; updated_at: string }>('SELECT notes, deleted_at, updated_at FROM routines WHERE id = ?', [p.id]);
      // The coach's version is recorded in the item ids' stamp; unchanged programs are left alone.
      const current = db().getFirstSync<{ n: number }>("SELECT COUNT(*) AS n FROM routine_items WHERE routine_id = ? AND id LIKE ? AND deleted_at IS NULL", [p.id, `${p.id}:${p.updated_at}:%`])?.n ?? 0;
      if (routine && !routine.deleted_at && current > 0) continue;
      const items = (Array.isArray(p.items) ? p.items : []).filter((i) => known.has(i.exerciseId));
      const position = db().getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM routines WHERE deleted_at IS NULL')?.n ?? 0;
      db().runSync(
        `INSERT INTO routines (id, name, notes, position, weekdays, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'coach', ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, notes = excluded.notes, weekdays = excluded.weekdays, source = 'coach', deleted_at = NULL, updated_at = excluded.updated_at`,
        [p.id, p.name.slice(0, 80), p.notes, position, JSON.stringify(p.weekdays ?? []), now, now],
      );
      db().runSync('UPDATE routine_items SET deleted_at = ?, updated_at = ? WHERE routine_id = ? AND deleted_at IS NULL', [now, now, p.id]);
      items.forEach((it, i) => {
        db().runSync(
          'INSERT INTO routine_items (id, routine_id, exercise_id, position, sets, rep_min, rep_max, rest_s, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [`${p.id}:${p.updated_at}:${i}`, p.id, it.exerciseId, i, clampInt(it.sets, 1, 10, 3), clampInt(it.repMin, 1, 50, 8), clampInt(it.repMax, 1, 50, 12), it.restS ?? null, now, now],
        );
      });
      changed = true;
    }
    const liveIds = new Set(live.map((p) => p.id));
    const stale = db().getAllSync<{ id: string }>("SELECT id FROM routines WHERE source = 'coach' AND deleted_at IS NULL").filter((r) => !liveIds.has(r.id));
    for (const r of stale) {
      db().runSync('UPDATE routines SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, r.id]);
      db().runSync('UPDATE routine_items SET deleted_at = ?, updated_at = ? WHERE routine_id = ? AND deleted_at IS NULL', [now, now, r.id]);
      changed = true;
    }
  });
  if (changed) notify('routines', 'routine_items');
}

const clampInt = (v: unknown, min: number, max: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);

async function refreshCoaching(userId: string) {
  const [targets, programs, unreadMessages, replies, feed, [member]] = await Promise.all([
    rest<Record<string, unknown>[]>(`coach_targets?select=*&member_id=eq.${userId}`),
    rest<ProgramRow[]>(`programs?select=id,name,notes,weekdays,items,active,updated_at&member_id=eq.${userId}`),
    rest<{ id: string }[]>(`messages?select=id&member_id=eq.${userId}&sender_id=neq.${userId}&read_at=is.null&limit=99`),
    rest<{ id: string }[]>(`checkins?select=id&member_id=eq.${userId}&reply=not.is.null&seen_at=is.null`),
    rpc<{ created_at: string }[]>('gym_feed', { max_posts: 30 }),
    rest<{ feed_seen_at: string | null }[]>(`members?select=feed_seen_at&member_id=eq.${userId}`),
  ]);
  const t = targets[0];
  const coachTargets: CoachTargets | null = t
    ? {
        kcal: (t.kcal as number) ?? null,
        protein: (t.protein as number) ?? null,
        carbs: (t.carbs as number) ?? null,
        fat: (t.fat as number) ?? null,
        fiber: (t.fiber as number) ?? null,
        waterMl: (t.water_ml as number) ?? null,
        steps: (t.steps as number) ?? null,
        sessionsPerWeek: (t.sessions_per_week as number) ?? null,
        note: (t.note as string) ?? null,
        updatedAt: t.updated_at as string,
        setBy: (t.set_by as string) ?? null,
      }
    : null;
  const seen = member?.feed_seen_at ?? null;
  setGym({
    targets: coachTargets,
    unread: { messages: unreadMessages.length, replies: replies.length, posts: feed.filter((p) => !seen || p.created_at > seen).length },
  });
  applyTargets(coachTargets);
  applyPrograms(programs);
}

async function uploadSummary(userId: string) {
  const summary = buildSummary();
  const { today: _t, ...comparable } = summary;
  const key = JSON.stringify(comparable);
  if (Storage.getItemSync(SUMMARY_KEY) === key) return;
  await write('POST', 'member_summaries', { member_id: userId, data: summary, updated_at: nowIso() }, 'member_id');
  Storage.setItemSync(SUMMARY_KEY, key);
}

/* ---------------- running a sync ---------------- */

let running: Promise<void> | null = null;
let again = false;

/** Syncs now. Calls while one is running are folded into one more run afterwards. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await runSync();
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

async function runSync() {
  const session = currentSession();
  if (!session) return;
  setGym({ sync: { ...state().sync, status: 'syncing', error: null } });
  try {
    const inGym = await refreshAccount(session.userId);
    const prefs = state().prefs ?? DEFAULT_PREFS;
    await push(session.userId, prefs);
    await pull(session.userId);
    if (inGym) {
      await refreshCoaching(session.userId);
      // Coach targets and programs may have changed rows; send those too.
      await push(session.userId, prefs);
      await uploadSummary(session.userId);
      await write('PATCH', `members?member_id=eq.${session.userId}`, { last_sync_at: nowIso() });
    }
    setGym({ sync: { status: 'idle', error: null, lastSyncedAt: nowIso() } });
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Couldn’t sync.';
    setGym({ sync: { ...state().sync, status: 'error', error: message } });
    if (e instanceof GymError && (e.status === 401 || e.status === 403) && !currentSession()) await finishSignOut();
  }
}

/** Starts syncing for a signed-in member: on launch, after edits, on return to the app, and every few minutes. */
export function startGymSync(): () => void {
  if (!currentSession()) return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      syncNow();
    }, PUSH_DEBOUNCE_MS);
  };
  syncNow();
  const unsubscribe = subscribe(SYNCED, soon);
  const interval = setInterval(() => {
    if (AppState.currentState === 'active') syncNow();
  }, 5 * 60_000);
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'active') syncNow();
    if (s === 'background' && timer) {
      clearTimeout(timer);
      timer = null;
      syncNow();
    }
  });
  return () => {
    if (timer) clearTimeout(timer);
    clearInterval(interval);
    unsubscribe();
    sub.remove();
  };
}

/* ---------------- joining, signing in and out ---------------- */

/** A gym link: what it opens, for the join screen. */
export async function lookUpCode(code: string): Promise<PendingGym | null> {
  const clean = code.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{2,30}[a-z0-9]$/.test(clean)) return null;
  const info = await rpc<(GymRow & { gym_id: string; code: string; trainer: string | null }) | null>('join_info', { code: clean }, true);
  if (!info) return null;
  return { ...gymInfo({ ...info, id: info.gym_id, join_code: info.code }), joinCode: clean, trainerName: info.trainer };
}

/**
 * Local data belongs to one account. Someone signing in with a different account on this device gets
 * a clean slate; data made before any account (trying the app first) is kept and uploaded.
 */
function claimDevice(userId: string) {
  const owner = Storage.getItemSync(OWNER_KEY);
  if (owner && owner !== userId) {
    clearAllData();
    Storage.removeItemSync(PULLED_KEY);
    Storage.removeItemSync(SUMMARY_KEY);
  }
  Storage.setItemSync(OWNER_KEY, userId);
}

async function afterSignIn(session: Session, joined: PendingGym | null) {
  claimDevice(session.userId);
  Storage.removeItemSync(PULLED_KEY);
  await refreshAccount(session.userId);
  await pull(session.userId);
  const settings = useSettings.getState();
  if (joined) {
    // A new member starts with the features and look their gym chose; they can change both later.
    const chosen = (joined.modules?.length ? joined.modules : settings.enabledModules).filter((m): m is ModuleId => m in MODULES);
    settings.set({ enabledModules: withDependencies([...chosen, 'trainer', 'gym']), preset: 'custom' });
    if (joined.branding.appearance) settings.set({ appearance: joined.branding.appearance });
    setGym({ gymTheme: true });
  }
  const onboarded = getProfile() != null && getActivePhase() != null;
  settings.set({ authMode: 'guest', onboarded });
  setGym({ pending: null });
  syncNow();
}

export async function joinGym(input: { code: string; name: string; identifier: string; password: string; minor: boolean; guardian: string }) {
  const pending = state().pending;
  const res = await fn<{ ok: boolean; email: string }>(
    'join',
    {
      code: input.code,
      name: input.name,
      identifier: input.identifier,
      password: input.password,
      consent: { terms: true, minor: input.minor, guardianConsent: input.minor, guardian: input.guardian },
    },
    true,
  );
  const session = await signIn(res.email, input.password);
  await afterSignIn(session, pending ?? (await lookUpCode(input.code)));
}

/** The one-tap demo: signs in as the demo member and opens the gym the way a new member would see it. */
export async function enterDemo() {
  const res = await fn<{ code: string; session: Parameters<typeof adoptSession>[0] }>('demo', { action: 'enter', role: 'member' }, true);
  const session = await adoptSession(res.session);
  try {
    await afterSignIn(session, await lookUpCode(res.code));
  } catch (e) {
    await signOut();
    useGym.getState().reset();
    throw e;
  }
}

export async function signInMember(identifier: string, password: string) {
  const session = await signIn(signInName(identifier), password);
  try {
    await afterSignIn(session, null);
  } catch (e) {
    // A staff account or a broken profile: don't stay half signed in.
    await signOut();
    useGym.getState().reset();
    throw e;
  }
}

/** Signed-in members who are between gyms join one with a code. */
export async function switchGym(code: string) {
  await rpc('join_gym', { code: code.trim().toLowerCase() });
  setGym({ appliedTargetsAt: null });
  await syncNow();
}

export async function leaveGym() {
  await rpc('leave_gym');
  await syncNow();
}

async function finishSignOut(remote = true) {
  await signOut(remote);
  useGym.getState().reset();
  useAiKeys.setState({ gym: false });
  Storage.removeItemSync(PULLED_KEY);
  Storage.removeItemSync(SUMMARY_KEY);
  Storage.removeItemSync(OWNER_KEY);
  // The data is safe in the account; this device starts clean for whoever signs in next.
  clearAllData();
  useSettings.getState().set({ authMode: 'none', onboarded: false });
}

/** Signs out after sending anything not yet synced. */
export async function signOutMember() {
  if (currentSession()) await syncNow().catch(() => {});
  await finishSignOut();
}

/** Deletes the account and everything in it (right to erasure), then signs out. */
export async function deleteMemberAccount() {
  await fn('staff', { action: 'delete_account' });
  await finishSignOut(false);
}

/** Sharing choices: saved to the server, and the cloud copy trimmed when backup is limited. */
export async function savePrefs(patch: Partial<MemberPrefs>) {
  const session = currentSession();
  const before = state().prefs ?? DEFAULT_PREFS;
  const prefs = { ...before, ...patch };
  setGym({ prefs });
  if (!session) return;
  await write('PATCH', `members?member_id=eq.${session.userId}`, {
    shared: prefs.shared,
    backup_all: prefs.backupAll,
    leaderboard: prefs.leaderboard,
    board_name: prefs.boardName?.trim() || null,
  });
  if (!prefs.backupAll) await rpc('purge_unshared');
  // Newly shared categories may hold rows that were never uploaded.
  if ('shared' in patch || 'backupAll' in patch) {
    for (const t of SYNCED) {
      if (uploads(t, prefs.shared, prefs.backupAll) && !uploads(t, before.shared, before.backupAll)) db().runSync(`UPDATE ${t} SET synced_at = NULL`);
    }
    Storage.removeItemSync(SUMMARY_KEY);
  }
  syncNow();
}

export async function saveName(name: string) {
  const session = currentSession();
  if (!session) return;
  await write('PATCH', `profiles?id=eq.${session.userId}`, { display_name: name.trim().slice(0, 60) });
  const account = state().account;
  if (account) setGym({ account: { ...account, name: name.trim() } });
}

/** Signs the person out when the server ends their sign-in for good. */
whenSignedOut(() => {
  finishSignOut().catch(() => {});
});

/** Used by the web build to label the app with the gym's name. */
export const appTitle = (gym: GymInfo | PendingGym | null) => (gym ? `${gym.name} · Metakai` : 'Metakai Train');

