import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';

import { useApp } from '../lib/app';
import { addSlots, retireSlot, timeLabel, updateSlot } from '../lib/studio';
import { Button, Card, Empty, Field, IconButton, Input, Loading, Select, confirmAction, useAction } from '../ui/ui';

const DAYS = [1, 2, 3, 4, 5, 6, 0];
const DAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The owner's weekly timetable: which programme runs when, where, and with whom. */
export default function Timetable() {
  const { gym, studios, offerings, slots, staff, isOwner, loading, refresh } = useApp();
  const [studio, setStudio] = useState(studios[0]?.id ?? '');
  const [form, setForm] = useState({ offering: offerings[0]?.id ?? '', days: [1, 2, 3, 4, 5, 6] as number[], time: '07:00', trainer: '', capacity: '' });
  const { busy, run } = useAction();
  const shownStudio = studio || studios[0]?.id || '';
  const offeringName = useMemo(() => new Map(offerings.map((o) => [o.id, o])), [offerings]);

  if (loading) return <Loading />;
  if (!isOwner || !gym) return <Empty title="Only the owner changes the timetable" />;
  if (!studios.length || !offerings.length) return <Empty title="Add a studio and a programme first">Do that in Settings, then come back to build the week.</Empty>;

  const mine = slots.filter((s) => s.studio_id === shownStudio);
  const add = () =>
    run(
      'add',
      async () => {
        if (!form.offering) throw new Error('Choose a programme.');
        if (!form.days.length) throw new Error('Choose at least one day.');
        if (!/^\d{2}:\d{2}$/.test(form.time)) throw new Error('Enter a start time.');
        const cap = form.capacity.trim() ? Math.max(1, Math.min(100, Math.round(Number(form.capacity)))) : null;
        const clash = form.days.filter((d) => mine.some((s) => s.weekday === d && s.start_time.slice(0, 5) === form.time && s.offering_id === form.offering));
        if (clash.length) throw new Error(`Already on the timetable on ${clash.map((d) => DAY_NAME[d]).join(', ')}.`);
        await addSlots(form.days.map((d) => ({ gym_id: gym.id, studio_id: shownStudio, offering_id: form.offering, trainer_id: form.trainer || null, weekday: d, start_time: form.time, capacity: cap })));
        await refresh();
      },
      'Added to the timetable',
    );

  return (
    <>
      <header className="page-head">
        <div className="row grow">
          <a href="#/schedule" className="icon-btn" aria-label="Back to the schedule">
            <ArrowLeft size={20} />
          </a>
          <div>
            <div className="eyebrow">Schedule</div>
            <h1>Weekly timetable</h1>
          </div>
        </div>
        {studios.length > 1 && (
          <Select aria-label="Studio" value={shownStudio} style={{ width: 'auto' }} onChange={(e) => setStudio(e.target.value)}>
            {studios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
      </header>

      <div className="split">
        <div className="stack">
          {DAYS.map((d) => {
            const list = mine.filter((s) => s.weekday === d).sort((a, b) => a.start_time.localeCompare(b.start_time));
            return (
              <Card key={d} title={DAY_NAME[d]} flush>
                {list.length === 0 ? (
                  <p className="small muted" style={{ margin: '0 var(--pad) 14px' }}>
                    Nothing on.
                  </p>
                ) : (
                  <div className="list">
                    {list.map((s) => {
                      const o = offeringName.get(s.offering_id);
                      return (
                        <div key={s.id} className="list-row" style={{ flexWrap: 'wrap' }}>
                          <span className="session-time strong">{timeLabel(s.start_time)}</span>
                          <span className="grow strong" style={{ minWidth: 140 }}>
                            {o?.name ?? 'Programme'}
                          </span>
                          <Select aria-label="Trainer" value={s.trainer_id ?? ''} style={{ width: 'auto', maxWidth: 190 }} onChange={(e) => run(`t-${s.id}`, async () => { await updateSlot(s.id, { trainer_id: e.target.value || null }); await refresh(); }, 'Trainer changed')}>
                            <option value="">No trainer</option>
                            {staff.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.display_name}
                              </option>
                            ))}
                          </Select>
                          <span className="tiny faint" style={{ width: 64 }}>{`${s.capacity ?? o?.capacity ?? 1} place${(s.capacity ?? o?.capacity ?? 1) === 1 ? '' : 's'}`}</span>
                          <IconButton
                            label={`Remove ${o?.name ?? 'session'} at ${timeLabel(s.start_time)}`}
                            icon={Trash2}
                            onClick={async () => {
                              if (!(await confirmAction('Take this session off the timetable?', 'Upcoming bookings for it are cancelled without using anyone’s sessions. Past attendance and notes stay.', 'Take it off'))) return;
                              await run(`d-${s.id}`, async () => {
                                const n = await retireSlot(s.id);
                                await refresh();
                                return n;
                              }, 'Taken off the timetable');
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
        <div className="stack">
          <Card title="Add sessions">
            <div className="stack">
              <Field label="Programme">
                <Select value={form.offering} onChange={(e) => setForm({ ...form, offering: e.target.value })}>
                  {offerings.map((o) => (
                    <option key={o.id} value={o.id}>
                      {`${o.name} (${o.duration_min} min)`}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Days">
                <div className="chips">
                  {DAYS.map((d) => (
                    <button key={d} className="chip" aria-pressed={form.days.includes(d)} onClick={() => setForm({ ...form, days: form.days.includes(d) ? form.days.filter((x) => x !== d) : [...form.days, d] })}>
                      {DAY_NAME[d].slice(0, 3)}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Starts at">
                <Input type="time" value={form.time} step={300} onChange={(e) => setForm({ ...form, time: e.target.value })} />
              </Field>
              <Field label="Trainer">
                <Select value={form.trainer} onChange={(e) => setForm({ ...form, trainer: e.target.value })}>
                  <option value="">No trainer yet</option>
                  {staff.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.display_name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Places" hint={`Leave empty for the programme’s usual ${offeringName.get(form.offering)?.capacity ?? 1}.`}>
                <Input inputMode="numeric" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value.replace(/[^\d]/g, '').slice(0, 3) })} />
              </Field>
              <Button icon={Plus} loading={busy === 'add'} onClick={add}>
                Add to the timetable
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
