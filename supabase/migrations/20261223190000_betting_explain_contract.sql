-- Betting found: ask who, then a signed limit, then hold them to it (George, 2026-12-23): "explanation first, if ai reads it
-- and is like... okay kinda makes sense, send the contract inside of the app and make them sign it, no more than 5% of take
-- home pay... if they try to hide gambling on their next proof of income we will reject them completely".
--
-- For everybody whose betting nobody accepted before (a person's word from before gambling_contract_from still counts):
--   explain   under ₱1,000 in all: their request waits and the app asks who made the payments. The AI reads the answer
--             (kyc-cross-check, _shared/betExplain.ts); not clear = a person reads it. ₱1,000 or more = turned down, as before.
--   contract  the answer was accepted: they sign the agreement of 20261223180000, with their limit in pesos.
-- After they signed, only bets from after that day count, most in any 30 days:
--   over      more than their limit: that request is turned down.
--   within    fine, the team is told.  small = an amount nobody could read: a person looks.
--   hidden    a newer GCash / Maya history does not show betting that an older one shows on the same day. The request comes
--             off the board and a person decides: closing somebody for good on a misread can't be undone in their eyes.
-- And each new loan needs a history sent after the last loan was paid out, from the same app the betting was in.
--
-- Switch: telegram_bot_settings.request_decline {"gambling_pay_percent": 5, "gambling_contract_from": "<time it went on>"}.
-- No percent = everything here is off and the rules of 20261223150000 run as they were.
-- ROLLBACK: take gambling_pay_percent out of the setting.
set lock_timeout = '5s';

create or replace function app_private.gambling_pay_percent()
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s jsonb;
begin
  select t.value::jsonb into s from public.telegram_bot_settings t where t.key = 'request_decline';
  if app_private.gambling_proof_over() is null or jsonb_typeof(s->'gambling_pay_percent') is distinct from 'number'
     or (s->>'gambling_pay_percent')::numeric <= 0 or (s->>'gambling_contract_from')::timestamptz is null then return null; end if;
  return (s->>'gambling_pay_percent')::numeric;
exception when others then
  return null;
end;
$$;

create or replace function app_private.gambling_contract_from()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select (t.value::jsonb->>'gambling_contract_from')::timestamptz from public.telegram_bot_settings t where t.key = 'request_decline';
$$;

-- The most that was bet in any 30 days after p_ok. An amount with no day counts as inside that month.
create or replace function app_private.bet_month_after(p_php numeric, p_days jsonb, p_ok timestamptz)
returns numeric
language sql
stable
set search_path = ''
as $$
  with x as (
    select (e->>'d')::date as d, (e->>'php')::numeric as php
    from jsonb_array_elements(case when jsonb_typeof(p_days) = 'array' then p_days else '[]'::jsonb end) e
    where e->>'d' ~ '^\d{4}-\d{2}-\d{2}$' and jsonb_typeof(e->'php') = 'number'),
  t as (select coalesce(sum(php), 0) as dated from x)
  select coalesce((select max(m.php) from (
             select sum(b.php) as php from x a join x b on b.d between a.d and a.d + 29
             where p_ok is null or (a.d > (p_ok at time zone 'Asia/Manila')::date and b.d > (p_ok at time zone 'Asia/Manila')::date)
             group by a.d) m), 0)
         + case when coalesce(p_php, 0) - t.dated >= 1 then p_php - t.dated else 0 end
  from t;
$$;

-- bet_seen, counted by the month instead of in all. Made from bet_seen itself, so the two never read a paper differently.
do $do$
declare
  v_def text := pg_get_functiondef('app_private.bet_seen(uuid,timestamptz,timestamptz)'::regprocedure);
begin
  if position('app_private.bet_php_after(' in v_def) = 0 then raise exception 'bet_seen is not the one this was written for'; end if;
  execute replace(replace(v_def, 'app_private.bet_seen(', 'app_private.bet_seen_month('), 'app_private.bet_php_after(', 'app_private.bet_month_after(');
end;
$do$;

create or replace function app_private.bet_contract(p_user uuid)
returns public.borrower_promises
language sql
stable
security definer
set search_path = ''
as $$
  select b from public.borrower_promises b where b.user_id = p_user and b.terms = 'limit' order by b.signed_at desc limit 1;
$$;

-- For somebody who signed: a history counts only when it came in after their last loan was paid out. null = not about them.
create or replace function app_private.bet_fresh_since(p_user uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(l.funded_at) from public.loans l
  where l.borrower_user_id = p_user and app_private.gambling_pay_percent() is not null and (app_private.bet_contract(p_user)).id is not null;
$$;

-- ... and which app it has to come from: the one their betting was in. null = any.
create or replace function app_private.bet_app(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select x.app from (
    select case d.doc_type when 'gcash_history' then 'gcash' when 'maya_history' then 'maya' end as app, d.created_at as at
    from public.income_documents d
    where d.user_id = p_user and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f where f->>'code' = 'gambling')
    union all
    select b.source_app, b.created_at from public.borrower_statements b where b.user_id = p_user and cardinality(coalesce(b.bet_names, '{}'::text[])) > 0) x
  where x.app in ('gcash', 'maya') and app_private.gambling_pay_percent() is not null and (app_private.bet_contract(p_user)).id is not null
  order by x.at desc limit 1;
$$;

-- Betting an older history shows on a day, and a newer history of the same app that covers that day does not. The first and
-- last day of a history can be cut in the middle, so they never count, nor do days or photos we could not read.
create or replace function app_private.bet_vanished(p_user uuid, p_ok timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with papers as (
    select case d.doc_type when 'gcash_history' then 'gcash' else 'maya' end as app, d.created_at as at, s.day_from as f, s.day_to as t, s.unseen,
           g.days, coalesce(g.open, 0) as open,
           not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) n
                       where n->>'code' in ('gambling_not_checked', 'rows_incomplete')) as checked
    from public.income_documents d
    cross join lateral (select * from app_private.paper_shown(d.extracted) limit 1) s
    left join lateral (
      select x->'bet'->'days' as days, case when jsonb_typeof(x->'bet'->'open') = 'number' then (x->'bet'->>'open')::numeric else 1 end as open
      from jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) x where x->>'code' = 'gambling' limit 1) g on true
    where d.user_id = p_user and d.status = 'done' and d.doc_type in ('gcash_history', 'maya_history') and d.created_at > now() - interval '180 days'
      and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend' and coalesce(d.extracted->>'readable', 'true') <> 'false'
    union all
    select b.source_app, b.created_at, b.date_from, b.date_to, null, b.bet_by_day, 0,
           b.status in ('complete', 'partial') and not coalesce(b.page_capped, false) and jsonb_typeof(b.bet_by_day) = 'array'
    from public.borrower_statements b
    where b.user_id = p_user and b.source_app in ('gcash', 'maya') and b.created_at > now() - interval '180 days'),
  gone as (
    select distinct on (e->>'d') (e->>'d')::date as d, (e->>'php')::numeric as php
    from papers o
    join papers n on n.app = o.app and n.at > o.at and n.at > coalesce(p_ok, '-infinity'::timestamptz) and n.checked and n.open = 0
    cross join lateral jsonb_array_elements(case when jsonb_typeof(o.days) = 'array' then o.days else '[]'::jsonb end) e
    where e->>'d' ~ '^\d{4}-\d{2}-\d{2}$' and jsonb_typeof(e->'php') = 'number'
      and (e->>'d')::date > n.f and (e->>'d')::date < n.t
      and app_private.paper_unseen_days(n.unseen, (e->>'d')::date, (e->>'d')::date) = 0
      and (e->>'php')::numeric - coalesce((select sum((y->>'php')::numeric) from jsonb_array_elements(case when jsonb_typeof(n.days) = 'array' then n.days else '[]'::jsonb end) y
                                          where y->>'d' = e->>'d'), 0) >= 1
    order by e->>'d', (e->>'php')::numeric desc)
  select case when count(*) > 0 then jsonb_agg(jsonb_build_object('d', g.d, 'php', g.php) order by g.d) end from gone g;
