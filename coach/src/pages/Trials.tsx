import { MessageCircle, Phone, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { useApp } from '../lib/app';
import { ago } from '../lib/format';
import { joinLink, MEMBER_APP_URL } from '../lib/supabase';
import { deleteLead, LEAD_LABEL, loadLeads, updateLead, whatsapp, type Lead, type LeadStatus } from '../lib/studio';
import { ShareLink } from '../ui/share';
import { Card, Empty, IconButton, Input, Loading, PageHead, Select, confirmAction, useAction } from '../ui/ui';

const ORDER: LeadStatus[] = ['new', 'contacted', 'trial_booked', 'joined', 'not_now'];

/** Free-trial requests from the studio's link, worked from first call to joining. */
export default function Trials() {
  const { gym, studios, offerings } = useApp();
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const { run } = useAction();
  const load = useCallback(() => loadLeads().then(setLeads, () => setLeads([])), []);
  useEffect(() => {
    load();
  }, [load]);

  if (!gym) return null;
  if (leads == null) return <Loading />;
  const shown = leads.filter((l) => filter === 'all' || l.status === 'new' || l.status === 'contacted' || l.status === 'trial_booked');
  const studioName = (id: string | null) => studios.find((s) => s.id === id)?.name;
  const offeringName = (id: string | null) => offerings.find((o) => o.id === id)?.name;
  const trialLink = `${MEMBER_APP_URL}/trial/${gym.join_code}`;

  return (
    <>
      <PageHead eyebrow="Trials" title="Trial requests" />
      <div className="split">
        <div className="stack">
          <div className="chips" role="group" aria-label="Show">
            <button className="chip" aria-pressed={filter === 'open'} onClick={() => setFilter('open')}>
              {`Open (${leads.filter((l) => ['new', 'contacted', 'trial_booked'].includes(l.status)).length})`}
            </button>
            <button className="chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              {`All (${leads.length})`}
            </button>
          </div>
          {shown.length === 0 ? (
            <Empty title="No open requests">Put your trial link on your website and Instagram: requests land here instead of on the phone.</Empty>
          ) : (
            shown.map((l) => (
              <Card key={l.id}>
                <div className="stack tight">
                  <div className="row wrap">
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="strong">{l.name}</div>
                      <div className="small muted">{[offeringName(l.offering_id), studioName(l.studio_id), l.preferred_time, ago(l.created_at)].filter(Boolean).join(' · ')}</div>
                    </div>
                    <Select aria-label={`Status of ${l.name}`} value={l.status} style={{ width: 'auto' }} onChange={(e) => run('status', async () => { await updateLead(l.id, { status: e.target.value as LeadStatus }); await load(); })}>
                      {ORDER.map((s) => (
                        <option key={s} value={s}>
                          {LEAD_LABEL[s]}
                        </option>
                      ))}
                    </Select>
                  </div>
                  {l.message && <p style={{ margin: 0 }}>{l.message}</p>}
                  <div className="row wrap" style={{ gap: 8 }}>
                    <a className="btn secondary sm" href={`tel:+91${l.phone.replace(/^\+?91/, '')}`}>
                      <Phone size={15} /> Call
                    </a>
                    <a
                      className="btn secondary sm"
                      href={whatsapp(l.phone, l.status === 'trial_booked' || l.status === 'joined' ? `Hi ${l.name.split(' ')[0]}, welcome to ${gym.name}! Join our app to book your sessions and see your progress: ${joinLink(gym.join_code)}` : `Hi ${l.name.split(' ')[0]}, thanks for asking about a free trial at ${gym.name}${offeringName(l.offering_id) ? ` (${offeringName(l.offering_id)})` : ''}. When would you like to come in?`)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => l.status === 'new' && updateLead(l.id, { status: 'contacted' }).then(load)}
                    >
                      <MessageCircle size={15} /> {l.status === 'trial_booked' || l.status === 'joined' ? 'Send app link' : 'WhatsApp'}
                    </a>
                    <span className="grow" />
                    <IconButton label={`Delete ${l.name}’s request`} icon={Trash2} onClick={async () => (await confirmAction('Delete this request?', 'Their name and number are removed.', 'Delete')) && run('del', async () => { await deleteLead(l.id); await load(); }, 'Deleted')} />
                  </div>
                  <Input placeholder="Note (only staff see it)" defaultValue={l.note ?? ''} onBlur={(e) => e.target.value !== (l.note ?? '') && run('note', async () => { await updateLead(l.id, { note: e.target.value.slice(0, 600) }); await load(); }, 'Note saved')} />
                </div>
              </Card>
            ))
          )}
        </div>
        <div className="stack">
          <Card title="Your trial link">
            <p className="small muted" style={{ marginTop: 0 }}>
              Add it to your website’s “Book your free session” buttons and your Instagram bio. People choose a programme, a studio and a time; you get it here.
            </p>
            <ShareLink url={trialLink} title={`Free trial at ${gym.name}`} message={`Book a free trial at ${gym.name}:`} />
          </Card>
        </div>
      </div>
    </>
  );
}
