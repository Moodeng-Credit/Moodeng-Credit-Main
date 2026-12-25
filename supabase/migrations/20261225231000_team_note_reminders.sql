-- A team note can carry a day to come back to it ("pays the old loan in full on Jan 2"). On that day it shows on
-- Admin → Home and under "For today" on Admin → Team notes, until it is sorted or gets another day. Nothing is sent.
-- ROLLBACK: put back admin_team_notes from 20261223220000 and admin_open_team_notes from 20261225230000;
--   drop function public.admin_team_note_remind(uuid, date); alter table public.team_notes drop column remind_on;

alter table public.team_notes add column if not exists remind_on date;

create or replace function public.admin_team_notes(p_user uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'source', t.source, 'lines', t.lines, 'reason', t.reason, 'at', t.created_at,
      'by', (select coalesce(u.display_name, u.username) from public.users u where u.id = t.made_by),
      'remindOn', t.remind_on) order by t.created_at desc)
    from public.team_notes t where t.user_id = p_user and t.done_at is null), '[]'::jsonb);
end;
$function$;

create or replace function public.admin_open_team_notes()
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'source', t.source, 'lines', t.lines, 'reason', t.reason, 'at', t.created_at,
      'by', (select coalesce(m.display_name, m.username) from public.users m where m.id = t.made_by),
      'remindOn', t.remind_on,
      'userId', t.user_id, 'name', u.display_name, 'username', u.username) order by t.created_at desc)
    from public.team_notes t join public.users u on u.id = t.user_id
    where t.done_at is null), '[]'::jsonb);
end;
$function$;

-- p_on null takes the day off again. Gives back the person's open notes, like the other note functions.
create or replace function public.admin_team_note_remind(p_id uuid, p_on date)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  update public.team_notes t set remind_on = p_on where t.id = p_id and t.done_at is null returning t.user_id into v_user;
  if v_user is null then raise exception 'note not found'; end if;
  return public.admin_team_notes(v_user);
end;
$function$;
revoke all on function public.admin_team_note_remind(uuid, date) from public, anon;
grant execute on function public.admin_team_note_remind(uuid, date) to authenticated;
