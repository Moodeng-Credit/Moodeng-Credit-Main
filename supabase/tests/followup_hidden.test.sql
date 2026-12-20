-- Checks for migration 20261220250000_followup_hidden.sql (people taken off the follow-up helper's lists, and team
-- notes on her cards). Throwaway database only. Run from the repository root (one check reads the migration file).
--
--   createdb fhd
--   psql -d fhd -f supabase/tests/followup_board.test.sql                          -- stand-ins (no run_tests)
--   psql -d fhd -f supabase/migrations/20261220030000_followup_board.sql
--   psql -d fhd -f supabase/migrations/20261220150000_followup_contract.sql
--   psql -d fhd -v stand_ins=1 -f supabase/tests/followup_call_today.test.sql      -- call_outcomes + the old rule
--   psql -d fhd -f supabase/migrations/20261220220000_followup_call_today.sql
--   psql -d fhd -v stand_ins=1 -f supabase/tests/followup_hidden.test.sql          -- a small call_queue_list()
--   psql -d fhd -f supabase/migrations/20261220250000_followup_hidden.sql
--   psql -d fhd -f supabase/migrations/20261220250000_followup_hidden.sql          -- again
--   psql -d fhd -v run_tests=1 -f supabase/tests/followup_hidden.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up.

\if :{?stand_ins}
-- What 20261220200000_call_queue.sql gives: call_queue_list(), here with rows from a small table instead of the real
-- queue. Same answers: not allowed = {allowed:false, on:false, rows:[]}; else {allowed, on, rows, over_30}. 'who' is
-- the caller it saw, so the tests can prove the sign-in reaches it through followup_call_list().
create table if not exists public.call_rows_stand_in (n integer primary key, user_id uuid not null, loan_id uuid not null);
create or replace function public.call_queue_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_private.call_page_allowed() then return jsonb_build_object('allowed', false, 'on', false, 'rows', '[]'::jsonb); end if;
  return jsonb_build_object('allowed', true, 'on', true, 'over_30', 5, 'who', auth.uid(),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'loan_id', r.loan_id, 'kind', 'silent') order by r.n)
                      from public.call_rows_stand_in r), '[]'::jsonb));
end;
$$;
revoke all on function public.call_queue_list() from public, anon;
grant execute on function public.call_queue_list() to authenticated;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when n is null then '' else pg_temp.u(n)::text end, false) $$;
create or replace function pg_temp.person(n int, p_name text) returns void language sql as $$
  insert into public.users (id, username, display_name, facebook_name, whatsapp_number, whatsapp_verified_at, email, wallet_address)
  values (pg_temp.u(n), 'user' || n, p_name, p_name, '6391700000' || lpad(n::text, 2, '0'), now(), 'user' || n || '@example.com', '0xabc' || n) $$;
-- The names on one of her lists ('overdue', 'due_soon', 'new_funded') in a board.
create or replace function pg_temp.names(b jsonb, p_list text) returns text[] language sql as $$
  select coalesce(array_agg(e->>'full_name' order by e->>'full_name'), '{}') from jsonb_array_elements(b->p_list) e $$;
create or replace function pg_temp.on_any(b jsonb, p_name text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements((b->'overdue') || (b->'due_soon') || (b->'new_funded')) e where e->>'full_name' = p_name) $$;
create or replace function pg_temp.row_of(b jsonb, p_list text, p_name text) returns jsonb language sql as $$
  select e from jsonb_array_elements(b->p_list) e where e->>'full_name' = p_name limit 1 $$;
create or replace function pg_temp.mine() returns jsonb language sql as $$
  select public.my_followup_board() $$;
create or replace function pg_temp.admin_view() returns jsonb language sql as $$
  select public.admin_followup_board('user1') $$;
create or replace function pg_temp.calls_for(n int) returns jsonb language plpgsql as $$
begin
  perform pg_temp.as_user(n);
  return public.followup_call_list();
end $$;
create or replace function pg_temp.call_users(j jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((r->>'user_id')::uuid order by n), '{}') from jsonb_array_elements(j->'rows') with ordinality x(r, n) $$;

