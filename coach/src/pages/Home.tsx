import { CalendarDays, ChevronRight, MessageCircle, Sparkles, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { go, useApp, type MemberView } from '../lib/app';
import { ai } from '../lib/data';
import { daysSince } from '../lib/flags';
import { addDays, num, shortDate, todayKey } from '../lib/format';
import { joinLink } from '../lib/supabase';
import { clock, conditionLabel, loadBookings, loadLeads, loadSchedule, loadStats, whatsapp, type Booking, type Lead, type Session, type StudioStats } from '../lib/studio';
import { ShareLink } from '../ui/share';
import { Avatar, Button, Card, Empty, Loading, PageHead, Stat, StatusBadge } from '../ui/ui';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const hourLabel = (h: number) => `${((h + 11) % 12) + 1} ${h >= 12 ? 'PM' : 'AM'}`;
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** The figures AI needs to rank members, with a first name only. */
function compact(m: MemberView) {
  const s = m.summary;
  const o = m.studio;
  return {
    id: m.profile.id,
    name: m.name.split(' ')[0],
    flags: m.flags.map((f) => f.label),
    programmes: o?.programmes,
    sessionsLeft: o?.has_active_pack ? o.sessions_left : null,
    attendedLast28Days: o?.attended_28,
    daysSinceLastSession: daysSince(o?.last_attended ?? null),
    nextSession: o?.next_session,
    goal: s?.goal?.title,
    weeklyChangeKg: s?.body?.weeklyChange,
  };
}

interface Priority {
  id: string;
  name: string;
  reason: string;
  action: string;
}

const RENEWAL = ['nopack', 'packlow', 'packends'];

/** Fill by weekday and hour, darker where more places were booked. */
function FillGrid({ stats }: { stats: StudioStats }) {
  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => stats.grid.some((g) => g.weekday === d));
  const hours = [...new Set(stats.grid.map((g) => g.hour))].sort((a, b) => a - b);
  const cell = (d: number, h: number) => stats.grid.find((g) => g.weekday === d && g.hour === h);
  if (!days.length) return <p className="small muted">No sessions in this period.</p>;
  return (
    <div>
      <div className="heat" style={{ gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))` }} role="table" aria-label="Share of places booked by day and time, last 4 weeks">
        <span />
        {days.map((d) => (
          <span key={d} className="lab" style={{ justifyContent: 'center' }} role="columnheader">
            {WEEKDAY[d]}
          </span>
        ))}
        {hours.map((h) => (
          <div key={h} style={{ display: 'contents' }} role="row">
            <span className="lab" role="rowheader">
              {hourLabel(h)}
            </span>
            {days.map((d) => {
              const c = cell(d, h);
              if (!c) return <span key={d} className="cell" role="cell" aria-label={`${WEEKDAY[d]} ${hourLabel(h)}: no session`} />;
              const fill = c.places ? c.taken / c.places : 0;
              return (
                <span
                  key={d}
                  className="cell"
                  role="cell"
                  title={`${WEEKDAY[d]} ${hourLabel(h)}: ${pct(c.taken, c.places)}% of ${c.places} places booked`}
                  aria-label={`${WEEKDAY[d]} ${hourLabel(h)}: ${pct(c.taken, c.places)}% booked`}
                  style={{ background: `color-mix(in srgb, var(--text) ${Math.round(6 + fill * 80)}%, transparent)`, color: fill > 0.5 ? 'var(--bg)' : 'var(--text)' }}
                >
                  {pct(c.taken, c.places)}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <div className="tiny faint" style={{ marginTop: 6 }}>
        Share of places booked (%), last 4 weeks. Darker is fuller.
      </div>
    </div>
  );
}

export default function Home() {
  const { me, gym, members, studios, loading, isOwner } = useApp();
  const today = todayKey();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [month, setMonth] = useState<StudioStats | null>(null);
  const [week, setWeek] = useState<StudioStats | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [plan, setPlan] = useState<{ summary: string; people: Priority[] } | null>(null);
  const [prep, setPrep] = useState<{ headline: string; sessions: { time: string; programme: string; notes: { name: string; note: string }[] }[] } | null>(null);
  const [pulse, setPulse] = useState<{ headline: string; insights: { title: string; detail: string; action: string }[] } | null>(null);
  const [thinking, setThinking] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const studioOn = studios.length > 0;

  useEffect(() => {
    if (!studioOn) return;
    const monday = addDays(today, -((new Date(`${today}T00:00:00`).getDay() + 6) % 7));
    Promise.all([
      loadSchedule(today, today),
      loadBookings(today, today),
      loadStats(addDays(today, -28), addDays(today, -1)),
      loadStats(monday, addDays(monday, 6)),
      loadLeads().catch(() => [] as Lead[]),
    ]).then(
      ([s, b, m, w, l]) => {
        setSessions(s);
        setBookings(b);
        setMonth(m);
        setWeek(w);
        setLeads(l);
      },
      () => setSessions([]),
    );
  }, [today, studioOn]);

  const mine = isOwner ? members : members.filter((m) => !m.link?.trainer_id || m.link.trainer_id === me.id);
  const needs = useMemo(() => [...mine].filter((m) => m.urgency > 0).sort((a, b) => b.urgency - a.urgency), [mine]);
  const renewals = useMemo(() => members.filter((m) => m.flags.some((f) => RENEWAL.includes(f.id))).sort((a, b) => (a.studio?.sessions_left ?? 0) - (b.studio?.sessions_left ?? 0)), [members]);
  const checkins = mine.reduce((n, m) => n + m.openCheckins, 0);
  const unread = mine.reduce((n, m) => n + m.unread, 0);
  const myToday = (sessions ?? []).filter((s) => isOwner || s.trainer_id === me.id);
  const todayBooked = myToday.reduce((n, s) => n + s.booked, 0);
  const todayPlaces = myToday.reduce((n, s) => n + s.capacity, 0);
  const newLeads = leads.filter((l) => l.status === 'new');
  const byId = useMemo(() => new Map(members.map((m) => [m.profile.id, m])), [members]);

  if (loading) return <Loading />;
  if (!gym) return null;

  const ask = async <T,>(key: string, task: Parameters<typeof ai>[0], input: Record<string, unknown>, set: (r: T) => void) => {
    setThinking(key);
    setAiError(null);
    try {
      set(await ai<T>(task, input));
    } catch (e) {
      setAiError(e instanceof Error ? e.message : 'AI couldn’t answer.');
    } finally {
      setThinking(null);
    }
  };

  const suggest = () =>
    ask<{ summary: string; people: Priority[] }>('who', 'priorities', { members: mine.slice(0, 80).map(compact) }, (r) =>
      setPlan({ summary: r.summary ?? '', people: (r.people ?? []).filter((p) => mine.some((m) => m.profile.id === p.id)) }),
    );

  const prepDay = () =>
    ask<NonNullable<typeof prep>>(
      'prep',
      'day_prep',
      {
        sessions: myToday.map((s) => ({
          time: clock(s.starts_at),
          programme: s.offering_name,
          kind: s.kind,
          studio: s.studio_name,
          people: bookings
            .filter((b) => b.slot_id === s.slot_id && (b.status === 'booked' || b.status === 'attended'))
            .map((b) => {
              const m = byId.get(b.member_id);
              const o = m?.studio;
              return {
                name: m?.name.split(' ')[0] ?? 'Member',
                firstSession: o ? o.last_attended == null : false,
                conditions: o?.conditions.map(conditionLabel) ?? [],
                walkingAid: o?.mobility_aid !== 'none' ? o?.mobility_aid : null,
                painLastSession: o?.pain_last ?? null,
                sessionsLeftInPack: o?.has_active_pack ? o.sessions_left : null,
                // EMS clearance only matters in an EMS session; elsewhere it misleads the model into EMS advice.
                ...(s.kind === 'ems' ? { emsCleared: o?.ems_cleared ?? false } : {}),
                flags: m?.flags.filter((f) => s.kind === 'ems' || f.id !== 'ems').map((f) => f.label) ?? [],
              };
            }),
        })),
      },
      setPrep,
    );

  const studioPulse = () => {
    if (!month || !week) return;
    const cells = month.grid.filter((g) => g.places > 0).map((g) => ({ when: `${WEEKDAY[g.weekday]} ${hourLabel(g.hour)}`, fillPct: pct(g.taken, g.places), placesOver28Days: g.places }));
    const sorted = [...cells].sort((a, b) => a.fillPct - b.fillPct);
    return ask<NonNullable<typeof pulse>>(
      'pulse',
      'studio_pulse',
      {
        stats: {
          last28Days: { sessions: month.sessions, places: month.places, booked: month.taken, attended: month.attended, attendancePct: pct(month.attended, month.due), noShows: month.no_show, lateCancels: month.late_cancel, waitlisted: month.waitlist },
          thisWeek: { places: week.places, booked: week.taken, fillPct: pct(week.taken, week.places), waitlisted: week.waitlist },
          emptiestBatchTimesLast28Days: sorted.slice(0, 5),
          fullestBatchTimesLast28Days: sorted.slice(-5).reverse(),
          programmes: month.by_offering.map((o) => ({ name: o.name, sessions: o.sessions, fillPct: pct(o.taken, o.places), attended: o.attended, noShows: o.no_show })),
          trainers: month.by_trainer.map((t) => ({ name: t.name, sessions: t.sessions, attended: t.attended })),
          studios: month.by_studio.map((s) => ({ name: s.name, fillPct: pct(s.taken, s.places), attended: s.attended })),
          renewalsDue: renewals.slice(0, 12).map((m) => ({ name: m.name, sessionsLeft: m.studio?.sessions_left, packEnds: m.studio?.pack_expires_on, flags: m.flags.filter((f) => RENEWAL.includes(f.id)).map((f) => f.label) })),
          drifting: members.filter((m) => m.flags.some((f) => f.id === 'nosession')).map((m) => ({ name: m.name, flag: m.flags.find((f) => f.id === 'nosession')?.label })),
          trialRequestsWaiting: newLeads.length,
        },
      },
      setPulse,
    );
  };

  return (
    <>
      <PageHead eyebrow={`${greeting()}, ${me.display_name.split(' ')[0]}`} title={gym.name} />
      <div className="grid tiles" style={{ marginBottom: 'var(--gap)' }}>
        {studioOn && <Stat label={isOwner ? 'Today at the studio' : 'Your sessions today'} value={sessions ? num(myToday.length) : '…'} delta={sessions ? `${todayBooked} of ${todayPlaces} places booked` : undefined} />}
        {studioOn && isOwner && <Stat label="Booked this week" value={week ? `${pct(week.taken, week.places)}%` : '…'} delta={week ? `${week.taken} of ${week.places} places${week.waitlist ? ` · ${week.waitlist} waiting` : ''}` : undefined} />}
        {studioOn && isOwner && <Stat label="Attendance, 4 weeks" value={month ? `${pct(month.attended, month.due)}%` : '…'} delta={month ? `${month.no_show} no-shows · ${month.late_cancel} late cancels` : undefined} />}
        {studioOn && isOwner && <Stat label="Renewals due" value={num(renewals.length)} delta="packs nearly used up or ending" />}
        {studioOn && isOwner && <Stat label="Trial requests" value={num(newLeads.length)} delta={leads.length ? `${leads.length} in all` : undefined} />}
        {!isOwner && <Stat label="Need attention" value={num(needs.length)} />}
        {!isOwner && <Stat label="Unread messages" value={num(unread)} />}
        {!studioOn && <Stat label="Members" value={num(mine.length)} />}
        {!studioOn && <Stat label="Check-ins to answer" value={num(checkins)} />}
      </div>
      {aiError && <p className="error small">{aiError}</p>}

      <div className="split">
        <div className="stack">
          {studioOn && isOwner && (
            <Card
              title="This week, in short"
              action={
                <Button size="sm" variant="secondary" icon={Sparkles} loading={thinking === 'pulse'} disabled={!month} onClick={studioPulse}>
                  {pulse ? 'Refresh' : 'What should I do?'}
                </Button>
              }
            >
              {pulse ? (
                <div className="stack tight">
                  <div className="strong">{pulse.headline}</div>
                  <ol style={{ margin: 0, paddingLeft: 18 }}>
                    {pulse.insights.map((x, i) => (
                      <li key={i} style={{ margin: '8px 0' }}>
                        <span className="strong">{x.title}. </span>
                        {x.detail} <span className="muted">{x.action}</span>
                      </li>
                    ))}
                  </ol>
                  <div className="tiny faint">Written by AI from your studio’s numbers. Check before acting.</div>
                </div>
              ) : (
                <p className="small muted" style={{ margin: 0 }}>
                  Empty batches to fill, renewals with money at stake, members drifting away: the four things most worth your time this week.
                </p>
              )}
            </Card>
          )}

          {studioOn && (
            <Card
              title={isOwner ? 'Today' : 'Your day'}
              action={
                <div className="row" style={{ gap: 6 }}>
                  <Button size="sm" variant="secondary" icon={Sparkles} loading={thinking === 'prep'} disabled={!myToday.length} onClick={prepDay}>
                    Prep with AI
                  </Button>
                  <Button size="sm" variant="ghost" icon={CalendarDays} onClick={() => go('schedule')}>
                    Schedule
                  </Button>
                </div>
              }
              flush
            >
              {prep && (
                <div className="notice" style={{ margin: '0 var(--pad) 12px' }}>
                  <div className="small strong" style={{ marginBottom: 4 }}>
                    {prep.headline}
                  </div>
                  {prep.sessions
                    .filter((s) => s.notes?.length)
                    .map((s, i) => (
                      <div key={i} className="small" style={{ marginTop: 6 }}>
                        <span className="strong">{`${s.time} ${s.programme}`}</span>
                        <ul style={{ margin: '2px 0 0', paddingLeft: 18 }}>
                          {s.notes.map((n, j) => (
                            <li key={j}>
                              <span className="strong">{n.name}:</span> {n.note}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  <div className="tiny faint" style={{ marginTop: 6 }}>
                    From what’s recorded about each person. Check before acting.
                  </div>
                </div>
              )}
              {sessions == null ? (
                <Loading />
              ) : myToday.length === 0 ? (
                <Empty title="No sessions today">{isOwner ? 'Nothing on the timetable today.' : 'You have no sessions on the timetable today.'}</Empty>
              ) : (
                <div className="list">
                  {myToday.slice(0, 14).map((s) => (
                    <button key={s.slot_id} className="list-row" onClick={() => go('schedule')}>
                      <span className="session-time strong">{clock(s.starts_at)}</span>
                      <span className="grow" style={{ minWidth: 0 }}>
                        <span className="strong truncate" style={{ display: 'block' }}>
                          {s.offering_name}
                        </span>
                        <span className="small muted">{[isOwner ? s.trainer_name : null, studios.length > 1 ? s.studio_name : null].filter(Boolean).join(' · ')}</span>
                      </span>
                      <span className="small strong tabular">{`${s.booked}/${s.capacity}`}</span>
                    </button>
                  ))}
                </div>
              )}
            </Card>
          )}

          <Card
            title="Needs you"
            action={
              <Button size="sm" variant="secondary" icon={Sparkles} loading={thinking === 'who'} onClick={suggest} disabled={mine.length === 0}>
                Who to contact today
              </Button>
            }
            flush
          >
            {plan && (
              <div className="notice" style={{ margin: '0 var(--pad) 12px' }}>
                <div className="small strong" style={{ marginBottom: 4 }}>
                  {plan.summary}
                </div>
                <ol style={{ margin: 0, paddingLeft: 18 }} className="small">
                  {plan.people.map((p) => (
                    <li key={p.id} style={{ margin: '6px 0' }}>
                      <a href={`#/members/${p.id}`} className="strong">
                        {p.name}
                      </a>
                      {` · ${p.reason}. `}
                      <span className="muted">{p.action}</span>
                    </li>
                  ))}
                </ol>
                <div className="tiny faint" style={{ marginTop: 6 }}>
                  Suggested by AI from the numbers. Check before acting.
                </div>
              </div>
            )}
            {needs.length === 0 ? (
              <Empty title={mine.length ? 'Everyone’s on track' : 'No members yet'}>{mine.length ? 'Nobody needs attention right now.' : 'Share your link to get your first members.'}</Empty>
            ) : (
              <div className="list">
                {needs.slice(0, 12).map((m) => (
                  <button key={m.profile.id} className="list-row" onClick={() => go(`members/${m.profile.id}`)}>
                    <Avatar name={m.name} />
                    <div className="grow">
                      <div className="strong truncate">{m.name}</div>
                      <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
                        {m.flags.slice(0, 3).map((f) => (
                          <StatusBadge key={f.id} severity={f.severity}>
                            {f.label}
                          </StatusBadge>
                        ))}
                      </div>
                    </div>
                    <ChevronRight size={18} className="faint" />
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="stack">
          {studioOn && isOwner && renewals.length > 0 && (
            <Card title="Renewals due" flush>
              <div className="list">
                {renewals.slice(0, 8).map((m) => {
                  const o = m.studio!;
                  const label = !o.has_active_pack ? 'No active pack' : o.sessions_left <= 2 ? `${o.sessions_left} left` : `Ends ${shortDate(o.pack_expires_on!)}`;
                  return (
                    <div key={m.profile.id} className="list-row">
                      <Avatar name={m.name} size={32} />
                      <a className="grow strong truncate" href={`#/members/${m.profile.id}/sessions`}>
                        {m.name}
                      </a>
                      <span className="small muted">{label}</span>
                      {o.phone && (
                        <a className="btn secondary sm" href={whatsapp(o.phone, `Hi ${m.name.split(' ')[0]}, ${o.has_active_pack ? `you have ${o.sessions_left} session${o.sessions_left === 1 ? '' : 's'} left in your pack` : 'your pack has ended'}. Shall we renew it so your sessions carry on? – ${gym.name}`)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${m.name}`}>
                          <MessageCircle size={15} />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
          {studioOn && isOwner && newLeads.length > 0 && (
            <Card
              title="Trial requests"
              action={
                <Button size="sm" variant="ghost" icon={UserPlus} onClick={() => go('trials')}>
                  Open
                </Button>
              }
              flush
            >
              <div className="list">
                {newLeads.slice(0, 4).map((l) => (
                  <button key={l.id} className="list-row" onClick={() => go('trials')}>
                    <Avatar name={l.name} size={32} />
                    <span className="grow" style={{ minWidth: 0 }}>
                      <span className="strong">{l.name}</span>
                      <span className="small muted truncate" style={{ display: 'block' }}>
                        {l.message ?? l.preferred_time ?? ''}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </Card>
          )}
          {studioOn && isOwner && month && (
            <Card title="When the studio is full">
              <FillGrid stats={month} />
            </Card>
          )}
          {studioOn && isOwner && month && month.by_offering.length > 0 && (
            <Card title="Programmes, last 4 weeks" flush>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Programme</th>
                      <th className="num">Booked</th>
                      <th className="num">Attended</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...month.by_offering].sort((a, b) => b.attended - a.attended).map((o) => (
                      <tr key={o.name}>
                        <td>{o.name}</td>
                        <td className="num">{`${pct(o.taken, o.places)}%`}</td>
                        <td className="num">{num(o.attended)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          {studioOn && isOwner && month && month.by_trainer.length > 0 && (
            <Card title="Trainers, last 4 weeks" flush>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Trainer</th>
                      <th className="num">Sessions run</th>
                      <th className="num">Clients seen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...month.by_trainer].sort((a, b) => b.attended - a.attended).map((t) => (
                      <tr key={t.trainer_id ?? 'none'}>
                        <td>{t.name}</td>
                        <td className="num">{num(t.sessions)}</td>
                        <td className="num">{num(t.attended)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <Card title="Invite members">
            <p className="small muted" style={{ marginTop: 0 }}>
              Send this link. Members open it, join in a minute and book their sessions in {gym.name}’s app.
            </p>
            <ShareLink url={joinLink(gym.join_code)} title={`Join ${gym.name}`} message={`Join ${gym.name}:`} />
          </Card>
        </div>
      </div>
    </>
  );
}
