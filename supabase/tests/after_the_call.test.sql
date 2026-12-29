-- Tests for 20261229210000_after_the_call.sql. Run with supabase/tests/after_the_call.sh. Expected last line "N/N passed".
\set ON_ERROR_STOP 1
set client_min_messages = error;
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.t(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.u(k int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(k::text, 12, '0'))::uuid $$;
create function pg_temp.hold(k int) returns text language sql as $$ select coalesce(on_hold_reason, 'board') from public.loans where borrower_user_id = pg_temp.u(k) order by created_at desc limit 1 $$;
create function pg_temp.grp(k int) returns text language sql as $$
  select coalesce((select p ->> 'group' from jsonb_array_elements(public.admin_after_call() -> 'people') p where p ->> 'id' = pg_temp.u(k)::text), 'not there') $$;
create function pg_temp.one(k int) returns jsonb language sql as $$
  select p from jsonb_array_elements(public.admin_after_call() -> 'people') p where p ->> 'id' = pg_temp.u(k)::text $$;
select set_config('test.admin', 'yes', false);

-- names
select pg_temp.t('emma, however it was written', app_private.team_name('Emma_Host (admin panel)') = 'Emma' and app_private.team_name('@Emma_Host') = 'Emma');
select pg_temp.t('george, however it was written', app_private.team_name('george-123 (admin panel)') = 'George' and app_private.team_name('George (through Claude)') = 'George');
select pg_temp.t('our app', app_private.team_name('auto (never joined)') = 'Our app');
select pg_temp.t('another name stays, nothing is nobody', app_private.team_name('@kim') = 'kim' and app_private.team_name('') is null and app_private.team_name(null) is null);

-- 1: a request that waits for the first call
insert into public.users (id, username, video_call_starts_at) select pg_temp.u(k), 'p' || k, now() - interval '1 hour' from generate_series(1, 12) k;
insert into public.loans (borrower_user_id, loan_amount) values (pg_temp.u(1), 15);
select pg_temp.t('no call yet: on hold', pg_temp.hold(1) = 'awaiting_call');
update public.users set video_call_outcome = 'attended', video_call_outcome_at = now() where id = pg_temp.u(1);
update public.users set loan_access_status = 'pending' where id = pg_temp.u(1);
select pg_temp.t('showed up alone never puts it on the board', pg_temp.hold(1) = 'awaiting_yes' and (select on_hold_since is not null from public.loans where borrower_user_id = pg_temp.u(1)) and not exists (select 1 from public.announced));
select pg_temp.t('showed up is still counted as a call they came to', (select count(*) = 1 from public.video_call_no_shows where user_id = pg_temp.u(1) and kind = 'attended'));
select pg_temp.t('they wait for a yes or no', pg_temp.grp(1) = 'decide');
update public.users set loan_access_status = 'approved', loan_access_approved_at = now() where id = pg_temp.u(1);
select pg_temp.t('the yes for a loan puts it on the board and says so once', pg_temp.hold(1) = 'board' and (select count(*) = 1 from public.announced));
select pg_temp.t('now they wait for money', pg_temp.grp(1) = 'money');
update public.users set loan_access_status = 'approved' where id = pg_temp.u(1);
select pg_temp.t('saying it again announces nothing', (select count(*) = 1 from public.announced));

-- 2: both in one press, as "Approve for loan" does for somebody who came
insert into public.loans (borrower_user_id, loan_amount) values (pg_temp.u(2), 15);
update public.users set video_call_outcome = 'attended', video_call_outcome_at = now(), loan_access_status = 'approved', loan_access_approved_at = now() where id = pg_temp.u(2);
select pg_temp.t('came and yes in one press', pg_temp.hold(2) = 'board' and (select count(*) = 2 from public.announced));

-- 3: a yes never lets go of a hold that is about papers
insert into public.loans (borrower_user_id, loan_amount, on_hold_since, on_hold_reason) values (pg_temp.u(3), 15, now(), 'awaiting_proof');
update public.loans set on_hold_reason = 'awaiting_proof' where borrower_user_id = pg_temp.u(3);
update public.users set video_call_outcome = 'attended', video_call_outcome_at = now(), loan_access_status = 'approved', loan_access_approved_at = now() where id = pg_temp.u(3);
select pg_temp.t('held for papers stays held', pg_temp.hold(3) = 'awaiting_proof' and (select count(*) = 2 from public.announced));
select pg_temp.t('approved but something is missing', pg_temp.grp(3) = 'missing' and pg_temp.one(3) -> 'ours' ->> 0 = 'Your electric bill' and pg_temp.one(3) -> 'loan' ->> 'hold' = 'awaiting_proof');

-- 4: missed, booked again, cancelled: as before
insert into public.users (id, username, loan_access_status, loan_access_approved_at) values (pg_temp.u(20), 'again', 'approved', now() - interval '90 days');
insert into public.loans (borrower_user_id, loan_amount, funded_at, loan_status, created_at) values (pg_temp.u(20), 10, now() - interval '80 days', 'Lent', now() - interval '80 days');
insert into public.loans (borrower_user_id, loan_amount) values (pg_temp.u(20), 20);
select pg_temp.t('borrowed before, new request on the board: waits for money', pg_temp.grp(20) = 'money' and (pg_temp.one(20) ->> 'borrowed')::boolean);
update public.users set video_call_outcome = 'no_show' where id = pg_temp.u(20);
select pg_temp.t('missed the call: held', pg_temp.hold(20) = 'no_show');
update public.users set video_call_starts_at = now() + interval '1 day' where id = pg_temp.u(20);
select pg_temp.t('booked again: back on the board', pg_temp.hold(20) = 'rebooked' and (select on_hold_since is null from public.loans where borrower_user_id = pg_temp.u(20) and funded_at is null));
update public.users set video_call_starts_at = null where id = pg_temp.u(20);
select pg_temp.t('cancelled: held again', pg_temp.hold(20) = 'no_show');
update public.users set video_call_outcome = 'attended' where id = pg_temp.u(20);
select pg_temp.t('already approved and came after all: back on the board', pg_temp.hold(20) = 'board');

-- 5: came, nobody said yes, and they send a request now
update public.users set video_call_outcome = 'attended', video_call_outcome_at = now(), loan_access_status = 'pending' where id = pg_temp.u(5);
insert into public.loans (borrower_user_id, loan_amount) values (pg_temp.u(5), 15);
select pg_temp.t('a request sent while we decide waits too', pg_temp.hold(5) = 'awaiting_yes' and pg_temp.grp(5) = 'decide' and pg_temp.one(5) -> 'loan' ->> 'amount' = '15');
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(5);
select pg_temp.t('a no: off the list, never on the board', pg_temp.grp(5) = 'not there' and pg_temp.hold(5) = 'awaiting_yes');

insert into public.loans (borrower_user_id, loan_amount, funded_at, loan_status) values (pg_temp.u(6), 10, now(), 'Lent');
update public.users set video_call_outcome = 'attended', video_call_outcome_at = now(), loan_access_status = 'pending' where id = pg_temp.u(6);
insert into public.loans (borrower_user_id, loan_amount) values (pg_temp.u(6), 15);
select pg_temp.t('also for somebody who borrowed before', pg_temp.hold(6) = 'awaiting_yes');
select pg_temp.t('the new hold is read like a call, and its line says whose turn it is', position('awaiting_yes' in pg_get_functiondef('app_private.person_stage(uuid)'::regprocedure)) > 0
  and pg_temp.one(6) ->> 'line' = 'the call is done (today), waiting for our yes or no.');

-- 6: who said it
insert into public.loan_decisions (user_id, what, by_name, at) values (pg_temp.u(3), 'loan_yes', 'Emma_Host (admin panel)', now()), (pg_temp.u(3), 'came', '@Emma_Host', now());
select pg_temp.t('who said yes and who said they came', pg_temp.one(3) ->> 'yesBy' = 'Emma' and pg_temp.one(3) ->> 'cameBy' = 'Emma');
insert into public.loan_access_requests (user_id, status, decided_at, decided_by) values (pg_temp.u(2), 'approved', now(), '@jimmymoodengcredit');
select pg_temp.t('else the call request names them', pg_temp.one(2) ->> 'yesBy' = 'George');
select pg_temp.t('nobody known: no name', not (pg_temp.one(1) ? 'yesBy'));
insert into public.loan_decisions (user_id, what, by_name, at) values (pg_temp.u(1), 'loan_yes', '@kim', now() - interval '20 days');
select pg_temp.t('an older yes never names this one', not (pg_temp.one(1) ? 'yesBy'));
select pg_temp.t('the checklist names them too', public.admin_person_checklist(pg_temp.u(3)) -> 'decided' ->> 'by' = 'Emma');

-- 7: who is not on the list
update public.users set video_call_outcome = 'attended', video_call_outcome_at = now() - interval '40 days' where id = pg_temp.u(7);
insert into public.state_events (user_id, kind, to_state, created_at) values (pg_temp.u(7), 'loan_access', 'approved', now() - interval '40 days');
select pg_temp.t('approved on that call and opened again later: not waiting', pg_temp.grp(7) = 'not there');
update public.users set loan_access_status = 'approved', loan_access_approved_at = now() - interval '90 days' where id = pg_temp.u(8);
select pg_temp.t('an old yes that never asked for a loan: not there', pg_temp.grp(8) = 'not there');
update public.users set loan_access_status = 'approved', loan_access_approved_at = now() - interval '2 days' where id = pg_temp.u(9);
select pg_temp.t('a new yes with no request yet: something is missing', pg_temp.grp(9) = 'missing');
update public.users set is_test = true where id = pg_temp.u(9);
select pg_temp.t('a test account: not there', pg_temp.grp(9) = 'not there');
update public.users set video_call_outcome = 'no_show', video_call_outcome_at = now() where id = pg_temp.u(10);
select pg_temp.t('did not come: not there', pg_temp.grp(10) = 'not there');
update public.users set username = 'odd', video_call_outcome = 'attended', video_call_outcome_at = now() where id = pg_temp.u(11);
select pg_temp.t('odd data of one person never takes the list down', pg_temp.grp(11) = 'decide' and pg_temp.grp(3) = 'missing');

-- 8: who may look
select set_config('test.admin', 'no', false);
do $$ begin perform public.admin_after_call(); insert into results (name, ok) values ('only admins', false); exception when insufficient_privilege then insert into results (name, ok) values ('only admins', true); end $$;
select pg_temp.t('nobody outside reads who decided', not has_table_privilege('authenticated', 'public.loan_decisions', 'select') and not has_table_privilege('anon', 'public.loan_decisions', 'select')
  and has_table_privilege('service_role', 'public.loan_decisions', 'insert') and not has_function_privilege('anon', 'public.admin_after_call()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.decision_by(uuid, text, timestamptz)', 'execute'));

select 'FAIL ' || name || coalesce(': ' || detail, '') from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
