import { Check, LogOut } from 'lucide-react';
import { useState } from 'react';

import { useApp } from '../lib/app';
import { deleteGym, deleteMyAccount, setJoinCode, updateGym, updateMyName } from '../lib/data';
import { DEFAULT_RULES, type Rules } from '../lib/flags';
import { MODULES, REQUIRES } from '../lib/modules';
import { COLUMNS, setPrefs, usePrefs, type Theme } from '../lib/prefs';
import { joinLink, MEMBER_APP_URL, supabase } from '../lib/supabase';
import type { Branding } from '../lib/types';
import { LogoPicker } from '../ui/logo';
import { ShareLink } from '../ui/share';
import { Button, Card, Chips, Field, Input, PageHead, TextArea, confirmAction, useAction } from '../ui/ui';
import { ColorChoice, PhonePreview } from './Auth';
import { StudioSettings } from './StudioSettings';

const RULES: { key: keyof Rules; label: string; unit: string }[] = [
  { key: 'inactiveDays', label: 'Quiet after', unit: 'days without logging' },
  { key: 'minLoggedDays', label: 'Food logged fewer than', unit: 'days a week' },
  { key: 'kcalOffPct', label: 'Calories off target by more than', unit: '%' },
  { key: 'minProteinDays', label: 'Protein goal hit fewer than', unit: 'days a week' },
  { key: 'lowReadiness', label: 'Readiness below', unit: 'out of 100' },
  { key: 'lowSleepH', label: 'Sleep below', unit: 'hours' },
];