-- The helper (1), someone with no row (2), an admin (90).
-- Ana (11): one loan overdue and one just funded, due in 5 days: on all three lists. Ben (12) overdue, Cora (13) due soon.
select pg_temp.person(1, 'Helper Hana');
select pg_temp.person(2, 'Nobody Special');
select pg_temp.person(90, 'Team Admin');
insert into public.admins (user_id) values (pg_temp.u(90));
insert into app_private.followup_helpers (user_id, since, note) values (pg_temp.u(1), now() - interval '5 days', 'test');
select pg_temp.person(11, 'Ana Everywhere');
select pg_temp.person(12, 'Ben Late');
select pg_temp.person(13, 'Cora Soon');
insert into public.loans (borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount,
  due_date, due_timezone, funded_at)
values (pg_temp.u(11), 'Lent', 'Unpaid', 15, 16.5, 0, now() - interval '4 days', 'Asia/Manila', now() - interval '30 days'),
       (pg_temp.u(11), 'Lent', 'Unpaid', 20, 22, 0, now() + interval '5 days', 'Asia/Manila', now() - interval '2 days'),
       (pg_temp.u(12), 'Lent', 'Unpaid', 20, 22, 0, now() - interval '6 days', 'Asia/Manila', now() - interval '30 days'),
       (pg_temp.u(13), 'Lent', 'Unpaid', 15, 16.5, 0, now() + interval '4 days', 'Asia/Manila', now() - interval '25 days');
-- The "Call today" rows: Ben, Ana, Cora (in that order).
insert into public.call_rows_stand_in (n, user_id, loan_id)
select 1, pg_temp.u(12), (select id from public.loans where borrower_user_id = pg_temp.u(12) limit 1)
union all select 2, pg_temp.u(11), (select id from public.loans where borrower_user_id = pg_temp.u(11) order by due_date limit 1)
union all select 3, pg_temp.u(13), (select id from public.loans where borrower_user_id = pg_temp.u(13) limit 1);

-- 1. Before anything is hidden.
select pg_temp.as_user(1);
select pg_temp.check('before: Ana is on all three of her lists',
  'Ana Everywhere' = any(pg_temp.names(pg_temp.mine(), 'overdue')) and 'Ana Everywhere' = any(pg_temp.names(pg_temp.mine(), 'due_soon'))
  and 'Ana Everywhere' = any(pg_temp.names(pg_temp.mine(), 'new_funded')));
select pg_temp.check('before: no team notes, team_note is null on every row',
  (select bool_and(e ? 'team_note' and e->'team_note' = 'null'::jsonb)
   from jsonb_array_elements((pg_temp.mine()->'overdue') || (pg_temp.mine()->'due_soon') || (pg_temp.mine()->'new_funded')) e));

-- 2. Hide Ana.
insert into app_private.followup_hidden (user_id, note) values (pg_temp.u(11), 'made-up reason');
select pg_temp.check('a hidden person is on none of her three lists', not pg_temp.on_any(pg_temp.mine(), 'Ana Everywhere'));
select pg_temp.check('other people are unaffected',
  pg_temp.names(pg_temp.mine(), 'overdue') = array['Ben Late'] and pg_temp.names(pg_temp.mine(), 'due_soon') = array['Cora Soon']
  and pg_temp.names(pg_temp.mine(), 'new_funded') = '{}');
select pg_temp.check('her counts, pay, log and contract still load',
  (select b->>'allowed' = 'true' and b ? 'done' and b->'done' ? 'this_month' and jsonb_typeof(b->'pay'->'this_month') = 'object'
          and jsonb_typeof(b->'log') = 'array' and b ? 'contract' from (select pg_temp.mine() as b) x));
select pg_temp.as_user(90);
select pg_temp.check('the admin''s read-only view of her board does not show the hidden person either',
  not pg_temp.on_any(pg_temp.admin_view(), 'Ana Everywhere') and pg_temp.on_any(pg_temp.admin_view(), 'Ben Late'));
select pg_temp.as_user(1);
do $$
begin
  perform public.log_followup_contact(md5(pg_temp.u(11)::text || 'followup'), 'call', 'overdue');
  perform pg_temp.check('she cannot log a contact for a hidden person', false);
exception when others then
  perform pg_temp.check('she cannot log a contact for a hidden person', sqlerrm = 'not on your lists', sqlerrm);
end $$;

-- 3. Her "Calls" tab.
select pg_temp.check('helper: the hidden person''s call row is dropped, the order and other keys are kept',
  (select pg_temp.call_users(j) = array[pg_temp.u(12), pg_temp.u(13)] and j->>'allowed' = 'true' and j->>'on' = 'true'
          and (j->>'over_30')::int = 5 from (select pg_temp.calls_for(1) as j) x));
