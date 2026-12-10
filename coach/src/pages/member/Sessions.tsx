import { CalendarPlus, MessageCircle, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useApp, type MemberView } from '../../lib/app';
import { addDays, dayName, num, shortDate, todayKey } from '../../lib/format';
import {
  addPack,
  cancelBooking,
  clock,
  deletePack,
  loadMemberBookings,
  loadPacks,
  loadSchedule,
  staffBook,
  STATUS_LABEL,
  whatsapp,
  type Booking,
  type PackStatus,
  type Session,
} from '../../lib/studio';
import { ColumnChart, LineChart } from '../../ui/charts';
import { Button, Card, Empty, Field, IconButton, Input, Loading, Modal, Select, confirmAction, useAction } from '../../ui/ui';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function PackForm({ m, base, onDone }: { m: MemberView; base: PackStatus | null; onDone: () => Promise<void> }) {
  const { gym, offerings } = useApp();
  const today = todayKey();
  const [offering, setOffering] = useState(base?.offering_id ?? offerings[0]?.id ?? '');
  const [sessions, setSessions] = useState(String(base?.sessions_total ?? 12));
  const [expires, setExpires] = useState(addDays(today, 60));
  const { busy, run } = useAction();
  const name = `${offerings.find((o) => o.id === offering)?.name ?? 'Any programme'} · ${sessions || '?'} sessions`;
  return (
    <div className="stack">
      <Field label="Programme">
        <Select value={offering} onChange={(e) => setOffering(e.target.value)}>
          {offerings.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
          <option value="">Any programme</option>
        </Select>
      </Field>
      <div className="row wrap">
        <Field label="Sessions">
          <Input inputMode="numeric" value={sessions} onChange={(e) => setSessions(e.target.value.replace(/[^\d]/g, '').slice(0, 3))} />
        </Field>
        <Field label="Use by">
          <Input type="date" value={expires} min={today} onChange={(e) => setExpires(e.target.value)} />
        </Field>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {`${m.name.split(' ')[0]} sees “${name}” and how many sessions are left. Payment is handled as you do today.`}
      </p>
      <Button
        loading={busy === 'save'}
        disabled={!gym || !Number(sessions)}
        onClick={() =>
          run('save', async () => {
            await addPack({ gym_id: gym!.id, member_id: m.profile.id, offering_id: offering || null, name, sessions_total: Math.min(1000, Number(sessions)), starts_on: today, expires_on: expires || null });
            await onDone();
          }, 'Pack added')
        }
      >
        Add pack
      </Button>
    </div>
  );
}

function BookFor({ m, onDone }: { m: MemberView; onDone: () => Promise<void> }) {
  const today = todayKey();
  const [day, setDay] = useState(today);
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const { busy, run } = useAction();
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(today, i)), [today]);
  useEffect(() => {
    setSessions(null);
    loadSchedule(day, day, m.studio?.studio_id ?? null).then(setSessions, () => setSessions([]));
  }, [day, m.studio?.studio_id]);
  const open = (sessions ?? []).filter((s) => Date.parse(s.starts_at) > Date.now());
  return (
    <div className="stack">
      <div className="days" style={{ marginBottom: 0 }}>
        {days.map((d) => (
          <button key={d} className={`day ${d === today ? 'today' : ''}`} aria-pressed={d === day} onClick={() => setDay(d)}>
            {DOW[new Date(`${d}T00:00:00`).getDay()]}
            <b>{Number(d.slice(8))}</b>
          </button>
        ))}
      </div>
      {sessions == null ? (
        <Loading />
      ) : open.length === 0 ? (
        <p className="muted small">Nothing left to book this day.</p>
      ) : (
        <div className="list">
          {open.map((s) => (
            <button
              key={s.slot_id}
              className="list-row"
              disabled={busy != null}
              onClick={() =>
                run('book', async () => {
                  const r = await staffBook(m.profile.id, s.slot_id, s.session_date);
                  await onDone();
                  if (r.status === 'waitlist') throw new Error(`Full: ${m.name.split(' ')[0]} is number ${r.waitlist_position} on the waitlist.`);
                }, `Booked ${s.offering_name} at ${clock(s.starts_at)}`)
              }
            >
              <span className="session-time strong">{clock(s.starts_at)}</span>
              <span className="grow">
                <span className="strong">{s.offering_name}</span>
                <span className="small muted">{` · ${s.studio_name}${s.trainer_name ? ` · ${s.trainer_name}` : ''}`}</span>
              </span>
              <span className="small tabular">{s.booked >= s.capacity ? 'Full' : `${s.capacity - s.booked} free`}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Sessions({ m }: { m: MemberView }) {
  const { gym, offerings, refresh } = useApp();
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [packs, setPacks] = useState<PackStatus[]>([]);
  const [slotInfo, setSlotInfo] = useState<Map<string, { name: string; kind: string }>>(new Map());
  const [adding, setAdding] = useState<PackStatus | null | 'new'>(null);
  const [booking, setBooking] = useState(false);
  const [showOld, setShowOld] = useState(false);
  const { busy, run } = useAction();
  const { slots } = useApp();

  const load = useCallback(async () => {
    const [b, p] = await Promise.all([loadMemberBookings(m.profile.id), loadPacks(m.profile.id)]);
    setBookings(b);
    setPacks(p);
  }, [m.profile.id]);
  useEffect(() => {
    load().catch(() => setBookings([]));
  }, [load]);
  useEffect(() => {
    const byOffering = new Map(offerings.map((o) => [o.id, o]));
    setSlotInfo(new Map(slots.map((s) => [s.id, { name: byOffering.get(s.offering_id)?.name ?? 'Session', kind: byOffering.get(s.offering_id)?.kind ?? 'other' }])));
  }, [slots, offerings]);

  const changed = async () => {
    await load();
    await refresh();
    setAdding(null);
    setBooking(false);
  };

  if (bookings == null) return <Loading />;
  const now = Date.now();
  const upcoming = bookings.filter((b) => (b.status === 'booked' || b.status === 'waitlist') && Date.parse(b.starts_at) > now).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const history = bookings.filter((b) => Date.parse(b.starts_at) <= now || b.status === 'cancelled' || b.status === 'late_cancel');
  const active = packs.filter((p) => p.active);
  const old = packs.filter((p) => !p.active);
  const first = m.name.split(' ')[0];
  const phone = m.studio?.phone;
  const ems = history.filter((b) => b.ems_intensity != null).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const pain = history.filter((b) => b.pain_before != null).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const today = todayKey();
  const weeks = Array.from({ length: 8 }, (_, w) => {
    const end = addDays(today, -7 * (7 - w));
    const start = addDays(end, -6);
    return { x: start, y: history.filter((b) => b.status === 'attended' && b.session_date >= start && b.session_date <= end).length };
  });

  return (
    <div className="stack">
      <div className="grid">
        <Card
          title="Packs"
          action={
            <Button size="sm" variant="secondary" icon={Plus} onClick={() => setAdding('new')}>
              Add
            </Button>
          }
        >
          {active.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>
              No active pack. Add one when they renew, and the app shows them what’s left.
            </p>
          ) : (
            <div className="stack">
              {active.map((p) => (
                <div key={p.id}>
                  <div className="row">
                    <span className="grow strong">{p.name}</span>
                    <span className="strong tabular">{`${p.remaining} left`}</span>
                  </div>
                  <div className="meter" style={{ margin: '6px 0' }} aria-hidden="true">
                    <i style={{ width: `${Math.min(100, ((p.used + p.held) / p.sessions_total) * 100)}%` }} />
                  </div>
                  <div className="row wrap small muted" style={{ gap: 8 }}>
                    <span className="grow">{`${p.used} used · ${p.held} booked${p.expires_on ? ` · use by ${shortDate(p.expires_on)}` : ''}`}</span>
                    {p.remaining <= 2 && (
                      <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => setAdding(p)}>
                        Renew
                      </Button>
                    )}
                    {p.remaining <= 2 && phone && (
                      <a className="btn secondary sm" href={whatsapp(phone, `Hi ${first}, ${p.remaining === 0 ? 'your' : `you have ${p.remaining} session${p.remaining === 1 ? '' : 's'} left in your`} ${p.name.split(' · ')[0]} pack${p.remaining === 0 ? ' is used up' : ''}. Shall we renew it so your sessions carry on? – ${gym?.name ?? ''}`)} target="_blank" rel="noreferrer">
                        <MessageCircle size={15} /> WhatsApp
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {old.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <button className="linkish small" onClick={() => setShowOld((v) => !v)}>
                {showOld ? 'Hide earlier packs' : `Earlier packs (${old.length})`}
              </button>
              {showOld &&
                old.map((p) => (
                  <div key={p.id} className="row small muted" style={{ padding: '4px 0' }}>
                    <span className="grow">{`${p.name} · ${p.used}/${p.sessions_total} used${p.expires_on ? ` · ended ${shortDate(p.expires_on)}` : ''}`}</span>
                    {p.used === 0 && p.held === 0 && (
                      <IconButton label="Delete pack" icon={Trash2} onClick={async () => (await confirmAction('Delete this pack?', 'It has no sessions used.', 'Delete')) && run('del', async () => { await deletePack(p.id); await changed(); }, 'Pack deleted')} />
                    )}
                  </div>
                ))}
            </div>
          )}
        </Card>

        <Card
          title="Coming up"
          action={
            <Button size="sm" variant="secondary" icon={CalendarPlus} onClick={() => setBooking(true)}>
              Book
            </Button>
          }
        >
          {upcoming.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>{`Nothing booked. ${first} can book in the app, or you can book for them.`}</p>
          ) : (
            <div className="list">
              {upcoming.map((b) => (
                <div key={b.id} className="row" style={{ padding: '6px 0' }}>
                  <div className="grow">
                    <div className="strong">{slotInfo.get(b.slot_id)?.name ?? 'Session'}</div>
                    <div className="small muted">{`${dayName(b.session_date)} · ${clock(b.starts_at)}${b.status === 'waitlist' ? ' · waitlist' : ''}`}</div>
                  </div>
                  <IconButton
                    label="Cancel booking"
                    icon={X}
                    disabled={busy != null}
                    onClick={async () => {
                      const late = Date.parse(b.starts_at) - Date.now() < (gym?.features.booking?.cancelHours ?? 24) * 3600_000 && b.status === 'booked';
                      const waive = late ? await confirmAction('Inside the cancellation window', 'Waive the late-cancel charge (the session goes back to their pack)?', 'Waive and cancel', false) : false;
                      if (!waive && !(await confirmAction('Cancel this booking?', late ? 'It counts as a late cancellation and uses a session.' : 'The place opens up for someone else.', 'Cancel booking'))) return;
                      await run('cancel', async () => { await cancelBooking(b.id, waive); await changed(); }, 'Booking cancelled');
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid">
        <Card title="Sessions attended per week">
          <ColumnChart title="Sessions" unit="sessions" data={weeks} label={(x) => `Wk ${shortDate(x)}`} />
        </Card>
        {ems.length > 1 && (
          <Card title="EMS intensity">
            <LineChart title="EMS intensity" unit="%" digits={0} data={ems.map((b) => ({ x: b.session_date, y: b.ems_intensity }))} dots={ems.map((b) => ({ x: b.session_date, y: b.ems_intensity! }))} />
          </Card>
        )}
        {pain.length > 1 && (
          <Card title="Pain before and after sessions">
            <LineChart
              title="Pain"
              unit="/10"
              digits={0}
              data={pain.map((b) => ({ x: b.session_date, y: b.pain_before }))}
              dots={pain.filter((b) => b.pain_after != null).map((b) => ({ x: b.session_date, y: b.pain_after! }))}
              legend={
                <>
                  <span>
                    <i style={{ background: 'var(--series)' }} />
                    Before
                  </span>
                  <span>
                    <i className="dot" style={{ background: 'var(--text-3)' }} />
                    After
                  </span>
                </>
              }
            />
          </Card>
        )}
      </div>

      <Card title="History" flush>
        {history.length === 0 ? (
          <Empty title="No sessions yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Session</th>
                  <th>Status</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {history.slice(0, 60).map((b) => (
                  <tr key={b.id}>
                    <td className="tabular">{`${shortDate(b.session_date)} ${clock(b.starts_at)}`}</td>
                    <td>{slotInfo.get(b.slot_id)?.name ?? 'Session'}</td>
                    <td>{STATUS_LABEL[b.status]}</td>
                    <td className="small muted">
                      {[b.ems_intensity != null ? `Intensity ${num(b.ems_intensity)}%` : null, b.pain_before != null ? `Pain ${b.pain_before} → ${b.pain_after ?? '?'}` : null, b.trainer_note].filter(Boolean).join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={adding != null} title={adding && adding !== 'new' ? `Renew ${adding.name.split(' · ')[0]}` : 'Add a pack'} onClose={() => setAdding(null)}>
        {adding != null && <PackForm key={adding === 'new' ? 'new' : adding.id} m={m} base={adding === 'new' ? null : adding} onDone={changed} />}
      </Modal>
      <Modal open={booking} title={`Book a session for ${first}`} onClose={() => setBooking(false)} wide>
        {booking && <BookFor m={m} onDone={changed} />}
      </Modal>
    </div>
  );
}
