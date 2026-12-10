import { Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { useApp } from '../lib/app';
import { updateGym } from '../lib/data';
import { DEFAULT_RULES, deleteOffering, deleteStudio, KIND_LABEL, resetDemo, saveOffering, saveStudio, type BookingRules, type Offering, type OfferingKind, type Studio } from '../lib/studio';
import { Button, Card, Field, IconButton, Input, Modal, Select, SwitchRow, TextArea, confirmAction, useAction } from '../ui/ui';

const KINDS: OfferingKind[] = ['personal', 'group', 'rehab', 'ems', 'senior', 'other'];
const KIND_DETAIL: Record<OfferingKind, string> = {
  personal: 'One-on-one',
  group: 'A small batch',
  rehab: 'Pain and progress tracked each session',
  ems: 'Health clearance, spacing between sessions, intensity log',
  senior: 'Balance and mobility tests',
  other: 'Anything else',
};

function StudioForm({ initial, onDone }: { initial: Studio | null; onDone: () => void }) {
  const { gym, refresh } = useApp();
  const [f, setF] = useState({ name: initial?.name ?? '', address: initial?.address ?? '', phone: initial?.phone ?? '' });
  const { busy, run } = useAction();
  return (
    <div className="stack">
      <Field label="Name">
        <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value.slice(0, 60) })} placeholder="e.g. Indiranagar" />
      </Field>
      <Field label="Address">
        <TextArea rows={2} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value.slice(0, 240) })} />
      </Field>
      <Field label="Phone">
        <Input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/[^\d+ ]/g, '').slice(0, 20) })} />
      </Field>
      <Button
        disabled={f.name.trim().length < 2}
        loading={busy === 'save'}
        onClick={() =>
          run('save', async () => {
            await saveStudio({ id: initial?.id, gym_id: gym!.id, name: f.name, address: f.address, phone: f.phone, position: initial?.position ?? 0 });
            await refresh();
            onDone();
          }, 'Studio saved')
        }
      >
        Save
      </Button>
    </div>
  );
}

function OfferingForm({ initial, onDone }: { initial: Offering | null; onDone: () => void }) {
  const { gym, offerings, refresh } = useApp();
  const [f, setF] = useState({ name: initial?.name ?? '', kind: initial?.kind ?? ('personal' as OfferingKind), duration: String(initial?.duration_min ?? 60), capacity: String(initial?.capacity ?? 1), description: initial?.description ?? '', active: initial?.active ?? true });
  const { busy, run } = useAction();
  return (
    <div className="stack">
      <Field label="Name">
        <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value.slice(0, 60) })} placeholder="e.g. Personal Training" />
      </Field>
      <Field label="Type" hint={KIND_DETAIL[f.kind]}>
        <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as OfferingKind })}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </Select>
      </Field>
      <div className="row wrap">
        <Field label="Minutes">
          <Input inputMode="numeric" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value.replace(/[^\d]/g, '').slice(0, 3) })} />
        </Field>
        <Field label="Places per session">
          <Input inputMode="numeric" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value.replace(/[^\d]/g, '').slice(0, 3) })} />
        </Field>
      </div>
      <Field label="Description" hint="Members see it when they book.">
        <TextArea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value.slice(0, 500) })} />
      </Field>
      <SwitchRow title="Running" detail="Switched off, it disappears from booking but keeps its history." checked={f.active} onChange={(v) => setF({ ...f, active: v })} />
      <Button
        disabled={f.name.trim().length < 2}
        loading={busy === 'save'}
        onClick={() =>
          run('save', async () => {
            const duration = Math.max(10, Math.min(240, Number(f.duration) || 60));
            const capacity = Math.max(1, Math.min(100, Number(f.capacity) || 1));
            await saveOffering({ id: initial?.id, gym_id: gym!.id, name: f.name, kind: f.kind, duration_min: duration, capacity, description: f.description, active: f.active, position: initial?.position ?? offerings.length });
            await refresh();
            onDone();
          }, 'Programme saved')
        }
      >
        Save
      </Button>
    </div>
  );
}