select pg_temp.check('call_queue_list() still sees who is asking through followup_call_list()',
  (pg_temp.calls_for(1))->>'who' = pg_temp.u(1)::text);
select pg_temp.check('admin: every row, as call_queue_list() gives it',
  (select pg_temp.call_users(j) = array[pg_temp.u(12), pg_temp.u(11), pg_temp.u(13)] and j->>'who' = pg_temp.u(90)::text
   from (select pg_temp.calls_for(90) as j) x));
select pg_temp.check('someone who is not a helper: the not-allowed answer',
  pg_temp.calls_for(2) = jsonb_build_object('allowed', false, 'on', false, 'rows', '[]'::jsonb));
select pg_temp.check('signed out: the not-allowed answer',
  pg_temp.calls_for(null) = jsonb_build_object('allowed', false, 'on', false, 'rows', '[]'::jsonb));
select pg_temp.check('anon cannot call followup_call_list, signed-in app users can',
  not has_function_privilege('anon', 'public.followup_call_list()', 'execute')
  and has_function_privilege('authenticated', 'public.followup_call_list()', 'execute'));

-- 4. Show her again.
delete from app_private.followup_hidden where user_id = pg_temp.u(11);
select pg_temp.as_user(1);
select pg_temp.check('un-hidden: back on all three lists',
  'Ana Everywhere' = any(pg_temp.names(pg_temp.mine(), 'overdue')) and 'Ana Everywhere' = any(pg_temp.names(pg_temp.mine(), 'due_soon'))
  and 'Ana Everywhere' = any(pg_temp.names(pg_temp.mine(), 'new_funded')));
select pg_temp.check('un-hidden: back on her Calls tab', pg_temp.call_users(pg_temp.calls_for(1)) = array[pg_temp.u(12), pg_temp.u(11), pg_temp.u(13)]);

-- 5. Team notes.
insert into app_private.followup_team_notes (user_id, note) values (pg_temp.u(12), '  Refuses to pay. The team already talked to him.  ');
select pg_temp.as_user(1);
select pg_temp.check('a team note shows on that person''s row, trimmed',
  pg_temp.row_of(pg_temp.mine(), 'overdue', 'Ben Late')->>'team_note' = 'Refuses to pay. The team already talked to him.');
select pg_temp.check('the person with a note stays on her list', 'Ben Late' = any(pg_temp.names(pg_temp.mine(), 'overdue')));
select pg_temp.check('other people''s team_note is null',
  pg_temp.row_of(pg_temp.mine(), 'due_soon', 'Cora Soon')->'team_note' = 'null'::jsonb
  and pg_temp.row_of(pg_temp.mine(), 'overdue', 'Ana Everywhere')->'team_note' = 'null'::jsonb);
select pg_temp.as_user(90);
select pg_temp.check('the note shows in the admin''s view of her board too',
  pg_temp.row_of(pg_temp.admin_view(), 'overdue', 'Ben Late')->>'team_note' = 'Refuses to pay. The team already talked to him.');
insert into app_private.followup_team_notes (user_id, note) values (pg_temp.u(12), 'Asked for more days, no reply since.')
on conflict (user_id) do update set note = excluded.note, updated_at = now();
select pg_temp.as_user(1);
select pg_temp.check('changing the note: the new text shows',
  pg_temp.row_of(pg_temp.mine(), 'overdue', 'Ben Late')->>'team_note' = 'Asked for more days, no reply since.');
insert into app_private.followup_team_notes (user_id, note) values (pg_temp.u(11), 'On all lists, with a note');
select pg_temp.check('a note on someone on two lists shows on both rows',
  pg_temp.row_of(pg_temp.mine(), 'overdue', 'Ana Everywhere')->>'team_note' = 'On all lists, with a note'
  and pg_temp.row_of(pg_temp.mine(), 'new_funded', 'Ana Everywhere')->>'team_note' = 'On all lists, with a note');
insert into app_private.followup_hidden (user_id) values (pg_temp.u(11));
select pg_temp.check('a hidden person with a note is still hidden', not pg_temp.on_any(pg_temp.mine(), 'Ana Everywhere'));
delete from app_private.followup_hidden where user_id = pg_temp.u(11);
delete from app_private.followup_team_notes where user_id = pg_temp.u(12);
select pg_temp.check('removing the note: null again',
  pg_temp.row_of(pg_temp.mine(), 'overdue', 'Ben Late')->'team_note' = 'null'::jsonb);
