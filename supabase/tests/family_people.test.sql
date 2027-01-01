-- Behaviour tests for 20270103123000_family_people. Run by family_people.sh on a throwaway database. Everyone is made up.
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values ('family_people', p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(p_as uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_as::text, ''), false);
  execute 'set role authenticated';
  begin execute p_sql into r; exception when others then r := 'ERR ' || sqlstate; end;
  reset role;
  return r;
end $$;
create or replace function pg_temp.save(n int, p jsonb) returns text language sql as $$
  select pg_temp.as_user(pg_temp.u(n), format('select public.save_family_people(%L::jsonb)', p)) $$;
create or replace function pg_temp.state(n int) returns jsonb language sql as $$
  select pg_temp.as_user(pg_temp.u(n), 'select public.family_people_state()')::jsonb $$;
-- A whole, good answer: partner and 2 kids at home, the partner pays half, 2 parents get 2,000, school 1,000.
create or replace function pg_temp.good(p_over jsonb default '{}') returns jsonb language sql as $$
  select '{"v":1,"home":{"kids":2,"partner":1,"parents":0,"others":0},"helper":{"who":"partner","share":"half"},
           "away":[{"who":"parents","n":2,"php":2000}],"school":{"php":1000}}'::jsonb || p_over $$;
create or replace function pg_temp.bad(p_name text, p_over jsonb) returns void language sql as $$
  select pg_temp.check('refused: ' || p_name, pg_temp.save(3, pg_temp.good(p_over)) = 'ERR 22023', pg_temp.save(3, pg_temp.good(p_over))) $$;

-- The switch
select pg_temp.check('switch missing: off', (pg_temp.state(1) ->> 'on') = 'false' and (pg_temp.state(1) ->> 'show') = 'false');
select pg_temp.sw('yes');
select pg_temp.check('an unexpected value: off', (pg_temp.state(1) ->> 'on') = 'false' and not public.family_people_on());
select pg_temp.sw(' ON ');
select pg_temp.check('on: shown, with what they said before',
  pg_temp.state(1) = '{"on":true,"show":true,"kids":2,"others":null,"in_school":null,"gender":"female","helper":"parents","sends":true,"saved":null}', pg_temp.state(1)::text);
select pg_temp.check('on: nothing known before', pg_temp.state(2) = '{"on":true,"show":true,"kids":null,"others":null,"in_school":null,"gender":"male","helper":null,"sends":false,"saved":null}', pg_temp.state(2)::text);
update public.users set about_kids = 0, about_others = 0 where id = pg_temp.u(3);
select pg_temp.check('nobody on "About you": both zeros come back, so the card opens on "Just me"',
  (pg_temp.state(3) ->> 'kids') = '0' and (pg_temp.state(3) ->> 'others') = '0');
update public.users set about_kids = 2, about_kids_in_school = 1 where id = pg_temp.u(3);
select pg_temp.check('how many are in school comes back, so the card says it', (pg_temp.state(3) ->> 'in_school') = '1');
update public.users set about_kids = null, about_others = null, about_kids_in_school = null, market = 'ID' where id = pg_temp.u(3);
select pg_temp.check('Indonesia: on, never shown (its amounts are pesos)', (pg_temp.state(3) ->> 'on') = 'true' and (pg_temp.state(3) ->> 'show') = 'false');
update public.users set market = null where id = pg_temp.u(3);

-- Saving
select pg_temp.check('a good answer is saved', pg_temp.save(1, pg_temp.good()) = 'true');
select pg_temp.check('it is on their row, kids and others are the totals',
  (select u.family = pg_temp.good() and u.family_at is not null and u.about_kids = 2 and u.about_others = 3 and u.about_others_at is not null from public.users u where u.id = pg_temp.u(1)));
select pg_temp.check('answered: not shown again, but it can be opened with the answer',
  (pg_temp.state(1) ->> 'show') = 'false' and (pg_temp.state(1) ->> 'on') = 'true' and pg_temp.state(1) -> 'saved' = pg_temp.good());
select pg_temp.check('the same kids as before, others never asked: nothing to keep',
  (select u.family_before is null from public.users u where u.id = pg_temp.u(1)));
select pg_temp.check('alone, sends nothing',
  pg_temp.save(2, '{"v":1,"home":{"kids":0,"partner":0,"parents":0,"others":0},"helper":null,"away":[],"school":null}') = 'true');
select pg_temp.check('alone: zeros, a first answer keeps nothing',
  (select u.about_kids = 0 and u.about_others = 0 and u.family_before is null from public.users u where u.id = pg_temp.u(2)));
select pg_temp.check('not sure is an answer', pg_temp.save(2, pg_temp.good('{"away":[{"who":"kids","n":9,"php":null}],"school":{"php":null}}')) = 'true');
select pg_temp.check('kids at home and away together', (select u.about_kids = 11 and u.about_others = 1 from public.users u where u.id = pg_temp.u(2)));
select pg_temp.check('other numbers than before: what they had said is kept, with when',
  (select jsonb_array_length(u.family_before) = 1 and u.family_before -> 0 ->> 'kids' = '0' and u.family_before -> 0 ->> 'others' = '0'
          and (u.family_before -> 0 ->> 'at') is not null from public.users u where u.id = pg_temp.u(2)));
