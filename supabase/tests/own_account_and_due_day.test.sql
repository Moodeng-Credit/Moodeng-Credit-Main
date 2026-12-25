-- Tests for 20261226020000_own_account_and_due_day.sql. supabase/tests/own_account_and_due_day.sh runs it. Everyone here is made up.
\if :{?stand_ins}
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema app_private;
-- As on live: what is made in public is open to everyone until it is closed.
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create type public.world_id_status as enum ('ACTIVE', 'INACTIVE');
create table public.users (id uuid primary key, email text, created_at timestamptz default now() - interval '60 days', updated_at timestamptz default now(),
  is_world_id public.world_id_status default 'ACTIVE', google_id text default 'g', telegram_id text default 't', wallet_address text default '0x0000000000', chat_id text,
  nullifier_hash text, mal int default 3, nal int default 0, credit_progression_paused boolean, loan_access_status text default 'none', account_status text default 'active', ghosted_at timestamptz);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, lender_user_id uuid, loan_status text default 'Lent', repayment_status text default 'Unpaid',
  loan_amount numeric default 15, due_date timestamptz, due_timezone text default 'Asia/Manila', repaid_at timestamptz, refunded_at timestamptz, referral_code_id uuid,
  repayment_schedule_late_at timestamptz, created_at timestamptz default now() - interval '30 days', updated_at timestamptz default now());
create table public.loan_notifications (user_id uuid, notification_type text);
create table public.user_points (user_id uuid, points_total bigint);
create table public.point_events (user_id uuid);
create table public.kyc_blacklist (user_id uuid);
create table app_private.proof (a uuid, b uuid, via text);
create function app_private.dup_proven_via(p_me uuid, p_other uuid) returns text[] language sql stable as $$
  select coalesce(array_agg(via), '{}') from app_private.proof where (a, b) in ((p_me, p_other), (p_other, p_me)) $$;
create function app_private.loan_past_due_at(p_loan public.loans) returns timestamptz language sql stable as $$
  select ((p_loan.due_date at time zone 'UTC')::date + 1)::timestamp at time zone p_loan.due_timezone $$;
-- The late line of three other rules, as on live.
create schema private;
create function public.home_checkin_card() returns jsonb language plpgsql security definer set search_path to '' as $$ begin
  return jsonb_build_object('show', not exists (select 1 from public.loans l where l.borrower_user_id = current_setting('test.me')::uuid and l.due_date < now())); end; $$;
create function app_private.paper_request_refused(p_user uuid, p_amount numeric) returns boolean language plpgsql stable security definer set search_path to '' as $$ begin
  return exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.due_date < now()); end; $$;
create function private.emit_time_based_state_events() returns integer language plpgsql security definer set search_path to '' as $$ begin
  return (select count(*) from public.loans l where l.loan_status = 'Lent' and l.borrower_user_id = current_setting('test.me')::uuid and l.due_date < now()); end; $$;
revoke all on function public.home_checkin_card() from public, anon;
create function app_private.risk_check_input(p uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
insert into public.users (id, email) select public.u(n), 'person' || n || '@example.com' from generate_series(1, 30) n;
\endif

\if :{?after_score}
-- As on live since 20261213220000: 'risk_check' is a trigger too.
alter table public.risk_scores drop constraint risk_scores_trigger_check;
-- u(1): the due day itself. Midnight UTC of today in Manila is already behind us or just ahead: a due day that is "today" there.
insert into public.loans (borrower_user_id, due_date) values (public.u(1), ((now() at time zone 'Asia/Manila')::date)::timestamp at time zone 'UTC');
-- u(2): a request nobody funded, its date long gone.
insert into public.loans (borrower_user_id, loan_status, due_date) values (public.u(2), 'Requested', now() - interval '40 days');
-- Their saved scores say overdue (the old rule, asked in the afternoon of the due day).
insert into public.risk_scores (user_id, score, band, signal_breakdown, trigger, computed_at)
  select public.u(n), 100, 'Critical', '{"R": {"factors": ["overdue_now=1"]}}', 'daily_batch', now() - interval '1 day' from unnest(array[1, 2, 3]) n;
-- u(3): really late, the saved score is right and stays.
insert into public.loans (borrower_user_id, due_date) values (public.u(3), now() - interval '5 days');
update public.users u set risk_computed_at = s.computed_at, current_risk_score = 100, current_risk_band = 'Critical' from public.risk_scores s where s.user_id = u.id;
\endif

\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_got jsonb, p_want jsonb) returns void language sql as $$
  insert into results values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got::text, 'null') || ', want ' || coalesce(p_want::text, 'null')) $$;
