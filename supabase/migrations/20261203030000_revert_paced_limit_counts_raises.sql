-- Reverts 20261203020000_paced_limit_counts_raises.sql (owner, 2026-12-02: a borrower held after an early repayment
-- must grow in small bits through quests/games, not jump to the stored limit). Restores app_private.paced_limit_at
-- exactly as in 20261129150000_pace_engine.sql. Applied to live 2026-12-02 ~15 minutes after the change; no loan
-- was requested in between.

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
  return least(v_cs, greatest(floor(v_amount), 10) + v_bumps);
end;
$function$;

revoke all on function app_private.paced_limit_at(uuid, timestamptz, boolean) from public, anon, authenticated;
