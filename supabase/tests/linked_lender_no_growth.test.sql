-- Behaviour tests for migrations 20261225210300_linked_lender_no_growth.sql and 20261225210310_linked_lender_no_milestones.sql:
-- a loan funded by the borrower's own other account earns no limit step, no on-time points and no milestone. Run by supabase/tests/linked_lender_no_growth.sh on a THROWAWAY
-- local database only (never production). Everyone here is made up (numbered).
--
-- Without a variable: stand-ins, on top of ladder5.test.sql's. With snap=1: the answers for ordinary lenders (the .sh
-- compares them before and after the migration). With run_tests=1: the rule itself; last line "N/N passed".

\if :{?run_tests}
\set part 2
\elif :{?snap}
\set part 1
\else
\set part 0
\endif
select :part = 0 as is_base, :part = 1 as is_snap \gset

\if :is_base
alter table public.loans add column if not exists updated_at timestamptz default now(), add column if not exists due_timezone text,
  add column if not exists repayment_schedule jsonb, add column if not exists repayment_schedule_late_at timestamptz;
alter table public.telegram_bot_settings add column if not exists description text;
create type public.loan_notification_type as enum ('limit_up');
create or replace function app_private.loan_day_end(p_day date, p_zone text) returns timestamptz language sql stable set search_path to '' as $$
  select (p_day + 1)::timestamp at time zone coalesce(p_zone, 'Asia/Manila') $$;
create or replace function app_private.is_loan_fully_repaid(p_loan public.loans) returns boolean language sql stable set search_path to '' as $$
  select p_loan.repayment_status::text = 'Paid' and p_loan.refunded_at is null and not coalesce(p_loan.is_test, false)
    and case when coalesce(p_loan.total_repayment_amount, 0) > 0 then coalesce(p_loan.repaid_amount, 0) >= p_loan.total_repayment_amount
             else coalesce(p_loan.repaid_amount, 0) > 0 end $$;
create or replace function app_private.is_loan_repaid_on_time(p_loan public.loans) returns boolean language sql stable set search_path to '' as $$
  select app_private.is_loan_fully_repaid(p_loan) and coalesce(p_loan.repaid_at, p_loan.updated_at) < app_private.loan_past_due_at(p_loan) $$;

-- The pace engine: nobody is paced here.
create table public.loan_pace_requests (loan_id uuid, paced_limit numeric);
create function app_private.pace_applies(p_user uuid) returns boolean language sql stable as $$ select false $$;

-- Who is linked to whom, by hand; link_mode 'down' = the lookup fails, so app_private.linked_user_ids answers NULL.
create table public.test_links (user_id uuid, other uuid);
create table public.test_link_mode (mode text);
insert into public.test_link_mode values ('up');
create function public.linked_accounts(p_user uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if (select mode from test_link_mode) = 'down' then raise exception 'the lookup is down'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('user_id', t.other)), '[]'::jsonb) from test_links t where t.user_id = p_user);
end $$;

-- The points, as live.
create table public.trust_point_events (id bigint generated always as identity primary key, user_id uuid, event_type text, delta bigint,
  source_type text, source_id uuid, metadata jsonb, created_at timestamptz default now(), unique (user_id, source_type, source_id, event_type));
