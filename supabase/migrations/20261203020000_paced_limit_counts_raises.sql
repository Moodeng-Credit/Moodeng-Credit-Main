-- Paced limit counts every raise to the stored limit made AFTER the early repayment (owner, 2026-12-02).
--
-- WHY: the pace engine (20261129150000_pace_engine.sql) held a borrower who repaid early at
--   least(stored limit, last loan + quest bumps). A raise that landed on the STORED limit after that repayment
--   (a claimed step, a Limit Spin unlocked later, a lucky try / game win claimed, a team raise) did not move the
--   paced number. Example 2026-12-02: last loan $15 repaid early, stored limit raised 15 -> 20 by a claimed +$5
--   step, yet the request form still capped her at $15. Owner: "if she has raised the limit 20, then it should
--   show 20 ... they spin +1 and claim +1 ... it should show 17".
--
-- THE RULE NOW:
--   paced = least(stored, max(last loan, 10) + quest bumps since that repayment
--                         + max(0, stored - the limit recorded on that loan at repayment))
--   loans.credit_limit_at_repayment is written by confirm-loan-payment before any growth from that loan, so the
--   difference is exactly what the stored limit gained since. Missing (null) = +0, i.e. exactly as before.
--   Never above the stored limit; a stored limit that went DOWN adds nothing. Level 0 is unchanged (stored).
--   Since 20261202080000_early_rule_all.sql an early repayment earns no step itself, so in practice the extra
--   is what they win or claim afterwards (spins, claims, team raises).
--
-- RE-CREATED: app_private.paced_limit_at (live body + the one "raised since" term). Everything that reads the
-- paced limit (public.my_pace, the request trigger, admin_pace, quest/daily-spin caps, pace_growth_hook) follows.
-- No edge functions. Safe to run more than once.
-- ROLLBACK: re-run the paced_limit_at body from 20261129150000_pace_engine.sql.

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
  v_at_repay numeric;
  v_bumps numeric;
  v_raised numeric := 0;
begin
  select app_private.effective_limit(u.cs) into v_cs from public.users u where u.id = p_user;
  if v_cs is null or app_private.pace_level_at(p_user, p_now, p_requesting) = 0 then
    return v_cs;
  end if;
  select l.loan_amount, l.repaid_at, l.credit_limit_at_repayment into v_amount, v_repaid, v_at_repay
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
  -- what the stored limit gained after that repayment (claims, spins, team raises); unknown = nothing
  if v_at_repay is not null and v_at_repay > 0 then
    v_raised := greatest(v_cs - app_private.effective_limit(v_at_repay), 0);
  end if;
  return least(v_cs, greatest(floor(v_amount), 10) + v_bumps + v_raised);
end;
$function$;

revoke all on function app_private.paced_limit_at(uuid, timestamptz, boolean) from public, anon, authenticated;