function GymSettings() {
  const { gym, refreshGym } = useApp();
  const [name, setName] = useState(gym!.name);
  const [city, setCity] = useState(gym!.city ?? '');
  const [contact, setContact] = useState(gym!.privacy_contact ?? '');
  const [code, setCode] = useState(gym!.join_code);
  const [branding, setBranding] = useState<Branding>(gym!.branding);
  const [modules, setModules] = useState<string[]>(gym!.features.modules ?? MODULES.map((m) => m.id));
  const [confirmName, setConfirmName] = useState('');
  const { busy, run } = useAction();
  const g = gym!;

  const toggle = (id: string, on: boolean) => {
    if (on) setModules((m) => [...new Set([...m, id, ...(REQUIRES[id] ?? [])])]);
    else setModules((m) => m.filter((x) => x !== id && !(REQUIRES[x] ?? []).includes(id)));
  };

  return (
    <>
      <div className="split">
        <Card title="Gym">
          <div className="stack">
            <Field label="Name">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            </Field>
            <Field label="City">
              <Input value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} />
            </Field>
            <Field label="Contact for members’ privacy questions" hint="Shown to members in the app (DPDP Act grievance contact).">
              <Input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={200} />
            </Field>
            <Button loading={busy === 'gym'} onClick={() => run('gym', () => updateGym(g.id, { name: name.trim(), city: city.trim() || null, privacy_contact: contact.trim() || null }), 'Saved').then(refreshGym)} disabled={name.trim().length < 2}>
              Save
            </Button>
          </div>
        </Card>
        <Card title="Your gym’s link">
          <div className="stack">
            <ShareLink url={joinLink(g.join_code)} title={`Join ${g.name}`} message={`Join ${g.name} on Metakai:`} />
            <Field label="Gym code" hint="Changing it stops the old link working.">
              <div className="row">
                <Input value={code} onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} maxLength={32} />
                <Button variant="secondary" loading={busy === 'code'} disabled={code === g.join_code || code.length < 4} onClick={() => run('code', () => setJoinCode(code), 'Gym code changed').then(refreshGym)}>
                  Change
                </Button>
              </div>
            </Field>
          </div>
        </Card>
      </div>

      <Card title="How the app looks for members">
        <div className="split">
          <div className="stack">
            <Field label="Logo" hint="PNG, JPG, WebP or SVG. A plain or busy background is removed for you.">
              <div className="row wrap">
                <LogoPicker gymId={g.id} onUploaded={(url) => setBranding({ ...branding, logo_url: url })} />
                {branding.logo_url && (
                  <Button size="sm" variant="ghost" onClick={() => setBranding({ ...branding, logo_url: undefined })}>
                    Remove logo
                  </Button>
                )}
              </div>
            </Field>
            <ColorChoice label="Main colour" value={branding.primary} onChange={(v) => setBranding({ ...branding, primary: v })} />
            <ColorChoice label="Second colour" value={branding.secondary} onChange={(v) => setBranding({ ...branding, secondary: v })} />
            <Field label="Background">
              <div className="chips">
                {(['dark', 'light', 'system'] as const).map((a) => (
                  <button key={a} type="button" className="chip" aria-pressed={(branding.appearance ?? 'dark') === a} onClick={() => setBranding({ ...branding, appearance: a })}>
                    {a === 'dark' ? 'Dark' : a === 'light' ? 'Light' : 'Follow the phone'}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Welcome message">
              <TextArea value={branding.welcome ?? ''} onChange={(e) => setBranding({ ...branding, welcome: e.target.value })} maxLength={240} style={{ minHeight: 70 }} />
            </Field>
            <Button loading={busy === 'brand'} onClick={() => run('brand', () => updateGym(g.id, { branding }), 'Saved. Members see it next time they open the app.').then(refreshGym)}>
              Save look
            </Button>
          </div>
          <PhonePreview name={name} branding={branding} />
        </div>
      </Card>

      <Card title="Features new members start with">
        <p className="small muted" style={{ marginTop: 0 }}>
          Members can still turn any feature on or off for themselves.
        </p>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))', gap: 8 }}>
          {MODULES.map((m) => {
            const on = modules.includes(m.id);
            return (
              <button key={m.id} type="button" className="card" style={{ textAlign: 'left', padding: 12, cursor: 'pointer', borderColor: on ? 'var(--accent)' : undefined }} aria-pressed={on} onClick={() => toggle(m.id, !on)}>
                <div className="row">
                  <span className="grow strong">{m.name}</span>
                  {on && <Check size={16} color="var(--accent)" />}
                </div>
                <div className="tiny muted">{m.detail}</div>
              </button>
            );
          })}
        </div>
        <div style={{ marginTop: 12 }}>
          <Button loading={busy === 'mods'} disabled={modules.length === 0} onClick={() => run('mods', () => updateGym(g.id, { features: { modules } }), 'Saved').then(refreshGym)}>
            Save features
          </Button>
        </div>
      </Card>

      <Card title="Delete gym">
        <p className="small muted" style={{ marginTop: 0 }}>
          Deletes the gym, its trainers’ accounts, programs, posts and everything coaches wrote. Members keep their own accounts and logs. This can’t be undone.
        </p>
        <div className="row wrap">
          <Input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={`Type ${g.name} to confirm`} style={{ flex: '1 1 240px' }} aria-label="Type the gym name to confirm" />
          <Button variant="danger" loading={busy === 'delgym'} disabled={confirmName.trim().toLowerCase() !== g.name.toLowerCase()} onClick={async () => (await confirmAction(`Delete ${g.name}?`, 'This is permanent.', 'Delete gym')) && (await run('delgym', () => deleteGym(confirmName))) && supabase.auth.signOut({ scope: 'local' })}>
            Delete gym
          </Button>
        </div>
      </Card>
    </>
  );
}

