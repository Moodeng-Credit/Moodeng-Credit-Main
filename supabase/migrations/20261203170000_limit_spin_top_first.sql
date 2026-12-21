-- The daily spin's "+$1 limit" slice: say "at your top" FIRST (George, 2026-12-03, after borrowers at their top
-- asked why their limit didn't go up).
--
-- Before: app_private.dsl_view checked needs_repay → month → week → at_ceiling. Someone at their top whose month
-- was "used" (often by older raises that budget_frees_at doesn't date) got reason 'month' with no date, and the
-- app printed nothing under the wheel: a locked slice with no reason. Someone at their top with no repayment in
-- 30 days was told to repay, which would not unlock anything.
--
-- Now at_ceiling is checked right after the tier check (before needs_repay, month and week). Same maths, same
-- reads (paced limit, waiting claims, least(ceiling, 135)); only the ORDER of the locked reasons changes, so
-- nobody who could win before is locked now, and nobody locked before can win now. On 2026-12-03 this moved 8
-- borrowers to 'at_ceiling' (7 from a dateless 'month', 1 from 'needs_repay'). Live body pulled 2026-12-03.
create or replace function app_private.dsl_view(p_user uuid, p_now timestamp with time zone)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  c jsonb := app_private.dsl_cfg();
  v_cs numeric;
  v_paused boolean;
  v_status text;
  v_joined timestamptz;
  v_market text;
  v_info jsonb;
  v_budget numeric;
  v_ceiling numeric;
  v_left numeric;
  v_frees timestamptz;
  v_days numeric;
  v_week numeric;
  v_week_open timestamptz;
  v_paced numeric;
  v_is_paced boolean := false;
  v_target numeric;
  v_chance numeric;
begin
  if not app_private.ladder_live() then
    return jsonb_build_object('open', false, 'reason', 'not_now', 'opens_at', null);
  end if;
  select app_private.effective_limit(u.cs), coalesce(u.credit_progression_paused, false), u.loan_access_status::text, u.created_at, u.market
  into v_cs, v_paused, v_status, v_joined, v_market
  from public.users u where u.id = p_user;
  if not found or v_market is not distinct from 'ID' or v_status is distinct from 'approved' or v_paused
     or v_joined is null or v_joined < app_private.ladder_legacy_before() then
    return jsonb_build_object('open', false, 'reason', 'not_now', 'opens_at', null);
  end if;
  v_info := app_private.limit_ceiling(p_user);
  select g.budget_usd into v_budget from app_private.growth_budget(v_info) g limit 1;
  if v_info->>'group' = 'g1' or coalesce(v_budget, 0) <= 0 then
    return jsonb_build_object('open', false, 'reason', 'tier1', 'opens_at', null);
  end if;
  -- The ceiling FIRST: the limit they can borrow now must have room for +$1. At their top, repaying or waiting
  -- for the month changes nothing, so that is the reason they see.
  v_ceiling := floor(app_private.safe_num(v_info->>'ceiling'));
  v_paced := app_private.paced_limit_at(p_user, p_now, false);
  v_is_paced := v_paced is not null and v_paced < v_cs;
  v_target := case when v_is_paced then v_paced else v_cs + app_private.pending_claims(p_user) end;
  if v_ceiling is null or v_ceiling <= 0 or v_target + 1 > least(v_ceiling, 135) then
    return jsonb_build_object('open', false, 'reason', 'at_ceiling', 'opens_at', null);
  end if;
  -- Games alone do not climb: a loan repaid on time (early counts) in the last 30 days.
  if not exists (
    select 1 from public.loans l
    where l.borrower_user_id = p_user and l.repayment_status::text = 'Paid' and l.refunded_at is null
      and not coalesce(l.is_test, false) and l.lender_user_id is distinct from p_user
      and l.repaid_at is not null and l.repaid_at >= p_now - interval '30 days' and l.repaid_at <= p_now
      and l.repaid_at < app_private.loan_past_due_at(l)) then
    return jsonb_build_object('open', false, 'reason', 'needs_repay', 'opens_at', null);
  end if;
  -- The month.
  v_left := floor(v_budget - app_private.spin_budget_used(p_user, p_now, null, true));
  v_frees := app_private.budget_frees_at(p_user, p_now);
  if v_left < 1 then
    return jsonb_build_object('open', false, 'reason', 'month', 'opens_at', v_frees);
  end if;
  -- The week (daily-spin wins only).
  select coalesce(sum(s.limit_usd), 0), min(s.created_at) + interval '7 days' + interval '1 second'
  into v_week, v_week_open
  from public.daily_spins s
  where s.user_id = p_user and s.limit_usd > 0 and s.created_at > p_now - interval '7 days';
  if v_week + 1 > (c->>'week_cap')::numeric then
    return jsonb_build_object('open', false, 'reason', 'week', 'opens_at', v_week_open);
  end if;
  v_days := case when v_frees is null then 30
                 else least(greatest(ceil(extract(epoch from (v_frees - p_now)) / 86400.0), 0), 30) end;
  v_chance := least((c->>'max_chance')::numeric, v_left / greatest(v_days, (c->>'min_days')::numeric));
  return jsonb_build_object('open', v_chance > 0, 'amount', 1, 'chance', round(v_chance, 4), 'left', v_left,
    'days_left', v_days, 'paced', v_is_paced, 'reason', case when v_chance > 0 then null else 'not_now' end, 'opens_at', null);
end;
$function$;
