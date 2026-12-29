-- A message the team writes by hand holds the check on quiet applications for 20 hours, not 2 (George, 2026-12-27).
--
-- The check never sends two reminders within 20 hours, but a message typed by a person is not in that list
-- (app_private.our_reminders), and the chat was left alone for 2 hours only: somebody the team had just asked by hand got
-- the same question again from the check. Now it waits as long as after a reminder of its own.
--
-- The one line in public.quiet_rows. The same 20 hours in code: TEAM_HOLD_MS in supabase/functions/_shared/quietCheck.ts.
-- Safe to run twice. ROLLBACK: the same with '20 hours' and '2 hours' changed round.
do $patch$
declare
  v_def text := pg_get_functiondef('public.quiet_rows(uuid[])'::regprocedure);
  v_old constant text := $a$when a.team_typed > now() - interval '2 hours' then 'team_in_chat'$a$;
  v_new constant text := $a$when a.team_typed > now() - interval '20 hours' then 'team_in_chat'$a$;
begin
  if position(v_new in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'quiet_rows changed: the line about the team is not there'; end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;
