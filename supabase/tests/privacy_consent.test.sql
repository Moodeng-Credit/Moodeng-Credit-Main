-- Behaviour tests for 20261201100000_privacy_consent, on ONE throwaway database: the stand-ins and migrations of
-- pandesal_economy.test.sql (same order), then 20261130170500_flood_guard (the rate cap helper) and this file's
-- migration; then this file with -v run_tests=1. Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.tk(n int) returns uuid language sql immutable as $$
  select ('22222222-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.mk(n int) returns void language sql as $$
  insert into public.users (id, cs, created_at, loan_access_status) values (pg_temp.u(n), 15, now(), 'approved') $$;
-- Call the two borrower functions as a person (null = anonymous visitor) and keep the answers.
create temp table calls (id serial, who text, what text, r jsonb);
grant all on calls to anon, authenticated; grant usage on sequence calls_id_seq to anon, authenticated;
create or replace function pg_temp.st(p_user uuid, p_token uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(p_user);
  execute 'set role ' || case when p_user is null then 'anon' else 'authenticated' end;
  r := public.privacy_consent_state(p_token);
  reset role;
  return r;
end $$;
create or replace function pg_temp.ok(p_user uuid, p_version text, p_where text, p_token uuid, p_locale text default 'en') returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform pg_temp.as_user(p_user);
  execute 'set role ' || case when p_user is null then 'anon' else 'authenticated' end;
  r := public.privacy_consent_accept(p_version, p_where, p_token, p_locale);
  reset role;
  return r;
end $$;
select pg_temp.mk(901); select pg_temp.mk(902); select pg_temp.mk(903); select pg_temp.mk(904);

-- ════ A. off (the default): today's flow ═════════════════════════════════════════════════════════════════
select pg_temp.check('A the switch exists and is off; version 2026-12-01',
  (select value = 'off' from public.telegram_bot_settings where key = 'privacy_consent') and app_private.privacy_notice_version() = '2026-12-01');
select pg_temp.check('A off: nobody is asked (anonymous or signed in), a tick is refused, nothing written',
  pg_temp.st(null, pg_temp.tk(1)) = '{"ok": true, "on": false, "version": "2026-12-01", "needed": false, "accepted_at": null}'::jsonb
  and pg_temp.st(pg_temp.u(901), null)->>'needed' = 'false'
  and pg_temp.ok(null, '2026-12-01', 'signup', pg_temp.tk(1)) = '{"ok": false, "reason": "off"}'::jsonb
  and pg_temp.ok(pg_temp.u(901), '2026-12-01', 'screen', null) = '{"ok": false, "reason": "off"}'::jsonb
  and (select count(*) = 0 from public.privacy_consents));

-- ════ B. on: an anonymous start ══════════════════════════════════════════════════════════════════════════
select pg_temp.sw('privacy_consent', 'on');
select pg_temp.check('B on: an anonymous visitor is asked', pg_temp.st(null, pg_temp.tk(1))->>'needed' = 'true' and pg_temp.st(null, null)->>'needed' = 'true');
select pg_temp.check('B anonymous: no token = refused; a wrong place or an old version = refused; nothing written',
  pg_temp.ok(null, '2026-12-01', 'signup', null) = '{"ok": false, "reason": "no_token"}'::jsonb
  and pg_temp.ok(null, '2026-12-01', 'somewhere', pg_temp.tk(1)) = '{"ok": false, "reason": "bad_where"}'::jsonb
  and pg_temp.ok(null, '2026-11-01', 'signup', pg_temp.tk(1)) = '{"ok": false, "reason": "old_version", "version": "2026-12-01"}'::jsonb
  and (select count(*) = 0 from public.privacy_consents));
create temp table b1 as select pg_temp.ok(null, '2026-12-01', 'signup', pg_temp.tk(1), 'fil') as r;
create temp table b2 as select pg_temp.ok(null, '2026-12-01', 'screen', pg_temp.tk(1), 'en') as r;
select pg_temp.check('B the tick: one row (token, version, locale, where, method tick, no account); a second tick changes nothing',
  (select r->>'ok' = 'true' from b1) and (select r->>'accepted_at' = (select r->>'accepted_at' from b1) from b2)
  and (select count(*) = 1 and bool_and(user_id is null and anon_token = pg_temp.tk(1) and notice_version = '2026-12-01'
          and locale = 'fil' and shown_where = 'signup' and method = 'tick') from public.privacy_consents),
  (select string_agg(row_to_json(c)::text, ' ') from public.privacy_consents c));
select pg_temp.check('B that browser is not asked again; another browser is',
  pg_temp.st(null, pg_temp.tk(1))->>'needed' = 'false' and pg_temp.st(null, pg_temp.tk(2))->>'needed' = 'true');

-- ════ C. ownership: the anonymous tick becomes the account's ═════════════════════════════════════════════
-- (each call its own statement: a check reads what the calls before it wrote)
create temp table c1 as select pg_temp.st(pg_temp.u(901), null) as before;
alter table c1 add column linked jsonb; update c1 set linked = pg_temp.st(pg_temp.u(901), pg_temp.tk(1));
alter table c1 add column after jsonb; update c1 set after = pg_temp.st(pg_temp.u(901), null);
select pg_temp.check('C the account (not linked yet) is asked; once signed in with that browser''s token the tick is theirs',
  (select before->>'needed' = 'true' and linked->>'needed' = 'false' and after->>'needed' = 'false' from c1)
  and (select user_id = pg_temp.u(901) and linked_at is not null from public.privacy_consents where anon_token = pg_temp.tk(1)),
  (select before::text || linked::text || after::text from c1));
select pg_temp.check('C someone else with the same token takes nothing (still asked); the row stays the first account''s',
  pg_temp.st(pg_temp.u(902), pg_temp.tk(1))->>'needed' = 'true'
  and (select user_id = pg_temp.u(901) from public.privacy_consents where anon_token = pg_temp.tk(1)));
create temp table c2 as select pg_temp.ok(pg_temp.u(902), '2026-12-01', 'prescreen', null) as r;
select pg_temp.check('C a signed-in tick: one row for the account; not asked any more',
  (select r->>'ok' = 'true' from c2) and pg_temp.st(pg_temp.u(902), null)->>'needed' = 'false'
  and (select count(*) = 1 from public.privacy_consents where user_id = pg_temp.u(902)), (select r::text from c2));
do $$
declare v text := 'ok';
begin
  perform pg_temp.as_user(pg_temp.u(901));
  set role authenticated;
  begin perform 1 from public.privacy_consents; exception when others then v := sqlstate; end;
  reset role;
  perform pg_temp.check('C a borrower cannot read the table (42501)', v = '42501', v);
  v := 'ok';
  set role anon;
  begin insert into public.privacy_consents (anon_token, notice_version, shown_where) values (gen_random_uuid(), 'x', 'signup'); exception when others then v := sqlstate; end;
  reset role;
  perform pg_temp.check('C nor write it directly (42501)', v = '42501', v);
end $$;
-- a token whose browser ticked twice across versions, linked to an account that already ticked one of them
select pg_temp.ok(null, '2026-12-01', 'screen_code', pg_temp.tk(3));
select pg_temp.check('C linking never makes a second row for a version the account already ticked',
  pg_temp.st(pg_temp.u(902), pg_temp.tk(3))->>'needed' = 'false'
  and (select count(*) = 1 from public.privacy_consents where user_id = pg_temp.u(902))
  and (select user_id is null from public.privacy_consents where anon_token = pg_temp.tk(3)));

-- ════ D. a new notice version asks again ═════════════════════════════════════════════════════════════════
select pg_temp.sw('privacy_notice_version', '2027-01-15');
create temp table d1 as select pg_temp.st(pg_temp.u(901), null) as before, pg_temp.ok(pg_temp.u(901), '2026-12-01', 'loan_request', null) as old;
alter table d1 add column fresh jsonb; update d1 set fresh = pg_temp.ok(pg_temp.u(901), '2027-01-15', 'loan_request', null);
select pg_temp.check('D new version: asked again; the old version''s tick is refused; the new tick is a second row',
  (select before->>'needed' = 'true' and before->>'version' = '2027-01-15'
          and old = '{"ok": false, "reason": "old_version", "version": "2027-01-15"}'::jsonb and fresh->>'ok' = 'true' from d1)
  and (select count(*) = 2 from public.privacy_consents where user_id = pg_temp.u(901))
  and pg_temp.st(pg_temp.u(901), null)->>'needed' = 'false', (select before::text || old::text || fresh::text from d1));

-- ════ E. rate caps (flood guard) ════════════════════════════════════════════════════════════════════════
do $$
declare i int; r jsonb; n_ok int := 0; n_fast int := 0;
begin
  -- one token, 6 new versions inside a minute: the 6th is too_fast
  for i in 1..6 loop
    perform pg_temp.sw('privacy_notice_version', 'e' || i);
    r := pg_temp.ok(null, 'e' || i, 'signup', pg_temp.tk(50));
    if r->>'ok' = 'true' then n_ok := n_ok + 1; elsif r->>'reason' = 'too_fast' then n_fast := n_fast + 1; end if;
  end loop;
  perform pg_temp.check('E one token: 5 ticks a minute, the 6th is too_fast (nothing written)', n_ok = 5 and n_fast = 1
    and (select count(*) = 5 from public.privacy_consents where anon_token = pg_temp.tk(50)), n_ok || '/' || n_fast);
  -- all anonymous visitors together: 120 a minute
  perform pg_temp.sw('privacy_notice_version', 'e-all');
  n_ok := 0; n_fast := 0;
  for i in 1..125 loop
    r := pg_temp.ok(null, 'e-all', 'signup', ('33333333-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid);
    if r->>'ok' = 'true' then n_ok := n_ok + 1; elsif r->>'reason' = 'too_fast' then n_fast := n_fast + 1; end if;
  end loop;
  perform pg_temp.check('E all anonymous ticks together: at most 120 a minute (some of the 125 refused, none written past it)',
    n_ok <= 120 and n_fast >= 5 and (select count(*) = n_ok from public.privacy_consents where notice_version = 'e-all'), n_ok || '/' || n_fast);
  -- one account: 6 new versions inside a minute
  n_ok := 0; n_fast := 0;
  for i in 1..6 loop
    perform pg_temp.sw('privacy_notice_version', 'u' || i);
    r := pg_temp.ok(pg_temp.u(903), 'u' || i, 'statement', null);
    if r->>'ok' = 'true' then n_ok := n_ok + 1; elsif r->>'reason' = 'too_fast' then n_fast := n_fast + 1; end if;
  end loop;
  perform pg_temp.check('E one account: 5 a minute, the 6th too_fast', n_ok = 5 and n_fast = 1, n_ok || '/' || n_fast);
end $$;
select pg_temp.sw('privacy_notice_version', '2026-12-01');

-- ════ F. test mode ═════════════════════════════════════════════════════════════════════════════════════
select pg_temp.sw('privacy_consent', 'test'); select pg_temp.sw('privacy_consent_test_user_ids', ' ' || upper(pg_temp.u(904)::text) || ' ');
select pg_temp.check('F test: the listed account is asked; another account and anonymous visitors are not (and cannot tick)',
  pg_temp.st(pg_temp.u(904), null)->>'needed' = 'true' and pg_temp.st(pg_temp.u(903), null)->>'on' = 'false'
  and pg_temp.st(null, pg_temp.tk(9))->>'on' = 'false'
  and pg_temp.ok(null, '2026-12-01', 'signup', pg_temp.tk(9)) = '{"ok": false, "reason": "off"}'::jsonb
  and pg_temp.ok(pg_temp.u(904), '2026-12-01', 'screen', null)->>'ok' = 'true');
select pg_temp.sw('privacy_consent', 'off');
select pg_temp.check('F back to off: nobody is asked, the rows stay', pg_temp.st(pg_temp.u(904), null)->>'needed' = 'false'
  and (select count(*) >= 1 from public.privacy_consents where user_id = pg_temp.u(904)));

-- ════ G. the team's line ════════════════════════════════════════════════════════════════════════════════
insert into public.admin_users (user_id, active) values (pg_temp.u(902), true) on conflict (user_id) do update set active = true;
do $$
declare v text := 'ok'; r jsonb;
begin
  perform pg_temp.as_user(pg_temp.u(901));
  set role authenticated;
  begin perform public.admin_privacy_consent(pg_temp.u(901)); exception when others then v := sqlstate; end;
  reset role;
  perform pg_temp.check('G a borrower cannot read the team line (42501)', v = '42501', v);
  perform pg_temp.as_user(pg_temp.u(902));
  set role authenticated;
  r := public.admin_privacy_consent(pg_temp.u(901));
  reset role;
  perform pg_temp.check('G the team sees the latest tick: version, date, where, method, whether it is the current version',
    r->>'version' = '2027-01-15' and r->>'where' = 'loan_request' and r->>'method' = 'tick' and r->>'current' = 'false' and r ? 'accepted_at', r::text);
end $$;

-- ════ H. grants and run twice ═════════════════════════════════════════════════════════════════════════
select pg_temp.check('H grants: anon + signed in call state/accept; only signed in reach the admin line (and it checks admin); helpers closed',
  has_function_privilege('anon', 'public.privacy_consent_state(uuid)', 'execute')
  and has_function_privilege('anon', 'public.privacy_consent_accept(text, text, uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_privacy_consent(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.privacy_consent_on(uuid)', 'execute')
  and not has_table_privilege('anon', 'public.privacy_consents', 'select')
  and (select relrowsecurity from pg_class where oid = 'public.privacy_consents'::regclass));
select pg_temp.check('H one table, one of each function, the settings once (also after the file ran twice)',
  (select count(*) = 1 from pg_proc where proname = 'privacy_consent_accept')
  and (select count(*) = 1 from pg_class where relname = 'privacy_consents')
  and (select count(*) = 3 from public.telegram_bot_settings where key in ('privacy_consent', 'privacy_consent_test_user_ids', 'privacy_notice_version')));

select * from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- (no stand-ins of its own)
\endif
