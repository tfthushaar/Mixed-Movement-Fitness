import { Phone, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';

import { useApp, type MemberView } from '../../lib/app';
import { shortDate } from '../../lib/format';
import { CONDITIONS, conditionLabel, EMS_RED_FLAGS, loadHealth, saveHealth, setEmsClearance, setMemberStudio, type Health as HealthRow } from '../../lib/studio';
import { Button, Card, Field, Input, Loading, Select, SwitchRow, TextArea, confirmAction, useAction } from '../../ui/ui';

export default function Health({ m }: { m: MemberView }) {
  const { studios, refresh } = useApp();
  const [h, setH] = useState<HealthRow | null | undefined>(undefined);
  const [form, setForm] = useState<Omit<HealthRow, 'ems_cleared_on'>>({ member_id: m.profile.id, conditions: [], injuries: '', medications: '', mobility_aid: 'none', emergency_name: '', emergency_phone: '', doctor_cleared: false });
  const { busy, run } = useAction();
  const first = m.name.split(' ')[0];

  useEffect(() => {
    loadHealth(m.profile.id).then(
      (row) => {
        setH(row);
        if (row) setForm({ member_id: row.member_id, conditions: row.conditions, injuries: row.injuries ?? '', medications: row.medications ?? '', mobility_aid: row.mobility_aid ?? 'none', emergency_name: row.emergency_name ?? '', emergency_phone: row.emergency_phone ?? '', doctor_cleared: row.doctor_cleared });
      },
      () => setH(null),
    );
  }, [m.profile.id]);

  if (h === undefined) return <Loading />;
  const red = form.conditions.filter((c) => EMS_RED_FLAGS.includes(c));
  const toggle = (id: string) => setForm({ ...form, conditions: form.conditions.includes(id) ? form.conditions.filter((c) => c !== id) : [...form.conditions, id] });

  return (
    <div className="split">
      <Card title="Health profile">
        <div className="stack">
          <Field label="Conditions">
            <div className="chips">
              {CONDITIONS.map((c) => (
                <button key={c.id} className="chip" aria-pressed={form.conditions.includes(c.id)} onClick={() => toggle(c.id)}>
                  {c.label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Injuries and history">
            <TextArea rows={3} value={form.injuries ?? ''} onChange={(e) => setForm({ ...form, injuries: e.target.value.slice(0, 1000) })} placeholder="Surgeries, scans, what to avoid" />
          </Field>
          <Field label="Medications">
            <Input value={form.medications ?? ''} onChange={(e) => setForm({ ...form, medications: e.target.value.slice(0, 500) })} />
          </Field>
          <Field label="Walking aid">
            <Select value={form.mobility_aid ?? 'none'} onChange={(e) => setForm({ ...form, mobility_aid: e.target.value as HealthRow['mobility_aid'] })}>
              <option value="none">None</option>
              <option value="cane">Cane</option>
              <option value="walker">Walker</option>
              <option value="wheelchair">Wheelchair</option>
            </Select>
          </Field>
          <div className="row wrap">
            <Field label="Emergency contact">
              <Input value={form.emergency_name ?? ''} onChange={(e) => setForm({ ...form, emergency_name: e.target.value.slice(0, 60) })} placeholder="Name (relation)" />
            </Field>
            <Field label="Their phone">
              <Input inputMode="tel" value={form.emergency_phone ?? ''} onChange={(e) => setForm({ ...form, emergency_phone: e.target.value.replace(/[^\d+ ]/g, '').slice(0, 20) })} />
            </Field>
          </div>
          <SwitchRow title="Cleared by a doctor to exercise" checked={form.doctor_cleared} onChange={(v) => setForm({ ...form, doctor_cleared: v })} />
          <Button
            loading={busy === 'save'}
            onClick={() =>
              run('save', async () => {
                await saveHealth(form);
                setH({ ...form, ems_cleared_on: h?.ems_cleared_on ?? null });
                await refresh();
              }, 'Health profile saved')
            }
          >
            Save
          </Button>
        </div>
      </Card>
      <div className="stack">
        <Card title="EMS">
          {h?.ems_cleared_on ? (
            <div className="stack tight">
              <div className="row">
                <ShieldCheck size={18} />
                <span className="strong">{`Cleared on ${shortDate(h.ems_cleared_on)}`}</span>
              </div>
              <Button size="sm" variant="secondary" loading={busy === 'ems'} onClick={async () => (await confirmAction('Remove EMS clearance?', `${first} won’t be able to book EMS until cleared again.`, 'Remove')) && run('ems', async () => { await setEmsClearance(m.profile.id, false); setH(await loadHealth(m.profile.id)); await refresh(); }, 'Clearance removed')}>
                Remove clearance
              </Button>
            </div>
          ) : (
            <div className="stack tight">
              <p className="small muted" style={{ margin: 0 }}>{`${first} can’t book EMS until you clear them after a quick health check.`}</p>
              {red.length > 0 && <p className="small strong" style={{ margin: 0 }}>{`Their profile lists ${red.map(conditionLabel).join(', ')}: EMS isn’t suitable without a doctor’s approval.`}</p>}
              <Button
                size="sm"
                icon={ShieldCheck}
                loading={busy === 'ems'}
                onClick={async () => {
                  if (red.length && !(await confirmAction('Clear for EMS anyway?', `Only with a doctor’s written approval for ${red.map(conditionLabel).join(', ')}.`, 'I have approval', true))) return;
                  await run('ems', async () => { await setEmsClearance(m.profile.id, true); setH(await loadHealth(m.profile.id)); await refresh(); }, `${first} cleared for EMS`);
                }}
              >
                Clear for EMS
              </Button>
            </div>
          )}
        </Card>
        {form.emergency_phone && (
          <Card title="Emergency contact">
            <div className="row">
              <span className="grow">{form.emergency_name || 'Contact'}</span>
              <a className="btn secondary sm" href={`tel:${form.emergency_phone.replace(/[^\d+]/g, '')}`}>
                <Phone size={15} /> Call
              </a>
            </div>
          </Card>
        )}
        {studios.length > 1 && (
          <Card title="Home studio">
            <Select value={m.studio?.studio_id ?? ''} onChange={(e) => run('studio', async () => { await setMemberStudio(m.profile.id, e.target.value || null); await refresh(); }, 'Home studio changed')}>
              <option value="">Not set</option>
              {studios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Card>
        )}
      </div>
    </div>
  );
}
