-- Admin → Requests and the person page said "Not approved to borrow yet: decide on their page first" about people the
-- team had already said yes to for a call (George, 2026-12-26). Both now get where that person stands from the one rule
-- that knows, app_private.person_stage (docs/STUCK_PEOPLE.md): never a second rule here.
-- Read only. Asked only for people who are not approved and not rejected.
-- ROLLBACK: patch the 'stuck' line out of both functions, then drop function app_private.request_stuck(public.users).

create or replace function app_private.request_stuck(u public.users)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $$
declare
  v jsonb;
begin
  if u.loan_access_status::text in ('approved', 'rejected') then return null; end if;
  v := app_private.person_stage(u.id);
  if v is null then return null; end if;
  return jsonb_build_object('stage', v -> 'stage', 'whose', v -> 'whose', 'blocker', v -> 'blocker', 'since', v -> 'since',
    'line', app_private.stage_team_line(v));
exception when others then
  -- The card falls back to its old words; the page must still open.
  raise warning 'request_stuck(%): %', u.id, sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.request_stuck(public.users) from public, anon, authenticated;

do $$
declare
  f record;
  v_def text;
  v_old text := '''access'', u.loan_access_status,';
begin
  for f in select unnest(array['public.admin_request_pipeline(integer)', 'public.admin_unsent_why(uuid[])']) as sig loop
    v_def := pg_get_functiondef(f.sig::regprocedure);
    if position('request_stuck' in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
      raise exception '% is not the version this change expects', f.sig;
    end if;
    execute replace(v_def, v_old, v_old || E'\n      ''stuck'', app_private.request_stuck(u),');
  end loop;
end $$;
