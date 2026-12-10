-- Running a studio: locations, programmes, the weekly timetable, bookings with a waitlist and a
-- cancellation window, session packs, assessments, health profiles and trial requests.
--
--   studios          a gym's locations (e.g. Indiranagar, Vijayanagar)
--   offerings        the programmes it runs: personal, group, rehab, EMS, seniors (kind drives behaviour)
--   slots            the weekly timetable: programme, studio, trainer, weekday, start time, capacity
--   bookings         one member in one session (a slot on a date): booked, waitlist, cancelled,
--                    late_cancel, attended, no_show; plus what happened (EMS intensity, pain, note)
--   packs            sessions a member has bought, tracked (no payments): total, dates, programme
--   assessments      scores from the first assessment and every review, per template
--   health_profiles  conditions, mobility aids, emergency contact, EMS clearance
--   leads            free-trial requests from the studio's website
--
-- Booking rules live in gyms.features.booking: cancelHours (24), lateCancelUses (true),
-- bookAheadDays (14), emsGapHours (48), requireEmsClearance (true), timezone ('Asia/Kolkata').
-- Every write that has rules goes through a function here, so the apps can't skip them.

-- ============================================================ tables

create table public.studios (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 60),
  address text check (char_length(address) <= 240),
  phone text check (char_length(phone) <= 20),
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index studios_gym on public.studios (gym_id, position);

create table public.offerings (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 60),
  -- personal: 1:1; group: small batch; rehab: pain and progression tracked; ems: spacing, clearance
  -- and intensity; senior: balance and mobility; other: anything else.
  kind text not null default 'other' check (kind in ('personal', 'group', 'rehab', 'ems', 'senior', 'other')),
  description text check (char_length(description) <= 500),
  duration_min int not null default 60 check (duration_min between 10 and 240),
  capacity int not null default 1 check (capacity between 1 and 100),
  color text check (color ~ '^#[0-9A-Fa-f]{6}$'),
  active boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index offerings_gym on public.offerings (gym_id, position);

create table public.slots (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  studio_id uuid not null references public.studios on delete cascade,
  offering_id uuid not null references public.offerings on delete cascade,
  trainer_id uuid references public.profiles on delete set null,
  -- 0 = Sunday ... 6 = Saturday
  weekday int not null check (weekday between 0 and 6),
  start_time time not null,
  -- null: the programme's capacity
  capacity int check (capacity between 1 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index slots_gym on public.slots (gym_id, weekday, start_time);

create type public.booking_status as enum ('booked', 'waitlist', 'cancelled', 'late_cancel', 'attended', 'no_show');

create table public.packs (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  member_id uuid not null references public.profiles on delete cascade,
  -- null: any programme
  offering_id uuid references public.offerings on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sessions_total int not null check (sessions_total between 1 and 1000),
  starts_on date not null default current_date,
  expires_on date,
  note text check (char_length(note) <= 500),
  created_by uuid references public.profiles on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_on is null or expires_on >= starts_on)
);
create index packs_member on public.packs (member_id);
create index packs_gym on public.packs (gym_id);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  slot_id uuid not null references public.slots on delete cascade,
  member_id uuid not null references public.profiles on delete cascade,
  session_date date not null,
  starts_at timestamptz not null,
  status public.booking_status not null default 'booked',
  pack_id uuid references public.packs on delete set null,
  booked_by uuid references public.profiles on delete set null,
  -- What happened in the session, written by the trainer.
  ems_intensity int check (ems_intensity between 0 and 100),
  pain_before int check (pain_before between 0 and 10),
  pain_after int check (pain_after between 0 and 10),
  trainer_note text check (char_length(trainer_note) <= 1000),
  marked_by uuid references public.profiles on delete set null,
  marked_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (slot_id, session_date, member_id)
);
create index bookings_session on public.bookings (slot_id, session_date, status);
create index bookings_member on public.bookings (member_id, starts_at desc);
create index bookings_gym_time on public.bookings (gym_id, starts_at);
create index bookings_pack on public.bookings (pack_id) where pack_id is not null;

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  member_id uuid not null references public.profiles on delete cascade,
  author_id uuid references public.profiles on delete set null default auth.uid(),
  taken_on date not null default current_date,
  -- Which set of tests: fitness, rehab, senior, ems (the apps share the list).
  template text not null default 'fitness' check (template ~ '^[a-z_]{2,20}$'),
  -- { "weight_kg": 82.4, "pain_rest": 3, "chair_stand_30s": 11, ... } numbers only
  scores jsonb not null default '{}'::jsonb check (jsonb_typeof(scores) = 'object' and pg_column_size(scores) < 8000),
  notes text check (char_length(notes) <= 2000),
  -- What the member reads: written or edited by the coach (the AI can draft it).
  summary text check (char_length(summary) <= 2000),
  shared boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index assessments_member on public.assessments (member_id, taken_on desc);

