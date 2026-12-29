-- Tests for 20261229190000_spending_account_lock.sql. Run with spending_account_lock.sh. Made-up people only.
begin;
create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got, 'null') || ', want ' || coalesce(p_want, 'null')) $$;
/* What pressing yes or no does: 'saved', or what it says. Undone after. */
create function pg_temp.press(n int, p_decision text, p_by int) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('test.uid', pg_temp.u(p_by)::text, true);
  begin
    perform public.decide_pre_screening(pg_temp.u(1000 + n), p_decision, null);
    select team_decision into v from public.pre_screenings where id = pg_temp.u(1000 + n);
    raise exception using errcode = 'P0099', message = v;
  exception when sqlstate 'P0099' then return 'saved ' || sqlerrm; when others then return sqlerrm; end;
end $$;

insert into public.users (id, username) select pg_temp.u(n), 'sample' || n from generate_series(1, 9) n;
insert into public.pre_screenings (id, user_id, status) select pg_temp.u(1000 + n), case when n < 5 then pg_temp.u(n) end, 'graded' from generate_series(1, 5) n;
insert into public.document_scans (user_id, doc_type, created_at) select pg_temp.u(n), 'bank_statement', now() - interval '1 hour' from generate_series(1, 3) n;
insert into public.spending_seen (user_id, seen, words, checked_at) values
  (pg_temp.u(1), false, 'x', now()), (pg_temp.u(2), true, 'y', now()), (pg_temp.u(3), true, 'z', now() - interval '2 hours');
insert into public.telegram_bot_settings (key, value) values ('spending_first', 'off'), ('spending_exception_by', ' ' || pg_temp.u(9) || ', ' || pg_temp.u(8)) on conflict (key) do update set value = excluded.value;

select pg_temp.is('switch off: as before', pg_temp.press(1, 'good', 7), 'saved good');
update public.telegram_bot_settings set value = 'on' where key = 'spending_first';
select pg_temp.is('not seen: locked', pg_temp.press(1, 'good', 7), 'spending account not seen');
select pg_temp.is('not seen: a no still works', pg_temp.press(1, 'not_fit', 7), 'saved not_fit');
select pg_temp.is('not seen: the exception', pg_temp.press(1, 'good', 9), 'saved good');
select pg_temp.is('the second one on the list too', pg_temp.press(1, 'good', 8), 'saved good');
select pg_temp.is('seen: works', pg_temp.press(2, 'good', 7), 'saved good');
select pg_temp.is('a newer paper is not looked at yet: locked', pg_temp.press(3, 'good', 7), 'spending account not seen');
select pg_temp.is('no history at all: locked', pg_temp.press(4, 'good', 7), 'spending account not seen');
select pg_temp.is('no account yet: as before', pg_temp.press(5, 'good', 7), 'saved good');
update public.pre_screenings set team_decision = 'good' where user_id = pg_temp.u(1);
select pg_temp.is('had their yes already: nothing changes', pg_temp.press(1, 'good', 7), 'saved good');
update public.pre_screenings set team_decision = null;

insert into public.paper_passes (user_id, given_by, ends_at) values (pg_temp.u(1), pg_temp.u(7), now() + interval '1 day');
select pg_temp.is('a pass from anybody else does not open it', app_private.spending_state(pg_temp.u(1)) ->> 'state', 'missing');
insert into public.paper_passes (user_id, given_by, ends_at) values (pg_temp.u(1), pg_temp.u(9), now() + interval '1 day');
select pg_temp.is('a pass from who may does', app_private.spending_state(pg_temp.u(1)) ->> 'state', 'seen');

select set_config('test.uid', pg_temp.u(9)::text, true);
select pg_temp.is('the button asks: yes', public.may_skip_spending()::text, 'true');
select set_config('test.uid', pg_temp.u(7)::text, true);
select pg_temp.is('the button asks: no', public.may_skip_spending()::text, 'false');
select set_config('test.uid', '', true);
select pg_temp.is('nobody signed in', app_private.may_skip_spending(auth.uid())::text, 'false');
update public.telegram_bot_settings set value = '' where key = 'spending_exception_by';
select pg_temp.is('an empty list: nobody', pg_temp.press(4, 'good', 9), 'spending account not seen');
select pg_temp.is('outside: may not ask', has_function_privilege('anon', 'public.may_skip_spending()', 'execute')::text || has_function_privilege('authenticated', 'app_private.may_skip_spending(uuid)', 'execute')::text, 'falsefalse');
select 'FAIL ' || name || ': ' || detail from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed (no yes for a call without it)' from results;
rollback;
