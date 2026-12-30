-- Checks for 20261230110000_messenger_no_repeat (run by messenger_no_repeat.sh). Made-up people only.
\if :{?stand_ins}
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create table public.telegram_bot_settings (key text primary key, value text);
create table public.users (id int primary key, messenger_psid text);
create table public.messenger_meta_links (user_id int primary key, meta_psid text);
create table public.contact_of (psid text, contact text);
create function public.messenger_contact_for_psid(p text) returns text language sql stable as $$ select c.contact from public.contact_of c where c.psid = p $$;
-- when somebody last wrote or tapped, by the id it is kept under
create table public.seen (id text, at timestamptz);
create function public.messenger_own_contact(p_id text) returns jsonb language sql stable as $$ select jsonb_build_object('last_seen_at', (select max(s.at) from public.seen s where s.id = p_id)) $$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.mode(p text) returns void language sql as $$ update public.telegram_bot_settings set value = p where key = 'messenger_no_repeat' $$;
create function pg_temp.sent(p_person text, p_ago interval, p_held boolean default false, p_hash text default 'h') returns void language sql as $$
  insert into public.messenger_sent (person, hash, kind, held, at) values (p_person, p_hash, 'auto', p_held, now() - p_ago) $$;
create function pg_temp.ask(p_person text, p_kind text default 'auto', p_hash text default 'h') returns text language sql as $$ select public.messenger_same_claim(p_person, p_hash, p_kind) $$;
create function pg_temp.last(p_person text) returns text language sql stable as $$
  select concat_ws(' ', m.kind, case when m.held then 'held' end, case when m.would_hold then 'would' end) from public.messenger_sent m where m.person = p_person order by m.id desc limit 1 $$;

select pg_temp.ok((select value from public.telegram_bot_settings where key = 'messenger_no_repeat') = 'watch', 'the switch starts on watch');

-- the switch and the kinds
create temp table want (mode text, kind text, answer text, wrote text);
insert into want values
  ('watch', 'auto', 'send_same', 'auto would'), ('watch', 'noise', 'same', 'noise held'), ('watch', 'answers', 'send_same', 'answers would'), ('watch', 'team', 'send_same', 'team would'),
  ('on', 'auto', 'same', 'auto held'), ('on', 'noise', 'same', 'noise held'), ('on', 'answers', 'send_same', 'answers would'), ('on', 'team', 'send_same', 'team would'),
  ('"on"', 'auto', 'same', 'auto held'), ('on', 'something new', 'same', 'auto held');
create function pg_temp.kinds() returns text language plpgsql as $$
declare w record; p text; first text; again text;
begin
  for w in select row_number() over () as n, * from want loop
    p := '1000' || w.n; perform pg_temp.mode(w.mode);
    first := pg_temp.ask(p, w.kind);
    if first <> 'send' then raise exception 'FAILED: the first one % %: %', w.mode, w.kind, first; end if;
    again := pg_temp.ask(p, w.kind);
    if again <> w.answer or pg_temp.last(p) <> w.wrote then raise exception 'FAILED: % %: % / %', w.mode, w.kind, again, pg_temp.last(p); end if;
  end loop;
  return 'ok - every kind with every switch, and each send is written down';
end $$;
select pg_temp.kinds();
select pg_temp.mode('off') \g /dev/null
select pg_temp.ok(pg_temp.ask('20001', 'noise') = 'send' and pg_temp.ask('20001', 'noise') = 'send' and not exists (select 1 from public.messenger_sent where person = '20001'), 'off: everything goes, nothing is written down');
select pg_temp.mode('sometimes') \g /dev/null
select pg_temp.ok(pg_temp.ask('20001', 'noise') = 'send' and not exists (select 1 from public.messenger_sent where person = '20001'), 'a value we do not know is off');
select pg_temp.mode('on') \g /dev/null

-- 23 hours
select pg_temp.sent('30001', '22 hours 59 minutes'), pg_temp.sent('30002', '23 hours 1 minute') \g /dev/null
select pg_temp.ok(pg_temp.ask('30001') = 'same', 'a little under 23 hours: the same');
select pg_temp.ok(pg_temp.ask('30002') = 'send', 'a little over 23 hours: goes');
select pg_temp.ok(pg_temp.ask('30001', 'auto', 'other') = 'send' and pg_temp.ask('30003') = 'send', 'another message, or another person: goes');
select pg_temp.sent('30004', '24 hours'), pg_temp.sent('30004', '1 hour', true) \g /dev/null
select pg_temp.ok(pg_temp.ask('30004') = 'send', 'one that was held back does not start a new 23 hours');