export function StudioSettings() {
  const { gym, studios, offerings, slots, refresh, refreshGym } = useApp();
  const [studio, setStudio] = useState<Studio | null | 'new'>(null);
  const [offering, setOffering] = useState<Offering | null | 'new'>(null);
  const saved = { ...DEFAULT_RULES, ...(gym?.features.booking ?? {}) };
  const [rules, setRules] = useState<BookingRules>(saved);
  const { busy, run } = useAction();
  if (!gym) return null;

  const removeStudio = async (s: Studio) => {
    if (slots.some((x) => x.studio_id === s.id)) return run('x', async () => { throw new Error(`${s.name} still has sessions on the timetable. Take them off first.`); });
    if (await confirmAction(`Remove ${s.name}?`, 'It has nothing on the timetable.', 'Remove')) await run('rm', async () => { await deleteStudio(s.id); await refresh(); }, 'Studio removed');
  };
  const removeOffering = async (o: Offering) => {
    if (slots.some((x) => x.offering_id === o.id)) return run('x', async () => { throw new Error(`${o.name} is on the timetable. Switch it off instead to keep its history.`); });
    if (await confirmAction(`Remove ${o.name}?`, 'It isn’t on the timetable.', 'Remove')) await run('rm', async () => { await deleteOffering(o.id); await refresh(); }, 'Programme removed');
  };
  const n = (v: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(v || 0)));

  return (
    <>
      <Card title="Studios" action={<Button size="sm" variant="secondary" icon={Plus} onClick={() => setStudio('new')}>Add</Button>}>
        {studios.length === 0 ? (
          <p className="small muted" style={{ margin: 0 }}>Add each of your locations. Members pick their home studio and see its timetable first.</p>
        ) : (
          <div className="list">
            {studios.map((s) => (
              <div key={s.id} className="row" style={{ padding: '6px 0' }}>
                <div className="grow">
                  <div className="strong">{s.name}</div>
                  <div className="small muted">{[s.address, s.phone].filter(Boolean).join(' · ')}</div>
                </div>
                <IconButton label={`Edit ${s.name}`} icon={Pencil} onClick={() => setStudio(s)} />
                <IconButton label={`Remove ${s.name}`} icon={Trash2} onClick={() => removeStudio(s)} />
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Programmes" action={<Button size="sm" variant="secondary" icon={Plus} onClick={() => setOffering('new')}>Add</Button>}>
        {offerings.length === 0 ? (
          <p className="small muted" style={{ margin: 0 }}>Add what you run: personal training, small groups, rehab, EMS, seniors. Then build the week in Schedule › Timetable.</p>
        ) : (
          <div className="list">
            {offerings.map((o) => (
              <div key={o.id} className="row" style={{ padding: '6px 0' }}>
                <div className="grow">
                  <div className="strong">{o.name}{o.active ? '' : ' (off)'}</div>
                  <div className="small muted">{`${KIND_LABEL[o.kind]} · ${o.duration_min} min · ${o.capacity} place${o.capacity === 1 ? '' : 's'}`}</div>
                </div>
                <IconButton label={`Edit ${o.name}`} icon={Pencil} onClick={() => setOffering(o)} />
                <IconButton label={`Remove ${o.name}`} icon={Trash2} onClick={() => removeOffering(o)} />
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Booking rules">
        <div className="stack">
          <div className="row wrap">
            <Field label="Cancel at least (hours before)">
              <Input inputMode="numeric" value={String(rules.cancelHours)} onChange={(e) => setRules({ ...rules, cancelHours: n(Number(e.target.value.replace(/[^\d]/g, '')), 0, 168) })} />
            </Field>
            <Field label="Members book up to (days ahead)">
              <Input inputMode="numeric" value={String(rules.bookAheadDays)} onChange={(e) => setRules({ ...rules, bookAheadDays: n(Number(e.target.value.replace(/[^\d]/g, '')), 1, 60) })} />
            </Field>
            <Field label="Hours between EMS sessions">
              <Input inputMode="numeric" value={String(rules.emsGapHours)} onChange={(e) => setRules({ ...rules, emsGapHours: n(Number(e.target.value.replace(/[^\d]/g, '')), 0, 168) })} />
            </Field>
          </div>
          <SwitchRow title="Late cancellations use a session" detail="Cancelling inside the window counts like attending." checked={rules.lateCancelUses} onChange={(v) => setRules({ ...rules, lateCancelUses: v })} />
          <SwitchRow title="EMS needs clearance" detail="Members can book EMS only after a coach clears them in their health profile." checked={rules.requireEmsClearance} onChange={(v) => setRules({ ...rules, requireEmsClearance: v })} />
          <Button
            loading={busy === 'rules'}
            onClick={() =>
              run('rules', async () => {
                await updateGym(gym.id, { features: { ...gym.features, booking: rules } });
                await refreshGym();
              }, 'Booking rules saved')
            }
          >
            Save rules
          </Button>
        </div>
      </Card>

      {gym.is_demo && (
        <Card title="Demo">
          <p className="small muted" style={{ marginTop: 0 }}>This is a demo studio. It resets itself every day; reset it now to undo everything changed during a demo.</p>
          <Button
            variant="secondary"
            icon={RotateCcw}
            loading={busy === 'reset'}
            onClick={async () => {
              if (!(await confirmAction('Reset the demo?', 'Every change made in the demo is undone, for everyone using it.', 'Reset'))) return;
              await run('reset', async () => { await resetDemo(); await refresh(); }, 'Demo reset');
            }}
          >
            Reset the demo
          </Button>
        </Card>
      )}

      <Modal open={studio != null} title={studio && studio !== 'new' ? `Edit ${studio.name}` : 'Add a studio'} onClose={() => setStudio(null)}>
        {studio != null && <StudioForm initial={studio === 'new' ? null : studio} onDone={() => setStudio(null)} />}
      </Modal>
      <Modal open={offering != null} title={offering && offering !== 'new' ? `Edit ${offering.name}` : 'Add a programme'} onClose={() => setOffering(null)}>
        {offering != null && <OfferingForm initial={offering === 'new' ? null : offering} onDone={() => setOffering(null)} />}
      </Modal>
    </>
  );
}
