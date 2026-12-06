-- "If we let you claim it, you can use it" (owner, 2026-12-02).
--
-- WHY: a borrower held after an early repayment (pace engine) could tap Claim on a raise (a step, a lucky try, a
-- Limit Spin) and see "your limit is $20", while the request form still capped them at last loan + quest bumps
-- ($15). The claim also used up the month's allowance, so games then added $0. Example: last loan $15 repaid
-- 2026-12-01 10:19, +$5 step claimed 10:22 -> stored $20, usable $15.
--
-- THE RULE NOW: usable (paced) = least(stored, max(last loan, 10) + quest bumps since that repayment
--                                       + every raise the borrower CLAIMED after that repayment)
--   Raises applied automatically at repayment (no Claim tap) still do NOT lift what they can use; that was the
--   mistake in 20261203020000 (reverted by 20261203030000), which let +$10 automatic steps through.
--   Claims already come out of the tier's monthly allowance, so growth stays in small bits.
--   On the day this was applied it changed one borrower (15 -> 20); the three others held stayed as they were.
--
-- RE-CREATED: app_private.paced_limit_at only. No edge functions. Safe to run more than once.
-- ROLLBACK: re-run 20261203030000_revert_paced_limit_counts_raises.sql.

create or replace function app_private.paced_limit_at(p_user uuid, p_now timestamp with time zone, p_requesting boolean default false)
 returns numeric
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  v_cs numeric;
  v_amount numeric;
  v_repaid timestamptz;
  v_bumps numeric;
  v_claimed numeric;
begin
  select app_private.effective_limit(u.cs) into v_cs from public.users u where u.id = p_user;
  if v_cs is null or app_private.pace_level_at(p_user, p_now, p_requesting) = 0 then
    return v_cs;
  end if;
  select l.loan_amount, l.repaid_at into v_amount, v_repaid
  from public.loans l
  where l.borrower_user_id = p_user and l.repayment_status::text = 'Paid' and l.refunded_at is null
    and not coalesce(l.is_test, false) and l.repaid_at is not null and l.repaid_at <= p_now
  order by l.repaid_at desc
  limit 1;
  if v_amount is null then
    return v_cs;
  end if;
  select coalesce(sum(c.bump), 0) into v_bumps
  from public.pace_quest_completions c where c.user_id = p_user and c.created_at >= v_repaid and c.created_at <= p_now;
  -- "If we let you claim it, you can use it": raises the borrower tapped Claim on after that repayment.
  -- Raises applied automatically (no claim) still do not lift what they can use.
  select coalesce(sum(coalesce(c.claimed_amount, c.amount)), 0) into v_claimed
  from public.limit_claims c
  where c.user_id = p_user and c.claimed_at is not null and c.claimed_at > v_repaid and c.claimed_at <= p_now;
  return least(v_cs, greatest(floor(v_amount), 10) + v_bumps + v_claimed);
end;
$function$;

revoke all on function app_private.paced_limit_at(uuid, timestamptz, boolean) from public, anon, authenticated;
