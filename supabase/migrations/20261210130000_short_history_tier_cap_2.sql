-- Short-history tier cap, part 2 (owner, 2026-12-10). Follows 20261210120000_short_history_tier_cap.sql
-- (already in production), after a second check found three gaps:
--
-- 1. The auto-approver (supabase/functions/_shared/incomeDocs.ts, LEAN LEND / LEND) approves ANY document type,
--    not only GCash, Maya, wallet and bank histories. A one-week remittance, gig, seller, freelance, SSS or
--    "other" upload read as a month's income the same way. income_doc_weak_history now covers every type except
--    a payslip. A blank decided_by also counts as "not a person": every person's approval path fills it
--    (decide_income_document: who or 'admin'; the Telegram card: the handle or 'Telegram').
-- 2. The latest approved document won, so a newer weak history replaced an older real proof. Real proof now
--    comes first; a weak one counts only when there is nothing stronger in the last 90 days.
-- 3. The income questions (pre-screening intake) can use a GCash statement as the proof
--    (intakeCards.ts statementIncomeRead), and app_private.limit_intake_evidence passed that figure on to the
--    tier (up to tier 4). When the figure came from a non-payslip read whose rows span under 14 days
--    (history.span_days, the first to the last row actually read; NOT period_days, the period printed on the
--    statement) and no person corrected it (team_correction), the evidence is marked weak and the tier is at
--    most 2. "No regular pay" can't be told from the stored intake reads, so longer statements are unchanged
--    here; the team reviews those by hand.
--
-- On 2026-12-10 this moves one production borrower down (an 8-day GCash statement in the income questions:
-- tier 4 -> tier 2; no loans yet, limit $15 is under the tier 2 cap, so no limit is cut). Nobody else moves.
-- Tests: supabase/tests/short_history_tier_cap.test.sql. Rollback: re-run 20261210120000 and the
-- limit_intake_evidence body from git history (20261129200000_income_intake.sql or later).

create or replace function app_private.income_doc_weak_history(p_doc_type text, p_metrics jsonb, p_decided_by text)
returns boolean
language sql
stable
set search_path to ''
as $function$
  select coalesce(p_doc_type, '') <> 'payslip'
    and (p_decided_by is null or p_decided_by like 'auto%')
    and (
      coalesce(app_private.safe_num(p_metrics->>'months_covered'), 0) < 0.5
      or (
        coalesce(jsonb_array_length(case when jsonb_typeof(p_metrics->'regular_deposits') = 'array' then p_metrics->'regular_deposits' end), 0) = 0
        and coalesce(app_private.safe_num(case when jsonb_typeof(p_metrics->'pay') = 'object' then p_metrics->'pay'->>'monthly' end), 0) <= 0
      )
    )
$function$;

revoke all on function app_private.income_doc_weak_history(text, jsonb, text) from public, anon, authenticated;

