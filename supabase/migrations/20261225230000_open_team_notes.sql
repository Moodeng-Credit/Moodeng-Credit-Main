-- Every open team note in one read, with whose it is: for Admin → Team notes, and so the note shows next to the person
-- on Collect. Until now a note was only seen by opening that one account. Read only, admins only.
-- ROLLBACK: drop function public.admin_open_team_notes();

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
      'userId', t.user_id, 'name', u.display_name, 'username', u.username) order by t.created_at desc)
    from public.team_notes t join public.users u on u.id = t.user_id
    where t.done_at is null), '[]'::jsonb);
end;
$function$;
revoke all on function public.admin_open_team_notes() from public, anon;
grant execute on function public.admin_open_team_notes() to authenticated;
