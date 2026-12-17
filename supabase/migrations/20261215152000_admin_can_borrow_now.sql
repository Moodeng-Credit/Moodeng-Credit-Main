-- Admin person page: "Can borrow now $19, limit $20, because …, until …".
-- Team-only and READ-ONLY. It changes no rule and writes nothing (it never calls app_private.pace_refresh_at, which
-- writes). Every number comes from the functions the loan-request triggers themselves use: effective_limit,
-- paced_limit_at, borrower_cap_in_use, id_first_loan_cap, overdue_at, repay_plus_one_room, raise_proof_state …
--
-- A few checks live only inside a trigger (or read auth.uid(), which is the admin here), so there is no function to
-- call and they are said again below. Change them together:
--   loan_access_status, loan_flow     public.enforce_loan_access_approved
--   is_world_id / is_didit, mal       public.enforce_borrower_credit_limits
--   account + Indonesia set-up        app_private.enforce_new_loan_terms
--   ID country                        app_private.block_loans_outside_market
--   Messenger / WhatsApp              private.enforce_loan_request_contact_lines
--   held until the first call         app_private.hold_request_until_first_call
--   5 deletes in 24 hours             public.get_loan_request_repost_status
-- The accounts named by hand inside two of those triggers are not treated specially here.
--
-- Beyond the numbers: enforced_by is null for "not approved" while the loan flow is open, because then nothing refuses
-- the request, it only waits for the call. Someone blocked, banned or late is stopped by the app, not the database.
create or replace function public.admin_can_borrow_now(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return (
    with recursive u as materialized (
      select x.id,
        x.account_status::text as account_status,
        x.loan_access_status::text as access_status,
        coalesce(x.market, '') = 'ID' as is_id,
        nullif(greatest(coalesce(x.mal, 0), 0), 0) as max_open,
        coalesce(x.loan_requests_blocked, false) as requests_blocked,
        coalesce(x.user_role::text = 'lender', false) as is_lender,
        coalesce(x.is_test, false) as is_test,
        -- Indonesia needs the ID check itself, everyone else the ID check or World ID
        coalesce(x.is_didit::text = 'ACTIVE' or (x.is_world_id::text = 'ACTIVE' and coalesce(x.market, '') <> 'ID'), false) as verified,
        case when coalesce(x.market, '') = 'ID'
             then x.walt_address is not null
                  or (x.walt_ready_at is not null and nullif(btrim(coalesce(x.telegram_username, '')), '') is not null)
             else x.messenger_psid is not null and x.messenger_verified_at is not null
                  and (x.whatsapp_verified_at is not null or not coalesce(public.get_whatsapp_reminders_enabled(), false))
        end as lines_ok,
        x.video_call_outcome::text as call_outcome,
        x.video_call_outcome_at as call_outcome_at,
        x.redeemed_referral_code_id is not null as referred,
        coalesce(x.credit_progression_paused, false) as paused,
        coalesce(x.account_status::text, 'active') <> 'active' or x.blocked_for_good_at is not null or x.ghosted_at is not null as not_active,
        public.get_loan_flow() as flow,
        app_private.effective_limit(x.cs) as lim,
        app_private.paced_limit_at(x.id, now(), true) as usable,
        app_private.pace_level_at(x.id, now(), true) as pace_level,
        app_private.borrower_cap_in_use(x.id, null) as in_use,
        app_private.overdue_at(x.id, now()) as overdue,
        app_private.pending_claims(x.id) as waiting,
        app_private.raise_proof_state(x.id) as proof_state,
        app_private.raise_proof_parts(x.id) as parts,
        app_private.repay_plus_one_room(x.id, now()) as room
      from public.users x
      where x.id = p_user
    ),
    rules as materialized (
      select make_interval(days => (r.j ->> 'window_days')::integer) as win,
        make_interval(hours => (r.j ->> 'rerequest_hours')::integer) as again,
        (r.j ->> 'window_days')::integer as window_days
      from (select app_private.pace_rules() as j) r
    ),
    -- the same rows app_private.borrower_cap_in_use adds up
    live as materialized (
      select count(*)::integer as n, (count(*) filter (where l.loan_status::text = 'Requested'))::integer as requests
      from public.loans l
      where l.borrower_user_id = p_user
        and ((l.loan_status::text = 'Requested' and l.created_at > now() - interval '7 days')
          or (l.loan_status::text = 'Lent' and l.repayment_status::text is distinct from 'Paid'))
    ),
    late as materialized (
      select min(app_private.loan_past_due_at(l)) as since
      from public.loans l
      where l.borrower_user_id = p_user and (select u.overdue from u)
        and l.loan_status::text = 'Lent' and l.funded_at is not null and l.refunded_at is null
        and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid'
        and app_private.loan_past_due_at(l) <= now()
    ),
    deletes as materialized (
      select case when count(*) >= 5 and max(d.deleted_at) > now() - interval '30 minutes'
                  then max(d.deleted_at) + interval '30 minutes' end as again_at
      from public.loan_request_delete_events d
      where d.borrower_user_id = p_user and d.deleted_at > now() - interval '24 hours'
    ),
    -- paid loans the pace rule can still count
    paid as materialized (
      select l.id, l.repaid_at, coalesce(l.repaid_at < app_private.loan_reward_from_at(l), false) as early
      from public.loans l cross join rules r
      where l.borrower_user_id = p_user and l.repayment_status::text = 'Paid' and l.refunded_at is null
        and not coalesce(l.is_test, false) and l.funded_at is not null and l.repaid_at is not null
        and l.repaid_at >= now() - r.win and l.repaid_at <= now()
    ),
    -- what is left of the limit, before anything that stops them outright
    amounts as materialized (
      select greatest(coalesce(u.usable, u.lim) - u.in_use, 0) as free,
        case when u.is_id then app_private.id_first_loan_cap(u.id) end as first_cap
      from u
    ),
    ask as materialized (
      select a.free,
        case when not u.is_id then a.free
             else coalesce(
               (select max(x.v::numeric) from jsonb_array_elements_text(public.get_id_loan_rules() -> 'amounts') x(v)
                 where x.v::numeric <= least(a.free, coalesce(a.first_cap, a.free))),
               case when a.first_cap <= a.free then a.first_cap end, 0)
        end as most
      from u cross join amounts a
    ),
    pace_end as materialized (
      -- the first moment their usable limit is the whole limit again, if they do nothing
      select c.t
      from (
        select distinct x.t
        from paid p cross join rules r
        cross join lateral (values (p.repaid_at + r.win + interval '1 second'), (p.repaid_at + r.again + interval '1 second'),
                                   (p.repaid_at + r.win + r.again + interval '1 second')) x(t)
        where x.t > now()
        order by x.t offset 0
      ) c cross join u
      where u.usable < u.lim and app_private.paced_limit_at(u.id, c.t, true) >= u.lim
      order by c.t
      limit 1
    ),
    reasons as materialized (
      select x.pos, x.code, x.by_whom, x.amount, x.until, x.stops
      from u cross join ask a cross join live v cross join deletes d
      cross join lateral (values
        (1, 'banned', 'app', null::numeric, null::timestamptz, true, u.account_status = 'banned'),
        (2, 'blocked', 'app', null, null, true, u.account_status = 'blocked'),
        (3, 'rejected', 'database', null, null, true, u.access_status = 'rejected'),
        (4, 'requests_blocked', 'database', null, null, true, u.requests_blocked),
        (5, 'overdue', 'app', null, null, true, u.overdue),
        (6, 'not_verified', 'database', null, null, true, not u.verified),
        (7, 'not_approved', case when u.flow <> 'open' or u.is_id then 'database' end, null, null, true,
            u.access_status is distinct from 'approved' and u.access_status is distinct from 'rejected'),
        (8, 'lender_role', 'database', null, null, true, u.is_lender),
        (9, 'id_country', 'database', null, null, true, not u.is_test
            and exists (select 1 from public.kyc_identities k where k.user_id = u.id
                          and nullif(btrim(k.issuing_state), '') is not null and upper(btrim(k.issuing_state)) not in ('PHL', 'IDN'))
            and not exists (select 1 from public.kyc_identities k where k.user_id = u.id
                              and upper(btrim(coalesce(k.issuing_state, ''))) in ('PHL', 'IDN'))),
        (10, 'contact_lines', 'database', null, null, true, not u.lines_ok),
        (11, 'delete_cooldown', 'database', null, d.again_at, true, d.again_at is not null),
        (12, 'open_loan_limit', 'database', u.in_use, null, true, u.max_open is not null and v.n >= u.max_open),
        -- from here on: less to borrow, not a stop
        (13, 'open_loan', 'database', u.in_use, null, false, u.in_use > 0),
        (14, 'indonesia_first_loan', 'database', a.most, null, false, u.is_id and a.most < a.free),
        (15, 'pace', 'database', u.usable, (select e.t from pace_end e), false, u.usable < u.lim)
      ) x(pos, code, by_whom, amount, until, stops, applies)
      where x.applies
    ),
    main as materialized (
      select coalesce((select r.code from reasons r order by r.pos limit 1), 'none') as code,
        exists (select 1 from reasons r where r.stops) as stopped,
        -- "not approved" while the flow is open does not keep a request out
        (select a.most from ask a) > 0 and not exists (select 1 from reasons r where r.stops and r.by_whom is not null) as can_request
    ),
    cap as materialized (
      select c.cap_usd, coalesce(c.soft, false) as soft, greatest(c.cap_usd - u.in_use, 0) as remaining
      from public.borrower_loan_caps c join u on u.id = c.user_id
    ),
    last_funded as materialized (
      select max(l.funded_at) as at from public.loans l where l.borrower_user_id = p_user
    ),
    missed as materialized (
      select n.kind, n.recorded_at from public.video_call_no_shows n
      where n.user_id = p_user and n.active order by n.recorded_at desc limit 1
    ),
    held as materialized (
      select case
        when not m.can_request then null
        when exists (select 1 from cap c where not c.soft and u.in_use + a.most > c.cap_usd) then 'over_cap'
        when u.flow <> 'open' then null
        when not u.referred and coalesce(u.call_outcome, '') <> 'attended' and f.at is null then 'awaiting_call'
        when (u.call_outcome = 'no_show' and coalesce(u.call_outcome_at, now()) > coalesce(f.at, '-infinity'::timestamptz))
          or (coalesce(u.call_outcome, '') <> 'attended'
              and exists (select 1 from missed n where n.kind::text = 'no_show' and n.recorded_at > coalesce(f.at, '-infinity'::timestamptz)))
          then 'no_show'
      end as why
      from u cross join main m cross join ask a cross join last_funded f
    ),
    -- raises: the top, the month, the proofs
    grow as materialized (
      select t.info, t.frozen, floor(app_private.safe_num(t.info ->> 'ceiling')) as top,
        app_private.safe_num(u.room ->> 'budget') as month_cap,
        app_private.safe_num(u.room ->> 'used') as month_used,
        app_private.safe_num(u.room ->> 'left') as month_left,
        u.room ->> 'reason' is not distinct from 'no_tier' as no_tier
      from u
      -- people without a tier budget get no top from repay_plus_one_room: read it from the ladder itself
      cross join lateral (select case when u.room ? 'ceiling' then u.room else app_private.limit_ceiling(u.id) end as info) i
      cross join lateral (select i.info, coalesce(i.info ->> 'group' = 'g1', false) as frozen) t
    ),
    month_times as (
      -- each raise leaves the 30 days in turn; one raise leaving may still not free a whole dollar
      select app_private.budget_frees_at(u.id, now()) as t, 1 as n from u cross join grow g where g.month_left < 1
      union all
      select app_private.budget_frees_at(p_user, m.t), m.n + 1 from month_times m where m.t is not null and m.n < 60
    ),
    month_end as materialized (
      select c.t
      from (
        select distinct x.t
        from (select m.t from month_times m
              union all
              -- raises of the old code are counted from the repayment itself
              select l.repaid_at + interval '30 days' + interval '1 second' from public.loans l
              where l.borrower_user_id = p_user and l.repaid_at is not null and l.repaid_at <= now()) x
        where x.t > now()
        order by x.t offset 0
      ) c cross join grow g
      where g.month_left < 1 and g.month_cap - app_private.spin_budget_used(p_user, c.t, null, true) >= 1
      order by c.t
      limit 1
    ),
    proof as materialized (
      select case
        when u.proof_state = 'ok' then '{}'::text[]
        when (select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'raise_proof_need') = 'three'
          then array_remove(array[
            case when not coalesce((u.parts ->> 'income')::boolean, false) then 'income' end,
            case when not coalesce((u.parts ->> 'history')::boolean, false) then 'history' end,
            case when not coalesce((u.parts ->> 'bill')::boolean, false) then 'bill' end], null)
        else array['income'] end as missing
      from u
    ),
    stuck as materialized (
      select array_remove(array[
          case when u.paused then 'paused' end,
          case when not u.verified then 'not_verified' end,
          case when u.access_status is distinct from 'approved' then 'not_approved' end,
          case when u.not_active then 'account_not_active' end,
          case when u.overdue then 'overdue' end,
          case when g.no_tier then 'no_tier' end,
          case when u.lim + u.waiting + 1 > g.top then 'at_ceiling' end,
          case when g.month_left < 1 then 'month_used' end,
          case when u.proof_state <> 'ok' then 'proof_missing' end], null) as why,
        g.frozen
      from u cross join grow g
    )
    select jsonb_build_object(
      'can_borrow_now', case when m.stopped then 0 else a.most end,
      'limit', u.lim,
      'usable_limit', u.usable,
      'in_use', u.in_use,
      'open_loans', v.n,
      'open_requests', v.requests,
      'max_open_loans', u.max_open,
      'can_request', m.can_request,
      'main_reason', m.code,
      'reasons', (select coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'enforced_by', r.by_whom, 'amount', r.amount, 'until', r.until)
                                            order by r.pos), '[]'::jsonb) from reasons r),
      'would_be_held', h.why,
      'cap', (select jsonb_build_object('usd', c.cap_usd, 'soft', c.soft, 'left', c.remaining) from cap c),
      'overdue_since', l.since,
      'account_status', u.account_status,
      'access_status', u.access_status,
      'loan_flow', u.flow,
      'pace', jsonb_build_object(
        'level', u.pace_level,
        'window_days', r.window_days,
        'early_repayments', (select coalesce(jsonb_agg(jsonb_build_object('loan_id', p.id, 'repaid_at', p.repaid_at,
                                       'leaves_window_at', p.repaid_at + r.win + interval '1 second') order by p.repaid_at), '[]'::jsonb)
                             from paid p where p.early),
        'ends_at', (select e.t from pace_end e)),
      -- null when only a repayment or the team ends it
      'changes_at', case m.code when 'pace' then (select e.t from pace_end e) when 'delete_cooldown' then d.again_at end,
      'changes_to', case when m.code = 'pace' and exists (select 1 from pace_end) then u.lim
                         when m.code = 'delete_cooldown' then a.most end,
      'raise', jsonb_build_object(
        -- members on the old steps have no tier and still grow; tier 1 (frozen) does not
        'blocked', cardinality(array_remove(s.why, 'no_tier')) > 0 or s.frozen,
        'frozen', s.frozen,
        'reasons', to_jsonb(s.why),
        'proof_state', u.proof_state,
        'proof_missing', to_jsonb(pr.missing),
        'history_days', u.parts -> 'history_days',
        'month_cap', g.month_cap,
        'month_used', g.month_used,
        'month_left', g.month_left,
        'month_frees_at', (select e.t from month_end e),
        'ceiling', g.top,
        'waiting_usd', u.waiting))
    from u cross join ask a cross join live v cross join main m cross join held h cross join late l cross join deletes d
    cross join rules r cross join grow g cross join proof pr cross join stuck s
  );
end;
$function$;

revoke all on function public.admin_can_borrow_now(uuid) from public, anon;
grant execute on function public.admin_can_borrow_now(uuid) to authenticated;
