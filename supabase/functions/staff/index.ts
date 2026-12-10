// Account changes that need the service key: owners add trainers and remove people, staff reset
// passwords (members can't receive reset emails), and anyone can delete their own account.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';

import { admin, caller, checkPassword, createLogin, randomCode, staffEmail, USERNAME, type Caller } from '../_shared/accounts.ts';
import { Problem, serve, str } from '../_shared/http.ts';

async function target(db: SupabaseClient, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Problem('Unknown person.');
  const { data } = await db.from('profiles').select('id, role, gym_id, display_name').eq('id', id).maybeSingle();
  if (!data) throw new Problem('That person no longer has an account.', 404);
  return data as { id: string; role: Caller['role']; gym_id: string | null; display_name: string };
}

/** Owners manage everyone in their gym; trainers the members they coach. */
async function mayManage(db: SupabaseClient, me: Caller, person: Awaited<ReturnType<typeof target>>) {
  if (!me.gym_id || person.gym_id !== me.gym_id || person.id === me.id) return false;
  if (me.role === 'owner') return person.role !== 'owner';
  if (me.role !== 'trainer' || person.role !== 'member') return false;
  const { data: gym } = await db.from('gyms').select('trainers_see_all').eq('id', me.gym_id).single();
  if (gym?.trainers_see_all) return true;
  const { data: link } = await db.from('members').select('trainer_id').eq('member_id', person.id).maybeSingle();
  return link?.trainer_id === me.id;
}

/** What the gym held about a member goes when they leave it. The list lives in one place: the database. */
async function forgetCoaching(db: SupabaseClient, memberId: string) {
  const { error } = await db.rpc('forget_coaching', { member: memberId });
  if (error) throw error;
}

async function trainerCode(db: SupabaseClient, gymId: string, username: string) {
  const { data: gym } = await db.from('gyms').select('join_code').eq('id', gymId).single();
  const base = `${gym?.join_code ?? 'gym'}-${username.replace(/[^a-z0-9]/g, '')}`.slice(0, 32).replace(/-+$/, '');
  for (const candidate of [base, `${base.slice(0, 27)}-${randomCode()}`]) {
    const [{ data: a }, { data: b }] = await Promise.all([
      db.from('gyms').select('id').eq('join_code', candidate).maybeSingle(),
      db.from('profiles').select('id').eq('invite_code', candidate).maybeSingle(),
    ]);
    if (!a && !b && /^[a-z0-9][a-z0-9-]{2,30}[a-z0-9]$/.test(candidate)) return candidate;
  }
  return null;
}

serve(async (body, req) => {
  const db = admin();
  const me = await caller(db, req);
  const action = str(body.action, 40);

  switch (action) {
    case 'create_trainer': {
      if (me.role !== 'owner' || !me.gym_id) throw new Problem('Only the gym owner can add trainers.', 403);
      const name = str(body.name, 60);
      const username = str(body.username, 32).toLowerCase();
      if (!name) throw new Problem('Enter the trainer’s name.');
      if (!USERNAME.test(username)) throw new Problem('Usernames are 3 to 32 letters or numbers (dots, dashes and underscores are fine).');
      const { data: taken } = await db.from('profiles').select('id').eq('username', username).maybeSingle();
      if (taken) throw new Problem('That username is taken. Try another.', 409);
      const password = typeof body.password === 'string' ? body.password : '';
      const id = await createLogin(db, staffEmail(username), password, name);
      const { error } = await db.from('profiles').insert({
        id,
        gym_id: me.gym_id,
        role: 'trainer',
        display_name: name,
        username,
        invite_code: await trainerCode(db, me.gym_id, username),
      });
      if (error) {
        await db.auth.admin.deleteUser(id).catch(() => {});
        throw error;
      }
      return { ok: true, id, username };
    }

    case 'reset_password': {
      const person = await target(db, str(body.user_id, 40));
      if (!(await mayManage(db, me, person))) throw new Problem('You can’t change this person’s password.', 403);
      const password = typeof body.password === 'string' ? body.password : '';
      checkPassword(password);
      const { error } = await db.auth.admin.updateUserById(person.id, { password });
      if (error) throw new Problem('Choose a stronger password: at least 8 characters, not a common one.');
      return { ok: true };
    }

    case 'remove_member': {
      if (me.role !== 'owner') throw new Problem('Only the gym owner can remove members.', 403);
      const person = await target(db, str(body.user_id, 40));
      if (person.role !== 'member' || !(await mayManage(db, me, person))) throw new Problem('That member isn’t in your gym.', 403);
      // The member keeps their account and their own data; they just leave the gym.
      await forgetCoaching(db, person.id);
      await db.from('members').delete().eq('member_id', person.id);
      await db.from('profiles').update({ gym_id: null }).eq('id', person.id);
      return { ok: true };
    }

    case 'remove_trainer': {
      if (me.role !== 'owner') throw new Problem('Only the gym owner can remove trainers.', 403);
      const person = await target(db, str(body.user_id, 40));
      if (person.role !== 'trainer' || person.gym_id !== me.gym_id) throw new Problem('That trainer isn’t in your gym.', 403);
      await db.from('members').update({ trainer_id: null }).eq('trainer_id', person.id);
      const { error } = await db.auth.admin.deleteUser(person.id);
      if (error) throw error;
      return { ok: true };
    }

    case 'delete_account': {
      // Right to erasure: the account and every row that belongs to it (member data cascades).
      if (me.role === 'owner') throw new Problem('Owners delete the whole gym from Gym settings.', 400);
      if (me.platform_admin) throw new Problem('Platform admin accounts can’t be deleted here.', 400);
      if (me.role === 'member') await forgetCoaching(db, me.id);
      if (me.role === 'trainer') await db.from('members').update({ trainer_id: null }).eq('trainer_id', me.id);
      const { error } = await db.auth.admin.deleteUser(me.id);
      if (error) throw error;
      return { ok: true };
    }

    case 'delete_gym': {
      if (me.role !== 'owner' || !me.gym_id) throw new Problem('Only the gym owner can delete the gym.', 403);
      const { data: gym } = await db.from('gyms').select('id, name').eq('id', me.gym_id).single();
      if (!gym || str(body.confirm, 80).toLowerCase() !== gym.name.toLowerCase()) throw new Problem('Type the gym’s name exactly to confirm.');
      // Members keep their accounts and their own logs; everything the gym held about them goes.
      const { data: people } = await db.from('profiles').select('id, role').eq('gym_id', gym.id);
      for (const p of people ?? []) {
        if (p.role === 'member') {
          await forgetCoaching(db, p.id);
          await db.from('members').delete().eq('member_id', p.id);
          await db.from('profiles').update({ gym_id: null }).eq('id', p.id);
        }
      }
      await db.storage.from('gym-assets').list(gym.id).then(async ({ data }) => {
        if (data?.length) await db.storage.from('gym-assets').remove(data.map((f) => `${gym.id}/${f.name}`));
      });
      await db.from('gyms').delete().eq('id', gym.id);
      for (const p of people ?? []) {
        if (p.role === 'trainer' || (p.role === 'owner' && p.id !== me.id)) await db.auth.admin.deleteUser(p.id).catch(() => {});
      }
      if (!me.platform_admin) await db.auth.admin.deleteUser(me.id);
      return { ok: true };
    }

    default:
      throw new Problem('Unknown action.');
  }
});