create function pg_temp.r(n int) returns jsonb language sql as $$ select s.signal_breakdown -> 'R' -> 'factors' from public.compute_risk_score(public.u(n)) s $$;
create function pg_temp.own(p_me int, variadic p int[]) returns jsonb language sql as $$
  select to_jsonb(public.own_other_accounts(public.u(p_me), (select array_agg(public.u(x)) from unnest(p) x))) $$;

do $t$
declare v_day date := (now() at time zone 'Asia/Manila')::date;
begin
  -- The saved scores that were wrong are put right by the migration; the right one is left.
  perform pg_temp.check('saved: due today is Low', (select to_jsonb(current_risk_band) from public.users where id = public.u(1)), '"Low"');
  perform pg_temp.check('saved: never funded is Low', (select to_jsonb(current_risk_band) from public.users where id = public.u(2)), '"Low"');
  perform pg_temp.check('saved: really late stays', (select to_jsonb(current_risk_score) from public.users where id = public.u(3)), '100');

  -- Late starts when the due day is over in Manila.
  perform pg_temp.check('due today is not overdue', pg_temp.r(1), '[]');
  perform pg_temp.check('a request nobody funded is no loan', pg_temp.r(2), '["no_history"]');
  insert into public.loans (borrower_user_id, due_date) values (public.u(4), (v_day - 1)::timestamp at time zone 'UTC');
  perform pg_temp.check('due yesterday, not paid', pg_temp.r(4), '["overdue_now=1"]');
  perform pg_temp.check('...and Critical', (select to_jsonb(current_risk_band) from public.users where id = public.u(4)), '"Critical"');

  -- The three other rules, on the due day (person 1) and the day after (person 4).
  perform set_config('test.me', public.u(1)::text, true);
  perform pg_temp.check('due today: home card, papers, change log', jsonb_build_array(public.home_checkin_card() -> 'show', app_private.paper_request_refused(public.u(1), 1), private.emit_time_based_state_events()), '[true, false, 0]');
  perform set_config('test.me', public.u(4)::text, true);
  perform pg_temp.check('due yesterday: home card, papers, change log', jsonb_build_array(public.home_checkin_card() -> 'show', app_private.paper_request_refused(public.u(4), 1), private.emit_time_based_state_events()), '[false, true, 1]');
  perform pg_temp.check('the card is still closed to people who are not signed in', to_jsonb(has_function_privilege('anon', 'public.home_checkin_card()', 'execute')), 'false');

  -- When they paid counts, not when the row was last touched.
  insert into public.loans (borrower_user_id, repayment_status, due_date, repaid_at) values (public.u(5), 'Paid', timestamptz '2026-11-10 00:00+00', timestamptz '2026-11-10 23:59+08');
  perform pg_temp.check('paid late in the evening of the due day', pg_temp.r(5), '["paid_on_time=1"]');
  insert into public.loans (borrower_user_id, repayment_status, due_date, repaid_at) values (public.u(6), 'Paid', timestamptz '2026-11-10 00:00+00', timestamptz '2026-11-11 00:00+08');
  perform pg_temp.check('paid at midnight after it', pg_temp.r(6), '["paid_late=1"]');
  insert into public.loans (borrower_user_id, repayment_status, due_date, repaid_at) values (public.u(7), 'Paid', timestamptz '2026-11-10 00:00+00', timestamptz '2026-11-20 00:00+08');
  perform pg_temp.check('paid nine days after it', pg_temp.r(7), '["paid_very_late=1"]');
  insert into public.loans (borrower_user_id, repayment_status, due_date, repaid_at, repayment_schedule_late_at) values (public.u(8), 'Paid', timestamptz '2026-11-10 00:00+00', timestamptz '2026-11-09 00:00+08', timestamptz '2026-10-20 00:00+08');
  perform pg_temp.check('two payments, the first one late', pg_temp.r(8), '["paid_late=1"]');
  insert into public.loans (borrower_user_id, due_date, refunded_at) values (public.u(9), now() - interval '20 days', now());
  perform pg_temp.check('a refunded loan is no loan', pg_temp.r(9), '["no_history"]');

  -- A risk check does not use a score from before the last repayment.
  insert into public.loans (borrower_user_id, due_date, updated_at) values (public.u(10), now() - interval '9 days', now() - interval '9 days');
  perform public.risk_check_input_for(public.u(10));
  perform pg_temp.check('late: Critical', (select to_jsonb(current_risk_band) from public.users where id = public.u(10)), '"Critical"');
  update public.risk_scores set computed_at = now() - interval '2 hours' where user_id = public.u(10);
  perform public.risk_check_input_for(public.u(10));
  perform pg_temp.check('nothing changed: the score of two hours ago is used', (select to_jsonb(count(*)) from public.risk_scores where user_id = public.u(10)), '1');
  update public.loans set repayment_status = 'Paid', repaid_at = now() - interval '1 hour', updated_at = now() - interval '1 hour' where borrower_user_id = public.u(10);
  perform public.risk_check_input_for(public.u(10));
  perform pg_temp.check('paid since: worked out again', (select to_jsonb(count(*)) from public.risk_scores where user_id = public.u(10)), '2');

  -- Which accounts are the borrower's own.
  insert into app_private.proof values (public.u(20), public.u(21), 'same Messenger'), (public.u(20), public.u(22), 'same ID'), (public.u(20), public.u(23), 'same Messenger'),
    (public.u(20), public.u(24), 'same Messenger'), (public.u(20), public.u(25), 'same Messenger'), (public.u(20), public.u(26), 'same Messenger');
  perform pg_temp.check('proven, empty: their own', pg_temp.own(20, 21), jsonb_build_array(public.u(21)));
  perform pg_temp.check('no proof: somebody else', pg_temp.own(20, 27), '[]');
  update public.users set loan_access_status = 'rejected' where id = public.u(22);
  insert into public.loans (borrower_user_id, loan_status, due_date) values (public.u(23), 'Requested', now());
  insert into public.kyc_blacklist values (public.u(24));
  update public.users set account_status = 'banned' where id = public.u(25);
  update public.users set ghosted_at = now() where id = public.u(26);
  perform pg_temp.check('rejected, asked for a loan, blacklisted, banned, ghosted: a warning stays', pg_temp.own(20, 22, 23, 24, 25, 26), '[]');
  perform pg_temp.check('only the ones asked about', pg_temp.own(20, 27, 21, 20), jsonb_build_array(public.u(21)));
  perform pg_temp.check('from the other side, no loan yet: their own too', pg_temp.own(21, 20), jsonb_build_array(public.u(20)));
  insert into public.loans (borrower_user_id, due_date) values (public.u(20), now());
  perform pg_temp.check('...once that one has a loan: a warning stays', pg_temp.own(21, 20), '[]');
  perform pg_temp.check('nobody signed in can ask', to_jsonb(has_function_privilege('authenticated', 'public.own_other_accounts(uuid, uuid[])', 'execute') or has_function_privilege('anon', 'public.own_other_accounts(uuid, uuid[])', 'execute')), 'false');
  perform pg_temp.check('our functions can', to_jsonb(has_function_privilege('service_role', 'public.own_other_accounts(uuid, uuid[])', 'execute')), 'true');
end $t$;
select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ': ' || detail end from results;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' from results;
do $$ begin if exists (select 1 from results where not ok) then raise exception 'some failed'; end if; end $$;
\endif