create table public.health_profiles (
  member_id uuid primary key references public.profiles on delete cascade,
  -- back_pain, knee, shoulder, arthritis, osteoporosis, diabetes, hypertension, heart, asthma,
  -- recent_surgery, joint_replacement, pregnancy, pacemaker, epilepsy, other
  conditions text[] not null default '{}' check (cardinality(conditions) <= 20),
  injuries text check (char_length(injuries) <= 1000),
  medications text check (char_length(medications) <= 500),
  mobility_aid text check (mobility_aid in ('none', 'cane', 'walker', 'wheelchair')),
  emergency_name text check (char_length(emergency_name) <= 60),
  emergency_phone text check (char_length(emergency_phone) <= 20),
  doctor_cleared boolean not null default false,
  ems_cleared_on date,
  ems_cleared_by uuid references public.profiles on delete set null,
  updated_by uuid references public.profiles on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  studio_id uuid references public.studios on delete set null,
  offering_id uuid references public.offerings on delete set null,
  name text not null check (char_length(btrim(name)) between 2 and 60),
  phone text not null check (phone ~ '^\+?[0-9]{10,15}$'),
  preferred_time text check (char_length(preferred_time) <= 60),
  message text check (char_length(message) <= 600),
  status text not null default 'new' check (status in ('new', 'contacted', 'trial_booked', 'joined', 'not_now')),
  note text check (char_length(note) <= 600),
  handled_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index leads_gym on public.leads (gym_id, created_at desc);

-- A member's home studio.
alter table public.members add column studio_id uuid references public.studios on delete set null;

-- Demo gyms are seeded and reset by the demo function.
alter table public.gyms add column is_demo boolean not null default false;
alter table public.gyms add column demo_reset_at timestamptz;

create trigger studios_touch before update on public.studios for each row execute function public.touch_updated_at();
create trigger offerings_touch before update on public.offerings for each row execute function public.touch_updated_at();
create trigger slots_touch before update on public.slots for each row execute function public.touch_updated_at();
create trigger packs_touch before update on public.packs for each row execute function public.touch_updated_at();
create trigger bookings_touch before update on public.bookings for each row execute function public.touch_updated_at();
create trigger assessments_touch before update on public.assessments for each row execute function public.touch_updated_at();
create trigger health_touch before update on public.health_profiles for each row execute function public.touch_updated_at();
create trigger leads_touch before update on public.leads for each row execute function public.touch_updated_at();

-- ============================================================ row level security

alter table public.studios enable row level security;
alter table public.offerings enable row level security;
alter table public.slots enable row level security;
alter table public.packs enable row level security;
alter table public.bookings enable row level security;
alter table public.assessments enable row level security;
alter table public.health_profiles enable row level security;
alter table public.leads enable row level security;

revoke all on public.studios, public.offerings, public.slots, public.packs, public.bookings,
  public.assessments, public.health_profiles, public.leads from anon, authenticated;

-- Studios, programmes and the timetable: everyone in the gym reads them; the owner changes them.
create policy studios_read on public.studios for select to authenticated using (gym_id = public.my_gym());
create policy studios_owner on public.studios for all to authenticated
  using (gym_id = public.my_gym() and public.is_owner()) with check (gym_id = public.my_gym() and public.is_owner());
create policy offerings_read on public.offerings for select to authenticated using (gym_id = public.my_gym());
create policy offerings_owner on public.offerings for all to authenticated
  using (gym_id = public.my_gym() and public.is_owner()) with check (gym_id = public.my_gym() and public.is_owner());
create policy slots_read on public.slots for select to authenticated using (gym_id = public.my_gym());
create policy slots_owner on public.slots for all to authenticated
  using (gym_id = public.my_gym() and public.is_owner())
  with check (
    gym_id = public.my_gym() and public.is_owner()
    and exists (select 1 from studios s where s.id = studio_id and s.gym_id = public.my_gym())
    and exists (select 1 from offerings o where o.id = offering_id and o.gym_id = public.my_gym())
    and (trainer_id is null or exists (select 1 from profiles p where p.id = trainer_id and p.gym_id = public.my_gym() and p.role in ('owner', 'trainer')))
  );
grant select, insert, update, delete on public.studios, public.offerings, public.slots to authenticated;

-- Packs: the member reads their own; the member's coaches manage them.
create policy packs_member_read on public.packs for select to authenticated using (member_id = auth.uid() and gym_id = public.my_gym());
create policy packs_coach on public.packs for all to authenticated
  using (gym_id = public.my_gym() and public.coaches(member_id))
  with check (gym_id = public.my_gym() and public.coaches(member_id)
    and (offering_id is null or exists (select 1 from offerings o where o.id = offering_id and o.gym_id = public.my_gym())));
grant select, insert, update, delete on public.packs to authenticated;

-- Bookings: read by the member and by the gym's staff (trainers run every batch). Written only
-- through book_session, staff_book, cancel_booking and mark_booking, which hold the rules.
create policy bookings_member_read on public.bookings for select to authenticated using (member_id = auth.uid());
create policy bookings_staff_read on public.bookings for select to authenticated using (gym_id = public.my_gym() and public.is_staff());
grant select on public.bookings to authenticated;

-- Assessments: the member reads the shared ones; their coaches read and write them.
create policy assessments_member_read on public.assessments for select to authenticated using (member_id = auth.uid() and shared);
create policy assessments_coach on public.assessments for all to authenticated
  using (gym_id = public.my_gym() and public.coaches(member_id))
  with check (gym_id = public.my_gym() and public.coaches(member_id));
grant select, insert, update, delete on public.assessments to authenticated;

-- Health profiles: the member and their coaches. EMS clearance goes through set_ems_clearance.
create policy health_own on public.health_profiles for all to authenticated
  using (member_id = auth.uid()) with check (member_id = auth.uid());
create policy health_coach on public.health_profiles for all to authenticated
  using (public.coaches(member_id)) with check (public.coaches(member_id));
-- Column grants: EMS clearance and who changed the profile are never written directly.
grant select, delete on public.health_profiles to authenticated;
grant insert (member_id, conditions, injuries, medications, mobility_aid, emergency_name, emergency_phone, doctor_cleared)
  on public.health_profiles to authenticated;
grant update (member_id, conditions, injuries, medications, mobility_aid, emergency_name, emergency_phone, doctor_cleared)
  on public.health_profiles to authenticated;

create function public.health_stamp() returns trigger
language plpgsql as $$
begin
  new.updated_by := auth.uid();
  return new;
end $$;
create trigger health_stamp before insert or update on public.health_profiles for each row execute function public.health_stamp();

-- Leads: staff read and work them; new ones arrive through the trial function.
create policy leads_staff on public.leads for all to authenticated
  using (gym_id = public.my_gym() and public.is_staff()) with check (gym_id = public.my_gym() and public.is_staff());
grant select, update, delete on public.leads to authenticated;
grant insert on public.leads to authenticated;

grant update (studio_id) on public.members to authenticated;

-- ============================================================ helpers

create function public.gym_rule(g uuid, key text, dflt text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select features->'booking'->>key from gyms where id = g), dflt)
$$;

