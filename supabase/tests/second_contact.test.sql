-- Behaviour tests for 20261231010000_second_contact.sql. Run by supabase/tests/second_contact.sh on a throwaway database
-- (never production). Expected last line: "N/N passed". Everyone and every number here is made up.
create temp table results (n serial, name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- One value as a role, or 'ERR <sqlstate>'.
create or replace function pg_temp.as_role(p_role text, p_user uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('test.uid', coalesce(p_user::text, ''), false);
  execute format('set role %I', p_role);
  begin execute p_sql into r; exception when others then r := 'ERR ' || sqlstate; end;
  reset role;
  return r;
end $$;
create or replace function pg_temp.save(n int, p_app text, p_number text) returns text language sql as $$
  select pg_temp.as_role('authenticated', pg_temp.u(n), format('select public.save_my_second_contact(%L, %L)', p_app, p_number)) $$;
create or replace function pg_temp.asks(n int) returns text language sql as $$
  select pg_temp.as_role('authenticated', pg_temp.u(n), 'select public.second_contact_asks_me()') $$;
create or replace function pg_temp.has(n int) returns text language plpgsql as $$
begin
  return (select concat_ws('|', coalesce(second_contact_app, '-'), coalesce(second_contact_number, '-'), second_contact_at is not null,
                           second_contact_checked_at is not null) from public.users where id = pg_temp.u(n));
end $$;

-- The switch
select pg_temp.check('starts off: nobody is asked', (select value = 'off' from public.telegram_bot_settings where key = 'second_contact_question') and pg_temp.asks(1) = 'false');
update public.users set is_test = true where id = pg_temp.u(2);
update public.telegram_bot_settings set value = 'test' where key = 'second_contact_question';
select pg_temp.check('test: only a test account', pg_temp.asks(1) = 'false' and pg_temp.asks(2) = 'true');
update public.telegram_bot_settings set value = 'on' where key = 'second_contact_question';
select pg_temp.check('on: asked', pg_temp.asks(1) = 'true');
update public.users set market = 'ID' where id = pg_temp.u(3);
update public.users set whatsapp_number = '639170000004', whatsapp_verified_at = now() where id = pg_temp.u(4);
update public.users set viber_number = '639170000005' where id = pg_temp.u(5);
select pg_temp.check('on: not Indonesia, a confirmed WhatsApp, or a Viber number on file',
  pg_temp.asks(3) = 'false' and pg_temp.asks(4) = 'false' and pg_temp.asks(5) = 'false');
select pg_temp.check('nobody signed in: false', pg_temp.as_role('authenticated', null, 'select public.second_contact_asks_me()') = 'false');

-- Saving
select pg_temp.check('09… becomes 639…', pg_temp.save(1, 'viber', '0917 000 0001') = 'true' and pg_temp.has(1) = 'viber|639170000001|t|f', pg_temp.has(1));
select pg_temp.check('answered: not asked again', pg_temp.asks(1) = 'false');
select pg_temp.check('Viber reminders and the proven number stay untouched',
  (select viber_number is null and whatsapp_number is null and whatsapp_verified_at is null from public.users where id = pg_temp.u(1)));
select pg_temp.check('+63 with the zero left in, and 00 63', pg_temp.save(1, 'whatsapp', '+63 0917 000 0001') = 'true' and pg_temp.has(1) = 'whatsapp|639170000001|t|f'
  and pg_temp.save(1, 'whatsapp', '0063 917 000 0002') = 'true' and pg_temp.has(1) = 'whatsapp|639170000002|t|f', pg_temp.has(1));
select pg_temp.check('too short, too long, empty, or another app: refused, the old answer stays',
  (select bool_and(pg_temp.save(1, a, n) = 'false') from (values ('viber', '1234567'), ('viber', '1234567890123456'), ('viber', ''), ('viber', null), ('viber', '0123456789'),
    ('telegram', '639170000001'), (null, '639170000001')) v(a, n)) and pg_temp.has(1) = 'whatsapp|639170000002|t|f', pg_temp.has(1));
select pg_temp.check('neither: no number kept', pg_temp.save(6, 'none', '639170000006') = 'true' and pg_temp.has(6) = 'none|-|t|f' and pg_temp.asks(6) = 'false', pg_temp.has(6));
select pg_temp.check('Indonesia: not saved', pg_temp.save(3, 'viber', '639170000003') = 'false' and pg_temp.has(3) = '-|-|f|f');
select pg_temp.check('nobody signed in: an error', pg_temp.as_role('authenticated', null, $q$select public.save_my_second_contact('none', null)$q$) = 'ERR P0001');

-- Who may do what
select pg_temp.check('a visitor can call neither', not has_function_privilege('anon', 'public.save_my_second_contact(text, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.second_contact_asks_me()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'private.second_contact_check()', 'EXECUTE'));
select pg_temp.as_role('authenticated', pg_temp.u(1), $q$update public.users set second_contact_app = 'viber', second_contact_number = '639179999999',
  second_contact_at = null, second_contact_checked_at = now(), display_name = 'New Name' where id = auth.uid() returning 'ok'$q$) as x \gset
select pg_temp.check('a direct write is dropped, the rest of that save is kept',
  pg_temp.has(1) = 'whatsapp|639170000002|t|f' and (select display_name = 'New Name' from public.users where id = pg_temp.u(1)), pg_temp.has(1));
select pg_temp.as_role('authenticated', pg_temp.u(9), $q$insert into public.users (id, second_contact_app, second_contact_number, second_contact_checked_at)
  values (auth.uid(), 'viber', '639179999999', now()) returning 'ok'$q$) as x \gset
select pg_temp.check('a new row starts without them', pg_temp.has(9) = '-|-|f|f', pg_temp.has(9));

-- The batch
select pg_temp.save(7, 'viber', '639170000007') as x \gset
insert into public.whatsapp_messages (phone, direction) values ('639170000002', 'out'), ('639170000007', 'in');
select pg_temp.check('only a message from us, or a Viber answer: nobody is checked', private.second_contact_check() = 0);
insert into public.whatsapp_messages (phone, direction) values ('639170000002', 'in'), ('639170000002', 'in');
select private.second_contact_check() as x \gset
select pg_temp.check('a message from the number: checked, once', :'x' = '1' and pg_temp.has(1) = 'whatsapp|639170000002|t|t' and private.second_contact_check() = 0, pg_temp.has(1));
select pg_temp.check('still not a proven WhatsApp', (select whatsapp_verified_at is null and whatsapp_number is null from public.users where id = pg_temp.u(1)));
select pg_temp.check('the same answer again keeps the check', pg_temp.save(1, 'whatsapp', '09170000002') = 'true' and pg_temp.has(1) = 'whatsapp|639170000002|t|t', pg_temp.has(1));
select pg_temp.check('another number starts unchecked', pg_temp.save(1, 'whatsapp', '09170000008') = 'true' and pg_temp.has(1) = 'whatsapp|639170000008|t|f', pg_temp.has(1));

select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ' [' || coalesce(detail, '') || ']' end from results order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
