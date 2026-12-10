// The one-tap demo of Mixed Movement Fitness: the owner, trainer and member sides, already signed in.
// The demo gym is created on first use and reset to the same story every day (or on request), with
// every date relative to today, so whatever a visitor changes is gone the next day.
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

import { admin, caller, limitByAddress, staffEmail } from '../_shared/accounts.ts';
import { Problem, serve, str } from '../_shared/http.ts';
import { LOGO_PNG_BASE64 } from './logo.ts';

const CODE = 'mmf-demo';
const GYM_ID = 'dec0de00-0000-4000-a000-00000000a001';
const uid = (n: number) => `dec0de00-0000-4000-a000-${n.toString(16).padStart(12, '0')}`;
/** Members sign in with their phone; demo members get numbers no one owns (90000 10101 and up). */
const memberEmail = (n: number) => `9190000${String(10000 + n)}@phone.metakai.app`;

function password(): string {
  const p = Deno.env.get('DEMO_PASSWORD') ?? '';
  if (p.length < 12) throw new Problem('The demo isn’t set up yet.', 503);
  return p;
}

/* ---------------- dates, in India time ---------------- */

const DAY = 86_400_000;
const todayKey = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const addDays = (key: string, n: number) => new Date(Date.parse(`${key}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();
const at = (key: string, time: string) => new Date(`${key}T${time}:00+05:30`).toISOString();
const plusMin = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();

/** The same story every reset: a small seeded random generator. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------------- the studio ---------------- */

type StaffKey = 'harihara' | 'kushal' | 'simran' | 'sanjay';
type StudioKey = 'ind' | 'vij';
type OfferingKey = 'pt' | 'group' | 'rehab' | 'ems' | 'senior';

const STAFF: Record<StaffKey, { n: number; name: string; username: string; role: 'owner' | 'trainer' }> = {
  harihara: { n: 1, name: 'Harihara Palani', username: 'demo-harihara', role: 'owner' },
  kushal: { n: 2, name: 'Kushal Hamchemane Vivek', username: 'demo-kushal', role: 'trainer' },
  simran: { n: 3, name: 'Simran Thakur', username: 'demo-simran', role: 'trainer' },
  sanjay: { n: 4, name: 'D Sanjay', username: 'demo-sanjay', role: 'trainer' },
};

const STUDIOS: Record<StudioKey, { id: string; name: string; address: string; phone: string; position: number }> = {
  ind: { id: uid(201), name: 'Indiranagar', address: '4th floor, 295, 100 Feet Rd, Indiranagar, Bengaluru 560038', phone: '9731109307', position: 0 },
  vij: { id: uid(202), name: 'Vijayanagar', address: '3rd floor, 1886/15, 21st Main Rd, MRCR Layout, Vijayanagar, Bengaluru 560040', phone: '9845539297', position: 1 },
};

const OFFERINGS: Record<OfferingKey, { id: string; name: string; kind: string; duration: number; capacity: number; description: string; position: number }> = {
  pt: { id: uid(301), name: 'Personal Training', kind: 'personal', duration: 60, capacity: 1, description: 'One-on-one coaching built around your goals, with regular assessments.', position: 0 },
  group: { id: uid(302), name: 'Personalized Group Training', kind: 'group', duration: 60, capacity: 6, description: 'Small batches of 4–6: personal coaching with the energy of a group.', position: 1 },
  rehab: { id: uid(303), name: 'Rehabilitation & Recovery', kind: 'rehab', duration: 60, capacity: 1, description: 'Guided recovery from injury and chronic pain, tracked session by session.', position: 2 },
  ems: { id: uid(304), name: 'EMS Training', kind: 'ems', duration: 20, capacity: 2, description: '20-minute full-body sessions with German EMS technology. 48 hours apart.', position: 3 },
  senior: { id: uid(305), name: 'Geriatric Functional Training', kind: 'senior', duration: 60, capacity: 5, description: 'Mobility, balance and strength for seniors, at most 5 per trainer.', position: 4 },
};

interface SlotDef {
  studio: StudioKey;
  offering: OfferingKey;
  days: number[];
  time: string;
  trainer: StaffKey;
  capacity?: number;
}

const ALL = [1, 2, 3, 4, 5, 6];
const TIMETABLE: SlotDef[] = [
  { studio: 'ind', offering: 'pt', days: ALL, time: '06:30', trainer: 'harihara' },
  { studio: 'ind', offering: 'pt', days: ALL, time: '07:30', trainer: 'harihara' },
  { studio: 'ind', offering: 'pt', days: ALL, time: '08:30', trainer: 'kushal' },
  { studio: 'ind', offering: 'pt', days: ALL, time: '09:30', trainer: 'kushal' },
  { studio: 'ind', offering: 'pt', days: [1, 3, 5], time: '10:30', trainer: 'harihara' },
  { studio: 'ind', offering: 'pt', days: [2, 4, 6], time: '10:30', trainer: 'kushal' },
  { studio: 'ind', offering: 'ems', days: ALL, time: '07:00', trainer: 'simran' },
  { studio: 'ind', offering: 'ems', days: ALL, time: '08:00', trainer: 'simran' },
  { studio: 'ind', offering: 'ems', days: [1, 2, 3, 4, 5], time: '18:00', trainer: 'simran' },
  { studio: 'ind', offering: 'ems', days: [1, 2, 3, 4, 5], time: '19:00', trainer: 'simran' },
  { studio: 'ind', offering: 'senior', days: [1, 3, 5], time: '10:00', trainer: 'simran' },
  { studio: 'ind', offering: 'rehab', days: ALL, time: '11:00', trainer: 'harihara' },
  { studio: 'ind', offering: 'rehab', days: [1, 3, 5], time: '17:00', trainer: 'harihara' },
  { studio: 'ind', offering: 'group', days: ALL, time: '17:00', trainer: 'kushal' },
  { studio: 'ind', offering: 'group', days: ALL, time: '18:00', trainer: 'kushal' },
  { studio: 'ind', offering: 'group', days: [1, 2, 3, 5, 6], time: '19:00', trainer: 'kushal' },
  // Thursday's 7 PM batch is the popular one: 4 places, usually full.
  { studio: 'ind', offering: 'group', days: [4], time: '19:00', trainer: 'kushal', capacity: 4 },
  { studio: 'ind', offering: 'group', days: [1, 2, 3, 4, 5], time: '20:00', trainer: 'simran' },
  { studio: 'vij', offering: 'pt', days: ALL, time: '06:30', trainer: 'sanjay' },
  { studio: 'vij', offering: 'pt', days: ALL, time: '07:30', trainer: 'sanjay' },
  { studio: 'vij', offering: 'pt', days: ALL, time: '08:30', trainer: 'sanjay' },
  { studio: 'vij', offering: 'senior', days: [2, 4, 6], time: '09:30', trainer: 'sanjay' },
  { studio: 'vij', offering: 'rehab', days: [1, 3, 5], time: '16:00', trainer: 'sanjay' },
  { studio: 'vij', offering: 'group', days: ALL, time: '18:00', trainer: 'sanjay' },
  { studio: 'vij', offering: 'group', days: ALL, time: '19:00', trainer: 'sanjay' },
];

/* ---------------- the members (made up) ---------------- */

interface Plan {
  offering: OfferingKey;
  studio?: StudioKey;
  days: number[];
  time: string;
  /** Booked onto the waitlist for the next session only. */
  waitlistNext?: boolean;
  /** No sessions in the last N days (someone drifting away). */
  quietDays?: number;
}

interface PackDef {
  offering: OfferingKey | null;
  name: string;
  size: number;
  /** Sessions left after everything used and booked. */
  left: number;
  expiresIn: number;
  /** Upcoming bookings come out of this pack (false: booked without one). */
  coversUpcoming?: boolean;
}

interface AssessmentDef {
  template: 'fitness' | 'rehab' | 'senior' | 'ems';
  weeksAgo: number;
  scores: Record<string, number>;
  summary?: string;
  notes?: string;
}

interface MemberDef {
  n: number;
  name: string;
  sex: 'male' | 'female';
  age: number;
  studio: StudioKey;
  trainer: StaffKey;
  weeks: number;
  plan: Plan[];
  packs: PackDef[];
  health?: { conditions: string[]; injuries?: string; aid?: 'none' | 'cane' | 'walker'; emergency?: [string, string]; doctor?: boolean; ems?: boolean };
  assessments?: AssessmentDef[];
  pain?: [number, number];
  intensity?: [number, number];
  board?: string;
  bookedByDesk?: boolean;
  noShows?: number;
  heightCm: number;
  kg: [number, number];
}

const MEMBERS: MemberDef[] = [
  {
    n: 101, name: 'Aditya Rao', sex: 'male', age: 34, studio: 'ind', trainer: 'harihara', weeks: 10, heightCm: 178, kg: [88.2, 83.4],
    plan: [{ offering: 'pt', days: [1, 3, 5], time: '07:30' }, { offering: 'ems', days: [2], time: '19:00' }],
    packs: [{ offering: 'pt', name: 'PT · 12 sessions', size: 12, left: 1, expiresIn: 18 }, { offering: 'ems', name: 'EMS · 8 sessions', size: 8, left: 4, expiresIn: 40 }],
    health: { conditions: [], emergency: ['Priya Rao', '9000010101'], doctor: true, ems: true },
    intensity: [55, 78], board: 'Aditya',
    assessments: [
      { template: 'fitness', weeksAgo: 9, scores: { weight_kg: 88.2, body_fat_pct: 27.1, waist_cm: 96, resting_hr: 78, pushups: 12, plank_s: 45, sit_reach_cm: 2 }, summary: 'Starting point. Goal: lose 8 kg and get strong enough to deadlift your body weight. Three PT sessions and one EMS session a week.' },
      { template: 'fitness', weeksAgo: 5, scores: { weight_kg: 85.6, body_fat_pct: 25.0, waist_cm: 93, resting_hr: 74, pushups: 18, plank_s: 70, sit_reach_cm: 5 }, summary: 'Down 2.6 kg and 3 cm off the waist in four weeks. Push-ups up from 12 to 18. Next block: heavier lower body and better hip mobility.' },
      { template: 'fitness', weeksAgo: 1, scores: { weight_kg: 83.4, body_fat_pct: 23.1, waist_cm: 90, resting_hr: 70, pushups: 24, plank_s: 95, sit_reach_cm: 8 }, summary: 'Excellent block: 4.8 kg down and 6 cm off the waist since you started, push-ups doubled and your plank is over 1.5 minutes. Keep protein high; we start deadlift progressions next.' },
    ],
  },
  {
    n: 102, name: 'Meera Krishnan', sex: 'female', age: 29, studio: 'ind', trainer: 'kushal', weeks: 8, heightCm: 163, kg: [61, 59.5],
    plan: [{ offering: 'pt', days: [2, 6], time: '08:30' }, { offering: 'group', days: [4], time: '19:00' }],
    packs: [{ offering: 'pt', name: 'PT · 12 sessions', size: 12, left: 6, expiresIn: 35 }, { offering: 'group', name: 'Group · monthly (12)', size: 12, left: 8, expiresIn: 22 }],
    health: { conditions: [], emergency: ['Arun Krishnan', '9000010102'], doctor: true }, board: 'Meera',
    assessments: [
      { template: 'fitness', weeksAgo: 8, scores: { weight_kg: 61, body_fat_pct: 26, waist_cm: 74, resting_hr: 72, pushups: 6, plank_s: 40, sit_reach_cm: 9 } },
      { template: 'fitness', weeksAgo: 3, scores: { weight_kg: 60, body_fat_pct: 24.5, waist_cm: 72, resting_hr: 68, pushups: 12, plank_s: 65, sit_reach_cm: 11 }, summary: 'Push-ups doubled and plank up by 25 seconds. Strength is coming fast; next block adds pull-up progressions.' },
    ],
  },
  {
    n: 103, name: 'Rohan Mehta', sex: 'male', age: 41, studio: 'ind', trainer: 'harihara', weeks: 12, heightCm: 175, kg: [94, 89.8],
    plan: [{ offering: 'pt', days: [1, 4], time: '06:30' }, { offering: 'ems', days: [3, 6], time: '07:00' }],
    packs: [{ offering: 'pt', name: 'PT · 16 sessions', size: 16, left: 7, expiresIn: 45 }, { offering: 'ems', name: 'EMS · 8 sessions', size: 8, left: 1, expiresIn: 12 }],
    health: { conditions: ['hypertension'], injuries: 'BP controlled with medication.', emergency: ['Sana Mehta', '9000010103'], doctor: true, ems: true },
    intensity: [50, 74], board: 'Rohan',
    assessments: [
      { template: 'ems', weeksAgo: 11, scores: { weight_kg: 94, body_fat_pct: 30.5, muscle_kg: 33.0, waist_cm: 102 } },
      { template: 'ems', weeksAgo: 6, scores: { weight_kg: 91.6, body_fat_pct: 28.9, muscle_kg: 33.6, waist_cm: 99 } },
      { template: 'ems', weeksAgo: 2, scores: { weight_kg: 89.8, body_fat_pct: 27.2, muscle_kg: 34.1, waist_cm: 96 }, summary: '4.2 kg lighter and 1.1 kg more muscle since you started: the fat is coming off, not the muscle. Waist down 6 cm.' },
    ],
  },
  {
    n: 104, name: 'Nisha Reddy', sex: 'female', age: 37, studio: 'ind', trainer: 'kushal', weeks: 10, heightCm: 160, kg: [66, 64.8],
    plan: [{ offering: 'pt', days: [1, 3], time: '09:30' }, { offering: 'group', days: [4], time: '19:00', waitlistNext: true }],
    packs: [{ offering: 'pt', name: 'PT · 12 sessions', size: 12, left: 2, expiresIn: -4, coversUpcoming: false }],
    health: { conditions: ['knee'], injuries: 'Old runner’s knee, right side. Avoid deep lunges.', emergency: ['Kiran Reddy', '9000010104'], doctor: true },
    assessments: [{ template: 'fitness', weeksAgo: 9, scores: { weight_kg: 66, body_fat_pct: 29, waist_cm: 80, resting_hr: 74, pushups: 4, plank_s: 35, sit_reach_cm: 6 } }],
  },
  {
    n: 105, name: 'Karan Singh', sex: 'male', age: 27, studio: 'vij', trainer: 'sanjay', weeks: 9, heightCm: 180, kg: [76, 76.5],
    plan: [{ offering: 'group', studio: 'vij', days: [1, 3, 5], time: '19:00' }],
    packs: [{ offering: 'group', name: 'Group · monthly (12)', size: 12, left: 5, expiresIn: 16 }],
    health: { conditions: [], emergency: ['Harpreet Singh', '9000010105'] }, noShows: 3, board: 'Karan',
  },
  {
    n: 106, name: 'Ananya Iyer', sex: 'female', age: 31, studio: 'ind', trainer: 'kushal', weeks: 11, heightCm: 158, kg: [57, 55.6],
    plan: [{ offering: 'group', days: [2, 4], time: '19:00' }],
    packs: [{ offering: 'group', name: 'Group · monthly (12)', size: 12, left: 6, expiresIn: 20 }],
    health: { conditions: ['asthma'], injuries: 'Carries an inhaler.', emergency: ['Ravi Iyer', '9000010106'] }, board: 'Ananya',
  },
  {
    n: 107, name: 'Vikram Shetty', sex: 'male', age: 35, studio: 'vij', trainer: 'sanjay', weeks: 10, heightCm: 172, kg: [82, 81.4],
    plan: [{ offering: 'group', studio: 'vij', days: [1, 2, 4], time: '18:00', quietDays: 12 }],
    packs: [{ offering: 'group', name: 'Group · monthly (12)', size: 12, left: 4, expiresIn: 9, coversUpcoming: false }],
    health: { conditions: [] },
  },
  {
    n: 108, name: 'Pooja Nair', sex: 'female', age: 26, studio: 'ind', trainer: 'kushal', weeks: 6, heightCm: 165, kg: [59, 58],
    plan: [{ offering: 'group', days: [1, 3], time: '18:00' }, { offering: 'group', days: [4], time: '19:00' }],
    packs: [{ offering: 'group', name: 'Group · monthly (12)', size: 12, left: 4, expiresIn: 24 }],
    health: { conditions: [] }, board: 'Pooja',
  },
  {
    n: 109, name: 'Arjun Das', sex: 'male', age: 30, studio: 'ind', trainer: 'simran', weeks: 7, heightCm: 176, kg: [79, 77.2],
    plan: [{ offering: 'group', days: [4], time: '19:00' }, { offering: 'ems', days: [1], time: '18:00' }],
    packs: [{ offering: 'group', name: 'Group · monthly (12)', size: 12, left: 7, expiresIn: 26 }, { offering: 'ems', name: 'EMS · 8 sessions', size: 8, left: 3, expiresIn: 30 }],
    health: { conditions: [], ems: true }, intensity: [52, 70], board: 'Arjun',
  },
  {
    n: 110, name: 'Suresh Babu', sex: 'male', age: 52, studio: 'ind', trainer: 'harihara', weeks: 9, heightCm: 170, kg: [81, 79.5],
    plan: [{ offering: 'rehab', days: [1, 3, 5], time: '11:00' }],
    packs: [{ offering: 'rehab', name: 'Rehab · 12 sessions', size: 12, left: 3, expiresIn: 21 }],
    health: { conditions: ['back_pain'], injuries: 'Chronic lower back pain, L4–L5 disc bulge (MRI, March). Desk job, 10 h a day.', emergency: ['Latha Babu', '9000010110'], doctor: true },
    pain: [7, 3],
    assessments: [
      { template: 'rehab', weeksAgo: 9, scores: { pain_rest: 6, pain_move: 8, rom_deg: 40, function_score: 45, sit_to_stand_30s: 9 }, notes: 'Lumbar flexion limited and painful. Start with McGill big three, walking, hip mobility.' },
      { template: 'rehab', weeksAgo: 5, scores: { pain_rest: 4, pain_move: 5, rom_deg: 55, function_score: 62, sit_to_stand_30s: 12 }, summary: 'Pain on movement is down from 8 to 5 and you can bend 15 degrees further. Daily walks are working; keep the home routine.' },
      { template: 'rehab', weeksAgo: 1, scores: { pain_rest: 2, pain_move: 3, rom_deg: 70, function_score: 78, sit_to_stand_30s: 14 }, summary: 'Big change since the start: pain on movement from 8 to 3, and daily tasks feel much easier (function 45 → 78). Next: loaded carries and hip hinge strength.' },
    ],
  },
  {
    n: 111, name: 'Divya Menon', sex: 'female', age: 33, studio: 'vij', trainer: 'sanjay', weeks: 8, heightCm: 162, kg: [63, 62],
    plan: [{ offering: 'rehab', studio: 'vij', days: [1, 3, 5], time: '16:00' }],
    packs: [{ offering: 'rehab', name: 'Rehab · 16 sessions', size: 16, left: 6, expiresIn: 30 }],
    health: { conditions: ['recent_surgery', 'knee'], injuries: 'ACL reconstruction, left knee, 4 months ago. Cleared by surgeon for strength work.', emergency: ['Rahul Menon', '9000010111'], doctor: true },
    pain: [5, 1],
    assessments: [
      { template: 'rehab', weeksAgo: 8, scores: { pain_rest: 3, pain_move: 5, rom_deg: 95, function_score: 55, sit_to_stand_30s: 10 } },
      { template: 'rehab', weeksAgo: 3, scores: { pain_rest: 1, pain_move: 2, rom_deg: 122, function_score: 80, sit_to_stand_30s: 15 }, summary: 'Knee bend up from 95° to 122° and almost no pain on movement. On track to start jogging drills in 4–6 weeks.' },
    ],
  },
  {
    n: 112, name: 'Farhan Ali', sex: 'male', age: 45, studio: 'ind', trainer: 'harihara', weeks: 6, heightCm: 174, kg: [84, 83],
    plan: [{ offering: 'rehab', days: [1, 3, 5], time: '17:00' }],
    packs: [{ offering: 'rehab', name: 'Rehab · 12 sessions', size: 12, left: 0, expiresIn: 10, coversUpcoming: false }],
    health: { conditions: ['shoulder'], injuries: 'Frozen shoulder, right. Physio twice a month at Manipal.', emergency: ['Zoya Ali', '9000010112'], doctor: true },
    pain: [6, 3],
    assessments: [{ template: 'rehab', weeksAgo: 6, scores: { pain_rest: 4, pain_move: 6, rom_deg: 90, function_score: 50, sit_to_stand_30s: 13 } }, { template: 'rehab', weeksAgo: 1, scores: { pain_rest: 2, pain_move: 4, rom_deg: 125, function_score: 68, sit_to_stand_30s: 14 }, summary: 'Your arm now lifts 35 degrees higher and pain is easing. Keep the wall slides daily.' }],
  },
  {
    n: 113, name: 'Kavya Sharma', sex: 'female', age: 36, studio: 'ind', trainer: 'simran', weeks: 10, heightCm: 164, kg: [68, 64.8],
    plan: [{ offering: 'ems', days: [1, 4], time: '07:00' }],
    packs: [{ offering: 'ems', name: 'EMS · 16 sessions', size: 16, left: 6, expiresIn: 42 }],
    health: { conditions: [], emergency: ['Nikhil Sharma', '9000010113'], doctor: true, ems: true }, intensity: [55, 80], board: 'Kavya',
    assessments: [
      { template: 'ems', weeksAgo: 10, scores: { weight_kg: 68, body_fat_pct: 31, muscle_kg: 24.1, waist_cm: 82 } },
      { template: 'ems', weeksAgo: 5, scores: { weight_kg: 66.1, body_fat_pct: 29, muscle_kg: 24.6, waist_cm: 79 } },
      { template: 'ems', weeksAgo: 1, scores: { weight_kg: 64.8, body_fat_pct: 27.6, muscle_kg: 25.0, waist_cm: 76 }, summary: '6 cm off the waist and nearly a kilo more muscle, in two 20-minute sessions a week.' },
    ],
  },
  {
    n: 114, name: 'Rahul Jain', sex: 'male', age: 39, studio: 'ind', trainer: 'simran', weeks: 0, heightCm: 177, kg: [86, 86],
    plan: [], packs: [{ offering: 'ems', name: 'EMS · 8 sessions', size: 8, left: 8, expiresIn: 60 }],
    health: { conditions: [], emergency: ['Meghna Jain', '9000010114'] },
  },
  {
    n: 115, name: 'Lakshmi Narayanan', sex: 'female', age: 68, studio: 'ind', trainer: 'simran', weeks: 10, heightCm: 155, kg: [64, 63],
    plan: [{ offering: 'senior', days: [1, 3, 5], time: '10:00' }],
    packs: [{ offering: 'senior', name: 'Seniors · 12 sessions', size: 12, left: 5, expiresIn: 25 }],
    health: { conditions: ['joint_replacement', 'arthritis'], injuries: 'Right knee replacement 2023. Arthritis in hands.', aid: 'cane', emergency: ['Karthik Narayanan (son)', '9000010115'], doctor: true },
    bookedByDesk: true,
    assessments: [
      { template: 'senior', weeksAgo: 10, scores: { chair_stand_30s: 8, tug_s: 14.2, balance_s: 3, walk_6min_m: 310 }, notes: 'Uses cane outdoors. Fear of falling on stairs.' },
      { template: 'senior', weeksAgo: 5, scores: { chair_stand_30s: 10, tug_s: 12.1, balance_s: 6, walk_6min_m: 355 } },
      { template: 'senior', weeksAgo: 1, scores: { chair_stand_30s: 12, tug_s: 10.4, balance_s: 9, walk_6min_m: 390 }, summary: 'Lakshmi stands up from a chair 12 times in 30 seconds now (8 at the start), and balances on one leg three times as long. Steadier on stairs, as she told us herself.' },
    ],
  },
  {
    n: 116, name: 'Ramesh Gupta', sex: 'male', age: 72, studio: 'vij', trainer: 'sanjay', weeks: 7, heightCm: 168, kg: [70, 69.5],
    plan: [{ offering: 'senior', studio: 'vij', days: [2, 4, 6], time: '09:30' }],
    packs: [{ offering: 'senior', name: 'Seniors · 12 sessions', size: 12, left: 8, expiresIn: 30 }],
    health: { conditions: ['hypertension'], aid: 'none', emergency: ['Neha Gupta (daughter)', '9000010116'], doctor: true },
    bookedByDesk: true,
    assessments: [{ template: 'senior', weeksAgo: 7, scores: { chair_stand_30s: 10, tug_s: 11, balance_s: 5, walk_6min_m: 360 } }, { template: 'senior', weeksAgo: 2, scores: { chair_stand_30s: 12, tug_s: 9.6, balance_s: 8, walk_6min_m: 395 } }],
  },
  {
    n: 117, name: 'Shanta Rao', sex: 'female', age: 65, studio: 'ind', trainer: 'simran', weeks: 3, heightCm: 152, kg: [60, 60],
    plan: [{ offering: 'senior', days: [1, 5], time: '10:00' }],
    packs: [{ offering: 'senior', name: 'Seniors · 8 sessions', size: 8, left: 3, expiresIn: 30 }],
    health: { conditions: ['arthritis'], aid: 'none', emergency: ['Vasant Rao (husband)', '9000010117'] },
    assessments: [{ template: 'senior', weeksAgo: 3, scores: { chair_stand_30s: 9, tug_s: 12.8, balance_s: 4, walk_6min_m: 330 } }],
  },
  {
    n: 118, name: 'Prakash Hegde', sex: 'male', age: 70, studio: 'vij', trainer: 'sanjay', weeks: 9, heightCm: 166, kg: [67, 66.6],
    plan: [{ offering: 'senior', studio: 'vij', days: [2, 6], time: '09:30' }],
    packs: [{ offering: 'senior', name: 'Seniors · 12 sessions', size: 12, left: 1, expiresIn: 14 }],
    health: { conditions: ['osteoporosis'], aid: 'walker', emergency: ['Suma Hegde (wife)', '9000010118'], doctor: true },
    bookedByDesk: true,
    assessments: [{ template: 'senior', weeksAgo: 9, scores: { chair_stand_30s: 7, tug_s: 16, balance_s: 2, walk_6min_m: 280 } }, { template: 'senior', weeksAgo: 4, scores: { chair_stand_30s: 9, tug_s: 14.1, balance_s: 4, walk_6min_m: 310 } }],
  },
];

/** Who each demo button signs in as. */
const PERSONA: Record<string, { email: string; name: string }> = {
  owner: { email: staffEmail(STAFF.harihara.username), name: STAFF.harihara.name },
  trainer: { email: staffEmail(STAFF.kushal.username), name: STAFF.kushal.name },
  member: { email: memberEmail(101), name: 'Aditya Rao' },
};

const NOTES: Record<string, string[]> = {
  personal: ['Deadlift form much smoother today.', 'Added 5 kg to goblet squats.', 'Conditioning finisher: 6 rounds.', 'Mobility focus: hips and upper back.'],
  group: ['Full circuit at a good pace.', 'Partner drills went well.', 'Scaled jumps to step-ups.'],
  rehab: ['Pain eased after the mobility block.', 'Progressed to banded work.', 'Stayed short of end range: mild flare-up.', 'Good control on single-leg work.'],
  ems: ['Raised intensity on legs and glutes.', 'Core kept at the same level; felt good.', 'Started lower to warm up, then built up.', 'No soreness reported from last time.'],
  senior: ['Balance work with the chair nearby.', 'Walked the full lap without stopping.', 'Added light dumbbells for arms.', 'Sit-to-stand without using hands today.'],
};

/* ---------------- building the story ---------------- */

interface SlotRow {
  id: string;
  key: string;
  def: SlotDef;
  weekday: number;
}

function slotRows(): SlotRow[] {
  const rows: SlotRow[] = [];
  let i = 0;
  for (const def of TIMETABLE) {
    for (const d of def.days) {
      i++;
      rows.push({ id: uid(1000 + i), key: `${def.studio}|${def.offering}|${d}|${def.time}`, def, weekday: d });
    }
  }
  return rows;
}

type Booking = {
  id: string;
  gym_id: string;
  slot_id: string;
  member_id: string;
  session_date: string;
  starts_at: string;
  status: string;
  pack_id: string | null;
  booked_by: string;
  ems_intensity: number | null;
  pain_before: number | null;
  pain_after: number | null;
  trainer_note: string | null;
  marked_by: string | null;
  marked_at: string | null;
  cancelled_at: string | null;
  created_at: string;
};

function buildStory(today: string) {
  const slots = slotRows();
  const bySlot = new Map(slots.map((s) => [s.key, s]));
  const nowIso = new Date().toISOString();
  const bookings: Booking[] = [];
  const packs: Record<string, unknown>[] = [];
  let bookingN = 0;
  let packN = 0;

  for (const m of MEMBERS) {
    const rand = rng(m.n * 7919);
    const memberId = uid(m.n);
    const mine: (Booking & { kind: string; offering: OfferingKey })[] = [];
    const start = addDays(today, -m.weeks * 7);
    for (const plan of m.plan) {
      const studio = plan.studio ?? m.studio;
      const offering = OFFERINGS[plan.offering];
      const sessions: string[] = [];
      for (let d = start; d <= addDays(today, 9); d = addDays(d, 1)) {
        if (plan.days.includes(weekday(d))) sessions.push(d);
      }
      const total = sessions.filter((d) => d < today).length || 1;
      let pastIndex = 0;
      let waitlisted = false;
      for (const d of sessions) {
        const slot = bySlot.get(`${studio}|${plan.offering}|${weekday(d)}|${plan.time}`);
        if (!slot) throw new Error(`No slot for ${m.name}: ${studio} ${plan.offering} ${weekday(d)} ${plan.time}`);
        const starts = at(d, plan.time);
        const past = starts < nowIso;
        if (plan.quietDays && d > addDays(today, -plan.quietDays)) continue;
        if (plan.waitlistNext && (past || waitlisted)) continue;
        const trainerId = uid(STAFF[slot.def.trainer].n);
        let status = 'booked';
        let cancelledAt: string | null = null;
        const b: Booking = {
          id: uid(100000 + ++bookingN), gym_id: GYM_ID, slot_id: slot.id, member_id: memberId, session_date: d, starts_at: starts,
          status, pack_id: null, booked_by: m.bookedByDesk ? uid(STAFF.harihara.n) : memberId,
          ems_intensity: null, pain_before: null, pain_after: null, trainer_note: null, marked_by: null, marked_at: null, cancelled_at: null,
          created_at: new Date(Date.parse(starts) - (2 + Math.floor(rand() * 4)) * DAY).toISOString(),
        };
        if (plan.waitlistNext) {
          status = 'waitlist';
          waitlisted = true;
          b.created_at = new Date(Date.now() - 3 * 3600_000).toISOString();
        } else if (past) {
          const r = rand();
          const recent = d > addDays(today, -28);
          if (m.noShows && recent && r < 0.35) status = 'no_show';
          else if (r < 0.06) status = 'cancelled';
          else if (r < 0.09) status = 'late_cancel';
          else if (r < 0.12) status = 'no_show';
          else status = 'attended';
          if (status === 'cancelled' || status === 'late_cancel') {
            cancelledAt = new Date(Date.parse(starts) - (status === 'late_cancel' ? 5 : 40) * 3600_000).toISOString();
          }
          if (status === 'attended') {
            const progress = Math.min(1, pastIndex / total);
            if (offering.kind === 'ems' && m.intensity) b.ems_intensity = Math.round(m.intensity[0] + (m.intensity[1] - m.intensity[0]) * progress + (rand() * 4 - 2));
            if (offering.kind === 'rehab' && m.pain) {
              b.pain_before = Math.max(0, Math.min(10, Math.round(m.pain[0] + (m.pain[1] - m.pain[0]) * progress + (rand() < 0.2 ? 1 : 0))));
              b.pain_after = Math.max(0, b.pain_before - 1 - (rand() < 0.5 ? 1 : 0));
            }
            if (rand() < 0.35) b.trainer_note = NOTES[offering.kind][Math.floor(rand() * NOTES[offering.kind].length)];
            b.marked_by = trainerId;
            b.marked_at = plusMin(starts, offering.duration);
          }
          pastIndex++;
        }
        b.status = status;
        b.cancelled_at = cancelledAt;
        mine.push({ ...b, kind: offering.kind, offering: plan.offering });
      }
    }

    // Packs: the current pack holds the latest sessions, with exactly `left` remaining; anything
    // before it came out of an earlier pack that is now used up.
    const consuming = (b: Booking) => ['attended', 'no_show', 'late_cancel', 'booked'].includes(b.status);
    for (const p of m.packs) {
      const expires = addDays(today, p.expiresIn);
      const relevant = mine
        .filter((b) => (p.offering == null || b.offering === p.offering) && consuming(b) && b.session_date <= expires)
        .filter((b) => p.coversUpcoming !== false || b.starts_at < nowIso)
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
      const take = Math.max(0, Math.min(p.size - p.left, relevant.length));
      const size = take + p.left;
      const current = relevant.slice(relevant.length - take);
      const earlier = relevant.slice(0, relevant.length - take).filter((b) => b.starts_at < nowIso);
      const currentStart = current[0]?.session_date ?? addDays(today, -7);
      const packId = uid(500000 + ++packN);
      packs.push({
        id: packId, gym_id: GYM_ID, member_id: memberId, offering_id: p.offering ? OFFERINGS[p.offering].id : null, name: p.name,
        sessions_total: size, starts_on: currentStart < expires ? currentStart : addDays(expires, -30), expires_on: expires,
        created_by: uid(STAFF.harihara.n), created_at: at(currentStart < expires ? currentStart : addDays(expires, -30), '09:00'),
      });
      for (const b of current) b.pack_id = packId;
      if (earlier.length) {
        const oldId = uid(500000 + ++packN);
        const oldStart = earlier[0].session_date;
        const oldEnd = addDays(currentStart, -1) >= oldStart ? addDays(currentStart, -1) : oldStart;
        packs.push({
          id: oldId, gym_id: GYM_ID, member_id: memberId, offering_id: p.offering ? OFFERINGS[p.offering].id : null, name: p.name,
          sessions_total: earlier.length, starts_on: oldStart, expires_on: oldEnd, created_by: uid(STAFF.harihara.n), created_at: at(oldStart, '09:00'),
        });
        for (const b of earlier) b.pack_id = oldId;
      }
    }
    for (const b of mine) {
      const { kind: _k, offering: _o, ...row } = b;
      bookings.push(row);
    }
  }
  return { slots, bookings, packs };
}

/* ---------------- accounts ---------------- */

async function ensureAccounts(db: SupabaseClient) {
  const pw = password();
  const people = [
    ...Object.values(STAFF).map((s) => ({ id: uid(s.n), email: staffEmail(s.username), name: s.name })),
    ...MEMBERS.map((m) => ({ id: uid(m.n), email: memberEmail(m.n), name: m.name })),
  ];
  for (const p of people) {
    const { data: found } = await db.auth.admin.getUserById(p.id);
    const { error } = found?.user
      ? await db.auth.admin.updateUserById(p.id, { email: p.email, password: pw, email_confirm: true, user_metadata: { name: p.name } })
      : await db.auth.admin.createUser({ id: p.id, email: p.email, password: pw, email_confirm: true, user_metadata: { name: p.name } });
    if (error) throw new Error(`demo account ${p.email}: ${error.message}`);
  }
}

async function check<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

async function insertAll(db: SupabaseClient, table: string, rows: Record<string, unknown>[]) {
  for (let i = 0; i < rows.length; i += 400) await check(db.from(table).insert(rows.slice(i, i + 400)), `insert ${table}`);
}

/* ---------------- reset ---------------- */

async function reset(db: SupabaseClient) {
  const today = todayKey();
  const staffIds = Object.values(STAFF).map((s) => uid(s.n));
  const memberIds = MEMBERS.map((m) => uid(m.n));
  const known = new Set([...staffIds, ...memberIds]);

  // Logo: uploaded once, kept across resets.
  const logoPath = `${GYM_ID}/mmf-logo.png`;
  const { data: existing } = await db.storage.from('gym-assets').list(GYM_ID);
  if (!existing?.some((f) => f.name === 'mmf-logo.png')) {
    const bytes = Uint8Array.from(atob(LOGO_PNG_BASE64), (c) => c.charCodeAt(0));
    await db.storage.from('gym-assets').upload(logoPath, bytes, { contentType: 'image/png', upsert: true, cacheControl: '31536000' });
  }
  const logoUrl = db.storage.from('gym-assets').getPublicUrl(logoPath).data.publicUrl;

  await check(
    db.from('gyms').upsert({
      id: GYM_ID,
      name: 'Mixed Movement Fitness',
      join_code: CODE,
      city: 'Bengaluru',
      branding: { primary: '#1E7BC9', secondary: '#D2F509', appearance: 'dark', logo_url: logoUrl, welcome: 'Expert coaching in Indiranagar and Vijayanagar. Book your sessions and see your progress.' },
      features: {
        modules: ['booking', 'assessments', 'trainer', 'gym', 'habits', 'water', 'measurements', 'wearables'],
        booking: { cancelHours: 24, lateCancelUses: true, bookAheadDays: 14, emsGapHours: 48, requireEmsClearance: true, timezone: 'Asia/Kolkata' },
      },
      trainers_see_all: true,
      privacy_contact: 'blr.mmf@gmail.com',
      suspended: false,
      is_demo: true,
    }),
    'gym',
  );

  // Anyone a visitor added (members who joined with the demo link, trainers created during a pitch).
  const people = await check(db.from('profiles').select('id').eq('gym_id', GYM_ID), 'people');
  for (const p of (people ?? []) as { id: string }[]) if (!known.has(p.id)) await db.auth.admin.deleteUser(p.id).catch(() => {});

  for (const table of ['bookings', 'packs', 'assessments', 'leads', 'posts', 'programs', 'slots', 'offerings', 'studios']) {
    await check(db.from(table).delete().eq('gym_id', GYM_ID), `clear ${table}`);
  }
  for (const table of ['messages', 'checkins', 'coach_targets', 'trainer_notes', 'health_profiles', 'member_rows', 'member_summaries', 'post_rsvps']) {
    await check(db.from(table).delete().in('member_id', memberIds), `clear ${table}`);
  }

  await check(
    db.from('profiles').upsert([
      ...Object.values(STAFF).map((s) => ({ id: uid(s.n), gym_id: GYM_ID, role: s.role, display_name: s.name, username: s.username, viewing_gym: null })),
      ...MEMBERS.map((m) => ({ id: uid(m.n), gym_id: GYM_ID, role: 'member', display_name: m.name, username: null, viewing_gym: null })),
    ]),
    'profiles',
  );

  await insertAll(db, 'studios', Object.values(STUDIOS).map((s) => ({ id: s.id, gym_id: GYM_ID, name: s.name, address: s.address, phone: s.phone, position: s.position })));
  await insertAll(db, 'offerings', Object.values(OFFERINGS).map((o) => ({ id: o.id, gym_id: GYM_ID, name: o.name, kind: o.kind, description: o.description, duration_min: o.duration, capacity: o.capacity, position: o.position })));
  const { slots, bookings, packs } = buildStory(today);
  const long = new Date(Date.now() - 200 * DAY).toISOString();
  await insertAll(db, 'slots', slots.map((s) => ({ id: s.id, gym_id: GYM_ID, studio_id: STUDIOS[s.def.studio].id, offering_id: OFFERINGS[s.def.offering].id, trainer_id: uid(STAFF[s.def.trainer].n), weekday: s.weekday, start_time: s.def.time, capacity: s.def.capacity ?? null, created_at: long })));

  await check(
    db.from('members').upsert(
      MEMBERS.map((m) => ({
        member_id: uid(m.n), trainer_id: uid(STAFF[m.trainer].n), studio_id: STUDIOS[m.studio].id, shared: ['nutrition', 'body', 'training', 'recovery', 'habits'],
        backup_all: true, leaderboard: !!m.board, board_name: m.board ?? null, joined_at: at(addDays(today, -m.weeks * 7 - 2), '10:00'),
        last_sync_at: new Date(Date.now() - (m.n % 5) * 3600_000).toISOString(), feed_seen_at: null,
      })),
    ),
    'members',
  );

  await insertAll(db, 'packs', packs);
  await insertAll(db, 'bookings', bookings as unknown as Record<string, unknown>[]);

  await insertAll(
    db,
    'health_profiles',
    MEMBERS.filter((m) => m.health).map((m) => ({
      member_id: uid(m.n), conditions: m.health!.conditions, injuries: m.health!.injuries ?? null, mobility_aid: m.health!.aid ?? 'none',
      emergency_name: m.health!.emergency?.[0] ?? null, emergency_phone: m.health!.emergency?.[1] ?? null, doctor_cleared: !!m.health!.doctor,
      ems_cleared_on: m.health!.ems ? addDays(today, -m.weeks * 7) : null, ems_cleared_by: m.health!.ems ? uid(STAFF.simran.n) : null,
    })),
  );

  await insertAll(
    db,
    'assessments',
    MEMBERS.flatMap((m) =>
      (m.assessments ?? []).map((a, i) => ({
        id: uid(600000 + m.n * 10 + i), gym_id: GYM_ID, member_id: uid(m.n), author_id: uid(STAFF[m.trainer].n), taken_on: addDays(today, -a.weeksAgo * 7),
        template: a.template, scores: a.scores, notes: a.notes ?? null, summary: a.summary ?? null, shared: true,
        created_at: at(addDays(today, -a.weeksAgo * 7), '12:00'),
      })),
    ),
  );

  await seedConversations(db, today);
  await seedMemberApps(db, today, bookings);
  await check(db.from('gyms').update({ demo_reset_at: new Date().toISOString() }).eq('id', GYM_ID), 'reset time');
}

async function seedConversations(db: SupabaseClient, today: string) {
  const H = uid(STAFF.harihara.n);
  const K = uid(STAFF.kushal.n);
  const S = uid(STAFF.simran.n);
  const J = uid(STAFF.sanjay.n);
  const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
  const nextDay = (dow: number, from = today) => {
    let d = addDays(from, 1);
    while (weekday(d) !== dow) d = addDays(d, 1);
    return d;
  };
  const month = today.slice(0, 7);
  const monthEnd = addDays(`${String(Number(today.slice(0, 4)) + (today.slice(5, 7) === '12' ? 1 : 0))}-${today.slice(5, 7) === '12' ? '01' : String(Number(today.slice(5, 7)) + 1).padStart(2, '0')}-01`, -1);

  const posts = [
    { id: uid(700001), gym_id: GYM_ID, author_id: H, kind: 'event', title: 'Myofascial release workshop', body: 'Injury prevention with foam rollers and trigger-point work. Open to all members; bring a water bottle.', starts_at: at(nextDay(3), '18:30'), ends_at: at(nextDay(3), '19:30'), location: 'Indiranagar studio', pinned: true, created_at: ago(30) },
    { id: uid(700002), gym_id: GYM_ID, author_id: H, kind: 'competition', title: 'Consistency challenge', body: 'Most sessions this month wins a free week of EMS. Turn on the leaderboard in the app to take part.', starts_at: at(`${month}-01`, '00:00'), ends_at: at(monthEnd, '23:59'), metric: 'sessions', pinned: false, created_at: ago(24 * 9) },
    { id: uid(700003), gym_id: GYM_ID, author_id: J, kind: 'event', title: 'Nutrition & lifestyle session', body: 'Simple habits that make your training count: protein, sleep and eating out. 45 minutes, with Q&A.', starts_at: at(nextDay(6), '11:00'), ends_at: at(nextDay(6), '11:45'), location: 'Vijayanagar studio', pinned: false, created_at: ago(50) },
    { id: uid(700004), gym_id: GYM_ID, author_id: S, kind: 'news', title: 'Evening EMS slots are open', body: '6 PM and 7 PM EMS sessions at Indiranagar, Monday to Friday. Book them in the app.', pinned: false, created_at: ago(24 * 4) },
  ];
  await insertAll(db, 'posts', posts);
  await insertAll(db, 'post_rsvps', [101, 103, 110, 113, 106, 108].map((n) => ({ post_id: uid(700001), member_id: uid(n), created_at: ago(20 - (n % 7)) })).concat([111, 116, 107].map((n) => ({ post_id: uid(700003), member_id: uid(n), created_at: ago(10) }))));

  const msg = (member: number, sender: string, body: string, hours: number, read: boolean) => ({ member_id: uid(member), sender_id: sender, body, created_at: ago(hours), read_at: read ? ago(hours - 0.5) : null });
  await insertAll(db, 'messages', [
    msg(101, uid(101), 'Can we work on deadlift form on Friday?', 50, true),
    msg(101, H, 'Yes. We’ll start with hip hinge drills and build up from there.', 49, true),
    msg(101, uid(101), 'My PT pack is almost done. Can I renew for 12 more sessions?', 3, false),
    msg(115, uid(115), 'Karthik here, booking for amma. Can she move Friday’s session to Saturday this week?', 5, false),
    msg(111, uid(111), 'Knee felt great after Wednesday’s session!', 26, true),
    msg(111, J, 'Brilliant. We’ll add step-downs on Friday.', 25, true),
    msg(110, H, 'Remember the walking routine on non-session days: 20 minutes, easy pace.', 70, true),
  ]);

  await insertAll(db, 'trainer_notes', [
    { member_id: uid(110), author_id: H, body: 'Avoid loaded spinal flexion until pain on movement stays under 3. Progress bird-dog to dead bug.', pinned: true, created_at: ago(24 * 20) },
    { member_id: uid(115), author_id: S, body: 'Uses a cane on stairs. Keep a chair within reach for all balance work.', pinned: true, created_at: ago(24 * 60) },
    { member_id: uid(112), author_id: H, body: 'Physio at Manipal twice a month; share progress before each visit.', pinned: false, created_at: ago(24 * 15) },
    { member_id: uid(118), author_id: J, body: 'Osteoporosis: no jumping, no loaded twisting. Walker for the warm-up lap.', pinned: true, created_at: ago(24 * 50) },
  ]);

  await insertAll(db, 'leads', [
    { gym_id: GYM_ID, studio_id: STUDIOS.ind.id, offering_id: OFFERINGS.ems.id, name: 'Neha Bhat', phone: '9000020001', preferred_time: 'Weekday evenings', message: 'I only have 30 minutes after work. Want to try EMS.', status: 'new', created_at: ago(2) },
    { gym_id: GYM_ID, studio_id: STUDIOS.vij.id, offering_id: OFFERINGS.rehab.id, name: 'Ravi Prasad', phone: '9000020002', preferred_time: 'Mornings', message: 'Knee pain after running for two months.', status: 'new', created_at: ago(20) },
    { gym_id: GYM_ID, studio_id: STUDIOS.ind.id, offering_id: OFFERINGS.senior.id, name: 'Anand Murthy', phone: '9000020003', preferred_time: '10 AM', message: 'For my father, 74. He has had two falls this year.', status: 'contacted', handled_by: H, created_at: ago(52) },
    { gym_id: GYM_ID, studio_id: STUDIOS.ind.id, offering_id: OFFERINGS.group.id, name: 'Tanvi Joshi', phone: '9000020004', preferred_time: 'After 6 PM', message: 'Want to join an evening batch with a friend.', status: 'trial_booked', handled_by: K, created_at: ago(96) },
  ]);
}

/** What the demo member's app holds: profile, goal, weigh-ins and habits, as the app syncs them. */
async function seedMemberApps(db: SupabaseClient, today: string, bookings: Booking[]) {
  const rows: Record<string, unknown>[] = [];
  const summaries: Record<string, unknown>[] = [];
  const nowIso = new Date().toISOString();
  for (const m of MEMBERS) {
    const memberId = uid(m.n);
    const start = addDays(today, -Math.max(m.weeks, 1) * 7);
    const startIso = at(start, '08:00');
    const birth = `${Number(today.slice(0, 4)) - m.age}-06-15`;
    const row = (tbl: string, id: string, data: Record<string, unknown>) => rows.push({ member_id: memberId, tbl, id, data: { ...data, id, updated_at: data.updated_at ?? startIso }, updated_at: data.updated_at ?? startIso, deleted: false });
    row('profile', `profile-${m.n}`, { name: m.name, sex: m.sex, birth_date: birth, height_cm: m.heightCm, activity: 'moderate', experience: m.weeks > 8 ? 'intermediate' : 'beginner', body_fat_pct: null, dietary_prefs: '[]', created_at: startIso });
    const goal = m.kg[1] < m.kg[0] - 0.5 ? 'cut' : 'maintain';
    row('phases', `phase-${m.n}`, { goal_type: goal, status: 'active', start_date: start, end_date: null, start_kg: m.kg[0], target_kg: goal === 'cut' ? Math.round(m.kg[0] * 0.91) : null, rate_pct_week: goal === 'cut' ? 0.5 : 0, overrides: '{}', created_at: startIso });
    const days: Record<string, unknown>[] = [];
    const rand = rng(m.n * 104729);
    const span = Math.max(m.weeks, 1) * 7;
    for (let i = span; i >= 0; i -= m.n === 101 ? 2 : 4) {
      const d = addDays(today, -i);
      const kg = Math.round((m.kg[0] + (m.kg[1] - m.kg[0]) * ((span - i) / span) + (rand() - 0.5) * 0.6) * 10) / 10;
      const iso = at(d, '07:05');
      row('weight_entries', `w-${m.n}-${d}`, { date_key: d, measured_at: iso, kg, source: 'manual', note: null, created_at: iso, updated_at: iso });
      days.push({ d, kg });
    }
    if (m.n === 101) {
      const habits = ['Protein with every meal', '8,000 steps', 'Sleep 7 hours'];
      habits.forEach((name, i) => row('habits', `habit-${i}`, { name, kind: 'manual', position: i, archived_at: null, created_at: startIso }));
      for (let i = 1; i <= 6; i++) {
        const d = addDays(today, -i);
        habits.forEach((_, h) => {
          if (rand() < 0.75) row('habit_logs', `hl-${h}-${d}`, { habit_id: `habit-${h}`, date_key: d, created_at: at(d, '21:00'), updated_at: at(d, '21:00') });
        });
      }
    }
    const attended = bookings.filter((b) => b.member_id === memberId && b.status === 'attended').map((b) => b.starts_at).sort();
    const last = attended.at(-1) ?? null;
    summaries.push({
      member_id: memberId,
      updated_at: nowIso,
      data: {
        v: 1, today, app: { version: 'demo', platform: 'web' }, lastActiveAt: last ?? nowIso,
        shared: ['nutrition', 'body', 'training', 'recovery', 'habits'],
        modules: ['booking', 'assessments', 'trainer', 'gym', 'habits', 'water', 'measurements', 'wearables'],
        profile: { name: m.name, sex: m.sex, age: m.age, heightCm: m.heightCm, experience: m.weeks > 8 ? 'intermediate' : 'beginner' },
        goal: null, targets: null,
        body: { currentKg: m.kg[1], latestKg: m.kg[1], weeklyChange: Math.round(((m.kg[1] - m.kg[0]) / Math.max(m.weeks, 1)) * 100) / 100, plannedWeeklyKg: goal === 'cut' ? -0.4 : 0, bodyFatPct: null },
        days: days.slice(-28),
      },
    });
  }
  await insertAll(db, 'member_rows', rows);
  await insertAll(db, 'member_summaries', summaries);
}

/* ---------------- the endpoint ---------------- */

async function signInAs(email: string) {
  const anon = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await anon.auth.signInWithPassword({ email, password: password() });
  if (error || !data.session) return null;
  return data.session;
}

serve(async (body, req) => {
  const db = admin();
  const action = str(body.action, 20);

  if (action === 'enter') {
    const role = str(body.role, 10);
    const persona = PERSONA[role];
    if (!persona) throw new Problem('Choose owner, trainer or member.');
    await limitByAddress(db, req, 'demo', 400);

    const { data: gym } = await db.from('gyms').select('id, demo_reset_at').eq('id', GYM_ID).maybeSingle();
    if (!gym) {
      await ensureAccounts(db);
      await reset(db);
    } else {
      // The first visit of the day puts the story back (claimed by one request at a time).
      const dayStart = new Date(`${todayKey()}T00:00:00+05:30`).toISOString();
      const { data: claimed } = await db.from('gyms').update({ demo_reset_at: new Date().toISOString() }).eq('id', GYM_ID).or(`demo_reset_at.is.null,demo_reset_at.lt.${dayStart}`).select('id');
      if (claimed?.length) await reset(db);
    }

    let session = await signInAs(persona.email);
    if (!session) {
      await ensureAccounts(db);
      session = await signInAs(persona.email);
    }
    if (!session) throw new Problem('The demo couldn’t sign in. Try again in a moment.', 503);
    return {
      code: CODE,
      role,
      name: persona.name,
      session: { access_token: session.access_token, refresh_token: session.refresh_token, expires_in: session.expires_in, user: { id: session.user.id, email: session.user.email } },
    };
  }

  if (action === 'reset') {
    const me = await caller(db, req);
    if (me.gym_id !== GYM_ID || (me.role !== 'owner' && me.role !== 'trainer' && !me.platform_admin)) throw new Problem('Only the demo’s staff can reset it.', 403);
    await reset(db);
    return { ok: true };
  }

  throw new Problem('Unknown action.');
});
