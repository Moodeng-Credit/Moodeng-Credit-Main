-- DRY RUN of 20270103190000_income_gap_answer. Changes nothing. Run this ONE statement: the last line raises an error on purpose, so everything is rolled back
-- and the answer comes back in the error text. Only counts, never a name, an amount or an id.
--
-- It reads the person page of up to 30 people as a team member (first those with such an answer), runs the whole migration, and reads them again.
-- "answered" = how many people have the answer in their newest pre-screening. MUST hold:
--   "has_key" = "tried", "right_answer" = "tried" (the key is the interview's own answer, or null), "shown" = the smaller of "answered" and "tried",
--   "when_missing" = 0, "changed" = 0 (without the new key every page is exactly as before), "signed_out", "not_team" = refused,
--   "helper_closed" = true, "key_once" = true.
do $dry$
declare
  v_admin uuid; v_other uuid; v_ids uuid[]; v_before jsonb[] := '{}'; v jsonb; v_want text; v_def text; k int;
  answered int; tried int := 0; has_key int := 0; right_answer int := 0; shown int := 0; when_missing int := 0; changed int := 0;
  v_out text := 'NOT refused'; v_not text := 'NOT refused'; v_once boolean;
begin
  select a.user_id into v_admin from public.admin_users a where a.active order by a.created_at limit 1;
  select u.id into v_other from public.users u where not exists (select 1 from public.admin_users a where a.user_id = u.id) order by u.created_at desc limit 1;
  with n as (select distinct on (p.user_id) p.user_id, p.id, p.created_at from public.pre_screenings p where p.user_id is not null order by p.user_id, p.created_at desc),
  x as (select n.user_id, n.created_at, coalesce(i.state #>> '{facts,gap,value}' in ('proof_right', 'other_account', 'cash', 'sales')
                 and i.state #>> '{facts,gap,status}' = 'said', false) as has
          from n left join public.intake_interviews i on i.pre_screening_id = n.id)
  select count(*) filter (where x.has), (array_agg(x.user_id order by x.has desc, x.created_at desc))[1:30] into answered, v_ids from x;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  for k in 1 .. coalesce(array_length(v_ids, 1), 0) loop
    v_before[k] := public.admin_user_dossier(v_ids[k]);
  end loop;

  execute $mig$-- What they answered when the papers showed less than they said (2027-01-03). The team's pay box says it next to the two figures: "They said ₱20,000 to
-- ₱25,000 a month, then agreed the papers are right." Most people answer it in the interview, and that answer is only in intake_interviews, which no page
-- may read. This gives the team that one answer and nothing else of the interview.
--
-- private.income_gap_for_team(p_user)   {v: 'proof_right' | 'other_account' | 'cash' | 'sales', at} of their newest pre-screening, or null. at = when they
--                                       answered it in the interview, else when they sent the income cards. Only admin_user_dossier calls it.
-- admin_user_dossier                    + user.income_gap (patched in place on what is live, right after loan_checkin)
--
-- Nothing here approves, rejects or changes a limit. Safe to run twice. A page from before this reads nothing new.
-- Rollback:
--   do $b$ declare v text := pg_get_functiondef('public.admin_user_dossier'::regproc); begin
--     execute replace(v, ', ''income_gap'', private.income_gap_for_team(u.id)', ''); end $b$;
--   drop function private.income_gap_for_team(uuid);
set lock_timeout = '5s';

create or replace function private.income_gap_for_team(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('v', g.v, 'at', coalesce(
           (select max(t.created_at) from public.intake_interview_steps t
             where t.pre_screening_id = g.id and t.fact = 'gap' and t.parsed #>> '{}' = g.v),
           g.intake_at))
    from (select s.id, s.intake_at, i.state #>> '{facts,gap,value}' as v, i.state #>> '{facts,gap,status}' as status
            -- The newest one, as the page reads the income cards: an answer never stands next to another pre-screening's amount.
            from (select p.id, p.intake_at from public.pre_screenings p where p.user_id = p_user order by p.created_at desc limit 1) s
            join public.intake_interviews i on i.pre_screening_id = s.id) g
   where g.status = 'said' and g.v in ('proof_right', 'other_account', 'cash', 'sales');
$$;
revoke all on function private.income_gap_for_team(uuid) from public, anon, authenticated, service_role;
comment on function private.income_gap_for_team(uuid) is
  'What they answered when the papers showed less than they said, from the interview. Team only, through admin_user_dossier.';

do $do$
declare
  v_def text := pg_get_functiondef('public.admin_user_dossier'::regproc);
  v_at constant text := '''loan_checkin'', private.loan_checkin_for_team(u.id)';
begin
  if position('income_gap_for_team' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_at, ''))) <> length(v_at) then
    raise exception 'admin_user_dossier: loan_checkin is not there exactly once';
  end if;
  execute replace(v_def, v_at, v_at || ', ''income_gap'', private.income_gap_for_team(u.id)');
end;
$do$;
$mig$;

  for k in 1 .. coalesce(array_length(v_ids, 1), 0) loop
    tried := tried + 1;
    v := public.admin_user_dossier(v_ids[k]);
    if v -> 'user' ? 'income_gap' then has_key := has_key + 1; end if;
    select case when i.state #>> '{facts,gap,status}' = 'said' and i.state #>> '{facts,gap,value}' in ('proof_right', 'other_account', 'cash', 'sales')
                then i.state #>> '{facts,gap,value}' end into v_want
      from (select p.id from public.pre_screenings p where p.user_id = v_ids[k] order by p.created_at desc limit 1) s
      left join public.intake_interviews i on i.pre_screening_id = s.id;
    if v #>> '{user,income_gap,v}' is not distinct from v_want then right_answer := right_answer + 1; end if;
    if v #>> '{user,income_gap,v}' is not null then
      shown := shown + 1;
      if v #>> '{user,income_gap,at}' is null then when_missing := when_missing + 1; end if;
    end if;
    if v #- '{user,income_gap}' is distinct from v_before[k] then changed := changed + 1; end if;
  end loop;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  begin perform public.admin_user_dossier(v_ids[1]); exception when insufficient_privilege then v_not := 'refused'; end;
  perform set_config('request.jwt.claims', '', true);
  begin perform public.admin_user_dossier(v_ids[1]); exception when insufficient_privilege then v_out := 'refused'; end;

  v_def := pg_get_functiondef('public.admin_user_dossier'::regproc);
  v_once := (length(v_def) - length(replace(v_def, 'income_gap_for_team', ''))) = length('income_gap_for_team');

  raise exception 'DRY RUN, nothing kept: %', jsonb_build_object('answered', answered, 'tried', tried, 'has_key', has_key, 'right_answer', right_answer,
    'shown', shown, 'when_missing', when_missing, 'changed', changed, 'signed_out', v_out, 'not_team', v_not, 'key_once', v_once,
    'helper_closed', not has_function_privilege('anon', 'private.income_gap_for_team(uuid)', 'execute')
      and not has_function_privilege('authenticated', 'private.income_gap_for_team(uuid)', 'execute')
      and not has_function_privilege('service_role', 'private.income_gap_for_team(uuid)', 'execute'));
end;
$dry$;