export default function Settings() {
  const { me, gym, isOwner, refreshGym } = useApp();
  const prefs = usePrefs();
  const [name, setName] = useState(me.display_name);
  const [code, setCode] = useState(me.invite_code ?? '');
  const [password, setPassword] = useState('');
  const { busy, run } = useAction();

  return (
    <>
      <PageHead eyebrow={gym?.name} title="Settings" />
      <div className="stack">
        {gym && (
          <Card title="More" className="phone-only" flush>
            <div className="list">
              {[
                ['feed', 'Feed', 'News, events and competitions'],
                ['trials', 'Trial requests', 'People asking for a free session'],
                ['programs', 'Programs', 'Workout plans for members'],
                ...(isOwner ? [['team', 'Team', 'Trainers and their logins']] : []),
                ...(me.platform_admin ? [['gyms', 'All gyms', 'Platform admin']] : []),
              ].map(([path, label, detail]) => (
                <a key={path} className="list-row" href={`#/${path}`}>
                  <span className="grow">
                    <span className="strong" style={{ display: 'block' }}>
                      {label}
                    </span>
                    <span className="small muted">{detail}</span>
                  </span>
                </a>
              ))}
            </div>
          </Card>
        )}
        {gym && isOwner && <StudioSettings />}
        {gym && isOwner && <GymSettings />}

        <div className="grid wide">
          <Card title="You">
            <div className="stack">
              <Field label="Your name">
                <div className="row">
                  <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
                  <Button variant="secondary" disabled={!name.trim() || name === me.display_name} loading={busy === 'name'} onClick={() => run('name', () => updateMyName(me.id, name), 'Saved').then(refreshGym)}>
                    Save
                  </Button>
                </div>
              </Field>
              {gym && (
                <Field label="Your join code" hint="Members who join with your link are assigned to you.">
                  <div className="row">
                    <Input value={code} onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} maxLength={32} placeholder="e.g. coach-ravi" />
                    <Button variant="secondary" disabled={code.length < 4 || code === me.invite_code} loading={busy === 'code'} onClick={() => run('code', () => setJoinCode(code, true), 'Join code saved').then(refreshGym)}>
                      Save
                    </Button>
                  </div>
                </Field>
              )}
              <Field label="New password" hint="At least 8 characters.">
                <div className="row">
                  <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
                  <Button
                    variant="secondary"
                    disabled={password.length < 8}
                    loading={busy === 'pw'}
                    onClick={() =>
                      run('pw', async () => {
                        const { error } = await supabase.auth.updateUser({ password });
                        if (error) throw new Error(error.message);
                        setPassword('');
                      }, 'Password changed')
                    }
                  >
                    Change
                  </Button>
                </div>
              </Field>
            </div>
          </Card>

          <Card title="Dashboard">
            <div className="stack">
              <Field label="Theme">
                <Chips<Theme>
                  label="Theme"
                  value={prefs.theme}
                  onChange={(theme) => setPrefs({ theme })}
                  options={[
                    { id: 'system', label: 'Automatic' },
                    { id: 'light', label: 'Light' },
                    { id: 'dark', label: 'Dark' },
                  ]}
                />
              </Field>
              <Field label="Columns in the members list">
                <div className="chips">
                  {COLUMNS.map((c) => (
                    <button key={c.id} type="button" className="chip" aria-pressed={prefs.columns.includes(c.id)} onClick={() => setPrefs({ columns: prefs.columns.includes(c.id) ? prefs.columns.filter((x) => x !== c.id) : COLUMNS.map((x) => x.id).filter((x) => x === c.id || prefs.columns.includes(x)) })}>
                      {c.label}
                    </button>
                  ))}
                </div>
              </Field>
            </div>
          </Card>

          <Card title="When a member needs attention" action={<Button size="sm" variant="ghost" onClick={() => setPrefs({ rules: DEFAULT_RULES })}>Reset</Button>}>
            <div className="stack tight">
              {RULES.map((r) => (
                <label key={r.key} className="row spread small">
                  <span className="grow">{r.label}</span>
                  <Input type="number" min={0} step={r.key === 'lowSleepH' ? 0.5 : 1} value={prefs.rules[r.key]} onChange={(e) => setPrefs({ rules: { ...prefs.rules, [r.key]: Number(e.target.value) || 0 } })} style={{ width: 84 }} aria-label={r.label} />
                  <span className="muted" style={{ width: 130 }}>{r.unit}</span>
                </label>
              ))}
            </div>
          </Card>

          <Card title="Account and legal">
            <div className="stack tight">
              <a href={`${MEMBER_APP_URL}/legal/terms.html`} target="_blank" rel="noreferrer">Terms and data processing terms</a>
              <a href={`${MEMBER_APP_URL}/legal/privacy.html`} target="_blank" rel="noreferrer">Privacy policy</a>
              <a href={`${MEMBER_APP_URL}/legal/grievance.html`} target="_blank" rel="noreferrer">Grievance redressal</a>
              <div className="row wrap" style={{ marginTop: 8 }}>
                <Button variant="secondary" icon={LogOut} onClick={() => supabase.auth.signOut()}>
                  Sign out
                </Button>
                {me.role === 'trainer' && (
                  <Button variant="danger" loading={busy === 'del'} onClick={async () => (await confirmAction('Delete your account?', 'Your trainer account is deleted. Your members stay in the gym.', 'Delete')) && (await run('del', deleteMyAccount)) && supabase.auth.signOut({ scope: 'local' })}>
                    Delete my account
                  </Button>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