create or replace function app_private.limit_intake_evidence(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case when x.php > 0 and x.dated >= current_date - 90 then
      jsonb_build_object('monthly_php', x.php, 'dated', x.dated)
      || case when x.used is not null
                and coalesce(x.used->>'doc_type', '') <> 'payslip'
                and x.used->'team_correction' is null
                and coalesce(app_private.safe_num(case when jsonb_typeof(x.used->'history') = 'object' then x.used->'history'->>'span_days' end), 0) < 14
              then jsonb_build_object('weak', true) else '{}'::jsonb end
    end
  from (
    select case
             when p.intake_reads->'proof'->>'doc_type' = 'payslip'
              and app_private.safe_num(p.intake_result->>'shownPhp') = app_private.safe_num(p.intake_reads->'proof'->>'monthly_php')
             then coalesce(app_private.payslip_month_php(p.payslip_month), app_private.safe_num(p.intake_result->>'shownPhp'))
             else app_private.safe_num(p.intake_result->>'shownPhp') end as php,
           coalesce(app_private.safe_date(left(p.intake_result->>'at', 10)), p.created_at::date) as dated,
           -- The read the figure came from (intakeCards.ts proofRead): the proof when it has a figure, else
           -- the GCash statement standing in for it.
           case
             when jsonb_typeof(p.intake_reads->'proof') = 'object' and app_private.safe_num(p.intake_reads->'proof'->>'monthly_php') > 0
               then p.intake_reads->'proof'
             when jsonb_typeof(p.intake_reads->'gcash') = 'object' and p.intake_reads->'gcash'->>'statement' = 'true'
               then p.intake_reads->'gcash'
           end as used,
           p.intake_result->>'outcome' as outcome, p.team_decision, p.team_rejected_at
    from public.pre_screenings p
    where p.user_id = p_user and p.intake_flow and p.intake_result is not null
    order by p.created_at desc
    limit 1
  ) x
  where x.outcome in ('result', 'held') and x.team_rejected_at is null and coalesce(x.team_decision, '') <> 'not_fit';
$function$;

create or replace function app_private.limit_ceiling(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
  v_joined timestamptz;
  v_income text;
  v_type text;
  v_market text;
  v_team_ceiling numeric;
  v_team_group text;
  v_has_team boolean := false;
  v_doc_php numeric;
  v_doc_dated date;
  v_doc_weak boolean := false;
  v_ai jsonb;
  v_intake jsonb;
  v_ev jsonb;
  v_ai_php numeric;
  v_ai_group text;
  v_said text;
  v_base text;
  v_group text;
  v_pass boolean := false;
  v_top numeric;
  v_start numeric;
  v_pos integer;
  v_name text;
  v_ceiling numeric;
  v_prior numeric;
  v_floor numeric;
  v_out jsonb;
begin
  select u.cs, u.created_at, u.monthly_income, u.income_type, u.market into v_cs, v_joined, v_income, v_type, v_market
  from public.users u where u.id = p_user;

  -- The gate closed (staging's ceilings for everyone), a legacy joiner, or an exempt Indonesian borrower
  -- (app_private.is_id_exempt, not users.market alone).
  if not app_private.ladder_live()
     or (v_joined is not null and v_joined < app_private.ladder_legacy_before())
     or (v_market = 'ID' and app_private.is_id_exempt(p_user)) then
    return app_private.limit_ceiling_legacy(p_user) || jsonb_build_object('group', null);
  end if;

  -- What they said (sign-up, the bio screen, or the income questions' placement). The old answers keep the
  -- tier their words fit: under_200 or 10_15k = tier 2, 15_20k = tier 3, anything else (or no answer) = tier
  -- 4. "No income" never sits above tier 2, whatever amount was picked.
  v_said := case v_income
    when 'under_10k' then 'g1'
    when '10_14k' then 'g2'
    when '10_15k' then 'g2'
    when 'under_200' then 'g2'
    when '14_20k' then 'g3'
    when '15_20k' then 'g3'
    else 'g4'
  end;
  if v_type = 'none' and v_said > 'g2' then
    v_said := 'g2';
  end if;
  -- With no proof nobody is above tier 2.
  v_base := least(v_said, 'g2');

  select c.ceiling_usd, c.group_id, true into v_team_ceiling, v_team_group, v_has_team
  from public.borrower_limit_ceilings c where c.user_id = p_user;
  v_has_team := coalesce(v_has_team, false);

  -- 1. A team-approved income document from the last 90 days (the latest one).
  select x.php, x.dated, x.weak into v_doc_php, v_doc_dated, v_doc_weak
  from (
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
      app_private.income_doc_weak_history(d.doc_type, d.metrics, d.decided_by) as weak,
      d.created_at
    from public.income_documents d
    where d.user_id = p_user and d.decision = 'approved'
  ) x
  where x.php > 0 and x.dated >= current_date - 90
  -- Real proof first: a weak history (app_private.income_doc_weak_history) never replaces a stronger one.
  order by coalesce(x.weak, false), x.dated desc, x.created_at desc
  limit 1;

  if v_doc_php is not null then
    v_group := app_private.ladder_group_for_php(v_doc_php);
    v_out := jsonb_build_object('source', 'income_proof', 'monthly_php', v_doc_php, 'proof_until', v_doc_dated + 90);
    -- A money history the AI approved by itself, under 2 weeks long or with no regular pay in it, is money
    -- passing through, not pay: it never puts anyone above tier 2 (owner, 2026-12-10). A person's approval
    -- (decided_by '@...') or a team row still can.
    if coalesce(v_doc_weak, false) then
      v_group := least(v_group, 'g2');
      v_out := v_out || jsonb_build_object('weak_proof', true);
    end if;
  else
    -- 2. AI-read evidence: the lowest figure of the two readers.
    v_ai := app_private.limit_ai_evidence(p_user);
    v_intake := app_private.limit_intake_evidence(p_user);
    if app_private.safe_num(v_intake->>'monthly_php') > 0
       and (app_private.safe_num(v_ai->>'monthly_php') is null or app_private.safe_num(v_ai->>'monthly_php') <= 0
            or app_private.safe_num(v_intake->>'monthly_php') < app_private.safe_num(v_ai->>'monthly_php')) then
      v_ev := v_intake || jsonb_build_object('evidence', 'intake');
    else
      v_ev := v_ai;
    end if;
    v_ai_php := app_private.safe_num(v_ev->>'monthly_php');
    if v_ai_php is not null and v_ai_php > 0 then
      -- At most tier 4 on an AI read, and never above what they said.
      v_ai_group := least(app_private.ladder_group_for_php(v_ai_php), 'g4', v_said);
      -- A money history under 2 weeks read in the income questions: tier 2 at most (owner, 2026-12-10).
      if v_ev->>'weak' = 'true' then
        v_ai_group := least(v_ai_group, 'g2');
      end if;
    end if;
    if v_ai_group is not null and v_ai_group >= v_base then
      v_group := v_ai_group;
      v_out := jsonb_build_object(
        'source', 'ai_evidence',
        'monthly_php', v_ai_php,
        'evidence', v_ev->>'evidence',
        'proof_until', app_private.safe_date(v_ev->>'dated') + 90,
        'base_ceiling', (select g.top_usd from app_private.ladder_groups() g where g.id = v_base))
        || case when app_private.ladder_group_for_php(v_ai_php) = 'g5' and v_ev->>'weak' is distinct from 'true' then jsonb_build_object('review_for', 'g5') else '{}'::jsonb end
        || case when v_ev->>'weak' = 'true' then jsonb_build_object('weak_proof', true) else '{}'::jsonb end;
    else
      -- 3. No proof (or a read below the no-proof tier, which never lowers anyone).
      v_group := v_base;
      v_out := jsonb_build_object('source', 'sign_up', 'answered', v_income is not null);
    end if;
  end if;

  -- The team named a tier: it replaces the one worked out above.
  if v_has_team and v_team_group is not null then
    v_group := v_team_group;
  elsif v_group = 'g1' and exists (select 1 from public.tier1_passes t where t.user_id = p_user) then
    -- A person confirmed this tier 1 borrower: treated as tier 2.
    v_group := 'g2';
    v_pass := true;
  end if;

  select g.top_usd, g.start_usd, g.pos, g.name into v_top, v_start, v_pos, v_name
  from app_private.ladder_groups() g where g.id = v_group;

  if v_group = 'g1' then
    -- Tier 1: no growth. They keep the limit they have.
    v_ceiling := floor(app_private.effective_limit(v_cs));
    v_out := v_out || jsonb_build_object('frozen', true);
  else
    v_ceiling := v_top;
  end if;
  v_out := v_out || jsonb_build_object('ceiling', v_ceiling);

  -- The team's number wins over all of that. It replaces the CEILING; the tier stays (and so do its rules).
  if v_has_team then
    v_ceiling := floor(v_team_ceiling);
    v_out := jsonb_build_object('ceiling', v_ceiling, 'source', 'team')
      || case when v_group = 'g1' then jsonb_build_object('frozen', true) else '{}'::jsonb end;
  end if;

  v_prior := app_private.limit_ceiling_prior(p_user);
  v_out := v_out || jsonb_build_object(
    'group', v_group,
    'tier', v_pos,
    'name', v_name,
    'start', v_start,
    'old_rule', case when v_prior <= 35 and v_joined >= timestamptz '2026-10-01 00:00:00+07' then 'spin' else 'step' end);
  if v_pass then
    v_out := v_out || jsonb_build_object('tier1_pass', true);
  end if;

  -- Nobody's limit is cut, and nobody above their tier's cap grows (spec 1d: "keep their limit and stop
  -- growing"). A borrower who had a real funded loan before the switch (not refunded, not a test) and whose
  -- limit is already above the cap gets a ceiling equal to the limit they have: no further raise until
  -- their tier moves up. The team's number is taken as it is.
  if not v_has_team and v_group <> 'g1' and v_cs is not null and exists (
    select 1 from public.loans l
    where l.borrower_user_id = p_user and l.funded_at is not null and l.funded_at < app_private.ladder5_from()
      and l.refunded_at is null and not coalesce(l.is_test, false)
  ) then
    v_floor := floor(app_private.effective_limit(v_cs));
    if v_floor > v_ceiling then
      v_out := v_out || jsonb_build_object('ceiling', v_floor, 'grandfathered', true, 'group_top', v_top);
    end if;
  end if;

  -- Spec 6j: treated with tier 2's numbers for a while (pace level 2+ until back to 0, or a team pin):
  -- tier, cap and limit stay as they are; only how the limit grows changes (app_private.growth_budget).
  if v_group <> 'g1' and app_private.growth_rule_override(p_user) = 'budget' then
    v_out := v_out || jsonb_build_object('rule_override', 'budget');
  end if;

  return v_out;
end;
$function$;
