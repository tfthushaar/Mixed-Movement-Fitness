import { callFn, must, supabase } from './supabase';

/** Running the studio: locations, programmes, timetable, bookings, packs, assessments, health, trials. */

export type OfferingKind = 'personal' | 'group' | 'rehab' | 'ems' | 'senior' | 'other';
export type BookingStatus = 'booked' | 'waitlist' | 'cancelled' | 'late_cancel' | 'attended' | 'no_show';

export interface Studio {
  id: string;
  gym_id: string;
  name: string;
  address: string | null;
  phone: string | null;
  position: number;
}

export interface Offering {
  id: string;
  gym_id: string;
  name: string;
  kind: OfferingKind;
  description: string | null;
  duration_min: number;
  capacity: number;
  active: boolean;
  position: number;
}

export interface Slot {
  id: string;
  gym_id: string;
  studio_id: string;
  offering_id: string;
  trainer_id: string | null;
  weekday: number;
  start_time: string;
  capacity: number | null;
  active: boolean;
}

/** One session: a slot on a date, with places taken. */
export interface Session {
  slot_id: string;
  session_date: string;
  starts_at: string;
  ends_at: string;
  studio_id: string;
  studio_name: string;
  offering_id: string;
  offering_name: string;
  kind: OfferingKind;
  duration_min: number;
  trainer_id: string | null;
  trainer_name: string | null;
  capacity: number;
  booked: number;
  waitlist: number;
}

export interface Booking {
  id: string;
  slot_id: string;
  member_id: string;
  session_date: string;
  starts_at: string;
  status: BookingStatus;
  pack_id: string | null;
  booked_by: string | null;
  ems_intensity: number | null;
  pain_before: number | null;
  pain_after: number | null;
  trainer_note: string | null;
  marked_at: string | null;
  created_at: string;
}

export interface PackStatus {
  id: string;
  member_id: string;
  name: string;
  offering_id: string | null;
  offering_name: string | null;
  sessions_total: number;
  used: number;
  held: number;
  remaining: number;
  starts_on: string;
  expires_on: string | null;
  active: boolean;
  note: string | null;
  created_at: string;
}

export interface Overview {
  member_id: string;
  studio_id: string | null;
  next_session: string | null;
  last_attended: string | null;
  attended_28: number;
  no_shows_28: number;
  late_cancels_28: number;
  booked_upcoming: number;
  sessions_left: number;
  pack_expires_on: string | null;
  has_active_pack: boolean;
  last_assessment: string | null;
  programmes: string[];
  conditions: string[];
  mobility_aid: string | null;
  ems_cleared: boolean;
  pain_last: number | null;
  /** For calls and WhatsApp: members sign in with their phone number. */
  phone: string | null;
}

export interface Assessment {
  id: string;
  member_id: string;
  author_id: string | null;
  taken_on: string;
  template: string;
  scores: Record<string, number>;
  notes: string | null;
  summary: string | null;
  shared: boolean;
  created_at: string;
}

export interface Health {
  member_id: string;
  conditions: string[];
  injuries: string | null;
  medications: string | null;
  mobility_aid: 'none' | 'cane' | 'walker' | 'wheelchair' | null;
  emergency_name: string | null;
  emergency_phone: string | null;
  doctor_cleared: boolean;
  ems_cleared_on: string | null;
}

export type LeadStatus = 'new' | 'contacted' | 'trial_booked' | 'joined' | 'not_now';

export interface Lead {
  id: string;
  studio_id: string | null;
  offering_id: string | null;
  name: string;
  phone: string;
  preferred_time: string | null;
  message: string | null;
  status: LeadStatus;
  note: string | null;
  created_at: string;
}

export interface BookingRules {
  cancelHours: number;
  lateCancelUses: boolean;
  bookAheadDays: number;
  emsGapHours: number;
  requireEmsClearance: boolean;
  timezone: string;
}

export const DEFAULT_RULES: BookingRules = { cancelHours: 24, lateCancelUses: true, bookAheadDays: 14, emsGapHours: 48, requireEmsClearance: true, timezone: 'Asia/Kolkata' };

export interface StudioStats {
  sessions: number;
  places: number;
  taken: number;
  attended: number;
  due: number;
  no_show: number;
  late_cancel: number;
  waitlist: number;
  grid: { weekday: number; hour: number; places: number; taken: number; sessions: number }[];
  by_offering: { name: string; kind: string; sessions: number; places: number; taken: number; attended: number; no_show: number }[];
  by_trainer: { trainer_id: string | null; name: string; sessions: number; attended: number; taken: number }[];
  by_studio: { studio_id: string; name: string; sessions: number; places: number; taken: number; attended: number }[];
}

