import { ArrowDownRight, ArrowUpRight, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useApp, type MemberView } from '../../lib/app';
import { change, METRICS, TEMPLATES, templateFor } from '../../lib/assessments';
import { ai } from '../../lib/data';
import { num, shortDate, todayKey } from '../../lib/format';
import { deleteAssessment, loadAssessments, saveAssessment, type Assessment } from '../../lib/studio';
import { LineChart } from '../../ui/charts';
import { Button, Card, Empty, Field, IconButton, Input, Loading, Modal, Select, SwitchRow, TextArea, confirmAction, useAction } from '../../ui/ui';

const value = (key: string, v: number | undefined) => (v == null ? '—' : `${num(v, METRICS[key]?.step && METRICS[key].step < 1 ? 1 : 0)} ${METRICS[key]?.unit ?? ''}`.trim());

function Form({ m, list, editing, onDone }: { m: MemberView; list: Assessment[]; editing: Assessment | null; onDone: () => Promise<void> }) {
  const { gym, offerings } = useApp();
  const kind = offerings.find((o) => m.studio?.programmes.includes(o.name))?.kind;
  const [template, setTemplate] = useState(editing?.template ?? list.at(-1)?.template ?? templateFor(kind));
  const [date, setDate] = useState(editing?.taken_on ?? todayKey());
  const [scores, setScores] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(editing?.scores ?? {}).map(([k, v]) => [k, String(v)])));
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [summary, setSummary] = useState(editing?.summary ?? '');
  const [shared, setShared] = useState(editing?.shared ?? true);
  const { busy, run } = useAction();
  const previous = list.filter((a) => a.template === template && a.id !== editing?.id && a.taken_on <= date);
  const firstOf = previous[0];
  const lastOf = previous.at(-1);
  const metrics = TEMPLATES[template]?.metrics ?? [];

  const parsed = () => {
    const out: Record<string, number> = {};
    for (const k of metrics) {
      const raw = (scores[k] ?? '').trim();
      if (!raw) continue;
      const n = Number(raw.replace(',', '.'));
      const def = METRICS[k];
      if (!Number.isFinite(n) || n < def.min || n > def.max) throw new Error(`${def.label}: enter a number between ${def.min} and ${def.max}.`);
      out[k] = n;
    }
    if (!Object.keys(out).length) throw new Error('Enter at least one result.');
    return out;
  };

  const draft = () =>
    run('ai', async () => {
      const now = parsed();
      const r = await ai<{ summary: string }>('assessment_note', {
        firstName: m.name.split(' ')[0],
        template: TEMPLATES[template].name,
        programmes: m.studio?.programmes ?? [],
        conditions: m.studio?.conditions ?? [],
        coachNotes: notes,
        results: metrics
          .filter((k) => now[k] != null)
          .map((k) => ({ test: METRICS[k].label, unit: METRICS[k].unit, better: METRICS[k].better, first: firstOf?.scores[k] ?? null, previous: lastOf?.scores[k] ?? null, now: now[k], firstDate: firstOf?.taken_on ?? null })),
      });
      setSummary(r.summary);
    });

  return (
    <div className="stack">
      <div className="row wrap">
        <Field label="Tests">
          <Select value={template} onChange={(e) => setTemplate(e.target.value)}>
            {Object.entries(TEMPLATES).map(([id, t]) => (
              <option key={id} value={id}>
                {`${t.name}: ${t.detail}`}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Date">
          <Input type="date" value={date} max={todayKey()} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))' }}>
        {metrics.map((k) => (
          <Field key={k} label={`${METRICS[k].label} (${METRICS[k].unit})`} hint={[METRICS[k].help, lastOf?.scores[k] != null ? `Last time ${value(k, lastOf.scores[k])}` : null].filter(Boolean).join(' · ') || undefined}>
            <Input inputMode="decimal" value={scores[k] ?? ''} onChange={(e) => setScores({ ...scores, [k]: e.target.value.replace(/[^\d.,-]/g, '').slice(0, 7) })} />
          </Field>
        ))}
      </div>
      <Field label="Coach’s notes (private)">
        <TextArea rows={2} value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 2000))} placeholder="What you saw, what to work on" />
      </Field>
      <Field label={`What ${m.name.split(' ')[0]} reads`} hint="Plain words about their progress. Draft it with AI from the numbers, then edit.">
        <TextArea rows={4} value={summary} onChange={(e) => setSummary(e.target.value.slice(0, 2000))} />
      </Field>
      <div className="row wrap">
        <Button variant="secondary" icon={Sparkles} loading={busy === 'ai'} onClick={draft}>
          Draft with AI
        </Button>
      </div>
      <SwitchRow title="Show in the member’s app" checked={shared} onChange={setShared} />
      <Button
        loading={busy === 'save'}
        onClick={() =>
          run('save', async () => {
            await saveAssessment({ id: editing?.id, gym_id: gym!.id, member_id: m.profile.id, taken_on: date, template, scores: parsed(), notes, summary, shared });
            await onDone();
          }, 'Assessment saved')
        }
      >
        Save assessment
      </Button>
    </div>
  );
}

