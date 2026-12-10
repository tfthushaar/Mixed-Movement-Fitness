import { rest, rpc } from '../gym/api';

/** The studio side of the member app: the timetable, the member's bookings, packs and assessments. */

export type BookingStatus = 'booked' | 'waitlist' | 'cancelled' | 'late_cancel' | 'attended' | 'no_show';
export type OfferingKind = 'personal' | 'group' | 'rehab' | 'ems' | 'senior' | 'other';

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
  trainer_name: string | null;
  capacity: number;
  booked: number;
  waitlist: number;
  my_booking: string | null;
  my_status: BookingStatus | null;
  my_waitlist_position: number | null;
}

export interface MySession {
  id: string;
  slot_id: string;
  session_date: string;
  starts_at: string;
  status: BookingStatus;
  studio_name: string;
  offering_name: string;
  kind: OfferingKind;
  duration_min: number;
  trainer_name: string | null;
  ems_intensity: number | null;
  pain_before: number | null;
  pain_after: number | null;
  trainer_note: string | null;
  waitlist_position: number | null;
  has_pack: boolean;
}

export interface Pack {
  id: string;
  name: string;
  offering_name: string | null;
  sessions_total: number;
  used: number;
  held: number;
  remaining: number;
  expires_on: string | null;
  active: boolean;
}

export interface Assessment {
  id: string;
  taken_on: string;
  template: string;
  scores: Record<string, number>;
  summary: string | null;
}

export interface StudioRow {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
}

export interface OfferingRow {
  id: string;
  name: string;
  kind: OfferingKind;
  description: string | null;
  duration_min: number;
}

export const schedule = (from: string, to: string, studio: string | null = null) => rpc<Session[]>('schedule', { from_date: from, to_date: to, studio });
export const mySessions = (daysBack = 60, daysAhead = 21) => rpc<MySession[]>('my_sessions', { days_back: daysBack, days_ahead: daysAhead });
export const myPacks = () => rpc<Pack[]>('pack_status', { member: null });
export const book = (slot: string, onDate: string) => rpc<{ id: string; status: BookingStatus; waitlist_position: number | null; pack: boolean }>('book_session', { slot, on_date: onDate });
export const cancel = (booking: string) => rpc<{ status: BookingStatus; late: boolean; promoted: boolean }>('cancel_booking', { booking, waive: false });
export const myAssessments = () => rest<Assessment[]>('assessments?select=id,taken_on,template,scores,summary&order=taken_on.asc');
export const studios = () => rest<StudioRow[]>('studios?select=id,name,address,phone&order=position');
export const offerings = () => rest<OfferingRow[]>('offerings?select=id,name,kind,description,duration_min&active=eq.true&order=position');

/** The time in India, as people read it on the timetable. */
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
export const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
/** Today's date in India, YYYY-MM-DD. */
export const indiaToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
export const addDays = (key: string, n: number) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