export const KIND_LABEL: Record<OfferingKind, string> = { personal: 'Personal', group: 'Group', rehab: 'Rehab', ems: 'EMS', senior: 'Seniors', other: 'Other' };

export const CONDITIONS: { id: string; label: string }[] = [
  { id: 'back_pain', label: 'Back pain' },
  { id: 'knee', label: 'Knee' },
  { id: 'shoulder', label: 'Shoulder' },
  { id: 'arthritis', label: 'Arthritis' },
  { id: 'osteoporosis', label: 'Osteoporosis' },
  { id: 'joint_replacement', label: 'Joint replacement' },
  { id: 'recent_surgery', label: 'Recent surgery' },
  { id: 'diabetes', label: 'Diabetes' },
  { id: 'hypertension', label: 'High BP' },
  { id: 'heart', label: 'Heart condition' },
  { id: 'asthma', label: 'Asthma' },
  { id: 'pregnancy', label: 'Pregnancy' },
  { id: 'pacemaker', label: 'Pacemaker or implant' },
  { id: 'epilepsy', label: 'Epilepsy' },
];
export const conditionLabel = (id: string) => CONDITIONS.find((c) => c.id === id)?.label ?? id;
/** Conditions that rule EMS out until a doctor says otherwise. */
export const EMS_RED_FLAGS = ['pregnancy', 'pacemaker', 'epilepsy', 'heart'];

export const STATUS_LABEL: Record<BookingStatus, string> = {
  booked: 'Booked',
  waitlist: 'Waitlist',
  cancelled: 'Cancelled',
  late_cancel: 'Late cancel',
  attended: 'Attended',
  no_show: 'No-show',
};

export const LEAD_LABEL: Record<LeadStatus, string> = { new: 'New', contacted: 'Contacted', trial_booked: 'Trial booked', joined: 'Joined', not_now: 'Not now' };

