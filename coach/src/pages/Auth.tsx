import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { onColor } from '../lib/format';
import { DEFAULT_MODULES, MODULES, REQUIRES } from '../lib/modules';
import { callFn, MEMBER_APP_URL, plain, staffEmail, supabase } from '../lib/supabase';
import type { Branding } from '../lib/types';
import { Button, Field, GymLogo, Input, TextArea } from '../ui/ui';

export const PALETTE = ['#E5262A', '#FF9F0A', '#F5C400', '#30D158', '#00A88F', '#0A84FF', '#5E5CE6', '#BF5AF2', '#FF375F', '#111114'];

/** How the member app's welcome screen will look, as the gym designs it. */
export function PhonePreview({ name, branding }: { name: string; branding: Branding }) {
  const dark = branding.appearance !== 'light';
  const bg = branding.background ?? (dark ? '#000000' : '#ffffff');
  const fg = onColor(bg) === '#ffffff' ? '#f2f2f5' : '#111114';
  // Without a chosen colour the app stays black and white, like Metakai itself.
  const accent = branding.primary ?? (dark ? '#F2F2F5' : '#111114');
  return (
    <div className="phone" style={{ background: bg, color: fg }} aria-label="Preview of the member app">
      <GymLogo name={name || 'Your gym'} branding={branding} size={84} />
      <div style={{ fontWeight: 800, fontSize: 24, lineHeight: 1.1 }}>{name || 'Your gym'}</div>
      <div style={{ opacity: 0.7, fontSize: 14 }}>{branding.welcome || 'Your workouts, food and progress in one place, with your coach beside you.'}</div>
      <div style={{ marginTop: 'auto', width: '100%', display: 'grid', gap: 8 }}>
        <div style={{ background: accent, color: onColor(accent), borderRadius: 14, padding: '12px 0', fontWeight: 700, fontSize: 14 }}>{`Join ${name || 'your gym'}`}</div>
        <div style={{ background: dark ? '#1f1f22' : '#f0f0f3', borderRadius: 14, padding: '12px 0', fontWeight: 600, fontSize: 14 }}>I already have an account</div>
        <div style={{ fontSize: 11, opacity: 0.5 }}>Powered by Metakai</div>
      </div>
    </div>
  );
}

/** A gym's colour, or none: without one, its app stays black and white. */
export function ColorChoice({ label, value, onChange }: { label: string; value: string | undefined; onChange: (v: string | undefined) => void }) {
  return (
    <Field label={label}>
      <div className="row wrap">
        <button type="button" className="chip" aria-pressed={!value} onClick={() => onChange(undefined)}>
          Black and white
        </button>
        <div className="swatches" role="group" aria-label={label}>
          {PALETTE.map((c) => (
            <button key={c} type="button" className="swatch" style={{ background: c }} aria-label={c} aria-pressed={value?.toUpperCase() === c} onClick={() => onChange(c)} />
          ))}
        </div>
        <input type="color" value={value ?? '#888888'} onChange={(e) => onChange(e.target.value.toUpperCase())} aria-label={`${label}: any colour`} style={{ width: 44, height: 36, border: 'none', background: 'none', cursor: 'pointer' }} />
      </div>
    </Field>
  );
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);

