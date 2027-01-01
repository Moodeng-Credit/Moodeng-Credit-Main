-- What they answered when the papers showed less than they said (2027-01-03). The team's pay box says it next to the two figures: "They said ₱20,000 to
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
