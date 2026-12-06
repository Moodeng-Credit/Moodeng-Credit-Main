-- Admin "Limit history" + pre-funding AI check on /admin/user/:id (2026-12-06): the team can see how a
-- borrower's credit limit moved and why, loan by loan, and read the risk check that ran before funding.
--
-- public.admin_limit_history(user) is read only. It returns
--   loans:  every funded loan, newest first, with what it EARNED, assembled from the rows the growth code
--           writes (loan_progressions, limit_boost_spins, limit_claims / limit_budget_extras / limit_sure_events /
--           pace_quest_completions tied to the loan, loan_grace_steps, loan_growth_holds), and a short
--           why_nothing code when it earned nothing. The growth code does not save its "nothing" reasons
--           (app_private.apply_loan_progression_core_at only returns them), so why_nothing names only what the
--           saved rows and the loan itself show for certain, in the order that function checks them:
--             refunded / not_repaid, a hold's reason (paused, not_approved, failed, ...), before_deploy (repaid
--             before ladder_deploy_state.functions_deployed_at: the old code handled it and saved nothing per
--             loan), not_full_limit, too_early (under 48 hours; under 7 days once the early rule applies to all),
--             late (not on time, not in grace; never for legacy joiners or exempt Indonesian borrowers, whose
--             late loans still grow), and otherwise 'unknown'. Month used, at ceiling and tier 1 depend on the
--             state at repayment time, which is not saved: they read 'unknown', never a guess from today.
--           limit_budget_extras is the month-cap record of a raise that is also written elsewhere (a claim, a
--           pace quest, a team audit row), so it is returned per loan for the panel to fold, never as an event.
--           A team limit action whose audit metadata names a loan ('loan') is returned on that loan ('team').
--   events: other limit changes, newest first: claims not tied to a loan (game, daily spin, streak, sure),
--           daily spins that gave limit, sure events / pace quests not tied to a loan, and the team's limit
--           actions from admin_audit_logs that name no loan of theirs (who, note, from/to).
--   now:    the stored limit (users.cs), what is waiting to be claimed, and the effective limit.
--
-- public.admin_risk_verdicts(user, limit) returns the newest public.risk_verdicts rows (pre-call, pre-fund and
-- manual runs from _shared/riskVerdict.ts). The table has no browser policies; this is the team's read.