function SignIn({ onRegister }: { onRegister: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: username.includes('@') ? username.trim() : staffEmail(username), password });
    if (error) setError(await plain(error));
    setBusy(false);
  };

  return (
    <form className="card auth-card stack" onSubmit={submit}>
      <div>
        <div className="eyebrow">Metakai Coach</div>
        <h1 style={{ margin: 0, fontSize: '2rem', letterSpacing: '-0.03em' }}>Sign in</h1>
        <p className="muted" style={{ marginBottom: 0 }}>
          For gym owners and trainers.
        </p>
      </div>
      <Field label="Username">
        <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus />
      </Field>
      <Field label="Password">
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
      </Field>
      {error && <p className="error" role="alert">{error}</p>}
      <Button type="submit" loading={busy} block>
        Sign in
      </Button>
      <p className="small muted" style={{ margin: 0 }}>
        Forgot your password? Ask your gym owner to set a new one in Team.
      </p>
      <hr style={{ border: 'none', borderTop: '1px solid var(--line)', width: '100%', margin: 0 }} />
      <Button type="button" variant="secondary" onClick={onRegister} block>
        Register your gym
      </Button>
      <p className="tiny faint" style={{ margin: 0 }}>
        Members: open your gym’s link, or go to <a href={MEMBER_APP_URL}>{MEMBER_APP_URL.replace(/^https?:\/\//, '')}</a>.
      </p>
    </form>
  );
}

function Register({ onBack }: { onBack: () => void }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [code, setCode] = useState('');
  const [contact, setContact] = useState('');
  const [branding, setBranding] = useState<Branding>({ appearance: 'dark', welcome: '' });
  const [modules, setModules] = useState<string[]>(DEFAULT_MODULES);
  const [owner, setOwner] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [accept, setAccept] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const gymCode = code || slug(name);
  const problems = [
    name.trim().length < 2 ? 'Enter your gym’s name.' : gymCode.length < 4 ? 'The gym code needs at least 4 letters or numbers.' : null,
    null,
    modules.length === 0 ? 'Pick at least one feature.' : null,
    !owner.trim() ? 'Enter your name.' : !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username.toLowerCase()) ? 'Usernames are 3 to 32 letters or numbers.' : password.length < 8 ? 'Use at least 8 characters for the password.' : !accept ? 'Tick the box to agree.' : null,
  ];

  const toggle = (id: string, on: boolean) => {
    if (on) setModules((m) => [...new Set([...m, id, ...(REQUIRES[id] ?? [])])]);
    else setModules((m) => m.filter((x) => x !== id && !(REQUIRES[x] ?? []).includes(id)));
  };

  const next = async () => {
    const p = problems[step];
    if (p) return setError(p);
    setError(null);
    if (step < 3) return setStep(step + 1);
    setBusy(true);
    try {
      await callFn('register-gym', {
        accept: true,
        gym: { name: name.trim(), city: city.trim(), code: gymCode, privacy_contact: contact.trim(), branding, features: { modules } },
        owner: { name: owner.trim(), username: username.trim().toLowerCase(), password },
      });
      const { error } = await supabase.auth.signInWithPassword({ email: staffEmail(username), password });
      if (error) throw error;
      window.location.hash = '#/';
    } catch (e) {
      setError(await plain(e));
    } finally {
      setBusy(false);
    }
  };

  const groups = [...new Set(MODULES.map((m) => m.group))];
  return (
    <div className="card auth-wide">
      <div className="steps" aria-label={`Step ${step + 1} of 4`}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={i <= step ? 'on' : ''} />
        ))}
      </div>
      <div className="split">
        <div className="stack">
          {step === 0 && (
            <>
              <div>
                <div className="eyebrow">Step 1 of 4</div>
                <h1 style={{ margin: 0, fontSize: '1.8rem' }}>Your gym</h1>
              </div>
              <Field label="Gym name">
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Iron House Fitness" autoFocus maxLength={80} />
              </Field>
              <Field label="City">
                <Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Bengaluru" maxLength={80} />
              </Field>
              <Field label="Gym code" hint={`Your members’ link: ${MEMBER_APP_URL.replace(/^https?:\/\//, '')}/join/${gymCode || 'your-gym'}`}>
                <Input value={gymCode} onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} maxLength={32} />
              </Field>
              <Field label="Contact for members’ privacy questions" hint="An email or phone number. Shown to members (required by India’s data protection law).">
                <Input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="privacy@yourgym.in" maxLength={200} />
              </Field>
            </>
          )}
          {step === 1 && (
            <>
              <div>
                <div className="eyebrow">Step 2 of 4</div>
                <h1 style={{ margin: 0, fontSize: '1.8rem' }}>How it looks</h1>
                <p className="muted small">Members see your gym’s colours and name in the app. You can add your logo after you sign in.</p>
              </div>
              <ColorChoice label="Main colour" value={branding.primary} onChange={(v) => setBranding({ ...branding, primary: v })} />
              <ColorChoice label="Second colour" value={branding.secondary} onChange={(v) => setBranding({ ...branding, secondary: v })} />
              <Field label="Background">
                <div className="chips">
                  {(['dark', 'light', 'system'] as const).map((a) => (
                    <button key={a} type="button" className="chip" aria-pressed={branding.appearance === a} onClick={() => setBranding({ ...branding, appearance: a })}>
                      {a === 'dark' ? 'Dark' : a === 'light' ? 'Light' : 'Follow the phone'}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Welcome message" hint="One line members see before joining.">
                <TextArea value={branding.welcome ?? ''} onChange={(e) => setBranding({ ...branding, welcome: e.target.value })} maxLength={240} placeholder="Train smarter with Iron House. Your coach, in your pocket." style={{ minHeight: 70 }} />
              </Field>
            </>
          )}
          {step === 2 && (
            <>
              <div>
                <div className="eyebrow">Step 3 of 4</div>
                <h1 style={{ margin: 0, fontSize: '1.8rem' }}>What members get</h1>
                <p className="muted small">Members start with these. Each member can still switch features on or off, so the app stays simple.</p>
              </div>
              {groups.map((g) => (
                <div key={g}>
                  <div className="eyebrow">{g}</div>
                  <div className="grid" style={{ gap: 8 }}>
                    {MODULES.filter((m) => m.group === g).map((m) => {
                      const on = modules.includes(m.id);
                      return (
                        <button key={m.id} type="button" className="card" style={{ textAlign: 'left', cursor: 'pointer', padding: 12, borderColor: on ? 'var(--accent)' : undefined }} aria-pressed={on} onClick={() => toggle(m.id, !on)}>
                          <div className="row">
                            <span className="grow strong">{m.name}</span>
                            {on && <Check size={18} color="var(--accent)" />}
                          </div>
                          <div className="small muted">{m.detail}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </>
          )}
          {step === 3 && (
            <>
              <div>
                <div className="eyebrow">Step 4 of 4</div>
                <h1 style={{ margin: 0, fontSize: '1.8rem' }}>Your account</h1>
                <p className="muted small">You’ll sign in with your username. Add trainers after this, in Team.</p>
              </div>
              <Field label="Your name">
                <Input value={owner} onChange={(e) => setOwner(e.target.value)} autoComplete="name" maxLength={60} />
              </Field>
              <Field label="Username">
                <Input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={32} />
              </Field>
              <Field label="Password" hint="At least 8 characters.">
                <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
              </Field>
              <label className="row" style={{ alignItems: 'flex-start', cursor: 'pointer' }}>
                <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} style={{ width: 22, height: 22, marginTop: 2 }} />
                <span className="small">
                  I agree to the <a href={`${MEMBER_APP_URL}/legal/terms.html`} target="_blank" rel="noreferrer">Terms</a> (including the data processing terms for gyms) and the{' '}
                  <a href={`${MEMBER_APP_URL}/legal/privacy.html`} target="_blank" rel="noreferrer">Privacy Policy</a>, and I’m authorised to register this gym.
                </span>
              </label>
            </>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row">
            <Button variant="secondary" icon={ArrowLeft} onClick={() => (step === 0 ? onBack() : setStep(step - 1))}>
              Back
            </Button>
            <Button className="grow" onClick={next} loading={busy}>
              {step < 3 ? 'Continue' : 'Create my gym'}
              {step < 3 && <ArrowRight size={18} />}
            </Button>
          </div>
        </div>
        <div>
          <PhonePreview name={name} branding={branding} />
        </div>
      </div>
    </div>
  );
}

export function Auth() {
  const [mode, setMode] = useState<'signin' | 'register'>(window.location.hash.includes('register') ? 'register' : 'signin');
  return (
    <div className="auth">
      {mode === 'signin' ? <SignIn onRegister={() => setMode('register')} /> : <Register onBack={() => setMode('signin')} />}
      <a className="small" href="#/demo" style={{ marginTop: 16 }}>
        Try the demo
      </a>
    </div>
  );
}
