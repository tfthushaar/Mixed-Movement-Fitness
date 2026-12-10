-- Taking a session off the timetable keeps its history: attendance, notes and the sessions it used
-- from packs. Upcoming bookings are cancelled without using anyone's session.
create function public.retire_slot(slot uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not exists (select 1 from slots where id = slot and gym_id = public.my_gym()) or not public.is_owner() then
    raise exception 'Only the owner can change the timetable.';
  end if;
  update slots set active = false where id = slot;
  update bookings set status = 'cancelled', cancelled_at = now(), pack_id = null
  where slot_id = slot and starts_at > now() and status in ('booked', 'waitlist');
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.retire_slot(uuid) from public, anon, authenticated;
grant execute on function public.retire_slot(uuid) to authenticated;