-- they wrote or tapped since
select pg_temp.sent(p, '2 hours') from unnest(array['40001', '40002', '40003', '40004']) p \g /dev/null
insert into public.seen values ('40001', now() - interval '1 hour'), ('40002', now() - interval '3 hours'), ('sp-3', now() - interval '1 hour'), ('sp-4', now() - interval '1 hour');
insert into public.contact_of values ('40003', 'sp-3');
insert into public.users values (4, 'sp-4'); insert into public.messenger_meta_links values (4, '40004');
select pg_temp.ok(pg_temp.ask('40001') = 'send', 'they wrote since: goes');
select pg_temp.ok(pg_temp.ask('40002') = 'same', 'they wrote before it only: the same');
select pg_temp.ok(pg_temp.ask('40003') = 'send' and pg_temp.ask('40004') = 'send', 'they wrote since, kept under their older id: goes');
select pg_temp.ok(pg_temp.ask('40001') = 'same', 'the answer to that counts from now on');

-- which sender it was
select public.messenger_same_claim('45001', 'h', k, ' some_sender ') from unnest(array['auto', 'noise', 'answers', 'team']) k \g /dev/null
select pg_temp.ok((select count(*) from public.messenger_sent where person = '45001' and label = 'some_sender') = 4, 'the sender is kept for every kind, sent or held');
select public.messenger_same_claim('45002', 'h', 'auto'), public.messenger_same_claim('45002', 'h2', 'auto', '  ') \g /dev/null
select pg_temp.ok((select bool_and(label is null) and count(*) = 2 from public.messenger_sent where person = '45002'), 'no name: null');
select pg_temp.mode('watch') \g /dev/null
select public.messenger_same_claim('45003', 'h', k, 'x_' || k) from unnest(array['auto', 'auto', 'auto', 'team']) k \g /dev/null
select pg_temp.ok((select array_agg(r) from (select concat(label, ' ', count(*)) as r from public.messenger_sent where person = '45003' and kind = 'auto' and would_hold group by label) x) = array['x_auto 2'], 'the watch result, read as the comment on the table says');
select pg_temp.mode('on') \g /dev/null

-- refused by Facebook, old rows, nothing to compare
select pg_temp.ok(pg_temp.ask('50001') = 'send', 'a first one');
select public.messenger_same_release('50001', 'h') \g /dev/null
select pg_temp.ok(not exists (select 1 from public.messenger_sent where person = '50001'), 'refused and released: it does not count');
select pg_temp.ok(pg_temp.ask('50001') = 'send', 'the next one goes');
select pg_temp.ok(pg_temp.ask('50001') = 'same', 'and then it counts');
select public.messenger_same_release('50001', 'h') \g /dev/null
select pg_temp.ok((select array_agg(held) from public.messenger_sent where person = '50001') = array[true], 'a release takes away the one that was sent, not the one held back');
select pg_temp.sent('50002', '8 days'), pg_temp.sent('50002', '6 days'), pg_temp.sent('50003', '8 days') \g /dev/null
select pg_temp.ask('50002') \g /dev/null
select pg_temp.ok((select count(*) from public.messenger_sent where person = '50002') = 2 and (select count(*) from public.messenger_sent where person = '50003') = 1, 'their own rows older than 7 days are cleaned away, nobody else''s');
select pg_temp.ok(pg_temp.ask(null) = 'send' and pg_temp.ask('50004', 'noise', ' ') = 'send' and not exists (select 1 from public.messenger_sent where person = '50004'), 'no person or no fingerprint: goes');

select pg_temp.ok((select array_agg(c.column_name::text order by c.ordinal_position) from information_schema.columns c where c.table_name = 'messenger_sent') = array['id', 'person', 'hash', 'at', 'kind', 'held', 'would_hold', 'label'], 'no column for the words');
select pg_temp.ok((select c.relrowsecurity from pg_class c where c.oid = 'public.messenger_sent'::regclass) and not has_table_privilege('authenticated', 'public.messenger_sent', 'select')
  and has_function_privilege('service_role', 'public.messenger_same_claim(text, text, text, text)', 'execute') and has_function_privilege('service_role', 'public.messenger_same_release(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.messenger_same_claim(text, text, text, text)', 'execute') and not has_function_privilege('anon', 'public.messenger_same_release(text, text)', 'execute'), 'only the server');
\endif
