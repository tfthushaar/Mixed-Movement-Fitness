import { REASSESS_DAYS } from './assessments';
import type { Member } from './types';

/**
 * Warning signs on a member, from the numbers their app sends. Each trainer can tune the thresholds
 * in Settings, so the list matches how they coach.
 */
export interface Rules {
  inactiveDays: number;
  minLoggedDays: number;
  kcalOffPct: number;
  minProteinDays: number;
  lowReadiness: number;
  lowSleepH: number;
}

export const DEFAULT_RULES: Rules = { inactiveDays: 3, minLoggedDays: 4, kcalOffPct: 15, minProteinDays: 3, lowReadiness: 45, lowSleepH: 6 };

export type Severity = 'critical' | 'serious' | 'warning';

export interface Flag {
  id: string;
  label: string;
  severity: Severity;
}

const DAY = 86_400_000;

export function daysSince(iso: string | null, now = Date.now()): number | null {
  if (!iso) return null;
  return Math.floor((now - new Date(iso).getTime()) / DAY);
}

export function flagsFor(m: Member, rules: Rules = DEFAULT_RULES, now = Date.now(), emsProgrammes: string[] = []): Flag[] {
  const out: Flag[] = [];
  const s = m.summary;
  if (m.openCheckins > 0) out.push({ id: 'checkin', label: 'Check-in to answer', severity: 'serious' });
  if (m.unread > 0) out.push({ id: 'message', label: `${m.unread} unread message${m.unread > 1 ? 's' : ''}`, severity: 'serious' });
  // Members who train at the studio are judged by their sessions there, not by app activity.
  if (m.studio) return [...out, ...studioFlags(m, now, emsProgrammes)];
  if (!s) {
    out.push({ id: 'nodata', label: 'No data yet', severity: 'warning' });
    return out;
  }
  const idle = daysSince(s.lastActiveAt ?? m.link?.last_sync_at ?? null, now);
  if (idle == null || idle >= rules.inactiveDays) out.push({ id: 'inactive', label: idle == null ? 'Hasn’t logged yet' : `Quiet for ${idle} days`, severity: idle != null && idle >= rules.inactiveDays * 2 ? 'critical' : 'serious' });

  const n = s.nutrition;
  const t = s.targets;
  if (n && s.modules.includes('food')) {
    if (n.loggedDays7 < rules.minLoggedDays) out.push({ id: 'logging', label: `Logged food ${n.loggedDays7} of 7 days`, severity: 'warning' });
    else if (t && n.avgKcal7 != null && Math.abs(n.avgKcal7 - t.kcal) > (t.kcal * rules.kcalOffPct) / 100) {
      out.push({ id: 'kcal', label: `Calories ${n.avgKcal7 > t.kcal ? 'over' : 'under'} target`, severity: 'warning' });
    }
    if (n.loggedDays7 >= rules.minLoggedDays && n.proteinHit7 < rules.minProteinDays) out.push({ id: 'protein', label: `Protein hit ${n.proteinHit7} of 7 days`, severity: 'warning' });
  }

  const tr = s.training;
  const planned = m.coachTargets?.sessions_per_week ?? tr?.plannedPerWeek ?? 0;
  if (tr && planned > 0 && tr.sessions7 < planned - 1) out.push({ id: 'sessions', label: `${tr.sessions7} of ${planned} sessions this week`, severity: 'warning' });

  const b = s.body;
  if (b && b.weeklyChange != null && b.plannedWeeklyKg != null && b.plannedWeeklyKg !== 0) {
    const wrongWay = Math.sign(b.weeklyChange) === -Math.sign(b.plannedWeeklyKg) && Math.abs(b.weeklyChange) >= 0.15;
    if (wrongWay) out.push({ id: 'weight', label: `Weight moving the wrong way`, severity: 'serious' });
  }

  const r = s.recovery;
  if (r?.readinessAvg7 != null && r.readinessAvg7 < rules.lowReadiness) out.push({ id: 'readiness', label: `Low readiness (${r.readinessAvg7})`, severity: 'warning' });
  if (r?.sleepAvg7 != null && r.sleepAvg7 < rules.lowSleepH) out.push({ id: 'sleep', label: `Sleeping ${r.sleepAvg7} h`, severity: 'warning' });
  return out;
}

const WEIGHT: Record<Severity, number> = { critical: 3, serious: 2, warning: 1 };

/** How much a member needs attention: a sort key, most urgent first. */
export const urgency = (flags: Flag[]) => flags.reduce((sum, f) => sum + WEIGHT[f.severity], 0);

/** Warning signs from the studio: sessions, packs, assessments, EMS clearance and pain. */
export function studioFlags(m: Pick<Member, 'studio' | 'link'>, now = Date.now(), emsProgrammes: string[] = []): Flag[] {
  const o = m.studio;
  if (!o) return [];
  const out: Flag[] = [];
  const training = o.attended_28 > 0 || o.booked_upcoming > 0;
  if (!o.has_active_pack && training) out.push({ id: 'nopack', label: 'No active pack', severity: 'serious' });
  else if (o.has_active_pack && o.sessions_left <= 2) out.push({ id: 'packlow', label: o.sessions_left === 0 ? 'Pack used up' : `${o.sessions_left} session${o.sessions_left === 1 ? '' : 's'} left`, severity: o.sessions_left === 0 ? 'serious' : 'warning' });
  const ends = daysSince(o.pack_expires_on, now);
  if (o.pack_expires_on && ends != null && ends >= -7 && ends <= 0 && o.sessions_left > 0) out.push({ id: 'packends', label: ends === 0 ? 'Pack ends today' : `Pack ends in ${-ends} day${ends === -1 ? '' : 's'}`, severity: 'warning' });

  const idle = daysSince(o.last_attended, now);
  if (o.booked_upcoming === 0 && idle != null && idle >= 10) out.push({ id: 'nosession', label: `No session in ${idle} days`, severity: idle >= 21 ? 'critical' : 'serious' });
  else if (o.booked_upcoming === 0 && o.last_attended == null && m.link) out.push({ id: 'nobooking', label: 'No session booked yet', severity: 'warning' });
  if (o.no_shows_28 >= 2) out.push({ id: 'noshows', label: `${o.no_shows_28} no-shows this month`, severity: 'warning' });
  if (o.pain_last != null && o.pain_last >= 7) out.push({ id: 'pain', label: `Pain ${o.pain_last}/10 last session`, severity: 'serious' });

  const sinceAssessed = daysSince(o.last_assessment, now);
  if (o.last_assessment == null) out.push({ id: 'assess', label: 'No assessment yet', severity: 'warning' });
  else if (sinceAssessed != null && sinceAssessed >= REASSESS_DAYS) out.push({ id: 'reassess', label: 'Re-assessment due', severity: 'warning' });

  const wantsEms = o.programmes.some((p) => emsProgrammes.includes(p));
  if (wantsEms && !o.ems_cleared) out.push({ id: 'ems', label: 'EMS clearance needed', severity: 'serious' });
  return out;
}
