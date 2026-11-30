-- Behaviour tests for 20261201163000_bakery_clarity.sql (the shelf says WHY, and the real earning rates), on ONE
-- throwaway database: the same chain as pandesal_economy.test.sql (its part 1 stand-ins, the release, the four
-- Pandesal files, 20261201090000_voucher_mode_copy) plus 20261201163000_bakery_clarity, then THIS file with
-- -v run_tests=1. Never against production. Expected final line: "N/N passed". Made-up people (numbered ids).
--
-- What is proven: (1) for every person and moment tried, the new shelf minus its new keys is EXACTLY what the
-- old shelf answered (a verbatim copy of the old function is built here as pg_temp.shelf_v1), so nothing
-- about price, "available" or "reason" moved; (2) each new "why" / "back_on"; (3) account states and the fee
-- discount's lifetime room stay neutral; (4) "earn" follows the switches and the payers' own numbers;
-- (5) the new helper is not callable by app users.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$
  select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.mk(n int, p_income text default '10_14k', p_cs int default 15, p_status text default 'approved', p_joined timestamptz default '2026-11-10+07')
returns void language sql as $$
  insert into public.users (id, cs, monthly_income, income_type, created_at, loan_access_status, credit_progression_paused)
  values (pg_temp.u(n), p_cs, p_income, 'full-time', p_joined, p_status, false) $$;
create or replace function pg_temp.prove(n int, p_tier int) returns void language plpgsql as $$
begin
  update public.users set monthly_income = case p_tier when 1 then 'under_10k' when 2 then '10_14k' else '20_25k' end where id = pg_temp.u(n);
end $$;
create or replace function pg_temp.repay(p_loan int, p_user int, p_funded timestamptz, p_paid timestamptz, p_kind text default 'full', p_roll numeric default 0.9999)
returns jsonb language plpgsql as $$
declare v_cs numeric; r jsonb;
begin
  select cs into v_cs from public.users where id = pg_temp.u(p_user);
  insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, created_at, due_date, limit_when_requested)
  values (pg_temp.l(p_loan), pg_temp.u(p_user), v_cs, round(v_cs * 1.1, 2), 'Lent', p_funded, p_funded, p_funded + interval '30 days', v_cs);
  update public.loans set repayment_status = 'Paid', repaid_at = p_paid, repaid_amount = total_repayment_amount, updated_at = p_paid where id = pg_temp.l(p_loan);
  if p_kind is null then return null; end if;
  r := app_private.apply_loan_progression_roll_at(pg_temp.l(p_loan), p_kind, v_cs, null, 1, p_paid, p_roll);
  return r;
end $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.points(n int, p_points numeric) returns void language plpgsql as $$
begin
  perform private.award_trust_points(pg_temp.u(n), 'loan_repayment', gen_random_uuid(), 'on_time_repayment', (p_points * 1000000)::bigint, '{}'::jsonb);
end $$;
-- The OLD shelf, verbatim from 20261130151000_pandesal_economy_bakery.sql (only the name changed).
create or replace function pg_temp.shelf_v1(p_user uuid, p_now timestamptz)
returns jsonb language plpgsql as $function$
declare
  v_bal bigint;
  v_items jsonb := '[]'::jsonb;
  v_item text;
  v_price integer;
  v_why text;
  v_have integer;
  v_on_time integer;
  v_info jsonb;
  v_cs numeric;
