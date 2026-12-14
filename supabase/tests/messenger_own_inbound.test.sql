-- Behaviour tests for 20261214050000_messenger_own_inbound, on ONE throwaway LOCAL database:
--   1. messenger_own_app.test.sql without run_tests (its stand-ins), 2. 20261214030000_messenger_own_app.sql,
--   3. 20261214050000_messenger_own_inbound.sql twice (safe to re-run), 4. this file.
-- Expected last line "N/N passed". Everyone here is made up.

\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

select pg_temp.check('switch is off by default', (select value from public.telegram_bot_settings where key = 'messenger_own_inbound') = 'off');

-- One owner per message.
select pg_temp.check('recording alone takes nothing', public.messenger_inbound_seen('m_fake_message_1', 'meta', false, '11111111111111111') = false);
select pg_temp.check('recorded: seen by our route, no owner',
  (select meta_seen_at is not null and sendpulse_seen_at is null and handled_by is null from public.messenger_inbound where mid = 'm_fake_message_1'));
select pg_temp.check('first claim wins', public.messenger_inbound_seen('m_fake_message_1', 'sendpulse', true, null) = true);
select pg_temp.check('the other route is refused', public.messenger_inbound_seen('m_fake_message_1', 'meta', true, '11111111111111111') = false);
select pg_temp.check('a redelivery on the same route is refused', public.messenger_inbound_seen('m_fake_message_1', 'sendpulse', true, null) = false);
select pg_temp.check('both routes are on record, owner is the first claimer',
  (select meta_seen_at is not null and sendpulse_seen_at is not null and handled_by = 'sendpulse' and psid = '11111111111111111'
     from public.messenger_inbound where mid = 'm_fake_message_1'));
select pg_temp.check('our route can win too', public.messenger_inbound_seen('m_fake_message_2', 'meta', true, '11111111111111111') = true);
select pg_temp.check('then SendPulse is refused', public.messenger_inbound_seen('m_fake_message_2', 'sendpulse', true, null) = false);
select pg_temp.check('one row per message', (select count(*) from public.messenger_inbound) = 2);
select pg_temp.check('bad input takes nothing',
  not public.messenger_inbound_seen(null, 'meta', true, null) and not public.messenger_inbound_seen('short', 'meta', true, null)
  and not public.messenger_inbound_seen('m_fake_message_3', 'someone', true, null));
select pg_temp.check('bad input leaves no row', (select count(*) from public.messenger_inbound) = 2);

-- Who a PSID is. u1 is linked by SendPulse id and our log knows their PSID (from the stand-ins).
select pg_temp.check('route: known PSID gives the SendPulse contact and the account',
  public.messenger_inbound_route('11111111111111111') = jsonb_build_object('contact_id', 'sp-contact-one', 'user_id', pg_temp.u(1), 'is_test', false));
update public.users set is_test = true where id = pg_temp.u(1);
select pg_temp.check('route: test account is flagged', (public.messenger_inbound_route('11111111111111111')->>'is_test')::boolean);
-- The same Facebook on a second, ordinary account: no longer a test Facebook.
update public.users set messenger_psid = 'sp-contact-one', messenger_verified_at = now(), is_test = false where id = pg_temp.u(4);
select pg_temp.check('route: one ordinary account on that Facebook means not test', not (public.messenger_inbound_route('11111111111111111')->>'is_test')::boolean);
update public.users set messenger_psid = null, messenger_verified_at = null where id = pg_temp.u(4);
select pg_temp.check('route: a PSID nobody holds falls back to the PSID, no account, not test',
  public.messenger_inbound_route('77777777777777777') = jsonb_build_object('contact_id', '77777777777777777', 'user_id', null, 'is_test', false));
select pg_temp.check('route: not a PSID', public.messenger_inbound_route('sp-contact-one') is null and public.messenger_inbound_route(null) is null);
-- Someone confirmed through our own app only (PSID on file, link row).
update public.users set messenger_psid = '33333333333333333', messenger_verified_at = now(), is_test = true where id = pg_temp.u(3);
insert into public.messenger_meta_links (user_id, meta_psid) values (pg_temp.u(3), '33333333333333333') on conflict (user_id) do update set meta_psid = excluded.meta_psid;
select pg_temp.check('route: own-app-only person is found by PSID',
  public.messenger_inbound_route('33333333333333333') = jsonb_build_object('contact_id', '33333333333333333', 'user_id', pg_temp.u(3), 'is_test', true));

-- Server only.
select pg_temp.check('table is closed to the app roles',
  not has_table_privilege('anon', 'public.messenger_inbound', 'select') and not has_table_privilege('authenticated', 'public.messenger_inbound', 'select'));
select pg_temp.check('functions are closed to the app roles',
  not has_function_privilege('authenticated', 'public.messenger_inbound_seen(text, text, boolean, text)', 'execute')
  and not has_function_privilege('anon', 'public.messenger_inbound_route(text)', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