create table public.user_trust_points (user_id uuid primary key, points_total bigint, updated_at timestamptz, last_event_id bigint);
create function private.award_trust_points(user_id_input uuid, source_type_input text, source_id_input uuid, event_type_input text, delta_input bigint, metadata_input jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path to '' as $$
declare v_id bigint;
begin
  insert into public.trust_point_events (user_id, event_type, delta, source_type, source_id, metadata)
  values (user_id_input, event_type_input, delta_input, source_type_input, source_id_input, metadata_input)
  on conflict (user_id, source_type, source_id, event_type) do nothing returning id into v_id;
  if v_id is not null then
    insert into public.user_trust_points (user_id, points_total, updated_at, last_event_id) values (user_id_input, delta_input, now(), v_id)
    on conflict (user_id) do update set points_total = public.user_trust_points.points_total + excluded.points_total, last_event_id = excluded.last_event_id;
  end if;
end $$;
-- The live function (2026-12-25), byte for byte, and its trigger.
CREATE OR REPLACE FUNCTION private.award_repayment_pandesal(p_loan_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_loan public.loans;
  v_paid_at timestamptz;
  v_streak int := 0;
  v_bonus bigint;
  prior public.loans;
begin
  select * into v_loan from public.loans where id = p_loan_id;
  if v_loan.id is null or v_loan.borrower_user_id is null or not app_private.is_loan_repaid_on_time(v_loan) then
    return;
  end if;

  perform private.award_trust_points(
    v_loan.borrower_user_id, 'loan_repayment', v_loan.id, 'on_time_repayment', 10000000,
    jsonb_build_object('loan_id', v_loan.id, 'reason', 'On-time repayment')
  );

  v_paid_at := coalesce(v_loan.repaid_at, v_loan.updated_at);
  for prior in
    select l.* from public.loans l
    where l.borrower_user_id = v_loan.borrower_user_id
      and app_private.is_loan_fully_repaid(l)
      and coalesce(l.repaid_at, l.updated_at) <= v_paid_at
    order by coalesce(l.repaid_at, l.updated_at) desc, l.id desc
  loop
    exit when not app_private.is_loan_repaid_on_time(prior);
    v_streak := v_streak + 1;
  end loop;

  v_bonus := case v_streak when 3 then 15000000 when 5 then 25000000 when 10 then 50000000 else null end;
  if v_bonus is not null then
    perform private.award_trust_points(
      v_loan.borrower_user_id, 'loan_repayment', v_loan.id, 'on_time_streak_' || v_streak, v_bonus,
      jsonb_build_object('loan_id', v_loan.id, 'streak', v_streak, 'reason', v_streak || ' on-time repayments in a row')
    );
  end if;
end;
$function$;
create function private.award_repayment_pandesal_from_loan() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  perform private.award_repayment_pandesal(new.id);
  return new;
end $$;
create table public.user_milestone_completions (user_id uuid, milestone_id text, unique (user_id, milestone_id));
create trigger award_repayment_pandesal_on_loans after insert or update of repayment_status, repaid_amount, total_repayment_amount, repaid_at, refunded_at
  on public.loans for each row when (new.repayment_status::text = 'Paid') execute function private.award_repayment_pandesal_from_loan();

\else
\set ON_ERROR_STOP 1
begin;
set local client_min_messages = error;
create temp table results (name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('9a000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('9b000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- A made-up borrower n in tier p_group, or the lender (no tier).
create function pg_temp.person(n int, p_cs int default 15, p_group text default null) returns void language plpgsql as $$
begin
  insert into public.users (id, cs, monthly_income, income_type, created_at) values (pg_temp.u(n), p_cs, '15_25k', 'full-time', '2026-11-10+08');
  if p_group is not null then
    insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id)
    values (pg_temp.u(n), (select g.top_usd from app_private.ladder_groups() g where g.id = p_group), p_group);
  end if;
  update public.users set cs = p_cs where id = pg_temp.u(n);
end $$;
create function pg_temp.link(a int, b int) returns void language sql as $$
  insert into public.test_links values (pg_temp.u(a), pg_temp.u(b)), (pg_temp.u(b), pg_temp.u(a)) $$;
-- Loan n: borrower p at their full limit, lender p_lender, 30 days from 2026-12-10 10:00 Manila, repaid in full after p_held.
create function pg_temp.loan(n int, p int, p_lender int, p_held interval default '25 days', p_test boolean default false) returns void language plpgsql as $$
declare
  v_cs numeric := (select cs from public.users where id = pg_temp.u(p));
  v_f timestamptz := '2026-12-10 10:00+08';
begin
  insert into public.loans (id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, limit_when_requested, loan_status, funded_at, due_date, due_timezone, is_test)
  values (pg_temp.l(n), pg_temp.u(p), pg_temp.u(p_lender), v_cs, v_cs * 1.1, v_cs, 'Lent', v_f, v_f + interval '30 days', 'Asia/Manila', p_test);
  update public.loans set limit_when_requested = v_cs where id = pg_temp.l(n);
  update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = v_f + p_held where id = pg_temp.l(n);
end $$;
create function pg_temp.grow(n int, p_roll numeric default 0, p_kind text default 'full', p_step numeric default null) returns jsonb language sql as $$
  select app_private.apply_loan_progression_roll_at(l.id, p_kind, u.cs, p_step, null, l.repaid_at + interval '1 minute', p_roll)
  from public.loans l join public.users u on u.id = l.borrower_user_id where l.id = pg_temp.l(n) $$;
create function pg_temp.pts(p int) returns numeric language sql as $$
  select coalesce((select points_total / 1000000 from public.user_trust_points where user_id = pg_temp.u(p)), 0) $$;
create function pg_temp.streaks(p int) returns text language sql as $$
  select coalesce(string_agg(event_type || '@' || right(source_id::text, 3), ' ' order by id), 'none') from public.trust_point_events
  where user_id = pg_temp.u(p) and event_type like 'on_time_streak%' $$;
-- The milestones p has reached.
create function pg_temp.ms(p int) returns text language sql as $$
  select coalesce(string_agg(m, ' ' order by o), 'none') from unnest(array['verify-identity','first-loan-request','first-funded-loan','first-on-time-repayment','two-on-time-streak','full-limit-credit-builder','two-unique-lenders','repay-100-total','reach-level-three','trusted-borrower-candidate']) with ordinality x(m, o)
  where private.is_trust_milestone_complete(pg_temp.u(p), m) $$;
-- Everything the growth step can write for loan n's borrower p, and the limit.
create function pg_temp.written(n int, p int) returns text language sql as $$
  select concat_ws(' ', (select count(*) from public.loan_progressions where loan_id = pg_temp.l(n)), (select count(*) from public.limit_boost_spins where loan_id = pg_temp.l(n)),
    (select count(*) from public.limit_claims where user_id = pg_temp.u(p)), (select count(*) from public.limit_half_steps where user_id = pg_temp.u(p)),
    (select count(*) from public.loan_grace_steps where loan_id = pg_temp.l(n)), (select count(*) from public.limit_sure_events where ref = pg_temp.l(n)),
    (select cs from public.users where id = pg_temp.u(p))) $$;
update public.ladder_deploy_state set functions_deployed_at = '2026-10-01+08', backfill_done_at = '2026-10-01+08';
update public.telegram_bot_settings set value = 'on' where key = 'limit_claims';
insert into public.telegram_bot_settings (key, value) values ('early_rule_all_from', '2026-12-02T00:00:00Z') on conflict (key) do update set value = excluded.value;
select pg_temp.person(1);     -- the lender

\if :is_snap
-- ════ ordinary lenders: every kind of answer, printed ═════════════════════════════════════════════════════
select pg_temp.person(10, 15, 'g3'), pg_temp.person(11, 15, 'g3'), pg_temp.person(12, 15, 'g3'), pg_temp.person(13, 15, 'g3'), pg_temp.person(14, 15, 'g3'), pg_temp.person(15, 35, 'g3') \g /dev/null
select pg_temp.loan(10, 10, 1), pg_temp.loan(11, 11, 1, '9 days'), pg_temp.loan(12, 12, 1, '31 days'), pg_temp.loan(13, 13, 1, '40 days'), pg_temp.loan(14, 14, 1, '2 days'), pg_temp.loan(15, 15, 1) \g /dev/null
select n, pg_temp.grow(n), pg_temp.written(n, n), pg_temp.pts(n) from generate_series(10, 15) n;
-- a legacy joiner (the plain step)
select pg_temp.person(16) \g /dev/null
update public.users set created_at = '2026-08-01+08' where id = pg_temp.u(16);
select pg_temp.loan(16, 16, 1) \g /dev/null
select 16, pg_temp.grow(16, 0, 'step', 25), pg_temp.written(16, 16), pg_temp.pts(16);
-- ten on-time loans in a row: 10 each, and 15 / 25 / 50 at 3 / 5 / 10
select pg_temp.person(17, 15, 'g3') \g /dev/null
select pg_temp.loan(100 + k, 17, 1, make_interval(days => 10 + k)) from generate_series(1, 10) k \g /dev/null
select event_type, delta / 1000000, count(*) from public.trust_point_events where user_id = pg_temp.u(17) group by 1, 2 order by 1;
-- the same streak broken by a late loan (the 4th), then three on time again
select pg_temp.person(18, 15, 'g3') \g /dev/null
select pg_temp.loan(130 + k, 18, 1, make_interval(days => 10 + k)) from generate_series(1, 3) k \g /dev/null
select pg_temp.loan(134, 18, 1, '40 days') \g /dev/null
select pg_temp.loan(134 + k, 18, 1, make_interval(days => 40 + k)) from generate_series(1, 3) k \g /dev/null
update public.loans set due_date = due_date + interval '60 days' where id in (pg_temp.l(135), pg_temp.l(136), pg_temp.l(137));
update public.loans set repaid_amount = repaid_amount where id in (pg_temp.l(135), pg_temp.l(136), pg_temp.l(137));
select pg_temp.streaks(18), pg_temp.pts(18);
-- the milestones, one more ordinary loan at a time, up to all of them; and a borrower with test loans only
select pg_temp.person(2), pg_temp.person(3), pg_temp.person(19, 35, 'g3'), pg_temp.person(9, 15, 'g3') \g /dev/null
select pg_temp.ms(19);
select pg_temp.loan(141, 19, 1) \g /dev/null
select pg_temp.ms(19);
update public.loans set credit_limit_at_repayment = 35 where id = pg_temp.l(141);
select pg_temp.ms(19);
select pg_temp.loan(142, 19, 2) \g /dev/null
select pg_temp.ms(19);
select pg_temp.loan(143, 19, 3), pg_temp.loan(144, 19, 1) \g /dev/null
select pg_temp.ms(19);
select pg_temp.loan(145, 19, 1) \g /dev/null
select pg_temp.ms(19);
select pg_temp.loan(146, 9, 1, '25 days', true) \g /dev/null
select pg_temp.ms(9);
rollback;

\else
-- ════ A. the limit step ═══════════════════════════════════════════════════════════════════════════════════
select pg_temp.person(20, 15, 'g3'), pg_temp.person(21, 15, 'g3'), pg_temp.person(22, 15, 'g3'), pg_temp.person(23, 15, 'g3'), pg_temp.person(24, 15, 'g3'),
  pg_temp.person(25, 15, 'g3'), pg_temp.person(26, 15, 'g3'), pg_temp.person(27, 15, 'g3'), pg_temp.person(28, 15, 'g3') \g /dev/null
select pg_temp.link(n, 1) from unnest(array[20, 22, 23, 24, 25, 27]) n \g /dev/null
select pg_temp.loan(20, 20, 1), pg_temp.loan(21, 21, 21), pg_temp.loan(22, 22, 1, '9 days'), pg_temp.loan(23, 23, 1, '31 days'),
  pg_temp.loan(24, 24, 1, '2 days'), pg_temp.loan(25, 25, 1, '40 days'), pg_temp.loan(26, 26, 1) \g /dev/null
create temp table seen as select n, pg_temp.grow(n) as v from unnest(array[20, 21, 22, 23, 24, 25, 26]) n;
select pg_temp.check('A' || n || ': a linked lender (or the borrower) earns nothing and nothing is written: ' || what,
  (select v = '{"status": "skip", "reason": "lender_linked"}'::jsonb from seen s where s.n = x.n) and pg_temp.written(x.n, x.n) = '0 0 0 0 0 0 15',
  (select v::text from seen s where s.n = x.n) || ' / ' || pg_temp.written(x.n, x.n))
from (values (20, 'full step'), (21, 'lender = borrower'), (22, 'early spin'), (23, 'grace')) x(n, what);
select pg_temp.check('A24: linked, repaid under 7 days: the same quiet "none" as before', (select v->>'status' = 'none' and v->>'reason' = 'too_early' from seen where n = 24));
select pg_temp.check('A25: linked, repaid late: the same quiet "none" as before', (select v->>'status' = 'none' and v->>'reason' = 'late' from seen where n = 25));
select pg_temp.check('A26: an ordinary lender: the full step', (select v->>'status' = 'applied' and (v->>'to_limit')::numeric = 20 from seen where n = 26), (select v::text from seen where n = 26));

-- The team checked it: admin_allow_loan_growth, then the re-run applies it once.
insert into public.test_admins values (pg_temp.u(1));
select public.record_loan_growth_hold(pg_temp.l(20), 'held', 'lender_linked') \g /dev/null
select pg_temp.check('A30: a held loan stays held on a re-run', pg_temp.grow(20)->>'reason' = 'lender_linked');
select set_config('request.jwt.claim.sub', pg_temp.u(1)::text, true) \g /dev/null
select public.admin_allow_loan_growth(pg_temp.l(20), 'checked: two people in one house') \g /dev/null
select set_config('request.jwt.claim.sub', '', true) \g /dev/null
select pg_temp.check('A31: allowed by the team: the step is applied', pg_temp.grow(20)->>'status' = 'applied');
select pg_temp.check('A32: and only once', pg_temp.grow(20)->>'status' = 'already' and (select count(*) = 1 from public.loan_progressions where loan_id = pg_temp.l(20)));

-- The permission stays when another hold overwrites the row's reason (paused, not approved, failed) before the re-run.
select pg_temp.person(31, 15, 'g3'), pg_temp.link(31, 1), pg_temp.loan(31, 31, 1) \g /dev/null
select set_config('request.jwt.claim.sub', pg_temp.u(1)::text, true) \g /dev/null
select public.admin_allow_loan_growth(pg_temp.l(31), 'checked: two people in one house') \g /dev/null
select set_config('request.jwt.claim.sub', '', true) \g /dev/null
update public.loan_growth_holds set reason = 'paused' where loan_id = pg_temp.l(31);
select pg_temp.check('A33: allowed, then held for another reason: the re-run still applies the step', pg_temp.grow(31)->>'status' = 'applied');
select pg_temp.person(32, 15, 'g3'), pg_temp.link(32, 1), pg_temp.loan(32, 32, 1) \g /dev/null
select pg_temp.check('A34: the permission is for one loan and one borrower', pg_temp.grow(32)->>'reason' = 'lender_linked');

-- The lookup is down: held, and the re-run works once it is back.
select pg_temp.loan(28, 28, 1) \g /dev/null
update public.test_link_mode set mode = 'down';
select pg_temp.check('A40: links unreadable: not grown unchecked', app_private.linked_user_ids(pg_temp.u(28)) is null and pg_temp.grow(28)->>'reason' = 'lender_linked' and pg_temp.written(28, 28) = '0 0 0 0 0 0 15');
update public.test_link_mode set mode = 'up';
select pg_temp.check('A41: links readable again: the re-run applies the step', pg_temp.grow(28)->>'status' = 'applied');

-- A test loan is not touched by the rule (a legacy joiner's step: the only one a test loan can still earn).
select pg_temp.person(29) \g /dev/null
update public.users set created_at = '2026-08-01+08' where id = pg_temp.u(29);
select pg_temp.link(29, 1), pg_temp.loan(29, 29, 1, '25 days', true) \g /dev/null
select pg_temp.check('A50: a test loan with a linked lender grows as before', pg_temp.grow(29, 0, 'step', 25)->>'status' = 'applied');

-- ════ B. the on-time points (given inside the payment) ═══════════════════════════════════════════════════
select pg_temp.check('B1: linked lender, on time: paid, and no points', (select repayment_status = 'Paid' from public.loans where id = pg_temp.l(22)) and pg_temp.pts(22) = 0
  and not exists (select 1 from public.trust_point_events where user_id = pg_temp.u(22)));
select pg_temp.check('B2: lender = borrower: no points', pg_temp.pts(21) = 0 and not exists (select 1 from public.trust_point_events where user_id = pg_temp.u(21)));
select pg_temp.check('B3: an ordinary lender: 10', pg_temp.pts(26) = 10);
update public.test_link_mode set mode = 'down';
select pg_temp.loan(27, 27, 1) \g /dev/null
select pg_temp.check('B4: links unreadable: paid, and the points are given', (select repayment_status = 'Paid' from public.loans where id = pg_temp.l(27)) and pg_temp.pts(27) = 10);
update public.test_link_mode set mode = 'up';
select pg_temp.link(26, 1) \g /dev/null
update public.loans set repaid_amount = repaid_amount where id = pg_temp.l(26);
select pg_temp.check('B5: linked only after the points were given: nothing removed, nothing doubled', pg_temp.pts(26) = 10 and (select count(*) = 1 from public.trust_point_events where user_id = pg_temp.u(26)));
select pg_temp.person(40, 15, 'g3'), pg_temp.loan(40, 40, 1, '30 hours') \g /dev/null
select pg_temp.check('B6: an ordinary loan repaid in 30 hours still gets its 10 (no minimum time was added)', pg_temp.pts(40) = 10);
select pg_temp.check('B7: a test loan: none, as before', pg_temp.pts(29) = 0);
-- The real payment step, public.record_loan_payment, with a linked and with an ordinary lender: both are recorded.
select pg_temp.person(41, 15, 'g3'), pg_temp.person(42, 15, 'g3'), pg_temp.link(41, 1) \g /dev/null
insert into public.loans (id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, due_date, due_timezone)
select pg_temp.l(n), pg_temp.u(n), pg_temp.u(1), 15, 16.5, 'Lent', now() - interval '10 days', now() + interval '10 days', 'Asia/Manila' from (values (41), (42)) x(n);
select public.record_loan_payment(pg_temp.l(n), 'repay', pg_temp.u(n), array['0xtest' || n], '0xtest' || n, 16500000, '0xfrom') from (values (41), (42)) x(n) \g /dev/null
select pg_temp.check('B8: record_loan_payment records both repayments; points only for the ordinary lender',
  (select count(*) = 2 and bool_and(repayment_status = 'Paid' and repaid_amount = 16.5) from public.loans where id in (pg_temp.l(41), pg_temp.l(42)))
  and (select count(*) = 2 from public.used_payment_hashes where hash in ('0xtest41', '0xtest42')) and pg_temp.pts(41) = 0 and pg_temp.pts(42) = 10);

-- Loans in a row: a linked loan is not one of them, wherever it stands.
select pg_temp.person(2), pg_temp.person(43, 15, 'g3'), pg_temp.person(44, 15, 'g3'), pg_temp.person(45, 15, 'g3'), pg_temp.person(46, 15, 'g3'), pg_temp.link(43, 2), pg_temp.link(44, 2) \g /dev/null
select pg_temp.loan(431, 43, 2, '10 days'), pg_temp.loan(432, 43, 43, '11 days'), pg_temp.loan(433, 43, 1, '12 days') \g /dev/null
update public.loans set repaid_amount = repaid_amount where id = pg_temp.l(433);
select pg_temp.check('B10: two self-funded loans, then an ordinary one: 10 and no bonus, also when it is saved again', pg_temp.pts(43) = 10 and pg_temp.streaks(43) = 'none', pg_temp.pts(43) || ' ' || pg_temp.streaks(43));
select pg_temp.loan(434, 43, 1, '13 days'), pg_temp.loan(435, 43, 1, '14 days') \g /dev/null
select pg_temp.check('B11: the third ordinary loan gets the bonus', pg_temp.streaks(43) = 'on_time_streak_3@435' and pg_temp.pts(43) = 45, pg_temp.streaks(43));
select pg_temp.loan(441, 44, 1, '10 days'), pg_temp.loan(442, 44, 1, '11 days'), pg_temp.loan(443, 44, 2, '12 days'), pg_temp.loan(444, 44, 1, '13 days') \g /dev/null
select pg_temp.check('B12: a linked loan in third place does not eat the bonus', pg_temp.streaks(44) = 'on_time_streak_3@444', pg_temp.streaks(44));
-- The lender is linked only afterwards (45: four on time; 46: two on time, one late, three on time): no bonus twice.
select pg_temp.loan(450 + k, 45, case when k = 1 then 2 else 1 end, make_interval(days => 10 + k)) from generate_series(1, 4) k \g /dev/null
select pg_temp.link(45, 2) \g /dev/null
update public.loans set repaid_amount = repaid_amount where borrower_user_id = pg_temp.u(45);
select pg_temp.check('B13: linked after the points were given: every loan keeps its place, no second bonus', pg_temp.streaks(45) = 'on_time_streak_3@453' and pg_temp.pts(45) = 55, pg_temp.streaks(45));
select pg_temp.loan(461, 46, 1, '10 days'), pg_temp.loan(462, 46, 1, '11 days'), pg_temp.loan(463, 46, 2, '40 days') \g /dev/null
insert into public.loans (id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, due_date, due_timezone, repayment_status, repaid_amount, repaid_at)
select pg_temp.l(463 + k), pg_temp.u(46), pg_temp.u(1), 15, 16.5, 'Lent', '2026-12-10 10:00+08', '2027-03-10 10:00+08', 'Asia/Manila', 'Paid', 16.5, timestamptz '2027-01-20 10:00+08' + make_interval(days => k) from generate_series(1, 3) k;
select pg_temp.link(46, 2) \g /dev/null
update public.loans set repaid_amount = repaid_amount where borrower_user_id = pg_temp.u(46);
select pg_temp.check('B14: a late loan still ends the row when its lender is linked afterwards', pg_temp.streaks(46) = 'on_time_streak_3@466', pg_temp.streaks(46));

-- ════ D. the milestones ═════════════════════════════════════════════════════════════════════════════════
select pg_temp.person(3), pg_temp.person(4), pg_temp.person(50, 35, 'g3'), pg_temp.person(51, 15, 'g3'), pg_temp.link(50, 2), pg_temp.link(50, 3), pg_temp.link(50, 4) \g /dev/null
select pg_temp.loan(500 + k, 50, case when k = 5 then 50 else 2 + k % 3 end, make_interval(days => 10 + k)) from generate_series(1, 5) k \g /dev/null
update public.loans set credit_limit_at_repayment = 35 where borrower_user_id = pg_temp.u(50);
select pg_temp.check('D1: five loans from own accounts: only the three no loan is counted for', pg_temp.ms(50) = 'verify-identity first-loan-request reach-level-three', pg_temp.ms(50));
update public.test_link_mode set mode = 'down';
select pg_temp.check('D2: links unreadable: counted as before (the loan they funded themselves is still left out)',
  pg_temp.ms(50) = 'verify-identity first-loan-request first-funded-loan first-on-time-repayment two-on-time-streak full-limit-credit-builder two-unique-lenders repay-100-total reach-level-three', pg_temp.ms(50));
update public.test_link_mode set mode = 'up';
select pg_temp.loan(506, 50, 1, '20 days') \g /dev/null
select pg_temp.check('D3: one ordinary loan more: only what that loan earns', pg_temp.ms(50) = 'verify-identity first-loan-request first-funded-loan first-on-time-repayment reach-level-three', pg_temp.ms(50));
insert into public.user_milestone_completions values (pg_temp.u(50), 'two-unique-lenders');
select pg_temp.check('D4: a milestone they already have stays', private.is_trust_milestone_complete(pg_temp.u(50), 'two-unique-lenders'));

-- ════ C. the functions are still server only ══════════════════════════════════════════════════════════════
select pg_temp.check('C1: borrowers cannot call the growth step, and it still runs as its owner with an empty search path',
  not has_function_privilege('authenticated', p.oid, 'execute') and p.prosecdef and p.proconfig = array['search_path=""'])
from pg_proc p where p.oid = 'app_private.apply_loan_progression_core_at(uuid,text,numeric,numeric,numeric,timestamptz,numeric)'::regprocedure;

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
rollback;
\endif
\endif