begin
  if not app_private.pe_on('bakery', p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_bal := app_private.pandesal_sync(p_user, p_now);
  perform app_private.pandesal_sync_rewards(p_user, p_now);
  v_have := floor(v_bal / 1000000.0);
  foreach v_item in array array['limit', 'spin', 'lucky', 'fee'] loop
    v_price := app_private.bakery_price(v_item);
    v_why := app_private.bakery_block_at(p_user, v_item, p_now);
    v_items := v_items || jsonb_build_object('id', v_item, 'price', v_price, 'can_afford', v_have >= v_price,
      'need', greatest(v_price - v_have, 0), 'available', v_why is null, 'reason', v_why,
      'gives', case v_item when 'limit' then '{"limit_amount": 1}'::jsonb when 'spin' then '{"spins": 1}'::jsonb
                           when 'lucky' then '{"lucky_tries": 1}'::jsonb else '{"fee_amount": 1}'::jsonb end);
  end loop;
  v_on_time := app_private.pe_int(app_private.pe_cfg()->>'on_time', 10, 1, 1000);
  v_info := app_private.limit_ceiling(p_user);
  select app_private.effective_limit(u.cs) into v_cs from public.users u where u.id = p_user;
  return jsonb_build_object('ok', true,
    'earned', floor(app_private.pandesal_earned_units(p_user) / 1000000.0), 'to_spend', v_have,
    'items', v_items,
    'month', app_private.pandesal_month_at(p_user, p_now),
    'limit', jsonb_build_object('now', v_cs, 'top', case when app_private.grows_on_tier(v_info) then floor(app_private.safe_num(v_info->>'ceiling')) end),
    'awards', app_private.pe_cfg()->'awards',
    'hint', jsonb_build_object('on_time_payments', ceil(greatest(app_private.bakery_price('limit') - v_have, 0)::numeric / v_on_time)));
end;
$function$;
-- The new shelf with its new keys taken out (to compare with the old one).
create or replace function pg_temp.strip(s jsonb) returns jsonb language sql as $$
  select case when s ? 'items' then (s - 'earn') || jsonb_build_object('items',
    (select coalesce(jsonb_agg((i - 'why' - 'back_on' - 'wins_cap') order by o), '[]'::jsonb) from jsonb_array_elements(s->'items') with ordinality x(i, o)))
  else s end $$;
create or replace function pg_temp.item(s jsonb, p_id text) returns jsonb language sql as $$
  select i from jsonb_array_elements(s->'items') i where i->>'id' = p_id $$;
-- Same as the old one at (user, now)? Both are called at the same moment; the shelf's sync is idempotent.
create or replace function pg_temp.same(n int, p_now timestamptz) returns boolean language sql as $$
  select pg_temp.strip(app_private.bakery_shelf_at(pg_temp.u(n), p_now)) = pg_temp.shelf_v1(pg_temp.u(n), p_now) $$;

update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07', backfill_done_at = timestamptz '2026-10-01 00:05:00+07';
create temp table t as select timestamptz '2026-12-28 12:00:00+08' as n;
grant select on t to authenticated;

-- ════ off ═══════════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.mk(900); select pg_temp.points(900, 40);
select pg_temp.check('off: with the bakery off the new shelf answers exactly {ok:false, reason:off}, as before',
  app_private.bakery_shelf_at(pg_temp.u(900), (select n from t)) = '{"ok": false, "reason": "off"}'::jsonb
  and pg_temp.shelf_v1(pg_temp.u(900), (select n from t)) = '{"ok": false, "reason": "off"}'::jsonb);
select pg_temp.sw('pandesal_spend', 'on');
select pg_temp.sw('bakery', 'on');

-- people
-- 901: tier 2 at $15, one counted repayment -> $16, month 1 of 3, 190 + 10 Pandesal
select pg_temp.mk(901); select pg_temp.prove(901, 2); select pg_temp.points(901, 190);
select pg_temp.repay(9001, 901, '2026-12-09 12:00+08', '2026-12-27 12:00+08', 'full');
-- 902: tier 1 (never grows) with a counted repayment
select pg_temp.mk(902, 'under_10k'); select pg_temp.prove(902, 1); select pg_temp.points(902, 90);
select pg_temp.repay(9002, 902, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
-- 903: growth paused
select pg_temp.mk(903); select pg_temp.prove(903, 2); select pg_temp.points(903, 90);
select pg_temp.repay(9003, 903, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
update public.users set credit_progression_paused = true where id = pg_temp.u(903);
-- 904: two lucky wins in the last 30 days (Dec 21 and Dec 22, Manila noon)
select pg_temp.mk(904); select pg_temp.prove(904, 2); select pg_temp.points(904, 100);
select pg_temp.repay(9004, 904, '2026-12-09 12:00+08', '2026-12-27 12:00+08', 'full');
insert into public.game_lucky_tries (user_id, try_day, engagement_days, pandesal, pandesal_bonus, chance_pct, won, applied_usd, banked, from_limit, to_limit, created_at)
select pg_temp.u(904), date '2026-12-20' + i, 1, 0, 0, 10, true, 0, false, 16, 16, timestamptz '2026-12-20 12:00+08' + i * interval '1 day' from generate_series(1, 2) i;
-- 905: no counted repayment (needs_repay), few Pandesal (short)
select pg_temp.mk(905); select pg_temp.prove(905, 2); select pg_temp.points(905, 13);
-- 906: a legacy joiner (before 2026-09-01): the tiers never apply
select pg_temp.mk(906, '10_14k', 15, 'approved', '2026-08-01+07'); select pg_temp.points(906, 90);
select pg_temp.repay(9006, 906, '2026-12-09 12:00+08', '2026-12-27 12:00+08', null);
-- 907: overdue
select pg_temp.mk(907); select pg_temp.prove(907, 2); select pg_temp.points(907, 90);
insert into public.loans (id, borrower_user_id, loan_amount, total_repayment_amount, loan_status, funded_at, created_at, due_date)
values (pg_temp.l(9077), pg_temp.u(907), 15, 16.5, 'Lent', '2026-11-01 12:00+08', '2026-11-01 12:00+08', '2026-12-01 12:00+08');

-- ════ the shelf the borrower had before, unchanged ══════════════════════════════════════════════════════
select pg_temp.check('same: for every person at noon, before the ladder''s date, and 40 days on, the new shelf minus its new keys is exactly the old shelf',
  (select bool_and(pg_temp.same(n, x)) from unnest(array[901, 902, 903, 904, 905, 906, 907]) n,
     unnest(array[(select n from t), timestamptz '2026-12-05 12:00+08', (select n from t) + interval '40 days']) x),
  (select string_agg(n::text, ',') from unnest(array[901, 902, 903, 904, 905, 906, 907]) n where not pg_temp.same(n, (select n from t))));
select pg_temp.check('same: every item''s "available" and "reason" are bakery_block_at''s own answer (the rule the trade checks)',
  (select bool_and((i->>'available')::boolean = (app_private.bakery_block_at(pg_temp.u(n), i->>'id', (select n from t)) is null)
                   and (i->>'reason') is not distinct from app_private.bakery_block_at(pg_temp.u(n), i->>'id', (select n from t)))
   from unnest(array[901, 902, 903, 904, 905, 906, 907]) n, jsonb_array_elements(app_private.bakery_shelf_at(pg_temp.u(n), (select n from t))->'items') i));

-- ════ why ═══════════════════════════════════════════════════════════════════════════════════════════════
create temp table w as select n, app_private.bakery_shelf_at(pg_temp.u(n), (select n from t)) as s
  from unnest(array[901, 902, 903, 904, 905, 906, 907]) n;
select pg_temp.check('why: an item on offer carries why null and back_on null; the lucky try says its cap (2)',
  (select pg_temp.item(s, 'limit') @> '{"available": true, "why": null, "back_on": null}'::jsonb
          and pg_temp.item(s, 'lucky') @> '{"available": true, "why": null, "back_on": null, "wins_cap": 2}'::jsonb from w where n = 901),
  (select s::text from w where n = 901));
select pg_temp.check('why: the fee discount switched off -> the fee coupon says soon (reason stays not_now)',
  (select pg_temp.item(s, 'fee') @> '{"available": false, "reason": "not_now", "why": "soon"}'::jsonb from w where n = 901));
select pg_temp.check('why: a person whose limit can never grow (tier 1 here, and a legacy joiner) -> +$1 and lucky try say never (reasons stay not_now)',
  (select bool_and(pg_temp.item(s, 'limit') @> '{"reason": "not_now", "why": "never"}'::jsonb
                   and pg_temp.item(s, 'lucky') @> '{"reason": "not_now", "why": "never"}'::jsonb) from w where n in (902, 906)),
  (select string_agg(pg_temp.item(s, 'limit')::text || pg_temp.item(s, 'lucky')::text, ' ') from w where n in (902, 906)));
insert into public.game_lucky_tries (user_id, try_day, engagement_days, pandesal, pandesal_bonus, chance_pct, won, applied_usd, banked, from_limit, to_limit, created_at)
values (pg_temp.u(902), date '2026-12-28', 1, 0, 0, 0, false, 0, false, 15, 15, timestamptz '2026-12-28 11:00+08');
select pg_temp.check('why: never also when that person already played today''s free try (reason tried_today): the lucky card stays hidden, not "back tomorrow"',
  pg_temp.item(app_private.bakery_shelf_at(pg_temp.u(902), (select n from t)), 'lucky') @> '{"reason": "tried_today", "why": "never"}'::jsonb
  and pg_temp.same(902, (select n from t)));
select pg_temp.check('why: growth paused stays neutral (not_now, why null): the borrower is never told',
  (select pg_temp.item(s, 'limit') @> '{"reason": "not_now", "why": null}'::jsonb and pg_temp.item(s, 'lucky') @> '{"reason": "not_now", "why": null}'::jsonb from w where n = 903));
select pg_temp.check('why: two lucky +$1s in 30 days -> lucky try says wins, back on the day the older one is 30 days old (2027-01-20 Manila); the +$1 itself is still on offer',
  (select pg_temp.item(s, 'lucky') @> '{"reason": "not_now", "why": "wins", "back_on": "2027-01-20"}'::jsonb
          and pg_temp.item(s, 'limit')->>'available' = 'true' from w where n = 904),
  (select pg_temp.item(s, 'lucky')::text from w where n = 904));
select pg_temp.check('why: needs_repay and overdue keep their own reason with no extra why',
  (select pg_temp.item(s, 'limit') @> '{"reason": "needs_repay", "why": null, "back_on": null}'::jsonb from w where n = 905)
  and (select pg_temp.item(s, 'limit') @> '{"reason": "overdue", "why": null}'::jsonb from w where n = 907));
select pg_temp.check('why: short is not a refusal: the price gap is can_afford false + need (13 to spend, fee 25 -> need 12)',
  (select pg_temp.item(s, 'fee') @> '{"can_afford": false, "need": 12}'::jsonb and s->>'to_spend' = '13' from w where n = 905),
  (select s::text from w where n = 905));
-- the gate: before the ladder's date, and with the ladder not deployed
select pg_temp.check('why: before the ladder''s start date -> +$1 and lucky try say soon',
  (select pg_temp.item(s, 'limit') @> '{"available": false, "reason": "not_now", "why": "soon"}'::jsonb
          and pg_temp.item(s, 'lucky') @> '{"available": false, "why": "soon"}'::jsonb
   from (select app_private.bakery_shelf_at(pg_temp.u(901), timestamptz '2026-12-05 12:00+08') as s) x));
update public.ladder_deploy_state set functions_deployed_at = null;
create temp table wg as select app_private.bakery_shelf_at(pg_temp.u(901), (select n from t)) as s, pg_temp.shelf_v1(pg_temp.u(901), (select n from t)) as old;
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07';
select pg_temp.check('why: the ladder gate closed -> +$1 and lucky try say soon (the old shelf: not_now, unchanged)',
  (select pg_temp.item(s, 'limit') @> '{"available": false, "reason": "not_now", "why": "soon"}'::jsonb
          and pg_temp.item(s, 'lucky') @> '{"available": false, "why": "soon"}'::jsonb and pg_temp.strip(s) = old from wg),
  (select s::text from wg));
-- month full: two more +$1s fill 3 of 3
select app_private.bakery_trade_at(pg_temp.u(901), 'limit', (select n from t) + interval '1 minute');
select app_private.bakery_trade_at(pg_temp.u(901), 'limit', (select n from t) + interval '2 minutes');
create temp table wm as select app_private.bakery_shelf_at(pg_temp.u(901), (select n from t) + interval '3 minutes') as s,
  (app_private.budget_frees_at(pg_temp.u(901), (select n from t) + interval '3 minutes') at time zone 'Asia/Manila')::date as frees;
select pg_temp.check('why: month full -> back_on is the Manila day the month''s budget frees (app_private.budget_frees_at); same for the lucky try',
  (select pg_temp.item(s, 'limit') @> jsonb_build_object('reason', 'month_full', 'why', null, 'back_on', to_char(frees, 'YYYY-MM-DD'))
          and pg_temp.item(s, 'lucky') @> jsonb_build_object('reason', 'month_full', 'back_on', to_char(frees, 'YYYY-MM-DD'))
          and s->'month' = '{"used": 3, "cap": 3}'::jsonb and frees is not null from wm),
  (select pg_temp.item(s, 'limit')::text || ' frees ' || frees from wm));
select pg_temp.check('why: the month-full shelf is still the old shelf plus keys', pg_temp.same(901, (select n from t) + interval '4 minutes'));
-- the fee coupon with the fee discount on
select pg_temp.sw('fee_discount', 'on');
select pg_temp.check('why: fee discount on but no room under its lifetime rule -> neutral (not_now, why null): never told why',
  public.fee_discount_lifetime_room(pg_temp.u(901)) < 1
  and pg_temp.item(app_private.bakery_shelf_at(pg_temp.u(901), (select n from t) + interval '5 minutes'), 'fee') @> '{"reason": "not_now", "why": null, "back_on": null}'::jsonb);
select pg_temp.mk(910); select pg_temp.prove(910, 2); select pg_temp.points(910, 60); select pg_temp.mk(999);
insert into public.loans (id, borrower_user_id, lender_user_id, loan_amount, total_repayment_amount, repaid_amount, loan_status, repayment_status, funded_at, created_at, due_date, repaid_at)
select pg_temp.l(9100 + i), pg_temp.u(910), pg_temp.u(999), 15, 16.5, 16.5, 'Lent', 'Paid', now() - interval '80 days', now() - interval '80 days', now() - interval '50 days', now() - interval '60 days'
from generate_series(1, 3) i;
select pg_temp.check('why: fee coupon on offer with room (why null)',
  pg_temp.item(app_private.bakery_shelf_at(pg_temp.u(910), (select n from t)), 'fee') @> '{"available": true, "why": null}'::jsonb);
create temp table wf as select app_private.bakery_trade_at(pg_temp.u(910), 'fee', (select n from t)) as r;
select pg_temp.check('why: holding an unused coupon -> have_one',
  (select r->>'ok' = 'true' from wf)
  and pg_temp.item(app_private.bakery_shelf_at(pg_temp.u(910), (select n from t) + interval '1 minute'), 'fee') @> '{"reason": "not_now", "why": "have_one"}'::jsonb
  and pg_temp.same(910, (select n from t) + interval '2 minutes'));
update public.fee_discount_credits set expires_at = now() - interval '1 second' where user_id = pg_temp.u(910);
create temp table wf2 as select pg_temp.item(app_private.bakery_shelf_at(pg_temp.u(910), (select n from t) + interval '3 minutes'), 'fee') as i,
  to_char(((select max(earned_at) from public.fee_discount_credits where user_id = pg_temp.u(910)) + interval '30 days') at time zone 'Asia/Manila', 'YYYY-MM-DD') as back;
select pg_temp.check('why: had one in the last 30 days (no longer usable) -> monthly, back 30 days after it was earned',
  (select i @> jsonb_build_object('reason', 'not_now', 'why', 'monthly', 'back_on', back) from wf2), (select i::text || ' ' || back from wf2));
select pg_temp.sw('fee_discount', 'off');

-- ════ earn ══════════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('earn: games and hub off -> both null',
  (app_private.bakery_shelf_at(pg_temp.u(905), (select n from t)))->'earn' = '{"games": null, "feed": null}'::jsonb);
select pg_temp.sw('games', 'on'); select pg_temp.sw('hub', 'on');
select pg_temp.check('earn: games on -> the games'' own daily cap (games_cfg, 10); hub on -> the 7-day feeding reward (every 7, 5)',
  (app_private.bakery_shelf_at(pg_temp.u(905), (select n from t)))->'earn'
    = jsonb_build_object('games', jsonb_build_object('daily_cap', (app_private.games_cfg()->>'daily_net_cap')::integer),
                         'feed', '{"every": 7, "amount": 5}'::jsonb)
  and (app_private.games_cfg()->>'daily_net_cap')::integer = 10);
select pg_temp.sw('pandesal_economy', '{"games": {"daily_net_cap": 0}, "rewards": {"feed_7": 8}}');
select pg_temp.check('earn: numbers follow the settings (feeding 8); a daily cap of 0 = games pay nothing -> games null',
  (app_private.bakery_shelf_at(pg_temp.u(905), (select n from t)))->'earn' = '{"games": null, "feed": {"every": 7, "amount": 8}}'::jsonb);
delete from public.telegram_bot_settings where key = 'pandesal_economy';
select pg_temp.check('earn + why: still the old shelf with the games and the hub on', pg_temp.same(905, (select n from t)) and pg_temp.same(904, (select n from t)));
select pg_temp.sw('games', 'off'); select pg_temp.sw('hub', 'off');

-- ════ who may call ═════════════════════════════════════════════════════════════════════════════════════
select pg_temp.check('grants: the new helper is not callable by app users; the shelf RPC still is, and answers the new keys',
  not has_function_privilege('authenticated', 'app_private.bakery_why_at(uuid, text, text, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'app_private.bakery_why_at(uuid, text, text, timestamptz)', 'execute')
  and has_function_privilege('authenticated', 'public.bakery_shelf()', 'execute'));
set role authenticated;
select pg_temp.as_user(pg_temp.u(901));
create temp table wr as select public.bakery_shelf() as s;
reset role;
select pg_temp.check('grants: a borrower''s own bakery_shelf() carries why / back_on / earn and no word about tiers or groups',
  (select s ? 'earn' and pg_temp.item(s, 'fee') ? 'why' and pg_temp.item(s, 'limit') ? 'back_on' and s::text !~* 'tier|g[1-5]"|starter|group' from wr),
  (select s::text from wr));

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- PART 1: no stand-ins of its own: load pandesal_economy.test.sql's part 1 (and the release chain's) first.
select 1;
\endif