do $$
declare v_bad text;
begin
  foreach v_bad in array array['', '   ', repeat('x', 301)] loop
    begin
      insert into app_private.followup_team_notes (user_id, note) values (pg_temp.u(13), v_bad);
      perform pg_temp.check('an empty or too long note is refused (' || char_length(v_bad) || ' chars)', false);
    exception when check_violation then
      perform pg_temp.check('an empty or too long note is refused (' || char_length(v_bad) || ' chars)', true);
    end;
  end loop;
  begin
    insert into app_private.followup_hidden (user_id, note) values (pg_temp.u(13), repeat('x', 301));
    perform pg_temp.check('a hidden-person note over 300 characters is refused', false);
  exception when check_violation then
    perform pg_temp.check('a hidden-person note over 300 characters is refused', true);
  end;
end $$;
insert into app_private.followup_team_notes (user_id, note) values (pg_temp.u(13), repeat('x', 300));
select pg_temp.check('a 300-character note is fine',
  char_length(pg_temp.row_of(pg_temp.mine(), 'due_soon', 'Cora Soon')->>'team_note') = 300);

-- 6. Nobody in the app can read or write the two tables.
select pg_temp.check('app users cannot read or write the hidden list or the notes',
  not has_table_privilege('authenticated', 'app_private.followup_hidden', 'select')
  and not has_table_privilege('authenticated', 'app_private.followup_hidden', 'insert')
  and not has_table_privilege('authenticated', 'app_private.followup_hidden', 'delete')
  and not has_table_privilege('anon', 'app_private.followup_hidden', 'select')
  and not has_table_privilege('authenticated', 'app_private.followup_team_notes', 'select')
  and not has_table_privilege('authenticated', 'app_private.followup_team_notes', 'insert')
  and not has_table_privilege('authenticated', 'app_private.followup_team_notes', 'update')
  and not has_table_privilege('anon', 'app_private.followup_team_notes', 'select'));
select pg_temp.check('both tables: row security on, no policies',
  (select bool_and(c.relrowsecurity) from pg_class c where c.oid in ('app_private.followup_hidden'::regclass, 'app_private.followup_team_notes'::regclass))
  and not exists (select 1 from pg_policies where schemaname = 'app_private' and tablename in ('followup_hidden', 'followup_team_notes')));
select pg_temp.check('app users cannot call the list rules directly',
  not has_function_privilege('authenticated', 'app_private.followup_open_loans(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.followup_board_for(uuid)', 'execute'));

-- 7. A deleted account leaves nothing behind (someone with no loans).
select pg_temp.person(30, 'Gone Soon');
insert into app_private.followup_hidden (user_id) values (pg_temp.u(30));
insert into app_private.followup_team_notes (user_id, note) values (pg_temp.u(30), 'made up');
delete from public.users where id = pg_temp.u(30);
select pg_temp.check('deleting the user removes their hidden row and their note',
  not exists (select 1 from app_private.followup_hidden where user_id = pg_temp.u(30))
  and not exists (select 1 from app_private.followup_team_notes where user_id = pg_temp.u(30)));

-- 8. Ran twice: one of each.
select pg_temp.check('one followup_open_loans, one followup_board_for, one followup_call_list',
  (select count(*) = 1 from pg_proc where proname = 'followup_open_loans')
  and (select count(*) = 1 from pg_proc where proname = 'followup_board_for')
  and (select count(*) = 1 from pg_proc where proname = 'followup_call_list'));

-- 9. The wrong-order guard (the migration's own first block, read from the file).
\set guard `sed -n '/^do \$\$/,/^end \$\$;/p' supabase/migrations/20261220250000_followup_hidden.sql`
select set_config('t.guard', :'guard', false) is not null as guard_loaded \gset
do $$
begin
  alter function public.call_queue_list() rename to call_queue_list_away;
  begin
    execute current_setting('t.guard');
    perform pg_temp.check('the guard stops with a plain message when call_queue_list is missing', false);
  exception when others then
    perform pg_temp.check('the guard stops with a plain message when call_queue_list is missing',
      sqlerrm = 'Apply 20261220030000_followup_board.sql and 20261220200000_call_queue.sql first', sqlerrm);
  end;
  alter function public.call_queue_list_away() rename to call_queue_list;
end $$;
do $$ begin execute current_setting('t.guard'); end $$;
select pg_temp.check('the guard passes when everything is there', true);

select * from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\endif