create function public.gym_tz(g uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(features->'booking'->>'timezone', '') from gyms where id = g), 'Asia/Kolkata')
$$;

-- Sessions a pack has used or holds: attended, no-shows and late cancellations use one; a booking holds one.
create function public.pack_used(pack uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from bookings where pack_id = pack and status in ('attended', 'no_show', 'late_cancel')
$$;
create function public.pack_held(pack uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from bookings where pack_id = pack and status = 'booked'
$$;

-- The pack a session should come out of: one for this programme (or any) that is valid on the day
-- and has a session left, the one ending soonest first.
create function public.pack_for(member uuid, offering uuid, on_date date) returns uuid
language sql stable security definer set search_path = public as $$
  select p.id from packs p
  where p.member_id = member
    and (p.offering_id is null or p.offering_id = offering)
    and p.starts_on <= on_date and (p.expires_on is null or p.expires_on >= on_date)
    and p.sessions_total > public.pack_used(p.id) + public.pack_held(p.id)
  order by p.offering_id is null, p.expires_on nulls last, p.created_at
  limit 1
$$;

-- ============================================================ booking

-- Books a member into a session, or onto its waitlist when it's full. by_staff relaxes nothing
-- except who may call it; the studio's rules apply the same way.
create function public.book_internal(member uuid, slot uuid, on_date date, by_whom uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s slots%rowtype;
  o offerings%rowtype;
  tz text;
  starts timestamptz;
  cap int;
  taken int;
  ahead int;
  gap int;
  clash timestamptz;
  existing bookings%rowtype;
  new_status booking_status;
  pk uuid;
  saved bookings%rowtype;
begin
  select * into s from slots where id = slot and active;
  if not found then raise exception 'That session is no longer on the timetable.'; end if;
  select * into o from offerings where id = s.offering_id;
  if not o.active then raise exception 'That programme isn''t running right now.'; end if;
  if not exists (select 1 from profiles where id = member and gym_id = s.gym_id and role = 'member') then
    raise exception 'That member isn''t in this gym.';
  end if;
  if extract(dow from on_date)::int <> s.weekday then raise exception 'That session doesn''t run on that day.'; end if;

  tz := public.gym_tz(s.gym_id);
  starts := (on_date + s.start_time) at time zone tz;
  if starts <= now() then raise exception 'That session has already started.'; end if;
  ahead := public.gym_rule(s.gym_id, 'bookAheadDays', '14')::int;
  if on_date > (now() at time zone tz)::date + ahead then
    raise exception 'Sessions open for booking % days ahead.', ahead;
  end if;

  if o.kind = 'ems' then
    if public.gym_rule(s.gym_id, 'requireEmsClearance', 'true')::boolean
       and (select ems_cleared_on from health_profiles where member_id = member) is null then
      raise exception 'EMS needs a quick health check with your coach first. Ask at the studio and they''ll clear you.';
    end if;
    gap := public.gym_rule(s.gym_id, 'emsGapHours', '48')::int;
    select b.starts_at into clash
    from bookings b join slots s2 on s2.id = b.slot_id join offerings o2 on o2.id = s2.offering_id
    where b.member_id = member and o2.kind = 'ems' and b.status in ('booked', 'attended', 'waitlist')
      and not (b.slot_id = slot and b.session_date = on_date)
      and abs(extract(epoch from (b.starts_at - starts))) < gap * 3600
    order by b.starts_at
    limit 1;
    if clash is not null then
      raise exception 'EMS sessions need % hours between them. There''s one on %.', gap, to_char(clash at time zone tz, 'Dy DD Mon, HH12:MI AM');
    end if;
  end if;

  -- One booking at a time per session, so two people can't take the last place together.
  perform pg_advisory_xact_lock(hashtextextended(slot::text || on_date::text, 0));
  select * into existing from bookings b where b.slot_id = slot and b.session_date = on_date and b.member_id = member;
  if found and existing.status in ('booked', 'waitlist', 'attended') then
    raise exception 'Already booked for this session.';
  end if;

  cap := coalesce(s.capacity, o.capacity);
  select count(*) into taken from bookings b where b.slot_id = slot and b.session_date = on_date and b.status in ('booked', 'attended');
  new_status := case when taken >= cap then 'waitlist' else 'booked' end;
  pk := case when new_status = 'booked' then public.pack_for(member, o.id, on_date) end;

  if existing.id is not null then
    update bookings set status = new_status, pack_id = pk, booked_by = by_whom, cancelled_at = null, created_at = now(),
      ems_intensity = null, pain_before = null, pain_after = null, trainer_note = null, marked_by = null, marked_at = null
    where id = existing.id returning * into saved;
  else
    insert into bookings (gym_id, slot_id, member_id, session_date, starts_at, status, pack_id, booked_by)
    values (s.gym_id, slot, member, on_date, starts, new_status, pk, by_whom) returning * into saved;
  end if;

  return jsonb_build_object('id', saved.id, 'status', saved.status, 'starts_at', saved.starts_at, 'pack', pk is not null,
    'waitlist_position', case when new_status = 'waitlist' then
      (select count(*) from bookings b where b.slot_id = slot and b.session_date = on_date and b.status = 'waitlist' and b.created_at <= saved.created_at) end);
end $$;

create function public.book_session(slot uuid, on_date date) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'member' or public.my_gym() is null then raise exception 'Join the gym to book sessions.'; end if;
  if not exists (select 1 from slots where id = slot and gym_id = public.my_gym()) then raise exception 'That session is no longer on the timetable.'; end if;
  return public.book_internal(auth.uid(), slot, on_date, auth.uid());
end $$;

-- Staff book for a member: phone bookings, seniors whose families call, walk-ins.
create function public.staff_book(member uuid, slot uuid, on_date date) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Only the gym''s staff can book for members.'; end if;
  if not exists (select 1 from slots where id = slot and gym_id = public.my_gym()) then raise exception 'That session is no longer on the timetable.'; end if;
  return public.book_internal(member, slot, on_date, auth.uid());
end $$;

-- Moves the first person on the waitlist into a place that just opened.
create function public.promote_waitlist(slot uuid, on_date date) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  w bookings%rowtype;
  cap int;
  taken int;
begin
  select coalesce(s.capacity, o.capacity) into cap from slots s join offerings o on o.id = s.offering_id where s.id = slot;
  select count(*) into taken from bookings where slot_id = slot and session_date = on_date and status in ('booked', 'attended');
  if taken >= cap then return null; end if;
  select * into w from bookings where slot_id = slot and session_date = on_date and status = 'waitlist' order by created_at limit 1;
  if not found then return null; end if;
  update bookings set status = 'booked',
    pack_id = public.pack_for(w.member_id, (select offering_id from slots where id = slot), on_date)
  where id = w.id;
  return w.member_id;
end $$;

-- Cancels a booking. Inside the studio's cancellation window it becomes a late cancellation, which
-- uses a session when the studio says so. Staff can waive that (a member called in sick).
create function public.cancel_booking(booking uuid, waive boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b bookings%rowtype;
  staff boolean;
  late boolean;
  hours int;
  new_status booking_status;
  promoted uuid;
begin
  select * into b from bookings where id = booking for update;
  if not found then raise exception 'That booking no longer exists.'; end if;
  staff := public.is_staff() and b.gym_id = public.my_gym();
  if b.member_id <> auth.uid() and not staff then raise exception 'You can''t change this booking.'; end if;
  if b.status not in ('booked', 'waitlist') then raise exception 'This booking can''t be cancelled now.'; end if;
  if b.starts_at <= now() then raise exception 'This session has already started.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(b.slot_id::text || b.session_date::text, 0));
  hours := public.gym_rule(b.gym_id, 'cancelHours', '24')::int;
  late := b.status = 'booked' and now() > b.starts_at - make_interval(hours => hours) and not (staff and waive);
  new_status := case when late and public.gym_rule(b.gym_id, 'lateCancelUses', 'true')::boolean then 'late_cancel' else 'cancelled' end;
  update bookings set status = new_status, cancelled_at = now(),
    pack_id = case when new_status = 'late_cancel' then pack_id end
  where id = booking;
  if b.status = 'booked' then promoted := public.promote_waitlist(b.slot_id, b.session_date); end if;
  return jsonb_build_object('status', new_status, 'late', late, 'promoted', promoted is not null);
end $$;

-- The trainer marks what happened: attended or a no-show, with the EMS intensity, pain before and
-- after, and a short note. 'booked' undoes a mark.
create function public.mark_booking(booking uuid, new_status text, intensity int default null, pain_before int default null,
  pain_after int default null, note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  b bookings%rowtype;
  pk uuid;
begin
  select * into b from bookings where id = booking for update;
  if not found then raise exception 'That booking no longer exists.'; end if;
  if not (public.is_staff() and b.gym_id = public.my_gym()) then raise exception 'Only the gym''s staff can mark attendance.'; end if;
  if new_status not in ('attended', 'no_show', 'booked') then raise exception 'Unknown attendance mark.'; end if;
  if b.status not in ('booked', 'attended', 'no_show') then raise exception 'This booking was cancelled.'; end if;
  if new_status <> 'booked' and b.starts_at > now() + interval '2 hours' then
    raise exception 'Mark attendance once the session is close or over.';
  end if;
  pk := coalesce(b.pack_id, public.pack_for(b.member_id, (select offering_id from slots where id = b.slot_id), b.session_date));
  update bookings set status = new_status::booking_status, pack_id = pk,
    ems_intensity = intensity, pain_before = mark_booking.pain_before, pain_after = mark_booking.pain_after,
    trainer_note = nullif(btrim(note), ''),
    marked_by = case when new_status = 'booked' then null else auth.uid() end,
    marked_at = case when new_status = 'booked' then null else now() end
  where id = booking;
end $$;

-- ============================================================ reading the schedule

-- Every session between two dates (at most five weeks), with places taken, the waitlist, and the
-- caller's own booking. One studio, or all of them.
create function public.schedule(from_date date, to_date date, studio uuid default null) returns table (
  slot_id uuid, session_date date, starts_at timestamptz, ends_at timestamptz,
  studio_id uuid, studio_name text, offering_id uuid, offering_name text, kind text, color text, duration_min int,
  trainer_id uuid, trainer_name text, capacity int, booked int, waitlist int,
  my_booking uuid, my_status public.booking_status, my_waitlist_position int
)
language sql stable security definer set search_path = public as $$
  with days as (
    select d::date as d from generate_series(from_date, least(to_date, from_date + 35), interval '1 day') d
  )
  select s.id, days.d,
    (days.d + s.start_time) at time zone public.gym_tz(s.gym_id),
    (days.d + s.start_time) at time zone public.gym_tz(s.gym_id) + make_interval(mins => o.duration_min),
    st.id, st.name, o.id, o.name, o.kind, o.color, o.duration_min,
    t.id, t.display_name, coalesce(s.capacity, o.capacity),
    (select count(*)::int from bookings b where b.slot_id = s.id and b.session_date = days.d and b.status in ('booked', 'attended')),
    (select count(*)::int from bookings b where b.slot_id = s.id and b.session_date = days.d and b.status = 'waitlist'),
    mine.id, mine.status,
    case when mine.status = 'waitlist' then
      (select count(*)::int from bookings b where b.slot_id = s.id and b.session_date = days.d and b.status = 'waitlist' and b.created_at <= mine.created_at) end
  from slots s
  join days on extract(dow from days.d)::int = s.weekday
  join offerings o on o.id = s.offering_id and o.active
  join studios st on st.id = s.studio_id
  left join profiles t on t.id = s.trainer_id
  left join bookings mine on mine.slot_id = s.id and mine.session_date = days.d and mine.member_id = auth.uid()
  where s.gym_id = public.my_gym() and s.active and (studio is null or s.studio_id = studio)
  order by 3, st.position, o.position
$$;

-- A member's own sessions around today, newest last, with what the trainer recorded.
create function public.my_sessions(days_back int default 60, days_ahead int default 21) returns table (
  id uuid, slot_id uuid, session_date date, starts_at timestamptz, status public.booking_status,
  studio_name text, offering_name text, kind text, duration_min int, trainer_name text,
  ems_intensity int, pain_before int, pain_after int, trainer_note text, waitlist_position int, has_pack boolean
)
language sql stable security definer set search_path = public as $$
  select b.id, b.slot_id, b.session_date, b.starts_at, b.status, st.name, o.name, o.kind, o.duration_min, t.display_name,
    b.ems_intensity, b.pain_before, b.pain_after, b.trainer_note,
    case when b.status = 'waitlist' then
      (select count(*)::int from bookings w where w.slot_id = b.slot_id and w.session_date = b.session_date and w.status = 'waitlist' and w.created_at <= b.created_at) end,
    b.pack_id is not null
  from bookings b
  join slots s on s.id = b.slot_id
  join offerings o on o.id = s.offering_id
  join studios st on st.id = s.studio_id
  left join profiles t on t.id = s.trainer_id
  where b.member_id = auth.uid()
    and b.starts_at between now() - make_interval(days => greatest(days_back, 0)) and now() + make_interval(days => greatest(days_ahead, 0))
  order by b.starts_at
$$;

-- Packs with what's used, held by bookings, and left. Members get their own; staff a member's or
-- every member's they coach.
create function public.pack_status(member uuid default null) returns table (
  id uuid, member_id uuid, name text, offering_id uuid, offering_name text, sessions_total int,
  used int, held int, remaining int, starts_on date, expires_on date, active boolean, note text, created_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select p.id, p.member_id, p.name, p.offering_id, o.name, p.sessions_total,
    public.pack_used(p.id), public.pack_held(p.id),
    greatest(p.sessions_total - public.pack_used(p.id) - public.pack_held(p.id), 0),
    p.starts_on, p.expires_on,
    (p.expires_on is null or p.expires_on >= (now() at time zone public.gym_tz(p.gym_id))::date)
      and p.sessions_total > public.pack_used(p.id),
    p.note, p.created_at
  from packs p
  left join offerings o on o.id = p.offering_id
  where p.gym_id = public.my_gym()
    and (case when public.is_staff() then (member is null or p.member_id = member) and public.coaches(p.member_id)
              else p.member_id = auth.uid() end)
  order by p.created_at desc
$$;

-- One row per member the caller coaches: home studio, sessions, packs, assessments and health
-- flags, for the members list and the warning signs.
create function public.members_overview() returns table (
  member_id uuid, studio_id uuid, next_session timestamptz, last_attended timestamptz,
  attended_28 int, no_shows_28 int, late_cancels_28 int, booked_upcoming int,
  sessions_left int, pack_expires_on date, has_active_pack boolean, last_assessment date,
  programmes text[], conditions text[], mobility_aid text, ems_cleared boolean, pain_last int
)
language sql stable security definer set search_path = public as $$
  select m.member_id, m.studio_id,
    (select min(b.starts_at) from bookings b where b.member_id = m.member_id and b.status = 'booked' and b.starts_at > now()),
    (select max(b.starts_at) from bookings b where b.member_id = m.member_id and b.status = 'attended'),
    (select count(*)::int from bookings b where b.member_id = m.member_id and b.status = 'attended' and b.starts_at > now() - interval '28 days'),
    (select count(*)::int from bookings b where b.member_id = m.member_id and b.status = 'no_show' and b.starts_at > now() - interval '28 days'),
    (select count(*)::int from bookings b where b.member_id = m.member_id and b.status = 'late_cancel' and b.starts_at > now() - interval '28 days'),
    (select count(*)::int from bookings b where b.member_id = m.member_id and b.status = 'booked' and b.starts_at > now()),
    (select coalesce(sum(greatest(p.sessions_total - public.pack_used(p.id) - public.pack_held(p.id), 0)), 0)::int from packs p
      where p.member_id = m.member_id and (p.expires_on is null or p.expires_on >= current_date)),
    (select min(p.expires_on) from packs p where p.member_id = m.member_id and p.expires_on >= current_date
      and p.sessions_total > public.pack_used(p.id)),
    exists (select 1 from packs p where p.member_id = m.member_id and (p.expires_on is null or p.expires_on >= current_date)
      and p.sessions_total > public.pack_used(p.id)),
    (select max(a.taken_on) from assessments a where a.member_id = m.member_id),
    array(select distinct o.name from bookings b join slots s on s.id = b.slot_id join offerings o on o.id = s.offering_id
      where b.member_id = m.member_id and b.starts_at > now() - interval '60 days' and b.status in ('booked', 'attended')
      union select o.name from packs p join offerings o on o.id = p.offering_id where p.member_id = m.member_id
        and (p.expires_on is null or p.expires_on >= current_date)),
    coalesce(h.conditions, '{}'), h.mobility_aid, h.ems_cleared_on is not null,
    (select coalesce(b.pain_after, b.pain_before) from bookings b where b.member_id = m.member_id and b.status = 'attended'
      and coalesce(b.pain_after, b.pain_before) is not null order by b.starts_at desc limit 1)
  from members m
  join profiles p on p.id = m.member_id and p.gym_id = public.my_gym()
  left join health_profiles h on h.member_id = m.member_id
  where public.coaches(m.member_id)
$$;

-- The studio's numbers over a period: sessions, places, attendance, by weekday and hour, by
-- programme, by trainer and by studio. Staff only.
create function public.studio_stats(from_date date, to_date date, studio uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  g uuid := public.my_gym();
  tz text;
  result jsonb;
begin
  if not public.is_staff() then raise exception 'Staff only.'; end if;
  tz := public.gym_tz(g);
  with days as (
    select d::date as d from generate_series(from_date, least(to_date, from_date + 120), interval '1 day') d
  ),
  sessions as (
    select s.id as slot_id, days.d, s.weekday, s.start_time, s.studio_id, s.offering_id, s.trainer_id,
      coalesce(s.capacity, o.capacity) as cap, o.name as offering, o.kind,
      (days.d + s.start_time) at time zone tz as starts_at
    from slots s join days on extract(dow from days.d)::int = s.weekday
    join offerings o on o.id = s.offering_id
    where s.gym_id = g and s.active and (studio is null or s.studio_id = studio)
      and s.created_at::date <= days.d
  ),
  per as (
    select se.*,
      (select count(*) from bookings b where b.slot_id = se.slot_id and b.session_date = se.d and b.status in ('booked', 'attended', 'no_show')) as taken,
      (select count(*) from bookings b where b.slot_id = se.slot_id and b.session_date = se.d and b.status = 'attended') as attended,
      (select count(*) from bookings b where b.slot_id = se.slot_id and b.session_date = se.d and b.status = 'no_show') as no_show,
      (select count(*) from bookings b where b.slot_id = se.slot_id and b.session_date = se.d and b.status = 'late_cancel') as late_cancel,
      (select count(*) from bookings b where b.slot_id = se.slot_id and b.session_date = se.d and b.status = 'waitlist') as waitlist
    from sessions se
  )
  select jsonb_build_object(
    'sessions', (select count(*) from per),
    'places', (select coalesce(sum(cap), 0) from per),
    'taken', (select coalesce(sum(taken), 0) from per),
    'attended', (select coalesce(sum(attended), 0) from per where starts_at <= now()),
    'due', (select coalesce(sum(taken), 0) from per where starts_at <= now()),
    'no_show', (select coalesce(sum(no_show), 0) from per),
    'late_cancel', (select coalesce(sum(late_cancel), 0) from per),
    'waitlist', (select coalesce(sum(waitlist), 0) from per),
    'grid', (select coalesce(jsonb_agg(x order by x->>'weekday', x->>'hour'), '[]'::jsonb) from (
      select jsonb_build_object('weekday', weekday, 'hour', extract(hour from start_time)::int,
        'places', sum(cap), 'taken', sum(taken), 'sessions', count(*)) as x
      from per group by weekday, extract(hour from start_time)) q),
    'by_offering', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select jsonb_build_object('name', offering, 'kind', kind, 'sessions', count(*), 'places', sum(cap), 'taken', sum(taken),
        'attended', sum(attended), 'no_show', sum(no_show)) as x from per group by offering, kind) q),
    'by_trainer', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select jsonb_build_object('trainer_id', per.trainer_id, 'name', coalesce(p.display_name, 'Unassigned'), 'sessions', count(*),
        'attended', sum(attended), 'taken', sum(taken)) as x
      from per left join profiles p on p.id = per.trainer_id group by per.trainer_id, p.display_name) q),
    'by_studio', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select jsonb_build_object('studio_id', per.studio_id, 'name', st.name, 'sessions', count(*), 'places', sum(cap), 'taken', sum(taken),
        'attended', sum(attended)) as x
      from per join studios st on st.id = per.studio_id group by per.studio_id, st.name) q)
  ) into result;
  return result;
end $$;

-- ============================================================ member details staff set

create function public.set_member_studio(member uuid, studio uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.coaches(member) then raise exception 'That member isn''t one of yours.'; end if;
  if studio is not null and not exists (select 1 from studios where id = studio and gym_id = public.my_gym()) then
    raise exception 'That studio isn''t in your gym.';
  end if;
  update members set studio_id = studio where member_id = member;
end $$;

create function public.set_ems_clearance(member uuid, cleared boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.coaches(member) then raise exception 'That member isn''t one of yours.'; end if;
  insert into health_profiles (member_id, ems_cleared_on, ems_cleared_by, updated_by)
  values (member, case when cleared then current_date end, case when cleared then auth.uid() end, auth.uid())
  on conflict (member_id) do update set ems_cleared_on = excluded.ems_cleared_on, ems_cleared_by = excluded.ems_cleared_by, updated_by = auth.uid();
end $$;

-- ============================================================ leaving a gym, leaderboards

-- What a gym held about a member goes when they leave it: coaching, bookings, packs, assessments.
create or replace function public.forget_coaching(member uuid) returns void
language sql security definer set search_path = public as $$
  delete from messages where member_id = member;
  delete from checkins where member_id = member;
  delete from coach_targets where member_id = member;
  delete from trainer_notes where member_id = member;
  delete from programs where member_id = member;
  delete from post_rsvps where member_id = member;
  delete from bookings where member_id = member;
  delete from packs where member_id = member;
  delete from assessments where member_id = member;
$$;

-- Sessions at the studio count on the leaderboard as well as workouts members log themselves.
create or replace function public.gym_leaderboard(metric text, from_date date, to_date date)
returns table (rank int, member_id uuid, name text, value numeric, is_me boolean)
language sql stable security definer set search_path = public as $$
  with people as (
    select m.member_id, coalesce(nullif(btrim(m.board_name), ''), nullif(split_part(p.display_name, ' ', 1), ''), 'Member') as name
    from members m join profiles p on p.id = m.member_id
    where p.gym_id = public.my_gym() and m.leaderboard
  ),
  workouts as (
    select r.member_id, r.id, r.data->>'date_key' as d
    from member_rows r join people using (member_id)
    where r.tbl = 'workouts' and not r.deleted and r.data->>'ended_at' is not null
      and r.data->>'date_key' between from_date::text and to_date::text
  ),
  studio as (
    select b.member_id, b.session_date::text as d
    from bookings b join people using (member_id)
    where b.status = 'attended' and b.session_date between from_date and to_date
  ),
  cardio as (
    select r.member_id, r.data->>'date_key' as d, coalesce((r.data->>'distance_km')::numeric, 0) as km
    from member_rows r join people using (member_id)
    where r.tbl = 'cardio_sessions' and not r.deleted
      and r.data->>'date_key' between from_date::text and to_date::text
  ),
  scores as (
    select pe.member_id, pe.name,
      case metric
        when 'sessions' then (select count(*) from workouts w where w.member_id = pe.member_id)
                           + (select count(*) from cardio c where c.member_id = pe.member_id)
                           + (select count(*) from studio s where s.member_id = pe.member_id)
        when 'active_days' then (select count(distinct d) from (
                                   select d from workouts w where w.member_id = pe.member_id
                                   union select d from cardio c where c.member_id = pe.member_id
                                   union select d from studio s where s.member_id = pe.member_id) x)
        when 'cardio_km' then (select round(coalesce(sum(km), 0), 1) from cardio c where c.member_id = pe.member_id)
        when 'volume' then (
          select round(coalesce(sum((s.data->>'weight_kg')::numeric * (s.data->>'reps')::numeric), 0))
          from member_rows s join workouts w on w.member_id = s.member_id and w.id = s.data->>'workout_id'
          where s.member_id = pe.member_id and s.tbl = 'workout_sets' and not s.deleted
            and s.data->>'completed_at' is not null and coalesce(s.data->>'kind', 'working') <> 'warmup'
            and s.data->>'weight_kg' is not null and s.data->>'reps' is not null)
        when 'steps' then (
          select round(coalesce(sum((r.data->>'value')::numeric), 0))
          from member_rows r
          where r.member_id = pe.member_id and r.tbl = 'health_markers' and not r.deleted
            and r.data->>'kind' = 'steps' and r.data->>'date_key' between from_date::text and to_date::text)
        else 0
      end::numeric as value
    from people pe
  )
  select (rank() over (order by value desc))::int, member_id, name, value, member_id = auth.uid()
  from scores
  where value > 0 or member_id = auth.uid()
  order by value desc, name
  limit 100
$$;

-- ============================================================ who may call what

revoke execute on function public.gym_rule(uuid, text, text), public.gym_tz(uuid), public.pack_used(uuid), public.pack_held(uuid),
  public.pack_for(uuid, uuid, date), public.book_internal(uuid, uuid, date, uuid), public.promote_waitlist(uuid, date),
  public.book_session(uuid, date), public.staff_book(uuid, uuid, date), public.cancel_booking(uuid, boolean),
  public.mark_booking(uuid, text, int, int, int, text), public.schedule(date, date, uuid), public.my_sessions(int, int),
  public.pack_status(uuid), public.members_overview(), public.studio_stats(date, date, uuid),
  public.set_member_studio(uuid, uuid), public.set_ems_clearance(uuid, boolean)
  from public, anon, authenticated;

grant execute on function public.book_session(uuid, date), public.staff_book(uuid, uuid, date),
  public.cancel_booking(uuid, boolean), public.mark_booking(uuid, text, int, int, int, text),
  public.schedule(date, date, uuid), public.my_sessions(int, int), public.pack_status(uuid),
  public.members_overview(), public.studio_stats(date, date, uuid),
  public.set_member_studio(uuid, uuid), public.set_ems_clearance(uuid, boolean)
  to authenticated;

-- Replacing these keeps their grants; said plainly. The edge functions call forget_coaching too.
grant execute on function public.gym_leaderboard(text, date, date) to authenticated;
grant execute on function public.forget_coaching(uuid) to service_role;
