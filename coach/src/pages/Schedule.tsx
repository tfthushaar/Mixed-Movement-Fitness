import { CalendarPlus, ChevronLeft, ChevronRight, Settings2, UserPlus, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { go, useApp, useRoute, type MemberView } from '../lib/app';
import { addDays, dayName, todayKey } from '../lib/format';
import {
  cancelBooking,
  clock,
  conditionLabel,
  EMS_RED_FLAGS,
  KIND_LABEL,
  loadBookings,
  loadSchedule,
  markBooking,
  staffBook,
  STATUS_LABEL,
  type Booking,
  type Session,
} from '../lib/studio';
import { Avatar, Button, Card, Empty, Field, IconButton, Input, Loading, Modal, PageHead, Select, confirmAction, useAction } from '../ui/ui';
import Timetable from './Timetable';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Who's coming to a session, and what happened once it's over. */
function Roster({ session, bookings, onChanged, onClose }: { session: Session; bookings: Booking[]; onChanged: () => Promise<void>; onClose: () => void }) {
  const { members, gym } = useApp();
  const byId = useMemo(() => new Map(members.map((m) => [m.profile.id, m])), [members]);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const { busy, run } = useAction();
  const started = Date.parse(session.starts_at) <= Date.now() + 2 * 3600_000;
  const cancelHours = gym?.features.booking?.cancelHours ?? 24;

  const active = bookings.filter((b) => b.status === 'booked' || b.status === 'attended' || b.status === 'no_show');
  const waiting = bookings.filter((b) => b.status === 'waitlist');
  const gone = bookings.filter((b) => b.status === 'cancelled' || b.status === 'late_cancel');
  const candidates = members
    .filter((m) => !bookings.some((b) => b.member_id === m.profile.id && (b.status === 'booked' || b.status === 'waitlist' || b.status === 'attended')))
    .filter((m) => m.name.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 8);

  const cancel = async (b: Booking, name: string) => {
    const late = Date.parse(b.starts_at) - Date.now() < cancelHours * 3600_000 && b.status === 'booked';
    let waive = false;
    if (late) {
      waive = await confirmAction(`Cancel ${name}’s place?`, `This is inside the ${cancelHours}-hour window, so it would use a session from their pack. Waive that (for example, they called in sick)?`, 'Waive and cancel', false);
      if (!waive && !(await confirmAction('Cancel as a late cancellation?', 'The session comes out of their pack.', 'Cancel late'))) return;
    } else if (!(await confirmAction(`Cancel ${name}’s place?`, b.status === 'waitlist' ? 'They come off the waitlist.' : 'The place opens up; the first person waiting gets it.', 'Cancel booking'))) return;
    await run(`cancel-${b.id}`, async () => {
      const r = await cancelBooking(b.id, waive);
      await onChanged();
      return r;
    }, 'Booking cancelled');
  };

  return (
    <div className="stack">
      <div className="small muted">
        {[dayName(session.session_date), `${clock(session.starts_at)}–${clock(session.ends_at)}`, session.studio_name, session.trainer_name].filter(Boolean).join(' · ')}
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="badge">{`${session.booked} of ${session.capacity} booked`}</span>
        {session.waitlist > 0 && <span className="badge">{`${session.waitlist} waiting`}</span>}
        <span className="badge">{KIND_LABEL[session.kind]}</span>
      </div>

      {active.length === 0 && <p className="muted small" style={{ margin: 0 }}>No one booked yet.</p>}
      <div>
        {active.map((b) => {
          const m = byId.get(b.member_id);
          return <RosterRow key={b.id} b={b} m={m} kind={session.kind} started={started} onChanged={onChanged} onCancel={() => cancel(b, m?.name ?? 'this member')} busyCancel={busy === `cancel-${b.id}`} />;
        })}
      </div>

      {waiting.length > 0 && (
        <div>
          <div className="eyebrow">Waitlist</div>
          {waiting.map((b, i) => (
            <div key={b.id} className="row" style={{ padding: '6px 0' }}>
              <span className="tabular faint" style={{ width: 22 }}>{i + 1}</span>
              <span className="grow">{byId.get(b.member_id)?.name ?? 'Member'}</span>
              <IconButton label="Take off the waitlist" icon={X} onClick={() => cancel(b, byId.get(b.member_id)?.name ?? 'this member')} />
            </div>
          ))}
          <div className="tiny faint">When a place opens, the first person waiting gets it automatically.</div>
        </div>
      )}

      {gone.length > 0 && (
        <div className="tiny faint">
          {gone.map((b) => `${byId.get(b.member_id)?.name ?? 'Member'} (${STATUS_LABEL[b.status].toLowerCase()})`).join(' · ')}
        </div>
      )}

      {!started &&
        (adding ? (
          <div className="stack tight">
            <Field label="Book a member">
              <Input autoFocus placeholder="Search by name" value={query} onChange={(e) => setQuery(e.target.value)} />
            </Field>
            <div className="list">
              {candidates.map((m) => (
                <button
                  key={m.profile.id}
                  className="list-row"
                  disabled={busy != null}
                  onClick={() =>
                    run('add', async () => {
                      const r = await staffBook(m.profile.id, session.slot_id, session.session_date);
                      await onChanged();
                      setAdding(false);
                      setQuery('');
                      if (r.status === 'waitlist') throw new Error(`${m.name} is on the waitlist (number ${r.waitlist_position}): the session is full.`);
                    }, `${m.name} booked`)
                  }
                >
                  <Avatar name={m.name} size={30} />
                  <span className="grow">{m.name}</span>
                  {m.studio && <span className="tiny faint">{`${m.studio.sessions_left} left`}</span>}
                </button>
              ))}
              {candidates.length === 0 && <div className="small muted" style={{ padding: 8 }}>No one matches.</div>}
            </div>
          </div>
        ) : (
          <Button variant="secondary" icon={UserPlus} onClick={() => setAdding(true)}>
            Book a member
          </Button>
        ))}
      <Button variant="secondary" onClick={onClose}>
        Done
      </Button>
    </div>
  );
}

function RosterRow({ b, m, kind, started, onChanged, onCancel, busyCancel }: { b: Booking; m: MemberView | undefined; kind: Session['kind']; started: boolean; onChanged: () => Promise<void>; onCancel: () => void; busyCancel: boolean }) {
  const [intensity, setIntensity] = useState(b.ems_intensity?.toString() ?? '');
  const [painBefore, setPainBefore] = useState(b.pain_before?.toString() ?? '');
  const [painAfter, setPainAfter] = useState(b.pain_after?.toString() ?? '');
  const [note, setNote] = useState(b.trainer_note ?? '');
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();
  const o = m?.studio;
  const name = m?.name ?? 'Member';
  const red = o?.conditions.filter((c) => EMS_RED_FLAGS.includes(c)) ?? [];
  const first = o && o.last_attended == null && o.attended_28 === 0;

  const save = (status: 'attended' | 'no_show' | 'booked') =>
    run(
      `mark-${status}`,
      async () => {
        const n = (v: string, max: number) => (v.trim() === '' ? null : Math.max(0, Math.min(max, Math.round(Number(v)))));
        await markBooking(b.id, status, { intensity: kind === 'ems' ? n(intensity, 100) : null, painBefore: kind === 'rehab' ? n(painBefore, 10) : null, painAfter: kind === 'rehab' ? n(painAfter, 10) : null, note });
        await onChanged();
        setOpen(false);
      },
      status === 'attended' ? `${name} marked here` : status === 'no_show' ? `${name} marked as a no-show` : 'Mark cleared',
    );

  return (
    <div className="roster-row">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <Avatar name={name} size={36} />
        <div className="grow" style={{ minWidth: 0 }}>
          <a className="strong" href={`#/members/${b.member_id}`}>
            {name}
          </a>
          <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
            {first && <span className="badge">First session</span>}
            {o && <span className="badge">{o.has_active_pack ? `${o.sessions_left} left` : 'No pack'}</span>}
            {o?.mobility_aid && o.mobility_aid !== 'none' && <span className="badge">{`Uses a ${o.mobility_aid}`}</span>}
            {o?.conditions.map((c) => (
              <span key={c} className={`badge ${EMS_RED_FLAGS.includes(c) ? 'flag-red' : ''}`}>
                {conditionLabel(c)}
              </span>
            ))}
            {kind === 'ems' && o && !o.ems_cleared && <span className="badge flag-red">Not cleared for EMS</span>}
            {kind === 'rehab' && o?.pain_last != null && <span className="badge">{`Pain last time ${o.pain_last}/10`}</span>}
          </div>
          {red.length > 0 && kind === 'ems' && <div className="tiny" style={{ marginTop: 4 }}>{`Check before EMS: ${red.map(conditionLabel).join(', ')}.`}</div>}
          {b.trainer_note && b.status !== 'booked' && !open && <div className="small muted" style={{ marginTop: 4 }}>{b.trainer_note}</div>}
        </div>
        {!started && b.status === 'booked' && <IconButton label={`Cancel ${name}’s booking`} icon={X} onClick={onCancel} disabled={busyCancel} />}
      </div>

      {started && (
        <div className="row wrap" style={{ marginTop: 10, gap: 8 }}>
          <div className="seg" role="group" aria-label={`Attendance for ${name}`}>
            <button aria-pressed={b.status === 'attended'} disabled={busy != null} onClick={() => (b.status === 'attended' ? setOpen((v) => !v) : kind === 'ems' || kind === 'rehab' ? setOpen(true) : save('attended'))}>
              Here
            </button>
            <button aria-pressed={b.status === 'no_show'} disabled={busy != null} onClick={() => save(b.status === 'no_show' ? 'booked' : 'no_show')}>
              No-show
            </button>
          </div>
          {b.status === 'attended' && (
            <Button size="sm" variant="ghost" onClick={() => setOpen((v) => !v)}>
              {open ? 'Close' : 'Add a note'}
            </Button>
          )}
          {b.status === 'attended' && kind === 'ems' && b.ems_intensity != null && !open && <span className="small muted">{`Intensity ${b.ems_intensity}%`}</span>}
          {b.status === 'attended' && kind === 'rehab' && b.pain_before != null && !open && <span className="small muted">{`Pain ${b.pain_before} → ${b.pain_after ?? '?'}`}</span>}
        </div>
      )}

      {started && open && (
        <div className="stack tight" style={{ marginTop: 10 }}>
          <div className="row wrap" style={{ gap: 10 }}>
            {kind === 'ems' && (
              <Field label="Intensity %">
                <Input className="input mini-input" inputMode="numeric" value={intensity} onChange={(e) => setIntensity(e.target.value.replace(/[^\d]/g, '').slice(0, 3))} placeholder="0–100" />
              </Field>
            )}
            {kind === 'rehab' && (
              <>
                <Field label="Pain before">
                  <Select className="input mini-input" value={painBefore} onChange={(e) => setPainBefore(e.target.value)}>
                    <option value="">–</option>
                    {Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}</option>)}
                  </Select>
                </Field>
                <Field label="Pain after">
                  <Select className="input mini-input" value={painAfter} onChange={(e) => setPainAfter(e.target.value)}>
                    <option value="">–</option>
                    {Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}</option>)}
                  </Select>
                </Field>
              </>
            )}
          </div>
          <Field label="Note (the member sees it)">
            <Input value={note} onChange={(e) => setNote(e.target.value.slice(0, 1000))} placeholder="What you worked on" />
          </Field>
          <Button loading={busy === 'mark-attended'} onClick={() => save('attended')}>
            Save
          </Button>
        </div>
      )}
    </div>
  );
}