/** "18:30:00" → "6:30 PM" */
export function timeLabel(t: string): string {
  const [h, m] = t.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
}
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** A WhatsApp chat with a prefilled message (Indian numbers get +91). */
export function whatsapp(phone: string, text: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  const full = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

/** Members sign in with their phone number: the server keeps it in their sign-in address. */
export const phoneFromEmail = (email: string | null | undefined) => {
  const m = /^(\d{10,15})@phone\.metakai\.app$/.exec(email ?? '');
  return m ? (m[1].startsWith('91') && m[1].length === 12 ? m[1].slice(2) : m[1]) : null;
};

/* ---------------- reads ---------------- */

export const loadStudios = () => must(supabase.from('studios').select('*').order('position').order('created_at')) as Promise<Studio[]>;
export const loadOfferings = () => must(supabase.from('offerings').select('*').order('position').order('created_at')) as Promise<Offering[]>;
export const loadSlots = () => must(supabase.from('slots').select('*').eq('active', true).order('weekday').order('start_time')) as Promise<Slot[]>;
export const loadOverview = () => must(supabase.rpc('members_overview')) as Promise<Overview[]>;

export const loadSchedule = (from: string, to: string, studio: string | null = null) =>
  must(supabase.rpc('schedule', { from_date: from, to_date: to, studio })) as Promise<Session[]>;

/** Every booking on the days between from and to (rosters for the schedule). */
export const loadBookings = (from: string, to: string) =>
  must(supabase.from('bookings').select('*').gte('session_date', from).lte('session_date', to).order('created_at').limit(1000)) as Promise<Booking[]>;

export const loadMemberBookings = (memberId: string) =>
  must(supabase.from('bookings').select('*').eq('member_id', memberId).order('starts_at', { ascending: false }).limit(300)) as Promise<Booking[]>;

export const loadPacks = (memberId: string | null = null) => must(supabase.rpc('pack_status', { member: memberId })) as Promise<PackStatus[]>;

export const loadStats = (from: string, to: string, studio: string | null = null) =>
  must(supabase.rpc('studio_stats', { from_date: from, to_date: to, studio })) as Promise<StudioStats>;

export const loadAssessments = (memberId: string) =>
  must(supabase.from('assessments').select('*').eq('member_id', memberId).order('taken_on', { ascending: true })) as Promise<Assessment[]>;

export const loadHealth = (memberId: string) => must(supabase.from('health_profiles').select('*').eq('member_id', memberId).maybeSingle()) as Promise<Health | null>;

export const loadLeads = () => must(supabase.from('leads').select('*').order('created_at', { ascending: false }).limit(300)) as Promise<Lead[]>;

/* ---------------- bookings ---------------- */

export const staffBook = (member: string, slot: string, onDate: string) => must(supabase.rpc('staff_book', { member, slot, on_date: onDate })) as Promise<{ status: BookingStatus; waitlist_position: number | null }>;
export const cancelBooking = (booking: string, waive = false) => must(supabase.rpc('cancel_booking', { booking, waive })) as Promise<{ status: BookingStatus; late: boolean; promoted: boolean }>;
export const markBooking = (booking: string, status: 'attended' | 'no_show' | 'booked', extra: { intensity?: number | null; painBefore?: number | null; painAfter?: number | null; note?: string | null } = {}) =>
  must(
    supabase.rpc('mark_booking', {
      booking,
      new_status: status,
      intensity: extra.intensity ?? null,
      pain_before: extra.painBefore ?? null,
      pain_after: extra.painAfter ?? null,
      note: extra.note ?? null,
    }),
  );

/* ---------------- packs, assessments, health ---------------- */

export async function addPack(p: { gym_id: string; member_id: string; offering_id: string | null; name: string; sessions_total: number; starts_on: string; expires_on: string | null; note?: string | null }) {
  return must(supabase.from('packs').insert({ ...p, name: p.name.trim(), note: p.note?.trim() || null }));
}
export const updatePack = (id: string, patch: { sessions_total?: number; expires_on?: string | null; name?: string }) => must(supabase.from('packs').update(patch).eq('id', id));
export const deletePack = (id: string) => must(supabase.from('packs').delete().eq('id', id));

export async function saveAssessment(a: Omit<Assessment, 'id' | 'author_id' | 'created_at'> & { id?: string; gym_id: string }) {
  const row = { gym_id: a.gym_id, member_id: a.member_id, taken_on: a.taken_on, template: a.template, scores: a.scores, notes: a.notes?.trim() || null, summary: a.summary?.trim() || null, shared: a.shared };
  if (a.id) return must(supabase.from('assessments').update(row).eq('id', a.id));
  return must(supabase.from('assessments').insert(row));
}
export const deleteAssessment = (id: string) => must(supabase.from('assessments').delete().eq('id', id));

export async function saveHealth(h: Omit<Health, 'ems_cleared_on'>) {
  return must(
    supabase.from('health_profiles').upsert(
      {
        member_id: h.member_id,
        conditions: h.conditions,
        injuries: h.injuries?.trim() || null,
        medications: h.medications?.trim() || null,
        mobility_aid: h.mobility_aid ?? 'none',
        emergency_name: h.emergency_name?.trim() || null,
        emergency_phone: h.emergency_phone?.trim() || null,
        doctor_cleared: h.doctor_cleared,
      },
      { onConflict: 'member_id' },
    ),
  );
}
export const setEmsClearance = (member: string, cleared: boolean) => must(supabase.rpc('set_ems_clearance', { member, cleared }));
export const setMemberStudio = (member: string, studio: string | null) => must(supabase.rpc('set_member_studio', { member, studio }));

/* ---------------- setup (owner) ---------------- */

export async function saveStudio(s: Partial<Studio> & { gym_id: string; name: string }) {
  const row = { gym_id: s.gym_id, name: s.name.trim(), address: s.address?.trim() || null, phone: s.phone?.trim() || null, position: s.position ?? 0 };
  if (s.id) return must(supabase.from('studios').update(row).eq('id', s.id));
  return must(supabase.from('studios').insert(row));
}
export const deleteStudio = (id: string) => must(supabase.from('studios').delete().eq('id', id));

export async function saveOffering(o: Partial<Offering> & { gym_id: string; name: string; kind: OfferingKind }) {
  const row = { gym_id: o.gym_id, name: o.name.trim(), kind: o.kind, description: o.description?.trim() || null, duration_min: o.duration_min ?? 60, capacity: o.capacity ?? 1, active: o.active ?? true, position: o.position ?? 0 };
  if (o.id) return must(supabase.from('offerings').update(row).eq('id', o.id));
  return must(supabase.from('offerings').insert(row));
}
export const deleteOffering = (id: string) => must(supabase.from('offerings').delete().eq('id', id));

export const addSlots = (rows: Omit<Slot, 'id' | 'active'>[]) => must(supabase.from('slots').insert(rows));
export const updateSlot = (id: string, patch: Partial<Pick<Slot, 'trainer_id' | 'capacity' | 'active' | 'start_time'>>) => must(supabase.from('slots').update(patch).eq('id', id));
/** Takes a session off the timetable, keeping its history; returns how many upcoming bookings were cancelled. */
export const retireSlot = (slot: string) => must(supabase.rpc('retire_slot', { slot })) as Promise<number>;

export const updateLead = (id: string, patch: Partial<Pick<Lead, 'status' | 'note'>>) => must(supabase.from('leads').update(patch).eq('id', id));
export const deleteLead = (id: string) => must(supabase.from('leads').delete().eq('id', id));

export const resetDemo = () => callFn<{ ok: boolean }>('demo', { action: 'reset' });
