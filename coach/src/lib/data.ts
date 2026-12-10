import { callFn, must, supabase } from './supabase';
import { loadOverview, type Overview } from './studio';
import type { BoardRow, Checkin, CoachTargets, Gym, Member, MemberLink, MemberRow, Message, Metric, Note, Post, Profile, Program, Summary } from './types';

/** Every read and write the dashboard makes. Row level security limits each to the person's own gym. */

/** The coach and the gym they're working in: their own, or for a platform admin the one they opened. */
export async function loadMe(userId: string): Promise<{ me: Profile; gym: Gym | null }> {
  const me = await must(supabase.from('profiles').select('*').eq('id', userId).single<Profile>());
  const gymId = me.platform_admin && me.viewing_gym ? me.viewing_gym : me.gym_id;
  const gym = gymId ? ((await must(supabase.from('gyms').select('*').eq('id', gymId).maybeSingle<Gym>())) ?? null) : null;
  return { me, gym };
}

/** Platform admins: open another gym as its owner, or go back to their own (null). */
export const viewGym = (gym: string | null) => must(supabase.rpc('view_gym', { gym }));

export async function loadStaff(): Promise<Profile[]> {
  return must(supabase.from('profiles').select('*').in('role', ['owner', 'trainer']).order('created_at'));
}

/** Members of the gym, with their link, summary, open check-ins, unread messages and coach targets. */
export async function loadMembers(): Promise<Member[]> {
  const [profiles, links, summaries, checkins, unread, targets, overview] = await Promise.all([
    must(supabase.from('profiles').select('*').eq('role', 'member').order('created_at', { ascending: false })) as Promise<Profile[]>,
    must(supabase.from('members').select('*')) as Promise<MemberLink[]>,
    must(supabase.from('member_summaries').select('member_id, data, updated_at')) as Promise<{ member_id: string; data: Summary; updated_at: string }[]>,
    must(supabase.from('checkins').select('member_id').is('reply', null)) as Promise<{ member_id: string }[]>,
    must(supabase.from('messages').select('member_id, sender_id').is('read_at', null)) as Promise<{ member_id: string; sender_id: string }[]>,
    must(supabase.from('coach_targets').select('*')) as Promise<CoachTargets[]>,
    // Studio data: an older gym without it still loads.
    loadOverview().catch(() => [] as Overview[]),
  ]);
  const link = new Map(links.map((l) => [l.member_id, l]));
  const summary = new Map(summaries.map((s) => [s.member_id, s]));
  const target = new Map(targets.map((t) => [t.member_id, t]));
  const studio = new Map(overview.map((o) => [o.member_id, o]));
  const count = (rows: { member_id: string }[], id: string) => rows.filter((r) => r.member_id === id).length;
  // A member is the coach's to see when their link row is readable (owners and see-all trainers read
  // every link; other trainers only their own members'). The same rule the database applies.
  return profiles.filter((p) => link.has(p.id)).map((p) => ({
    profile: p,
    link: link.get(p.id) ?? null,
    summary: summary.get(p.id)?.data ?? null,
    summaryAt: summary.get(p.id)?.updated_at ?? null,
    openCheckins: count(checkins, p.id),
    // Only the member's own messages count as unread for the coach.
    unread: unread.filter((u) => u.member_id === p.id && u.sender_id === p.id).length,
    coachTargets: target.get(p.id) ?? null,
    studio: studio.get(p.id) ?? null,
  }));
}

/** A member's synced rows from some tables, newest first where the table has dates. */
export async function loadRows(memberId: string, tables: string[], sinceDateKey?: string): Promise<MemberRow[]> {
  let q = supabase.from('member_rows').select('tbl, id, data, deleted').eq('member_id', memberId).in('tbl', tables).eq('deleted', false).limit(5000);
  if (sinceDateKey) q = q.or(`data->>date_key.gte.${sinceDateKey},data->>date_key.is.null`);
  return must(q) as Promise<MemberRow[]>;
}

/* ---------------- programs ---------------- */

export const loadPrograms = (memberId: string | null) =>
  must(
    (memberId ? supabase.from('programs').select('*').eq('member_id', memberId) : supabase.from('programs').select('*').is('member_id', null)).order('updated_at', { ascending: false }),
  ) as Promise<Program[]>;

export async function saveProgram(p: Omit<Program, 'id' | 'created_at' | 'updated_at' | 'author_id'> & { id?: string }) {
  const row = { gym_id: p.gym_id, member_id: p.member_id, name: p.name.trim(), notes: p.notes?.trim() || null, weekdays: p.weekdays, items: p.items, active: p.active };
  if (p.id) return must(supabase.from('programs').update(row).eq('id', p.id).select().single<Program>());
  return must(supabase.from('programs').insert(row).select().single<Program>());
}

export const deleteProgram = (id: string) => must(supabase.from('programs').delete().eq('id', id));

/* ---------------- targets ---------------- */

export async function saveTargets(memberId: string, t: Partial<Omit<CoachTargets, 'member_id' | 'updated_at'>>) {
  return must(supabase.from('coach_targets').upsert({ member_id: memberId, ...t }, { onConflict: 'member_id' }));
}

export const clearTargets = (memberId: string) => must(supabase.from('coach_targets').delete().eq('member_id', memberId));

/* ---------------- messages, check-ins, notes ---------------- */

export const loadMessages = (memberId: string) => must(supabase.from('messages').select('*').eq('member_id', memberId).order('created_at', { ascending: true }).limit(500)) as Promise<Message[]>;

export async function sendMessage(memberId: string, senderId: string, body: string) {
  return must(supabase.from('messages').insert({ member_id: memberId, sender_id: senderId, body: body.trim() }));
}

