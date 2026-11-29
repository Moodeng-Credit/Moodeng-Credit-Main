-- Admin "Income check" page (/admin/income-checks, docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md section 4):
-- the few fields the page shows that admin_income_checks / admin_income_check (20261129200000_income_intake.sql)
-- do not return. NEW functions only: the two existing RPCs are left exactly as they are.
--
-- WHAT THIS ADDS (admins only; read only; nothing is written)
--   1. admin_income_check_people(p_ids uuid[]): for up to 200 pre-screening ids, the account handle (username,
--      display name, loan access status), the work answer, whether the files were removed, who decided and when,
--      and the AI's own words from the pre-screening grade (summary, flags, the name read on the income proof).
--   2. admin_income_checks_for_user(p_user uuid): the income checks of one account, newest first (at most 5),
--      for the "Income check" row on /admin/user/:id.
--
-- Safe to run more than once (create or replace, same signatures). No table, column or row is changed.
-- ROLLBACK: drop function public.admin_income_check_people(uuid[]); drop function public.admin_income_checks_for_user(uuid);
-- Tests: supabase/tests/admin_income_check_fields.test.sql.

create or replace function public.admin_income_check_people(p_ids uuid[])
returns table (
  id uuid, user_id uuid, username text, display_name text, loan_access_status text, work text,
  files_removed_at timestamptz, team_decided_by text, team_decided_at timestamptz,
  ai_summary text, ai_flags jsonb, proof_holder text)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then
    return;
  end if;
  if cardinality(p_ids) > 200 then
    raise exception 'too_many_ids' using errcode = '22023';
  end if;
  return query
  select p.id, p.user_id, u.username::text, u.display_name::text, u.loan_access_status::text,
         coalesce(p.intake, p.draft_intake)->>'work',
         p.files_removed_at, p.team_decided_by::text, p.team_decided_at,
         left(p.grade->>'summary', 2000),
         case when jsonb_typeof(p.grade->'flags') = 'array' then p.grade->'flags' else '[]'::jsonb end,
         left(p.grade->'income'->'read'->>'holder_name', 200)
  from public.pre_screenings p
  left join public.users u on u.id = p.user_id
  where p.id = any (p_ids) and p.intake_flow;
end;
$function$;

create or replace function public.admin_income_checks_for_user(p_user uuid)
returns table (id uuid, finished_at timestamptz, outcome text, "group" text, tier text, team_status text)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return query
  select p.id, p.sent_at, p.intake_result->>'outcome', p.intake_result->>'group', p.intake_result->>'tier',
         coalesce(p.team_decision, 'pending')
  from public.pre_screenings p
  where p.user_id = p_user and p.intake_flow and p.intake_result is not null
  order by p.sent_at desc nulls last, p.id
  limit 5;
end;
$function$;

revoke all on function public.admin_income_check_people(uuid[]) from public, anon;
grant execute on function public.admin_income_check_people(uuid[]) to authenticated;
revoke all on function public.admin_income_checks_for_user(uuid) from public, anon;
grant execute on function public.admin_income_checks_for_user(uuid) to authenticated;