select pg_temp.sw('off');
select pg_temp.check('saved with the switch off too', pg_temp.save(2, pg_temp.good()) = 'true');
select pg_temp.check('changed again: the one before is added, the oldest stays first',
  (select jsonb_array_length(u.family_before) = 2 and u.family_before -> 0 ->> 'kids' = '0' and u.family_before -> 1 ->> 'kids' = '11'
          and u.family_before -> 1 ->> 'others' = '1' from public.users u where u.id = pg_temp.u(2)));
grant select, update on public.users to authenticated;
select pg_temp.check('their own direct write goes through for the rest of the row',
  pg_temp.as_user(pg_temp.u(2), $q$update public.users set family = '{}', family_at = null, family_before = null, about_age = 31
                                    where id = '00000000-0000-0000-0000-000000000002' returning 'done'$q$) = 'done');
select pg_temp.check('written by the save only: the three family columns are put back, the age is taken',
  (select u.family = pg_temp.good() and u.family_at is not null and jsonb_array_length(u.family_before) = 2 and u.about_age = 31
     from public.users u where u.id = pg_temp.u(2)));
select pg_temp.check('the same answer again keeps nothing more', pg_temp.save(2, pg_temp.good()) = 'true'
  and (select jsonb_array_length(u.family_before) = 2 from public.users u where u.id = pg_temp.u(2)));
select pg_temp.check('nobody else was changed', (select u.family is null and u.about_kids is null from public.users u where u.id = pg_temp.u(3)));

-- What is refused
select pg_temp.bad('not version 1', '{"v":2}');
select pg_temp.bad('an extra word', '{"note":"x"}');
select pg_temp.bad('10 kids', '{"home":{"kids":10,"partner":0,"parents":0,"others":0}}');
select pg_temp.bad('half a kid', '{"home":{"kids":1.5,"partner":0,"parents":0,"others":0}}');
select pg_temp.bad('kids as text', '{"home":{"kids":"2","partner":0,"parents":0,"others":0}}');
select pg_temp.bad('2 partners', '{"home":{"kids":2,"partner":2,"parents":0,"others":0}}');
select pg_temp.bad('a home without others', '{"home":{"kids":2,"partner":1,"parents":0}}');
select pg_temp.bad('home null', '{"home":null}');
select pg_temp.bad('a helper with nobody at home', '{"home":{"kids":0,"partner":0,"parents":0,"others":0},"school":null}');
select pg_temp.bad('kids as the helper', '{"helper":{"who":"kids","share":"half"}}');
select pg_temp.bad('an unknown share', '{"helper":{"who":"partner","share":"all"}}');
select pg_temp.bad('a helper without a share', '{"helper":{"who":"partner","share":null}}');
select pg_temp.bad('a group twice', '{"away":[{"who":"parents","n":1,"php":500},{"who":"parents","n":1,"php":500}]}');
select pg_temp.bad('a partner in two places', '{"away":[{"who":"partner","n":1,"php":500}]}');
select pg_temp.bad('nobody away', '{"away":[{"who":"parents","n":0,"php":500}]}');
select pg_temp.bad('sending 0', '{"away":[{"who":"parents","n":1,"php":0}]}');
select pg_temp.bad('sending below 0', '{"away":[{"who":"parents","n":1,"php":-5}]}');
select pg_temp.bad('sending over the most', '{"away":[{"who":"parents","n":1,"php":2000001}]}');
select pg_temp.bad('away null', '{"away":null}');
select pg_temp.bad('kids at home, school left out', '{"school":null}');
select pg_temp.bad('school with no kid at home', '{"home":{"kids":0,"partner":1,"parents":0,"others":0}}');
select pg_temp.check('refused: not an object', pg_temp.save(3, '[]') = 'ERR 22023' and pg_temp.save(3, 'null') = 'ERR 22023'
  and pg_temp.as_user(pg_temp.u(3), 'select public.save_family_people(null)') = 'ERR 22023');
select pg_temp.check('a refused answer leaves nothing', (select u.family is null and u.about_kids is null from public.users u where u.id = pg_temp.u(3)));

-- Who can reach it
select pg_temp.check('signed out: refused', pg_temp.as_user(null, format('select public.save_family_people(%L::jsonb)', pg_temp.good())) = 'ERR 42501');
select pg_temp.check('signed out: only the switch',
  has_function_privilege('anon', 'public.family_people_on()', 'execute')
  and not has_function_privilege('anon', 'public.family_people_state()', 'execute')
  and not has_function_privilege('anon', 'public.save_family_people(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.family_ok(jsonb)', 'execute'));
select pg_temp.check('the admin page has it once',
  (public.admin_user_dossier(pg_temp.u(1)) -> 'user' -> 'family') = pg_temp.good()
  and (public.admin_user_dossier(pg_temp.u(1)) -> 'user') ?& array['family_at', 'family_before', 'about_others', 'about_age']
  and (select count(*) from regexp_matches(pg_get_functiondef('public.admin_user_dossier'::regproc), 'family_at'', u\.family_at', 'g')) = 1);

select 'FAIL ' || name || coalesce(': ' || detail, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