/** Marks the member's messages read. */
export const markRead = (memberId: string) => must(supabase.from('messages').update({ read_at: new Date().toISOString() }).eq('member_id', memberId).eq('sender_id', memberId).is('read_at', null));

export const loadCheckins = (memberId?: string) => {
  const q = supabase.from('checkins').select('*').order('week_start', { ascending: false }).limit(100);
  return must(memberId ? q.eq('member_id', memberId) : q.is('reply', null)) as Promise<Checkin[]>;
};

export const replyCheckin = (id: string, reply: string) => must(supabase.rpc('reply_checkin', { checkin: id, reply }));

export const loadNotes = (memberId: string) => must(supabase.from('trainer_notes').select('*').eq('member_id', memberId).order('pinned', { ascending: false }).order('created_at', { ascending: false })) as Promise<Note[]>;
export const addNote = (memberId: string, body: string) => must(supabase.from('trainer_notes').insert({ member_id: memberId, body: body.trim() }));
export const deleteNote = (id: string) => must(supabase.from('trainer_notes').delete().eq('id', id));
export const pinNote = (id: string, pinned: boolean) => must(supabase.from('trainer_notes').update({ pinned }).eq('id', id));

/** Unread messages across the gym, newest first, for the inbox. */
export const loadUnread = () => must(supabase.from('messages').select('*').is('read_at', null).order('created_at', { ascending: false }).limit(200)) as Promise<Message[]>;

/* ---------------- feed ---------------- */

export const loadPosts = () => must(supabase.from('posts').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(100)) as Promise<Post[]>;

export async function savePost(p: Partial<Post> & { gym_id: string; title: string; kind: Post['kind'] }) {
  const row = {
    gym_id: p.gym_id,
    kind: p.kind,
    title: p.title.trim(),
    body: p.body?.trim() ?? '',
    starts_at: p.starts_at || null,
    ends_at: p.ends_at || null,
    location: p.location?.trim() || null,
    metric: p.kind === 'competition' ? p.metric : null,
    pinned: p.pinned ?? false,
  };
  if (p.id) return must(supabase.from('posts').update(row).eq('id', p.id));
  return must(supabase.from('posts').insert(row));
}

export const deletePost = (id: string) => must(supabase.from('posts').delete().eq('id', id));
export const loadRsvps = () => must(supabase.from('post_rsvps').select('post_id, member_id')) as Promise<{ post_id: string; member_id: string }[]>;

export const leaderboard = (metric: Metric, from: string, to: string) => must(supabase.rpc('gym_leaderboard', { metric, from_date: from, to_date: to })) as Promise<BoardRow[]>;

/* ---------------- gym and team ---------------- */

export async function updateGym(id: string, patch: Partial<Pick<Gym, 'name' | 'city' | 'branding' | 'features' | 'trainers_see_all' | 'privacy_contact'>>) {
  return must(supabase.from('gyms').update(patch).eq('id', id));
}

export const setJoinCode = (code: string, forTrainer = false) => must(supabase.rpc('set_join_code', { code, for_trainer: forTrainer })) as Promise<string>;

/** Uploads a gym's logo (a PNG after background removal, or an SVG as it is) and returns its public URL. */
export async function uploadLogo(gymId: string, file: Blob): Promise<string> {
  const svg = file.type === 'image/svg+xml';
  const path = `${gymId}/logo-${Date.now()}.${svg ? 'svg' : 'png'}`;
  // Every logo gets its own name, so nothing is overwritten.
  const { error } = await supabase.storage.from('gym-assets').upload(path, file, { contentType: svg ? 'image/svg+xml' : 'image/png', cacheControl: '31536000' });
  if (error) throw new Error(error.message);
  return supabase.storage.from('gym-assets').getPublicUrl(path).data.publicUrl;
}

export const assignTrainer = (member: string, trainer: string | null) => must(supabase.rpc('assign_trainer', { member, trainer }));
export const updateMyName = (id: string, name: string) => must(supabase.from('profiles').update({ display_name: name.trim() }).eq('id', id));

export const createTrainer = (name: string, username: string, password: string) => callFn<{ ok: boolean }>('staff', { action: 'create_trainer', name, username, password });
export const resetPassword = (userId: string, password: string) => callFn<{ ok: boolean }>('staff', { action: 'reset_password', user_id: userId, password });
export const removeMember = (userId: string) => callFn<{ ok: boolean }>('staff', { action: 'remove_member', user_id: userId });
export const removeTrainer = (userId: string) => callFn<{ ok: boolean }>('staff', { action: 'remove_trainer', user_id: userId });
export const deleteMyAccount = () => callFn<{ ok: boolean }>('staff', { action: 'delete_account' });
export const deleteGym = (confirm: string) => callFn<{ ok: boolean }>('staff', { action: 'delete_gym', confirm });

export interface GymRow {
  id: string;
  name: string;
  city: string | null;
  join_code: string;
  suspended: boolean;
  created_at: string;
  owner: string | null;
  trainers: number;
  members: number;
  active_members: number;
}
export const platformGyms = () => must(supabase.rpc('platform_gyms')) as Promise<GymRow[]>;
export const setSuspended = (gym: string, value: boolean) => must(supabase.rpc('set_gym_suspended', { gym, value }));

/* ---------------- AI ---------------- */

export const ai = <T>(task: 'brief' | 'checkin_reply' | 'program' | 'priorities' | 'assessment_note' | 'day_prep' | 'studio_pulse', input: Record<string, unknown>) => callFn<{ result: T }>('ai', { task, input }).then((r) => r.result);