create or replace function public.admin_limit_history(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_deployed timestamptz;
  v_early_all timestamptz;
  v_min_days integer;
  v_late_grows boolean;
  v_loans jsonb;
  v_events jsonb;
  v_now jsonb;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;

  select d.functions_deployed_at into v_deployed from public.ladder_deploy_state d;
  v_early_all := app_private.early_rule_all_from();
  v_min_days := coalesce(nullif(app_private.ladder_rules()->>'early_min_days', '')::integer, 7);
  -- Legacy joiners and exempt Indonesian borrowers keep "a late repayment still grows": never 'late' for them.
  select (u.created_at < app_private.ladder_legacy_before()) or app_private.is_id_exempt(u.id)
  into v_late_grows from public.users u where u.id = p_user;
  v_late_grows := coalesce(v_late_grows, false);

  select jsonb_build_object(
    'stored_limit', u.cs,
    'effective_limit', app_private.effective_limit(u.cs),
    'pending_claims', app_private.pending_claims(u.id),
    'earned_limit', app_private.effective_limit(u.cs) + app_private.pending_claims(u.id),
    'paused', coalesce(u.credit_progression_paused, false),
    'deployed_at', v_deployed)
  into v_now from public.users u where u.id = p_user;

  with my_loans as (
    select l.* from public.loans l
    where l.borrower_user_id = p_user and l.funded_at is not null
  ),
  parts as (
    select l.*,
      app_private.is_loan_repaid_on_time(l) as on_time,
      app_private.is_loan_repaid_in_grace(l) as in_grace,
      case when l.repaid_at is not null
           then round((extract(epoch from (l.repaid_at - l.funded_at)) / 3600.0)::numeric, 1) end as held_hours,
      (select jsonb_build_object('kind', p.kind, 'from_limit', p.from_limit, 'to_limit', p.to_limit, 'created_at', p.created_at)
         from public.loan_progressions p where p.loan_id = l.id) as progression,
      (select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'drawn', s.drawn, 'bonus', s.bonus, 'from_limit', s.from_limit,
                 'to_limit', s.to_limit, 'applied_at', s.applied_at, 'unlocks_at', s.unlocks_at, 'held_reason', s.held_reason)
                 order by s.created_at), '[]'::jsonb)
         from public.limit_boost_spins s where s.loan_id = l.id) as spins,
      (select coalesce(jsonb_agg(jsonb_build_object('amount', c.amount, 'claimed_amount', c.claimed_amount, 'source', c.source,
                 'earned_at', c.earned_at, 'claimed_at', c.claimed_at, 'from_limit', c.from_limit, 'to_limit', c.to_limit)
                 order by c.earned_at), '[]'::jsonb)
         from public.limit_claims c where c.user_id = p_user and c.ref = l.id) as claims,
      (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'amount', e.amount, 'created_at', e.created_at)
                 order by e.created_at), '[]'::jsonb)
         from public.limit_budget_extras e where e.user_id = p_user and e.ref = l.id) as extras,
      (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'reason', e.reason, 'amount', e.amount, 'created_at', e.created_at)
                 order by e.created_at), '[]'::jsonb)
         from public.limit_sure_events e where e.user_id = p_user and e.ref = l.id) as sure,
      (select jsonb_build_object('would_step', g.would_step, 'paid', g.paid, 'halves_before', g.halves_before,
                 'halves_after', g.halves_after, 'created_at', g.created_at)
         from public.loan_grace_steps g where g.loan_id = l.id) as grace,
      (select coalesce(jsonb_agg(jsonb_build_object('reason', h.reason, 'detail', h.detail, 'result', h.result,
                 'created_at', h.created_at, 'resolved_at', h.resolved_at) order by h.created_at), '[]'::jsonb)
         from public.loan_growth_holds h where h.loan_id = l.id) as holds,
      (select h.reason from public.loan_growth_holds h where h.loan_id = l.id and h.resolved_at is null limit 1) as open_hold,
      (select coalesce(jsonb_agg(jsonb_build_object('quest', q.quest, 'level', q.level, 'bump', q.bump, 'limit_from', q.limit_from,
                 'limit_to', q.limit_to, 'note', q.note, 'created_at', q.created_at) order by q.created_at), '[]'::jsonb)
         from public.pace_quest_completions q where q.user_id = p_user and q.proof = l.id) as pace,
      (select coalesce(jsonb_agg(jsonb_build_object('at', a.created_at, 'kind', a.action,
                 'amount', coalesce(app_private.safe_num(a.metadata->>'amount'),
                                    app_private.safe_num(a.metadata->>'to') - app_private.safe_num(a.metadata->>'from')),
                 'from_limit', app_private.safe_num(a.metadata->>'from'), 'to_limit', app_private.safe_num(a.metadata->>'to'),
                 'note', nullif(concat_ws(' · ', nullif(a.metadata->>'note', ''), nullif(a.metadata->>'reason', ''),
                                          nullif(a.metadata->>'why', '')), ''),
                 'by', coalesce(au.username, au.display_name, 'team')) order by a.created_at), '[]'::jsonb)
         from public.admin_audit_logs a
         left join public.users au on au.id = a.actor_user_id
         where a.target_user_id = p_user and a.metadata->>'loan' = l.id::text
           and a.action ~ '^(credit_|limit_)|ceiling|progression|tier1') as team
    from my_loans l
  ),
  judged as (
    select x.*,
      (coalesce(x.progression->>'kind', 'none') <> 'none'
        or jsonb_array_length(x.spins) > 0 or jsonb_array_length(x.claims) > 0 or jsonb_array_length(x.extras) > 0
        or jsonb_array_length(x.sure) > 0 or jsonb_array_length(x.pace) > 0 or jsonb_array_length(x.team) > 0
        or x.grace is not null) as earned,
      case when x.repaid_at is not null and x.repaid_at >= v_early_all
           then x.funded_at + make_interval(days => v_min_days)
           else x.funded_at + interval '48 hours' end as counts_from
    from parts x
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', j.id,
      'tracking_id', j.tracking_id,
      'amount', j.loan_amount,
      'limit_when_requested', j.limit_when_requested,
      'limit_at_repayment', j.credit_limit_at_repayment,
      'funded_at', j.funded_at,
      'due_date', j.due_date,
      'due_timezone', j.due_timezone,
      'repaid_at', j.repaid_at,
      'refunded_at', j.refunded_at,
      'held_hours', j.held_hours,
      'repayment_status', j.repayment_status,
      'on_time', j.on_time,
      'in_grace', j.in_grace,
      'counts_from', j.counts_from,
      'progression', j.progression,
      'spins', j.spins,
      'claims', j.claims,
      'extras', j.extras,
      'sure', j.sure,
      'grace', j.grace,
      'holds', j.holds,
      'pace', j.pace,
      'team', j.team,
      'earned', j.earned,
      -- growth ran and gave nothing (a 'none' row), but its reason was not saved
      'decided_none', coalesce(j.progression->>'kind', '') = 'none',
      'why_nothing', case
        when j.earned then null
        when j.refunded_at is not null then 'refunded'
        when j.repayment_status::text is distinct from 'Paid' or j.repaid_at is null then 'not_repaid'
        when j.open_hold is not null then j.open_hold
        when v_deployed is null then 'not_deployed'
        when j.repaid_at < v_deployed then 'before_deploy'
        -- the full-limit test of apply_loan_progression_core_at; with no limit saved at request (older loans) it
        -- falls back to the limit at repayment, as that function falls back to today's limit less spins since.
        when coalesce(nullif(j.limit_when_requested, 0), j.credit_limit_at_repayment) > 0
             and coalesce(j.loan_amount, 0) < least(app_private.effective_limit(coalesce(j.credit_limit_at_repayment, j.limit_when_requested)),
                                                    app_private.effective_limit(coalesce(nullif(j.limit_when_requested, 0), j.credit_limit_at_repayment)))
          then 'not_full_limit'
        when j.repaid_at < j.counts_from then 'too_early'
        when not v_late_grows and not coalesce(j.on_time, false) and not coalesce(j.in_grace, false) then 'late'
        else 'unknown' end
    ) order by j.funded_at desc, j.id), '[]'::jsonb)
  into v_loans
  from judged j;

  with my_loan_ids as (
    select l.id from public.loans l where l.borrower_user_id = p_user
  ),
  ev as (
    -- Claims not tied to one of their loans: game, daily spin, streak, sure, bank.
    select c.earned_at as at, 'claim_' || c.source as kind, c.amount, c.from_limit as from_limit, c.to_limit as to_limit,
           case when c.claimed_at is null then 'waiting to be claimed' else 'claimed ' || to_char(c.claimed_at at time zone 'Asia/Bangkok', 'Mon FMDD HH24:MI') end as note,
           null::text as by, null::uuid as loan_id
    from public.limit_claims c
    where c.user_id = p_user and (c.ref is null or c.ref not in (select id from my_loan_ids))
    union all
    select s.created_at, 'daily_spin', s.limit_usd, null, null, 'daily spin (' || s.kind || ')', null, s.loan_id
    from public.daily_spins s
    where s.user_id = p_user and coalesce(s.limit_usd, 0) > 0
    union all
    select e.created_at, 'sure_' || e.kind, e.amount, null, null, e.reason, null, null
    from public.limit_sure_events e
    where e.user_id = p_user and (e.ref is null or e.ref not in (select id from my_loan_ids))
    union all
    select q.created_at, 'pace_' || q.quest, q.bump, q.limit_from, q.limit_to, q.note, null, null
    from public.pace_quest_completions q
    where q.user_id = p_user and (q.proof is null or q.proof not in (select id from my_loan_ids))
    union all
    -- The team's limit actions. Metadata keys differ by action: from/to or cs_from/cs_to; note, reason or why.
    select a.created_at, a.action,
           coalesce(app_private.safe_num(a.metadata->>'amount'),
                    coalesce(app_private.safe_num(a.metadata->>'to'), app_private.safe_num(a.metadata->>'cs_to'))
                    - coalesce(app_private.safe_num(a.metadata->>'from'), app_private.safe_num(a.metadata->>'cs_from'))),
           coalesce(app_private.safe_num(a.metadata->>'from'), app_private.safe_num(a.metadata->>'cs_from')),
           coalesce(app_private.safe_num(a.metadata->>'to'), app_private.safe_num(a.metadata->>'cs_to')),
           nullif(concat_ws(' · ',
             case when a.action = 'limit_ceiling_set' then
               case when a.metadata->>'ceiling' is null then 'top cleared' else 'top $' || (a.metadata->>'ceiling') end
               || coalesce(' (' || (a.metadata->>'group') || ')', '') end,
             nullif(a.metadata->>'note', ''), nullif(a.metadata->>'reason', ''), nullif(a.metadata->>'why', '')), ''),
           coalesce(au.username, au.display_name, 'team'),
           null::uuid
    from public.admin_audit_logs a
    left join public.users au on au.id = a.actor_user_id
    where a.target_user_id = p_user and a.action ~ '^(credit_|limit_)|ceiling|progression|tier1'
      and coalesce(a.metadata->>'loan', '') not in (select id::text from my_loan_ids)
  )
  select coalesce(jsonb_agg(jsonb_build_object('at', ev.at, 'kind', ev.kind, 'amount', ev.amount, 'from_limit', ev.from_limit,
           'to_limit', ev.to_limit, 'note', ev.note, 'by', ev.by) order by ev.at desc), '[]'::jsonb)
  into v_events
  from (select * from ev order by ev.at desc limit 200) ev;

  return jsonb_build_object('now', v_now, 'loans', v_loans, 'events', v_events);
end;
$function$;

revoke all on function public.admin_limit_history(uuid) from public, anon;
grant execute on function public.admin_limit_history(uuid) to authenticated;

create or replace function public.admin_risk_verdicts(p_user uuid, p_limit integer default 10)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', v.id, 'stage', v.stage, 'loan_id', v.loan_id, 'tracking_id', l.tracking_id, 'loan_amount', l.loan_amount,
             'verdict', v.verdict, 'rule_verdict', v.rule_verdict, 'checks', v.checks, 'ai', v.ai, 'model', v.model,
             'created_at', v.created_at, 'by', coalesce(au.username, au.display_name))
             order by v.created_at desc)
    from (select r.* from public.risk_verdicts r where r.user_id = p_user
          order by r.created_at desc limit greatest(1, least(coalesce(p_limit, 10), 50))) v
    left join public.loans l on l.id = v.loan_id
    left join public.users au on au.id = v.created_by), '[]'::jsonb);
end;
$function$;

revoke all on function public.admin_risk_verdicts(uuid, integer) from public, anon;
grant execute on function public.admin_risk_verdicts(uuid, integer) to authenticated;
