// Free-trial requests from a studio's own link, before anyone has an account: 'info' gives the form
// what it needs (name, look, programmes, studios); 'submit' files the request for the staff.
import { admin, limitByAddress } from '../_shared/accounts.ts';
import { Problem, serve, str } from '../_shared/http.ts';

serve(async (body, req) => {
  const db = admin();
  const code = str(body.code, 32).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{2,30}[a-z0-9]$/.test(code)) throw new Problem('That studio link isn’t valid.', 404);
  const { data: gym } = await db.from('gyms').select('id, name, city, branding, suspended').eq('join_code', code).maybeSingle();
  if (!gym || gym.suspended) throw new Problem('That studio link isn’t valid.', 404);

  const [{ data: studios }, { data: offerings }] = await Promise.all([
    db.from('studios').select('id, name, address, phone').eq('gym_id', gym.id).order('position'),
    db.from('offerings').select('id, name, kind, description, duration_min').eq('gym_id', gym.id).eq('active', true).order('position'),
  ]);

  if (str(body.action, 10) === 'info') {
    return { name: gym.name, city: gym.city, branding: gym.branding, studios: studios ?? [], offerings: offerings ?? [] };
  }

  const name = str(body.name, 60);
  if (name.length < 2) throw new Problem('Enter your name.');
  const digits = str(body.phone, 20).replace(/[^\d]/g, '');
  const phone = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (phone.length < 10 || phone.length > 15) throw new Problem('Enter a 10-digit phone number.');
  const studio = str(body.studio_id, 40) || null;
  const offering = str(body.offering_id, 40) || null;
  if (studio && !(studios ?? []).some((s) => s.id === studio)) throw new Problem('Choose one of the studios.');
  if (offering && !(offerings ?? []).some((o) => o.id === offering)) throw new Problem('Choose one of the programmes.');

  await limitByAddress(db, req, 'trial', 10);
  const { error } = await db.from('leads').insert({
    gym_id: gym.id,
    studio_id: studio,
    offering_id: offering,
    name,
    phone,
    preferred_time: str(body.preferred_time, 60) || null,
    message: str(body.message, 600) || null,
  });
  if (error) throw error;
  const contact = (studios ?? []).find((s) => s.id === studio) ?? (studios ?? [])[0];
  return { ok: true, studio_phone: contact?.phone ?? null };
});
