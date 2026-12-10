import { useState } from 'react';

import { MEMBER_APP_URL, supabase } from '../lib/supabase';
import { ShareLink } from '../ui/share';

const SIDES = [
  { role: 'owner', title: 'Owner', who: 'Harihara Palani', detail: 'The studio’s numbers, renewals due, trial requests, both studios and the whole team.' },
  { role: 'trainer', title: 'Trainer', who: 'Kushal', detail: 'Today’s sessions, who’s coming, attendance, notes, and each client’s progress.' },
  { role: 'member', title: 'Member', who: 'Aditya', detail: 'Book sessions, see sessions left in the pack, progress after each assessment, and chat with the coach.' },
] as const;

/** One tap into the demo studio as the owner, a trainer or a member. */
export default function Demo() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const memberLink = `${MEMBER_APP_URL}/demo`;

  const enter = async (role: string) => {
    if (role === 'member') {
      window.open(memberLink, '_blank', 'noopener');
      return;
    }
    setBusy(role);
    setError(null);
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/demo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: import.meta.env.VITE_SUPABASE_KEY, Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_KEY}` },
        body: JSON.stringify({ action: 'enter', role }),
      });
      const data = await res.json();
      if (!res.ok || !data.session) throw new Error(data.error ?? 'The demo couldn’t open. Try again.');
      await supabase.auth.signOut({ scope: 'local' });
      window.location.hash = '#/';
      const { error: e } = await supabase.auth.setSession({ access_token: data.session.access_token, refresh_token: data.session.refresh_token });
      if (e) throw new Error(e.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The demo couldn’t open. Try again.');
      setBusy(null);
    }
  };

  return (
    <div className="auth">
      <div className="card auth-card auth-wide stack">
        <div>
          <div className="eyebrow">Demo</div>
          <h1 style={{ margin: 0 }}>Mixed Movement Fitness</h1>
          <p className="muted" style={{ marginBottom: 0 }}>
            Try the studio’s software from each side. Members are made up; everything resets every day.
          </p>
        </div>
        <div className="demo-grid">
          {SIDES.map((s) => (
            <button key={s.role} className="demo-card" onClick={() => enter(s.role)} disabled={busy != null}>
              <span className="eyebrow">{s.title}</span>
              <span className="strong" style={{ fontSize: '1.15rem' }}>
                {busy === s.role ? 'Opening…' : s.who}
              </span>
              <span className="small muted">{s.detail}</span>
            </button>
          ))}
        </div>
        {error && <p className="error small">{error}</p>}
        <div>
          <div className="small strong" style={{ marginBottom: 6 }}>
            Member app on a phone
          </div>
          <ShareLink url={memberLink} title="Mixed Movement Fitness demo" message="Try the Mixed Movement Fitness app:" />
        </div>
        <div className="tiny faint">MMF Studio · Powered by Metakai</div>
      </div>
    </div>
  );
}
