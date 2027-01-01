-- Tests for 20270103040000_family_changes.sql. supabase/tests/family_changes.sh runs it. Everyone here is made up.
\if :{?stand_ins}
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
-- As on live: a new table or function in public is open until the migration closes it.
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create schema auth;
grant usage on schema auth, public to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.me', true), '')::uuid $$;
create table public.users (id uuid primary key, about_kids smallint, about_others smallint, about_you_at timestamptz, about_others_at timestamptz);
create function public.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function public.admin_user_dossier(p uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('about_kids', u.about_kids) || jsonb_build_object('about_others', u.about_others, 'about_others_at', u.about_others_at, 'after', 1) from public.users u where u.id = p $$;
\endif

\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create function pg_temp.has(p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$ insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create function pg_temp.change(n int, k int, o int) returns text language plpgsql as $$ begin
  perform set_config('test.me', case when n = 0 then '' else public.u(n)::text end, true);
  return public.change_family(k, o)::text;
exception when others then return sqlstate; end $$;
create function pg_temp.now(n int) returns text language sql volatile as $$ select concat_ws(',', about_kids, about_others) from public.users where id = public.u(n) $$;
create function pg_temp.kept(n int) returns text language sql volatile as $$
  select coalesce(string_agg(format('%s,%s>%s,%s', kids_was, others_was, kids, others), ' ' order by id), '') from public.family_changes where user_id = public.u(n) $$;
insert into public.users values
  (public.u(1), 2, 1, now() - interval '2 days', now() - interval '1 day'), (public.u(2), null, null, null, null), (public.u(3), 2, null, now() - interval '9 days', null), (public.u(4), 2, null, now(), null);
do $t$ declare v jsonb; begin
  perform pg_temp.has('the same numbers: saved, nothing kept', pg_temp.change(1, 2, 1) = 'true' and pg_temp.kept(1) = '');
  perform pg_temp.has('changed: her row follows', pg_temp.change(1, 0, 0) = 'true' and pg_temp.now(1) = '0,0', pg_temp.now(1));
  perform pg_temp.has('and the old ones are kept beside the new', pg_temp.kept(1) = '2,1>0,0', pg_temp.kept(1));
  perform pg_temp.has('with when she had said them', (select was_at < now() - interval '23 hours' and at >= now() - interval '1 minute' from public.family_changes where user_id = public.u(1)));
  perform pg_temp.has('sent twice: one row', pg_temp.change(1, 0, 0) = 'true' and pg_temp.kept(1) = '2,1>0,0');
  perform pg_temp.has('changed again: both changes stay', pg_temp.change(1, 1, 0) = 'true' and pg_temp.kept(1) = '2,1>0,0 0,0>1,0', pg_temp.kept(1));
  perform pg_temp.has('a first answer is no change', pg_temp.change(2, 1, 2) = 'true' and pg_temp.now(2) = '1,2' and pg_temp.kept(2) = '');
  perform pg_temp.has('only the other people were missing: no change', pg_temp.change(3, 2, 1) = 'true' and pg_temp.now(3) = '2,1' and pg_temp.kept(3) = '');
  perform pg_temp.has('the kids are another number: a change', pg_temp.change(4, 1, 1) = 'true' and pg_temp.kept(4) = '2,>1,1', pg_temp.kept(4));
  perform pg_temp.has('odd numbers are refused', pg_temp.change(1, 21, 0) = '22023' and pg_temp.change(1, null, 0) = '22023' and pg_temp.change(1, 0, -1) = '22023' and pg_temp.now(1) = '1,0');
  perform pg_temp.has('nobody signed in', pg_temp.change(0, 1, 1) = '42501');
  perform pg_temp.has('an account that is gone', pg_temp.change(9, 1, 1) = 'false');
  v := public.admin_user_dossier(public.u(1));
  perform pg_temp.has('the team''s page has them, oldest first', v #>> '{family_changes,0,kids_was}' = '2' and v #>> '{family_changes,1,kids}' = '1' and v ->> 'after' = '1' and v ? 'about_others_at', v::text);
  perform pg_temp.has('never changed: null there', public.admin_user_dossier(public.u(2)) -> 'family_changes' = 'null'::jsonb);
  perform pg_temp.has('patched once', (select length(d) - length(replace(d, '''family_changes''', '')) = length('''family_changes''') from pg_get_functiondef('public.admin_user_dossier'::regproc) d));
  perform pg_temp.has('closed to the browser', not has_table_privilege('authenticated', 'public.family_changes', 'select, insert, update, delete') and not has_table_privilege('anon', 'public.family_changes', 'select') and has_table_privilege('service_role', 'public.family_changes', 'select'));
  perform pg_temp.has('only signed in may call it', not has_function_privilege('anon', 'public.change_family(integer, integer)', 'execute') and has_function_privilege('authenticated', 'public.change_family(integer, integer)', 'execute'));
  -- The way back, as written in the migration.
  execute $b$do $x$ declare d text := pg_get_functiondef('public.admin_user_dossier'::regproc); begin execute regexp_replace(d, ', ''family_changes'', \(select jsonb_agg.*? where f\.user_id = u\.id\)', ''); end $x$$b$;
  v := public.admin_user_dossier(public.u(1));
  perform pg_temp.has('the way back leaves the page as it was', not v ? 'family_changes' and v ->> 'after' = '1' and v ? 'about_others_at', v::text);
end $t$;
select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ': ' || coalesce(detail, '') end from results;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' from results;
do $$ begin if exists (select 1 from results where not ok) then raise exception 'some failed'; end if; end $$;
\endif