export default function Schedule() {
  const { me, studios, isOwner, slots, loading: appLoading, refresh } = useApp();
  const route = useRoute();
  const today = todayKey();
  const [day, setDay] = useState(today);
  const [studio, setStudio] = useState<string>('');
  const [mine, setMine] = useState(me.role === 'trainer');
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [open, setOpen] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const days = useMemo(() => Array.from({ length: 16 }, (_, i) => addDays(today, i - 2)), [today]);

  const load = useCallback(async () => {
    try {
      const [s, b] = await Promise.all([loadSchedule(day, day, studio || null), loadBookings(day, day)]);
      setSessions(s);
      setBookings(b);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t load the schedule.');
    }
  }, [day, studio]);

  useEffect(() => {
    setSessions(null);
    load();
  }, [load]);

  if (route[1] === 'timetable') return <Timetable />;
  if (appLoading) return <Loading />;

  const iTrain = slots.some((s) => s.trainer_id === me.id);
  const shown = (sessions ?? []).filter((s) => !mine || s.trainer_id === me.id);
  const forSession = (s: Session) => bookings.filter((b) => b.slot_id === s.slot_id && b.session_date === s.session_date);
  const changed = async () => {
    await load();
    // Members' packs and warning signs change with attendance.
    refresh();
  };
  const current = open ? (sessions ?? []).find((s) => s.slot_id === open.slot_id && s.session_date === open.session_date) ?? open : null;

  return (
    <>
      <PageHead
        eyebrow="Schedule"
        title={day === today ? 'Today' : dayName(day)}
        actions={
          isOwner ? (
            <Button variant="secondary" size="sm" icon={Settings2} onClick={() => go('schedule/timetable')}>
              Timetable
            </Button>
          ) : undefined
        }
      />
      {studios.length === 0 ? (
        <Empty title="Set up your studio" action={isOwner ? <Button icon={CalendarPlus} onClick={() => go('settings')}>Add studios and programmes</Button> : undefined}>
          Add your studios, programmes and weekly timetable, and sessions appear here for booking.
        </Empty>
      ) : (
        <>
          <div className="row" style={{ gap: 6, marginBottom: 10 }}>
            <IconButton label="Earlier" icon={ChevronLeft} onClick={() => setDay(addDays(day, -1))} />
            <div className="days grow" style={{ marginBottom: 0 }}>
              {days.map((d) => (
                <button key={d} className={`day ${d === today ? 'today' : ''}`} aria-pressed={d === day} onClick={() => setDay(d)}>
                  {DOW[new Date(`${d}T00:00:00`).getDay()]}
                  <b>{Number(d.slice(8))}</b>
                </button>
              ))}
            </div>
            <IconButton label="Later" icon={ChevronRight} onClick={() => setDay(addDays(day, 1))} />
          </div>
          <div className="row wrap" style={{ gap: 8, marginBottom: 'var(--gap)' }}>
            {studios.length > 1 && (
              <Select aria-label="Studio" value={studio} style={{ width: 'auto' }} onChange={(e) => setStudio(e.target.value)}>
                <option value="">All studios</option>
                {studios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
            {iTrain && (
              <div className="chips" role="group" aria-label="Whose sessions">
                <button className="chip" aria-pressed={mine} onClick={() => setMine(true)}>
                  My sessions
                </button>
                <button className="chip" aria-pressed={!mine} onClick={() => setMine(false)}>
                  Everyone’s
                </button>
              </div>
            )}
          </div>

          {error && <p className="error">{error}</p>}
          {sessions == null ? (
            <Loading />
          ) : shown.length === 0 ? (
            <Empty title={sessions.length ? 'No sessions of yours this day' : 'No sessions this day'}>{sessions.length ? 'Switch to everyone’s sessions to see the rest.' : 'The studio is closed, or nothing is on the timetable.'}</Empty>
          ) : (
            <Card flush>
              <div className="list">
                {shown.map((s) => {
                  const list = forSession(s);
                  const marked = list.filter((b) => b.status === 'attended' || b.status === 'no_show').length;
                  const past = Date.parse(s.ends_at) < Date.now();
                  const names = list.filter((b) => b.status === 'booked' || b.status === 'attended').length;
                  return (
                    <button key={`${s.slot_id}-${s.session_date}`} className="list-row" onClick={() => setOpen(s)}>
                      <div className="session-time">
                        <div className="strong">{clock(s.starts_at)}</div>
                        <div className="tiny faint">{`${s.duration_min} min`}</div>
                      </div>
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="strong truncate">{s.offering_name}</div>
                        <div className="small muted truncate">{[studio ? null : s.studio_name, s.trainer_name].filter(Boolean).join(' · ')}</div>
                      </div>
                      <div style={{ width: 92, textAlign: 'right' }}>
                        <div className="small strong tabular">{`${s.booked}/${s.capacity}`}</div>
                        <div className="meter" aria-hidden="true">
                          <i style={{ width: `${Math.min(100, (s.booked / s.capacity) * 100)}%` }} />
                        </div>
                        <div className="tiny faint">{past ? (names ? `${marked}/${names} marked` : 'empty') : s.waitlist ? `+${s.waitlist} waiting` : s.booked >= s.capacity ? 'full' : `${s.capacity - s.booked} free`}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>
          )}
        </>
      )}
      <Modal open={current != null} title={current ? current.offering_name : ''} onClose={() => setOpen(null)} wide>
        {current && <Roster session={current} bookings={forSession(current)} onChanged={changed} onClose={() => setOpen(null)} />}
      </Modal>
    </>
  );
}