$$;

-- The rule for people a person accepted before keeps its body under its own name; bet_gate_state is now the whole rule.
do $do$
begin
  if to_regprocedure('app_private.bet_accepted_state(uuid,jsonb)') is null then
    alter function app_private.bet_gate_state(uuid, jsonb) rename to bet_accepted_state;
  end if;
end;
$do$;

create or replace function app_private.bet_gate_state(p_user uuid, p_bet jsonb default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pct numeric := app_private.gambling_pay_percent();
  v_from timestamptz;
  st jsonb := app_private.bet_accepted_state(p_user, p_bet);
  c public.borrower_promises;
  v_ok timestamptz;
  v_word timestamptz;
  v_since timestamptz;
  v_php numeric;
  v_open int;
  v_names text[];
  v_found boolean;
  v_limit numeric;
  v_gone jsonb;
  v_said text;
  v_out jsonb;
  p_php numeric := case when jsonb_typeof(p_bet->'php') = 'number' then (p_bet->>'php')::numeric else 0 end;
  p_open int := case when jsonb_typeof(p_bet->'open') = 'number' then (p_bet->>'open')::numeric::int else 0 end;
begin
  if v_pct is null or p_user is null then return st; end if;
  if exists (select 1 from public.users u where u.id = p_user
             and (coalesce(u.is_test, false) or u.market = 'ID' or u.loan_access_status::text = 'rejected')) then return st; end if;
  v_from := app_private.gambling_contract_from();
  c := app_private.bet_contract(p_user);
  -- The team let them send without papers: no new question, and no proof of a business from somebody who signed a limit.
  if exists (select 1 from public.paper_passes pp where pp.user_id = p_user and pp.cancelled_at is null and pp.ends_at > now()) then
    return case when c.id is null then st end;
  end if;
  v_ok := app_private.bet_ok_at(p_user);
  select now() - make_interval(days => s.days) into v_since from app_private.request_decline_settings() s;

  v_gone := app_private.bet_vanished(p_user, v_ok);
  if v_gone is not null then
    return jsonb_build_object('stage', 'hidden', 'php', (select sum((x->>'php')::numeric) from jsonb_array_elements(v_gone) x), 'open', 0,
                              'names', '[]'::jsonb, 'over', 0, 'hidden', v_gone, 'signed', c.id is not null);
  end if;

  -- They signed a limit. A proof of a business a person accepted later takes its place.
  if c.id is not null and not exists (
       select 1 from public.proof_requests q where q.user_id = p_user and q.review = 'ok' and coalesce(q.reviewed_by, '') not like 'Papers %'
         and app_private.link_asks(q.items, 'bet_business') and q.reviewed_at > c.signed_at) then
    with seen as (
      select x.php, x.open, x.names from app_private.bet_seen_month(p_user, v_since, v_ok) x
      union all
      select b.php, p_open, '{}'::text[] from (select app_private.bet_month_after(p_php, p_bet->'days', v_ok) as php) b
      where p_bet is not null and (b.php > 0 or p_open > 0))
    select count(*) > 0, max(s.php), coalesce(max(s.open), 0),
           (select coalesce(array_agg(distinct n), '{}') from seen y cross join lateral unnest(y.names) n)
      into v_found, v_php, v_open, v_names from seen s;
    v_limit := coalesce(c.limit_php, floor(app_private.take_home_php(p_user) * coalesce(c.percent, v_pct) / 100));
    v_out := jsonb_build_object('php', coalesce(v_php, 0), 'open', v_open, 'names', to_jsonb(v_names[1:4]), 'over', coalesce(v_limit, 0),
                                'limit', v_limit, 'signed', true);
    return v_out || jsonb_build_object('stage', case
      when not v_found then 'none'
      when v_php > v_limit then 'over'
      when v_limit is null or v_open > 0 then 'small'
      else 'within' end);
  end if;

  if st->>'stage' in ('proof', 'promise') then return st; end if;
  if v_ok < v_from then
    -- Accepted before this rule: only a little NEW betting is asked about.
    if st->>'stage' is distinct from 'small' then return st; end if;
    v_out := st;
  else
    -- ₱1,000 or more in all: turned down, as before.
    if greatest(p_php, (select max(x.php) from app_private.betting_finds(p_user, v_since) x)) >= app_private.small_bets_under() then return st; end if;
    select greatest(
             (select max(r.approved_at) from public.request_declines r where r.user_id = p_user and r.mode = 'hold' and r.approved_at < v_from),
             (select a.team_cleared_at from public.linked_account_alerts a where a.user_id = p_user and a.team_cleared_at < v_from),
             (select max(p.team_decided_at) from public.pre_screenings p
              where p.user_id = p_user and p.team_decision = 'good' and p.team_decided_by is not null and p.team_decided_at < v_from
                and p.team_decided_by not like 'auto%' and p.team_decided_by not like 'AI %' and p.team_decided_by not like 'AI(%'))
      into v_word;
    with seen as (
      select x.php, x.open, x.names from app_private.betting_finds(p_user, greatest(v_since, v_word)) x
      union all
      -- A person let them in with this betting in front of them: they still say who it is, and sign.
      select case when jsonb_typeof(p.grade->'gambling'->'bet'->'php') = 'number' then (p.grade->'gambling'->'bet'->>'php')::numeric end,
             case when jsonb_typeof(p.grade->'gambling'->'bet'->'open') = 'number' then (p.grade->'gambling'->'bet'->>'open')::numeric::int else 1 end, '{}'::text[]
      from public.pre_screenings p
      where p.user_id = p_user and p.created_at >= v_since and p.team_decision = 'good' and p.team_decided_at >= v_from
        and case when jsonb_typeof(p.grade->'gambling'->'count') = 'number' then (p.grade->'gambling'->>'count')::numeric > 0 else false end
      union all
      select case when jsonb_typeof(f->'bet'->'php') = 'number' then (f->'bet'->>'php')::numeric end,
             case when jsonb_typeof(f->'bet'->'open') = 'number' then (f->'bet'->>'open')::numeric::int else 1 end, '{}'::text[]
      from public.income_documents d
      cross join lateral jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
      where d.user_id = p_user and d.created_at >= v_since and f->>'code' = 'gambling' and d.decision = 'approved' and d.decided_at >= v_from
      union all
      select p_php, p_open, '{}'::text[] where p_bet is not null)
    select count(*) > 0, max(s.php), coalesce(max(s.open), 0),
           (select coalesce(array_agg(distinct n), '{}') from seen y cross join lateral unnest(y.names) n)
      into v_found, v_php, v_open, v_names from seen s;
    if not v_found then return st; end if;
    v_out := jsonb_build_object('php', coalesce(v_php, 0), 'open', v_open, 'names', to_jsonb(v_names[1:4]), 'over', app_private.small_bets_under());
  end if;

  -- Did they tell us who, and was it accepted?
  select q.answers->'bet_explain'->>'text' into v_said from public.proof_requests q
  where q.user_id = p_user and q.review = 'ok' and coalesce(q.reviewed_by, '') not like 'Papers %' and app_private.link_asks(q.items, 'bet_explain')
  order by q.reviewed_at desc limit 1;
  if found or exists (select 1 from public.proof_requests q where q.user_id = p_user and q.status = 'open' and q.expires_at > now()
                        and app_private.link_asks(q.items, 'bet_promise')) then
    return v_out || jsonb_strip_nulls(jsonb_build_object('stage', 'contract', 'said', v_said));
  end if;
  return v_out || '{"stage": "explain"}'::jsonb;
end;
$$;

-- What a new request is told when betting went over the signed limit, for the team's card.
create or replace function app_private.bet_facts(st jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object('bet_names', nullif(st->'names', '[]'::jsonb), 'bet_php', st->'php', 'bet_open', nullif((st->>'open')::int, 0),
    'bet_limit', st->'limit', 'bet_hidden', st->'hidden'));
$$;

-- More betting than they signed for: this request is turned down (told, and removed, like any request the rules turn down).
create or replace function app_private.bet_over_off(p_loan uuid, st jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.loans l set on_hold_since = now(), on_hold_reason = 'not_sent'
  where l.id = p_loan and l.loan_status = 'Requested' and l.lender_user_id is null and l.funded_at is null and l.on_hold_since is null;
  if not found then return; end if;
  insert into public.request_declines (user_id, loan_id, tracking_id, amount, reasons, facts, mode)
  select l.borrower_user_id, l.id, l.tracking_id, l.loan_amount, array['gambling'], app_private.bet_facts(st) || '{"was_on_board": true}'::jsonb, 'on'
  from public.loans l where l.id = p_loan;
  perform private.announce_loan_request(p_loan, false);
end;
$$;

-- The AI read what they told us (_shared/betExplain.ts). ok = the contract is next; anything else stays with a person.
create or replace function public.bet_explain_review(p_id uuid, p_ok boolean, p_note text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_ok then
    update public.proof_requests q
    set status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = 'AI (betting answer)', review_note = left(p_note, 500)
    where q.id = p_id and q.status = 'submitted' and jsonb_array_length(q.items) = 1 and app_private.link_asks(q.items, 'bet_explain');
  else
    update public.proof_requests q set review_note = left(p_note, 500)
    where q.id = p_id and q.status = 'submitted' and app_private.link_asks(q.items, 'bet_explain');
  end if;
  return found;
end;
$$;

revoke all on function app_private.gambling_pay_percent(), app_private.gambling_contract_from(), app_private.bet_month_after(numeric, jsonb, timestamptz),
  app_private.bet_seen_month(uuid, timestamptz, timestamptz), app_private.bet_contract(uuid), app_private.bet_fresh_since(uuid), app_private.bet_app(uuid),
  app_private.bet_vanished(uuid, timestamptz), app_private.bet_accepted_state(uuid, jsonb), app_private.bet_gate_state(uuid, jsonb), app_private.bet_facts(jsonb),
  app_private.bet_over_off(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.bet_explain_review(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.bet_explain_review(uuid, boolean, text) to service_role;

-- Functions that were there, patched in place. A piece that is not found exactly once stops the migration.
do $do$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      (1, 'app_private.bet_gate(uuid,uuid,jsonb)', $o$v_stage not in ('proof', 'promise')$o$, $n$v_stage not in ('proof', 'promise', 'explain', 'contract')$n$),
      (2, 'app_private.bet_gate(uuid,uuid,jsonb)', $o$  v_item := case v_stage
    when 'proof'$o$, $n$  v_item := case v_stage
    when 'contract' then app_private.bet_contract_item(p_user, st->>'said', app_private.gambling_pay_percent())
    when 'explain' then jsonb_build_object('id', 'bet_explain', 'kind', 'question', 'label', 'Who made the betting payments?',
      'hint', 'We saw ' || case when jsonb_array_length(st->'names') > 0
                                then 'payments to ' || (select string_agg(x, ', ') from jsonb_array_elements_text(st->'names') x) else 'payments to betting sites' end
              || ' in your history. Tell us who made them, and who else uses this account. If it was you, just say so.',
      'bet', jsonb_build_object('php', st->'php', 'open', st->'open', 'names', st->'names'))
    when 'proof'$n$),
      (4, 'app_private.hold_request_bet_gate()', $o$    if app_private.bet_gate(new.borrower_user_id, new.id) then$o$, $n$    -- Over the limit they signed, seen in a paper that came in while the request waited (a new request: hold_request_decline).
    if tg_op = 'UPDATE' and not app_private.loan_funded_anyway(new.borrower_user_id, new.id)
       and not exists (select 1 from public.loan_cap_overrides o where o.loan_id = new.id) then
      v_state := app_private.bet_gate_state(new.borrower_user_id);
      if v_state->>'stage' = 'over' then
        insert into public.request_declines (user_id, loan_id, tracking_id, amount, reasons, facts, mode)
        values (new.borrower_user_id, new.id, new.tracking_id, new.loan_amount, array['gambling'], app_private.bet_facts(v_state), 'on');
        new.on_hold_since := now();
        new.on_hold_reason := 'not_sent';
        perform private.announce_loan_request(new.id, false);
        return new;
      end if;
    end if;
    if app_private.bet_gate(new.borrower_user_id, new.id) then$n$),
      (3, 'app_private.hold_request_bet_gate()', E'AS $function$\nbegin', E'AS $function$\ndeclare\n  v_state jsonb;\nbegin'),
      (5, 'app_private.request_decline_reasons(uuid)', $o$    if v_gate->>'stage' = 'small' then
      v_found := true;
      v_hold := true;$o$, $n$    if v_gate->>'stage' in ('small', 'over', 'hidden') then
      v_found := true;
      v_hold := v_gate->>'stage' <> 'over';
      if not v_hold then v_reasons := array_append(v_reasons, 'gambling'); end if;$n$),
      (6, 'app_private.request_decline_reasons(uuid)', $o$      'bet_open', case when v_found then nullif(v_open, 0) end,$o$, $n$      'bet_open', case when v_found then nullif(v_open, 0) end,
      'bet_limit', case when v_found then v_gate->'limit' end,
      'bet_hidden', case when v_found then v_gate->'hidden' end,$n$),
      (7, 'app_private.hold_request_team_check()', $o$    new.on_hold_reason := 'team_check';$o$, $n$    new.on_hold_reason := 'team_check';
    -- Betting that is gone from a newer history has no post of its own: the paper it is about shows none.
    if tg_op = 'UPDATE' and r->'facts' ? 'bet_hidden' then perform private.announce_loan_request(new.id, false); end if;$n$),
      (8, 'public.betting_proof_ask(uuid,jsonb)', $o$  if st->>'stage' = 'proof' then$o$, $n$  if st->>'stage' in ('proof', 'explain', 'contract', 'over') then$n$),
      (9, 'public.betting_proof_ask(uuid,jsonb)', $o$    if l.id is not null and l.on_hold_since is null then$o$, $n$    if l.id is not null and l.on_hold_since is null and st->>'stage' = 'over' then
      perform app_private.bet_over_off(l.id, st);
      v_asked := true;
    elsif l.id is not null and l.on_hold_since is null then$n$),
      (10, 'app_private.papers_history_ok(uuid)', $o$  v_since timestamptz := now() - interval '90 days';$o$, $n$  -- Signed a betting limit: a new history for every loan, from the app the betting was in.
  v_since timestamptz := greatest(now() - interval '90 days', app_private.bet_fresh_since(p_user));
  v_app text := app_private.bet_app(p_user);$n$),
      (11, 'app_private.papers_history_ok(uuid)', $o$        and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')$o$, $n$        and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and (v_app is null or d.doc_type = v_app || '_history')$n$),
      (12, 'app_private.papers_history_ok(uuid)', $o$and b.submitted_at >= v_since$o$, $n$and b.submitted_at >= v_since and (v_app is null or b.source_app = v_app)$n$),
      (13, 'app_private.papers_history_ok(uuid)', $o$      where s.s_type in ('gcash_history', 'maya_history', 'bank_statement')$o$, $n$      where s.s_type in ('gcash_history', 'maya_history', 'bank_statement') and s.s_created >= v_since and (v_app is null or s.s_type = v_app || '_history')$n$),
      (14, 'app_private.papers_check(uuid,text)', $o$    'hint', 'The last 30 days, or last month’s full statement, with the dates showing',
    'done', app_private.papers_history_ok(p_user) or 'papers_history' = any(v_ok)));$o$, $n$    'hint', case app_private.bet_app(p_user) when 'gcash' then 'From the same GCash as last time: all of the last 30 days, with the dates showing'
                                             when 'maya' then 'From the same Maya as last time: all of the last 30 days, with the dates showing'
                                             else 'The last 30 days, or last month’s full statement, with the dates showing' end,
    'done', app_private.papers_history_ok(p_user) or ('papers_history' = any(v_ok)
      and (app_private.bet_fresh_since(p_user) is null
           or exists (select 1 from public.proof_requests q where q.user_id = p_user and q.review = 'ok' and app_private.link_asks(q.items, 'papers_history')
                        and q.reviewed_at > app_private.bet_fresh_since(p_user))))));$n$)
    ) t(n, fn, old, new) order by n
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception 'step %: % does not have the expected text once', r.n, r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end;
$do$;