export default function Progress({ m }: { m: MemberView }) {
  const { refresh } = useApp();
  const [list, setList] = useState<Assessment[] | null>(null);
  const [form, setForm] = useState<Assessment | null | 'new'>(null);
  const { run } = useAction();
  const load = useCallback(() => loadAssessments(m.profile.id).then(setList, () => setList([])), [m.profile.id]);
  useEffect(() => {
    load();
  }, [load]);
  const byTemplate = useMemo(() => {
    const out = new Map<string, Assessment[]>();
    for (const a of list ?? []) out.set(a.template, [...(out.get(a.template) ?? []), a]);
    return out;
  }, [list]);

  if (list == null) return <Loading />;
  const latest = list.at(-1);
  const done = async () => {
    await load();
    await refresh();
    setForm(null);
  };

  return (
    <div className="stack">
      <div className="row wrap">
        <span className="grow small muted">{latest ? `Last assessed ${shortDate(latest.taken_on)}` : 'No assessment yet: start with one in their first session.'}</span>
        <Button icon={Plus} onClick={() => setForm('new')}>
          New assessment
        </Button>
      </div>
      {list.length === 0 && <Empty title="No assessments yet">Record their starting point; every review shows the change since then, in their app as well.</Empty>}
      {latest?.summary && (
        <Card title={`What ${m.name.split(' ')[0]} reads`}>
          <p style={{ margin: 0 }}>{latest.summary}</p>
          <div className="tiny faint" style={{ marginTop: 6 }}>{latest.shared ? 'Shown in their app.' : 'Hidden from their app.'}</div>
        </Card>
      )}
      {[...byTemplate.entries()].map(([template, items]) => {
        const first = items[0];
        const last = items.at(-1)!;
        const metrics = (TEMPLATES[template]?.metrics ?? Object.keys(last.scores)).filter((k) => items.some((a) => a.scores[k] != null));
        return (
          <Card key={template} title={TEMPLATES[template]?.name ?? template}>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))' }}>
              {metrics.map((k) => {
                const c = change(k, first.scores[k], last.scores[k]);
                const series = items.filter((a) => a.scores[k] != null);
                return (
                  <div key={k} className="stat">
                    <div className="eyebrow">{METRICS[k]?.label ?? k}</div>
                    <div className="row" style={{ gap: 8 }}>
                      <span style={{ fontSize: '1.5rem', fontWeight: 700 }}>{value(k, last.scores[k])}</span>
                      {c && items.length > 1 && c.delta !== 0 && (
                        <span className="small strong" style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                          {c.delta > 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}
                          {`${num(Math.abs(c.delta), Math.abs(c.delta) < 10 && METRICS[k]?.step < 1 ? 1 : 0)}${c.good == null ? '' : c.good ? ' better' : ' worse'}`}
                        </span>
                      )}
                    </div>
                    {series.length > 1 && <LineChart title={METRICS[k]?.label ?? k} unit={METRICS[k]?.unit ?? ''} digits={METRICS[k]?.step < 1 ? 1 : 0} height={110} data={series.map((a) => ({ x: a.taken_on, y: a.scores[k] }))} dots={series.map((a) => ({ x: a.taken_on, y: a.scores[k] }))} />}
                  </div>
                );
              })}
            </div>
            <div className="list" style={{ marginTop: 10 }}>
              {[...items].reverse().map((a) => (
                <div key={a.id} className="row small" style={{ padding: '4px 0' }}>
                  <span className="grow">{`${shortDate(a.taken_on)}${a.notes ? ` · ${a.notes}` : ''}`}</span>
                  <IconButton label="Edit assessment" icon={Pencil} onClick={() => setForm(a)} />
                  <IconButton label="Delete assessment" icon={Trash2} onClick={async () => (await confirmAction('Delete this assessment?', 'Its results are removed from the member’s progress too.', 'Delete')) && run('del', async () => { await deleteAssessment(a.id); await done(); }, 'Deleted')} />
                </div>
              ))}
            </div>
          </Card>
        );
      })}
      <Modal open={form != null} title={form && form !== 'new' ? `Assessment, ${shortDate(form.taken_on)}` : 'New assessment'} onClose={() => setForm(null)} wide>
        {form != null && <Form key={form === 'new' ? 'new' : form.id} m={m} list={list} editing={form === 'new' ? null : form} onDone={done} />}
      </Modal>
    </div>
  );
}
