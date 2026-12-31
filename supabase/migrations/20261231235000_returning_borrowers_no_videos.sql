-- The surprise video questions are for people we do not know yet (George, 2026-12-31). Somebody who has paid back a
-- loan in full is not asked any more, on no loan. Before: everybody, once in 90 days (20261216150000).
-- A refunded or test loan does not count as paid back (app_private.is_loan_fully_repaid). The test list
-- (video_questions_test_user_ids) still wins. A set somebody left open simply is not asked for.
-- Tests: supabase/tests/returning_borrowers_no_videos.test.sql. Safe to run twice.

-- The live function must be the one this file was written against (live read 2026-12-31) or its own version.
do $$
begin
  if coalesce((select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure('app_private.video_questions_on(uuid)')), '-')
     not in ('18defb29eb54ac54827e6a9c84bbd4ba', '20f05c07ff287670d21493b8b919f2d4') then
    raise exception 'Live differs from what 20261231235000 was written against: app_private.video_questions_on. Diff it first.';
  end if;
end $$;

create or replace function app_private.video_questions_on(p_user uuid)
 returns boolean
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  v text := coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'video_questions'), 'off');
begin
  if p_user is null or v not in ('on', 'test') then return false; end if;
  -- The test list works in both modes (also for an account marked as a test account).
  if lower(p_user::text) = any (string_to_array(replace(lower(coalesce(
       (select s.value from public.telegram_bot_settings s where s.key = 'video_questions_test_user_ids'), '')), ' ', ''), ',')) then
    return true;
  end if;
  if v <> 'on' then return false; end if;
  -- Not for somebody who has paid back a loan: we know them.
  if exists (select 1 from public.loans l where l.borrower_user_id = p_user and app_private.is_loan_fully_repaid(l)) then return false; end if;
  -- Not for test accounts, the Indonesia track, or someone rejected or blocked.
  return exists (select 1 from public.users u where u.id = p_user and not coalesce(u.is_test, false) and u.market is distinct from 'ID'
                   and coalesce(u.loan_access_status::text, 'none') not in ('rejected', 'blocked'));
exception when others then
  return false;
end;
$function$;
