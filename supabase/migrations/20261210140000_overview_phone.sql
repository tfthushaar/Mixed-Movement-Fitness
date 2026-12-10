-- Coaches need a member's phone number for reminders on WhatsApp and calls. Members sign in with it,
-- so it lives in their sign-in address; the overview (coaches only) passes it on.
drop function public.members_overview();

create function public.members_overview() returns table (
  member_id uuid, studio_id uuid, next_session timestamptz, last_attended timestamptz,
  attended_28 int, no_shows_28 int, late_cancels_28 int, booked_upcoming int,
  sessions_left int, pack_expires_on date, has_active_pack boolean, last_assessment date,
  programmes text[], conditions text[], mobility_aid text, ems_cleared boolean, pain_last int, phone text
)
language sql stable security definer set search_path = public, auth as $$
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
    array(select o.name from bookings b join slots s on s.id = b.slot_id join offerings o on o.id = s.offering_id
      where b.member_id = m.member_id and b.starts_at > now() - interval '60 days' and b.status in ('booked', 'attended')
      union select o.name from packs p join offerings o on o.id = p.offering_id where p.member_id = m.member_id
        and (p.expires_on is null or p.expires_on >= current_date)),
    coalesce(h.conditions, '{}'), h.mobility_aid, h.ems_cleared_on is not null,
    (select coalesce(b.pain_after, b.pain_before) from bookings b where b.member_id = m.member_id and b.status = 'attended'
      and coalesce(b.pain_after, b.pain_before) is not null order by b.starts_at desc limit 1),
    (select case when u.email ~ '^91[0-9]{10}@phone\.metakai\.app$' then substr(u.email, 3, 10)
                 when u.email ~ '^[0-9]{10,15}@phone\.metakai\.app$' then split_part(u.email, '@', 1) end
     from auth.users u where u.id = m.member_id)
  from members m
  join profiles p on p.id = m.member_id and p.gym_id = public.my_gym()
  left join health_profiles h on h.member_id = m.member_id
  where public.coaches(m.member_id)
$$;

revoke execute on function public.members_overview() from public, anon, authenticated;
grant execute on function public.members_overview() to authenticated;
