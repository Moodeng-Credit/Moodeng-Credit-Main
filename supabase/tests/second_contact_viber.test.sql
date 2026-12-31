-- Behaviour tests for 20261231080000_second_contact_viber.sql. Run by supabase/tests/second_contact_viber.sh on a throwaway
-- database (never production). Expected last line: "N/N passed". Everyone and every number here is made up.
create temp table results (n serial, name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.viber(n int, p_number text, p_ago interval default '1 hour') returns void language sql as $$
  update public.users set second_contact_app = 'viber', second_contact_number = p_number, second_contact_at = now() - p_ago,
         second_contact_checked_at = null where id = pg_temp.u(n) $$;
create or replace function pg_temp.hellos() returns text language sql as $$
  select coalesce(string_agg(phone || ':' || status, ',' order by phone), '') from public.viber_outbox where kind = 'second_contact' $$;
-- The hour of the day in Manila, so the tests know whether a hello may go out right now.
create or replace function pg_temp.by_day() returns boolean language sql as $$
  select extract(hour from now() at time zone 'Asia/Manila') >= 8 and extract(hour from now() at time zone 'Asia/Manila') < 20 $$;
create or replace function pg_temp.relay(p_ago interval) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('viber_relay_last_seen', (now() - p_ago)::text)
  on conflict (key) do update set value = excluded.value $$;

select pg_temp.viber(1, '639170000001');
select pg_temp.viber(2, '639170000002');
update public.users set second_contact_app = 'whatsapp', second_contact_number = '639170000003', second_contact_at = now() where id = pg_temp.u(3);
update public.users set market = 'ID' where id = pg_temp.u(4);
select pg_temp.viber(4, '6281000000004');

-- The switch and the three brakes
select pg_temp.relay('1 minute');
select private.second_contact_check();
select pg_temp.check('switch off: no hello', pg_temp.hellos() = '', pg_temp.hellos());
update public.telegram_bot_settings set value = 'on' where key = 'second_contact_viber_hello';
select pg_temp.relay('20 minutes');
select private.second_contact_check();
select pg_temp.check('relay silent for 20 minutes: no hello', pg_temp.hellos() = '', pg_temp.hellos());
select pg_temp.relay('1 minute');
select private.second_contact_check();
select pg_temp.check('by day: a hello to each Viber number, not WhatsApp, not Indonesia; at night: none',
  pg_temp.hellos() = case when pg_temp.by_day() then '639170000001:queued,639170000002:queued' else '' end, pg_temp.hellos());
-- From here on the queue is filled by hand where the hour would stop it, so the rest runs at any time of day.
insert into public.viber_outbox (user_id, phone, body, kind)
select pg_temp.u(n), '63917000000' || n, 'hello', 'second_contact' from generate_series(1, 2) n
 where not exists (select 1 from public.viber_outbox o where o.phone = '63917000000' || n);
select private.second_contact_check();
select pg_temp.check('one hello per number ever', (select count(*) = 2 from public.viber_outbox where kind = 'second_contact'), pg_temp.hellos());

-- Two accounts with one number: one hello
select pg_temp.viber(5, '639170000005');
select pg_temp.viber(6, '639170000005');
select private.second_contact_check();
select pg_temp.check('two accounts, one number: at most one hello',
  (select count(*) from public.viber_outbox where phone = '639170000005') = case when pg_temp.by_day() then 1 else 0 end);

-- Five a round
delete from public.viber_outbox;
select pg_temp.viber(n, '63917000010' || n) from generate_series(1, 9) n where n <> 3 and n <> 4;
select private.second_contact_check();
select pg_temp.check('five hellos a round', (select count(*) from public.viber_outbox) = case when pg_temp.by_day() then 5 else 0 end,
  (select count(*)::text from public.viber_outbox));

-- A hello nobody picked up is taken back; a failed one stays
delete from public.viber_outbox;
insert into public.viber_outbox (user_id, phone, body, kind, status, created_at) values
  (pg_temp.u(1), '639170000101', 'hello', 'second_contact', 'queued', now() - interval '2 hours'),
  (pg_temp.u(2), '639170000102', 'hello', 'second_contact', 'failed', now() - interval '2 hours'),
  (pg_temp.u(5), '639170000105', 'hello', 'second_contact', 'sent', now() - interval '2 hours'),
  (pg_temp.u(6), '639170000199', 'reminder text', 'reminder', 'queued', now() - interval '2 hours');
update public.telegram_bot_settings set value = 'off' where key = 'second_contact_viber_hello';
select private.second_contact_check();
select pg_temp.check('an old queued hello is taken back; failed, sent and other kinds stay',
  (select string_agg(phone || ':' || status, ',' order by phone) from public.viber_outbox) = '639170000102:failed,639170000105:sent,639170000199:queued',
  (select string_agg(phone || ':' || status, ',' order by phone) from public.viber_outbox));

-- The watchdog
select private.viber_watchdog();
select pg_temp.check('watchdog: the reminder goes to the team, the failed hello does not',
  (select string_agg(phone || ':' || status, ',' order by phone) from public.viber_outbox) = '639170000102:failed,639170000105:sent,639170000199:manual'
  and (select count(*) = 1 and bool_and(body like '%639170000199%' and body not like '%639170000102%') from private.team_posts),
  (select string_agg(body, ' / ') from private.team_posts));
delete from private.team_posts;

-- Their answer
select pg_temp.viber(1, '639170000101');
do $$ begin perform public.viber_relay_inbound('bad', '639170000101', 'Yes'); exception when others then null; end $$;
select pg_temp.check('wrong token: nothing saved', (select count(*) = 0 from public.viber_inbox));
select public.viber_relay_inbound('good', '+63 917 000 0101', ' Yes po! ');
select pg_temp.check('a yes: checked at once, saved with their account, no team post',
  (select second_contact_checked_at is not null from public.users where id = pg_temp.u(1))
  and (select count(*) = 1 and bool_and(user_id = pg_temp.u(1)) from public.viber_inbox)
  and (select count(*) = 0 from private.team_posts));
select public.viber_relay_inbound('good', '639170000101', 'Can I change my due date?');
select pg_temp.check('a real question later: posted to the team with their name',
  (select count(*) = 1 and bool_and(body like '%person1%' and body like '%due date%') from private.team_posts),
  (select string_agg(body, ' / ') from private.team_posts));
delete from private.team_posts;

select pg_temp.viber(2, '639170000102');
select public.viber_relay_inbound('good', '639170000102', 'Who is this?');
select pg_temp.check('another first answer: checked, and posted because it is not a plain yes',
  (select second_contact_checked_at is not null from public.users where id = pg_temp.u(2)) and (select count(*) = 1 from private.team_posts));
delete from private.team_posts;

-- A reminder number still works as before
update public.users set viber_number = '639170000107', second_contact_app = null, second_contact_number = null, second_contact_at = null where id = pg_temp.u(7);
select public.viber_relay_inbound('good', '639170000107', 'Yes');
select pg_temp.check('a reminder number: named and posted as before',
  (select count(*) = 1 and bool_and(body like '%person7%') from private.team_posts), (select string_agg(body, ' / ') from private.team_posts));

-- The batch catches an answer the function missed, and never one from before they gave the number
select pg_temp.viber(8, '639170000108', '10 minutes');
insert into public.viber_inbox (phone, body, received_at) values ('639170000108', 'old', now() - interval '3 days');
select private.second_contact_check();
select pg_temp.check('an answer from before they gave the number does not count', (select second_contact_checked_at is null from public.users where id = pg_temp.u(8)));
insert into public.viber_inbox (phone, body) values ('639170000108', 'hi');
select private.second_contact_check();
select pg_temp.check('the batch marks an answer that came after', (select second_contact_checked_at is not null from public.users where id = pg_temp.u(8)));

-- WhatsApp is checked as before
insert into public.whatsapp_messages (wa_message_id, phone, direction, kind, body) values ('wamid.t1', '639170000003', 'in', 'text', 'hi');
select private.second_contact_check();
select pg_temp.check('WhatsApp numbers are still checked by the batch', (select second_contact_checked_at is not null from public.users where id = pg_temp.u(3)));
select pg_temp.check('nothing here writes viber_number', (select count(*) = 1 from public.users where viber_number is not null));

select case when ok then 'ok   ' else 'FAIL ' end || name || coalesce(case when not ok then '  [' || detail || ']' end, '') from results order by n;
select (select count(*) from results where ok) || '/' || (select count(*) from results) || ' passed';
