-- check-loan-input asks here before each paid AI check for a signed-in person: 60 a day of each kind (Manila day),
-- 150 for the reads of papers ('paper': the income questions' files and the statement).
-- Over that the function answers the way it already does when the AI is down, so nobody is stopped.
--
-- Counted with the counter the other daily limits use (app_private.flood_guard_take, 20261130170500): one row per person
-- and kind, raised under a row lock, cleared by its own sweep. No new table.
-- Busiest person in one day over the last 90 days on live (2026-12-25): 17 text checks, 8 answer tips, 8 photo or paper
-- tips, 2 clips, 6 sound tests; 6 video questions shown in one set; 24 papers.
-- Safe to run again.
--
-- ROLLBACK: drop function if exists public.ai_check_take(uuid, text);
--   (check-loan-input lets everyone through when the function is not there)
set lock_timeout = '3s';

create or replace function public.ai_check_take(p_user uuid, p_kind text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  -- The first number is the limit for one minute: the same, so only the day counts.
  select app_private.flood_guard_take(p_user, 'ai_check_' || p_kind, l.n, l.n)
    from (select case when p_kind = 'paper' then 150 else 60 end as n) l;
$$;

-- Only the edge functions ask.
revoke all on function public.ai_check_take(uuid, text) from public, anon, authenticated;
grant execute on function public.ai_check_take(uuid, text) to service_role;

reset lock_timeout;
