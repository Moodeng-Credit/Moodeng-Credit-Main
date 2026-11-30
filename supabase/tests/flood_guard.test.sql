-- Behaviour tests for migration 20261130170500_flood_guard.sql: per-account caps (silent drop), key whitelists,
-- size caps, the retention sweep, the size report and the once-a-day alarm claim.
--
-- Run against a THROWAWAY Postgres only (never production), e.g. PGlite or:
--   createdb fgtest
--   psql -d fgtest -f supabase/tests/base_lessons.test.sql          -- stand-ins (roles, users, loans, settings)
--   psql -d fgtest -f supabase/tests/flood_guard.test.sql           -- more stand-ins (the other tables)
--   psql -d fgtest -f supabase/migrations/20261130110000_base_lessons.sql
--   psql -d fgtest -f supabase/migrations/20260508120000_add_wallet_provider_and_tour_events.sql
--   psql -d fgtest -f supabase/migrations/20261013120000_messenger_chat_opened_by_code.sql
--   psql -d fgtest -f supabase/migrations/20261128093000_prescreen_save_as_you_go.sql
--   psql -d fgtest -f supabase/migrations/20261130170500_flood_guard.sql   (twice, to prove that is safe)
--   psql -d fgtest -v run_tests=1 -f supabase/tests/flood_guard.test.sql
--
-- Expected final line: "N/N passed". Every person here is made up (numbered ids).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.as_user(n int) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', case when n is null then '' else pg_temp.u(n)::text end, false); end $$;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.try_sql(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate; end $$;
-- the biggest finish event the function accepts: 40 wrong picks, 40 answers, 12 panels, all at their longest
create or replace function pg_temp.big_finish(p_kind text, p_where text) returns jsonb language sql as $$
  select jsonb_build_object('action', 'finish', 'kind', p_kind, 'where', p_where, 'app', 'GCrypto', 'lang', 'fil',
    'device', md5(random()::text) || left(md5(random()::text), 8), 'seconds', 86400, 'check_tries', 999, 'read_again', 999, 'tap_version', true,
    -- random letters, so the stored row is as big as it gets (repeated letters would compress)
    'wrong', (select jsonb_agg(jsonb_build_object('net', left(md5(random()::text), 24), 'at', left(md5(random()::text), 24))) from generate_series(1, 40)),
    'answers', (select jsonb_agg(jsonb_build_object('q', 1 + i % 3, 'pick', left(md5(random()::text), 24), 'ok', false)) from generate_series(1, 40) i),
    'panels', (select jsonb_agg(jsonb_build_object('i', i, 'ms', 3600000)) from generate_series(0, 11) i)) $$;

insert into public.users (id, market) select pg_temp.u(n), 'PH' from generate_series(1, 20) n on conflict (id) do nothing;
update public.telegram_bot_settings set value = '{"mode":"on"}' where key = 'base_lessons';

-- ════ A. grants, definer, settings ════════════════════════════════════════════════════════════════════════
select pg_temp.check('anon / authenticated cannot run the report, the claim, the sweep or the counter',
  not has_function_privilege('anon', 'public.db_size_report(boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.db_size_report(boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.db_size_alarm_claim(text)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.flood_guard_sweep()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.flood_guard_take(uuid, text, integer, integer)', 'execute')
  and not has_function_privilege('anon', 'app_private.flood_guard_take(uuid, text, integer, integer)', 'execute'));
select pg_temp.check('service_role can run the report and the claim',
  has_function_privilege('service_role', 'public.db_size_report(boolean)', 'execute')
  and has_function_privilege('service_role', 'public.db_size_alarm_claim(text)', 'execute'));
select pg_temp.check('no client can read the counters',
  not has_table_privilege('authenticated', 'app_private.flood_guard_counters', 'select')
  and not has_table_privilege('anon', 'app_private.flood_guard_counters', 'select'));
select pg_temp.check('every flood guard function is SECURITY DEFINER with an empty search_path',
  (select count(*) = 9 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
   from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where (s.nspname = 'app_private' and (p.proname like 'fg\_%' or p.proname in ('flood_guard_take', 'flood_guard_sweep')))
      or (s.nspname = 'public' and p.proname in ('db_size_report', 'db_size_alarm_claim'))),
  (select string_agg(p.proname, ' ') from pg_proc p where p.proname like 'fg\_%' or p.proname like 'flood_guard%' or p.proname like 'db_size%'));
select pg_temp.check('triggers are on all five tables',
  (select count(*) = 5 from pg_trigger t where not t.tgisinternal and t.tgname in ('flood_guard', 'flood_guard_drafts')),
  (select string_agg(tgrelid::regclass::text, ' ') from pg_trigger where tgname like 'flood_guard%'));
select pg_temp.check('db_size_alarm setting inserted with the defaults',
  (select value::jsonb = '{"enabled":true,"warn_mb":350,"urgent_mb":425}'::jsonb from public.telegram_bot_settings where key = 'db_size_alarm'));

-- ════ B. base_lesson_event ═════════════════════════════════════════════════════════════════════════════════
-- B1. 1,000 calls in one minute from one signed-in borrower (biggest payloads): the function's own 30-a-minute
--     refusal stands; at most 30 rows.
set role authenticated;
select pg_temp.as_user(1);
create temp table b1 (i int, st text);
do $$ begin for i in 1..1000 loop
  insert into b1 values (i, pg_temp.try_sql('select public.base_lesson_event(' || quote_literal(pg_temp.big_finish('pinball', 'play')::text) || '::jsonb)'));
end loop; end $$;
reset role;
select pg_temp.check('B1: 1,000 calls in a minute as authenticated -> 30 rows (the rest refused by the function, 53400)',
  (select count(*) from public.base_lesson_attempts where user_id = pg_temp.u(1)) = 30
  and (select count(*) from b1 where st = 'ok') = 30 and (select count(*) from b1 where st = '53400') = 970,
  (select string_agg(distinct st, ',') from b1));
-- B2. the same account over many "minutes" (both minute windows reset every 25 calls): the new daily cap holds
create temp table b2 (i int, r jsonb, st text);
do $$
declare v jsonb;
begin
  perform pg_temp.as_user(1);
  for i in 1..1000 loop
    if i % 25 = 1 then
      update public.base_lesson_progress set rl_window = null, rl_count = 0 where user_id = pg_temp.u(1);
      update app_private.flood_guard_counters set minute_at = now() - interval '2 minutes' where subject = pg_temp.u(1);
    end if;
    begin
      v := public.base_lesson_event(pg_temp.big_finish('pinball', 'play'));
      insert into b2 values (i, v, 'ok');
    exception when others then
      insert into b2 values (i, null, sqlstate);
    end;
  end loop;
end $$;
create temp table b_stats as
  select count(*) as n, coalesce(sum(pg_column_size(a.*)), 0) as bytes, coalesce(max(pg_column_size(a.*)), 0) as max_row
  from public.base_lesson_attempts a where a.user_id = pg_temp.u(1);
select pg_temp.check('B2: 1,000 more calls the same day -> rows stop at the daily cap of 150; no call errors',
  (select n = 150 from b_stats) and not exists (select 1 from b2 where st <> 'ok'),
  (select n || ' rows; errors ' || (select count(*) from b2 where st <> 'ok') from b_stats));
select pg_temp.check('B2: past the cap the call answers quietly (no attempt id, no error)',
  (select bool_and(r ? 'status' and (r ->> 'attempt_id') is null) from b2 where i > 200));
select pg_temp.check('B2: bytes stay under the cap (150 rows x the biggest row, a row <= 8 KB)',
  (select max_row <= 8192 and bytes <= 150 * max_row from b_stats),
  (select 'max row ' || max_row || ' B, total ' || bytes || ' B' from b_stats));
select pg_temp.check('B2: the counter knows how many were dropped',
  (select day_n = 150 and dropped = 880 from app_private.flood_guard_counters where subject = pg_temp.u(1) and bucket = 'base_lesson_attempts'),
  (select day_n || '/' || dropped from app_private.flood_guard_counters where subject = pg_temp.u(1) and bucket = 'base_lesson_attempts'));
-- B3. a capped finish still moves progress (the log row is dropped, never the state change)
select pg_temp.as_user(1);
update public.base_lesson_progress set rl_window = null, rl_count = 0 where user_id = pg_temp.u(1);
select public.base_lesson_event('{"action":"finish","kind":"lesson","where":"cashout"}');
select pg_temp.check('B3: over the cap, a lesson finish still sets lesson_passed_at (cash-out is not blocked)',
  (select lesson_passed_at is not null from public.base_lesson_progress where user_id = pg_temp.u(1))
  and (select count(*) = 150 from public.base_lesson_attempts where user_id = pg_temp.u(1)));
-- B4. another account is unaffected
set role authenticated;
select pg_temp.as_user(2);
select pg_temp.check('B4: a second account still saves (as authenticated)',
  (public.base_lesson_event('{"action":"start","kind":"lesson","where":"cashout"}') ->> 'attempt_id') is not null);
-- B5. whitelist: extra keys inside the arrays are not stored
select pg_temp.check('B5: the event with extra keys inside wrong / answers / panels is accepted',
  (public.base_lesson_event('{"action":"finish","kind":"pinball","where":"play","wrong":[{"net":"Solana","at":"lane","note":"free text here"}],"answers":[{"q":1,"pick":"Base","ok":true,"why":"because"}],"panels":[{"i":0,"ms":10,"x":"y"}]}') ->> 'attempt_id') is not null);
reset role;
select pg_temp.check('B5: ... stored with their own keys only',
  (select wrong = '[{"net":"Solana","at":"lane"}]'::jsonb and answers = '[{"q":1,"pick":"Base","ok":true}]'::jsonb and panels = '[{"i":0,"ms":10}]'::jsonb
   from public.base_lesson_attempts where user_id = pg_temp.u(2) and kind = 'pinball'),
  (select (wrong || answers || panels)::text from public.base_lesson_attempts where user_id = pg_temp.u(2) and kind = 'pinball'));

-- ════ C. guided_tour_events (direct insert from the app) ══════════════════════════════════════════════════
set role authenticated;
select pg_temp.as_user(3);
create temp table c1 (i int, st text);
do $$ begin for i in 1..1000 loop
  insert into c1 values (i, pg_temp.try_sql(format(
    'insert into public.guided_tour_events (user_id, tour_id, event_type, shown_count, metadata) values (%L, %L, %L, %s, %L::jsonb)',
    pg_temp.u(3), 'borrower-onboarding-tour-v1', 'shown', i,
    jsonb_build_object('path', '/request-board', 'role', 'borrower', 'blob', repeat('x', 5000)))));
end loop; end $$;
reset role;
select pg_temp.check('C1: 1,000 direct inserts in a minute as authenticated -> 10 rows, no insert errors',
  (select count(*) from public.guided_tour_events where user_id = pg_temp.u(3)) = 10 and not exists (select 1 from c1 where st <> 'ok'),
  (select count(*) || ' rows' from public.guided_tour_events where user_id = pg_temp.u(3)));
select pg_temp.check('C1: metadata keeps path and role only (the 5 KB blob is gone)',
  (select bool_and(metadata = '{"path":"/request-board","role":"borrower"}'::jsonb) and max(pg_column_size(e.*)) < 300
   from public.guided_tour_events e where user_id = pg_temp.u(3)));
do $$ begin for i in 1..1000 loop
  if i % 8 = 1 then update app_private.flood_guard_counters set minute_at = now() - interval '2 minutes' where subject = pg_temp.u(3); end if;
  insert into public.guided_tour_events (user_id, tour_id, event_type, metadata) values (pg_temp.u(3), 'general-onboarding-tour-v1', 'completed', '{}');
end loop; end $$;
select pg_temp.check('C2: over many minutes the day stops at 60 rows',
  (select count(*) from public.guided_tour_events where user_id = pg_temp.u(3)) = 60,
  (select count(*)::text from public.guided_tour_events where user_id = pg_temp.u(3)));
set role authenticated;
select pg_temp.as_user(4);
select pg_temp.check('C3: junk tour ids and bad values are dropped or cleaned',
  pg_temp.try_sql(format('insert into public.guided_tour_events (user_id, tour_id, event_type, metadata) values (%L, %L, ''shown'', ''{}'')', pg_temp.u(4), repeat('t', 65))) = 'ok'
  and pg_temp.try_sql(format('insert into public.guided_tour_events (user_id, tour_id, event_type, metadata) values (%L, %L, ''shown'', ''{}'')', pg_temp.u(4), 'tour <script>')) = 'ok'
  and pg_temp.try_sql(format('insert into public.guided_tour_events (user_id, tour_id, event_type, shown_count, metadata) values (%L, ''lender-onboarding-tour-v1'', ''shown'', 99999, %L::jsonb)',
        pg_temp.u(4), '{"path":"/user/<b>x</b>","role":"Lender!","n":1}')) = 'ok');
reset role;
select pg_temp.check('C3: ... one row (the good id), bad path / role / count removed',
  (select count(*) = 1 and bool_and(metadata = '{}'::jsonb and shown_count is null) from public.guided_tour_events where user_id = pg_temp.u(4)));
select pg_temp.check('C4: RLS still refuses a row for someone else',
  (select pg_temp.try_sql(format('set local role authenticated; select set_config(''request.jwt.claim.sub'', %L, true); insert into public.guided_tour_events (user_id, tour_id, event_type) values (%L, ''x'', ''shown'')', pg_temp.u(5), pg_temp.u(6)))) <> 'ok');
reset role;

-- ════ D. pre_screening drafts (anon, by link) ═════════════════════════════════════════════════════════════
insert into public.pre_screenings (name, questions, status) values
  ('Test One', '[{"id":"q1","text":"Why?"},{"id":"q2","text":"How?"}]', 'open'),
  ('Test Two', '[{"id":"q1","text":"Why?"}]', 'open');
create temp table toks as select row_number() over (order by name) as n, token, id from public.pre_screenings;
grant select on toks to anon;
set role anon;
create temp table d1 (i int, st text);
do $$ declare t text := (select token from toks where n = 1); begin for i in 1..1000 loop
  insert into d1 values (i, pg_temp.try_sql(format('select public.pre_screening_save(%L, %L::jsonb)', t,
    jsonb_build_object('q', 'q' || (1 + i % 2), 'text', i || ':' || repeat('w', 600), 'first', repeat('f', 600), 'coach', repeat('c', 300)))));
end loop; end $$;
reset role;
select pg_temp.check('D1: 1,000 saves in a minute on one link as anon -> no errors, 30 rewrites, 970 skipped',
  not exists (select 1 from d1 where st <> 'ok')
  and (select minute_n = 30 and dropped = 970 from app_private.flood_guard_counters c join toks on toks.id = c.subject where toks.n = 1),
  (select minute_n || '/' || dropped from app_private.flood_guard_counters c join toks on toks.id = c.subject where toks.n = 1));
select pg_temp.check('D1: the row keeps its last saved draft (answer 30 is the last one stored)',
  (select split_part(draft_answers -> 'q1' ->> 'text', ':', 1) = '30' and split_part(draft_answers -> 'q2' ->> 'text', ':', 1) = '29' and length(draft_answers -> 'q1' ->> 'text') = 600
   from public.pre_screenings p join toks on toks.id = p.id where toks.n = 1),
  (select split_part(draft_answers -> 'q1' ->> 'text', ':', 1) || ' ' || split_part(draft_answers -> 'q2' ->> 'text', ':', 1) from public.pre_screenings p join toks on toks.id = p.id where toks.n = 1));
set role anon;
select pg_temp.check('D2: the other link saves normally',
  (select public.pre_screening_save(token, '{"q":"q1","text":"ok"}'::jsonb) ->> 'status' = 'saved' from toks where n = 2));
reset role;
select pg_temp.check('D2: ... and it is stored', (select draft_answers -> 'q1' ->> 'text' = 'ok' from public.pre_screenings p join toks on toks.id = p.id where toks.n = 2));
update public.pre_screenings p set draft_docs = jsonb_build_array(repeat('z', 140000)), draft_at = now() from toks where toks.id = p.id and toks.n = 2;
select pg_temp.check('D3: a draft over 128 KB is not written', (select draft_docs is null from public.pre_screenings p join toks on toks.id = p.id where toks.n = 2));
-- D4 (integration 2026-11-30): the income questions' card saves (draft_intake only) are the answers: their own
-- roomier bucket, 120 a minute per link (40 quick edits all land; the 121st in the minute is skipped)
alter table public.pre_screenings add column if not exists draft_intake jsonb not null default '{}'::jsonb;
do $$ declare i int; begin
  for i in 1..121 loop
    update public.pre_screenings p set draft_intake = jsonb_build_object('pay', i), draft_at = now() from toks where toks.id = p.id and toks.n = 2;
    if i = 40 then
      insert into results select 'D4a: 40 income-card saves in a minute all land (the 30 a minute cap of other drafts does not apply)',
        (select (draft_intake->>'pay')::int = 40 from public.pre_screenings p join toks on toks.id = p.id where toks.n = 2), null;
    end if;
  end loop;
end $$;
select pg_temp.check('D4b: past 120 in a minute the income-card save is skipped (the row keeps answer 120)',
  (select (draft_intake->>'pay')::int = 120 from public.pre_screenings p join toks on toks.id = p.id where toks.n = 2));
update public.pre_screenings p set status = 'sent', answers = '[{"q":"q1"}]' from toks where toks.id = p.id and toks.n = 1;
select pg_temp.check('D4: the final submit (status change) is never held back by the cap',
  (select status = 'sent' and answers = '[{"q":"q1"}]'::jsonb from public.pre_screenings p join toks on toks.id = p.id where toks.n = 1));

-- ════ E. messenger_handoff_attempts ═══════════════════════════════════════════════════════════════════════
insert into public.messenger_handoff_attempts (ok) select true from generate_series(1, 1000);
insert into public.contact_verification_codes (code, channel, expires_at) values ('MDNG-ABCD', 'messenger', now() + interval '1 hour');
set role anon;
select public.mark_messenger_chat_opened_by_code('MDNG-ABCD');
reset role;
select pg_temp.check('E: a capped ok row still marks the chat opened (state change kept)',
  (select chat_opened_at is not null from public.contact_verification_codes where code = 'MDNG-ABCD'));
insert into public.messenger_handoff_attempts (ok) select false from generate_series(1, 100);
select pg_temp.check('E: 1,000 ok rows in 10 minutes -> 60 logged; misses all logged (the lockout still counts them)',
  (select count(*) filter (where ok) = 60 and count(*) filter (where not ok) = 100 from public.messenger_handoff_attempts),
  (select count(*) filter (where ok) || '/' || count(*) filter (where not ok) from public.messenger_handoff_attempts));

-- ════ F. income_documents.files ═══════════════════════════════════════════════════════════════════════════
insert into public.income_documents (user_id, files)
select pg_temp.u(7), jsonb_agg(jsonb_build_object('path', pg_temp.u(7)::text || '/f' || i, 'name', 'p.jpg', 'mime', 'image/jpeg', 'size', 1000, 'junk', repeat('j', 9000)))
from generate_series(1, 10) i;
select pg_temp.check('F: files keep 6 entries of {path, name, mime, size}',
  (select jsonb_array_length(files) = 6 and files -> 0 = jsonb_build_object('path', pg_temp.u(7)::text || '/f1', 'name', 'p.jpg', 'mime', 'image/jpeg', 'size', 1000)
          and pg_column_size(files) < 2000 from public.income_documents where user_id = pg_temp.u(7)),
  (select files::text from public.income_documents where user_id = pg_temp.u(7)));

-- ════ G. retention sweep ══════════════════════════════════════════════════════════════════════════════════
alter table public.base_lesson_attempts disable trigger flood_guard;
insert into public.base_lesson_attempts (user_id, kind, shown_at, replay, started_at) values
  (pg_temp.u(9), 'lesson', 'cashout', false, now() - interval '400 days'),   -- their first: kept
  (pg_temp.u(9), 'toss', 'play', true, now() - interval '31 days'),          -- old replay: deleted
  (pg_temp.u(9), 'toss', 'play', true, now() - interval '29 days'),          -- recent replay: kept
  (pg_temp.u(9), 'pinball', 'cashout', false, now() - interval '200 days'),  -- old, inside loan A: kept
  (pg_temp.u(9), 'basket', 'repay', false, now() - interval '250 days'),     -- old, outside any loan: deleted
  (pg_temp.u(9), 'basket', 'repay', false, now() - interval '100 days');     -- recent: kept
alter table public.base_lesson_attempts enable trigger flood_guard;
insert into public.loans (id, borrower_user_id, created_at, repaid_at) values (gen_random_uuid(), pg_temp.u(9), now() - interval '210 days', now() - interval '190 days');
insert into public.guided_tour_events (user_id, tour_id, event_type, created_at) values (pg_temp.u(10), 'a', 'shown', now() - interval '181 days'), (pg_temp.u(10), 'b', 'shown', now() - interval '10 days');
insert into public.messenger_handoff_attempts (ok, attempted_at) values (false, now() - interval '31 days');
insert into public.credit_facility_access_attempts (ok, attempted_at) values (false, now() - interval '31 days'), (false, now());
insert into app_private.flood_guard_counters (subject, bucket, updated_at) values (pg_temp.u(11), 'x', now() - interval '4 days');
-- Final review 2026-11-30: by default the pre-release tables are NOT swept; db_size_alarm {"sweep": false} stops it all.
select pg_temp.check('G: flood_guard_sweep_existing is inserted off',
  (select value = 'off' from public.telegram_bot_settings where key = 'flood_guard_sweep_existing'));
create temp table sw0 as select app_private.flood_guard_sweep() as r;
select pg_temp.check('G: existing tables off: guided tour / handoff / facility rows untouched, new tables swept',
  (select r ->> 'existing_tables' = 'off' and not (r ? 'guided_tour_events') and not (r ? 'messenger_handoff_attempts')
          and not (r ? 'credit_facility_access_attempts') and (r ->> 'base_lesson_replays')::int = 1 and (r ->> 'base_lesson_outside_loans')::int = 1 and (r ->> 'flood_guard_counters')::int >= 1 from sw0)
  and (select count(*) = 2 from public.guided_tour_events where user_id = pg_temp.u(10))
  and (select count(*) = 2 from public.credit_facility_access_attempts),
  (select r::text from sw0));
update public.telegram_bot_settings set value = '{"enabled":false,"sweep":false,"warn_mb":350,"urgent_mb":425}' where key = 'db_size_alarm';
select pg_temp.check('G: sweep off: nothing is deleted at all',
  app_private.flood_guard_sweep() = '{"skipped":"sweep off"}'::jsonb
  and (select count(*) = 2 from public.guided_tour_events where user_id = pg_temp.u(10)));
update public.telegram_bot_settings set value = '{"enabled":true,"warn_mb":350,"urgent_mb":425}' where key = 'db_size_alarm';
update public.telegram_bot_settings set value = 'on' where key = 'flood_guard_sweep_existing';
create temp table sw as select app_private.flood_guard_sweep() as r;
select pg_temp.check('G: sweep reports counts per table',
  (select (r ->> 'base_lesson_replays')::int = 0 and (r ->> 'base_lesson_outside_loans')::int = 0 and (r ->> 'guided_tour_events')::int = 1
          and (r ->> 'messenger_handoff_attempts')::int = 1 and (r ->> 'credit_facility_access_attempts')::int = 1
          and (r ->> 'flood_guard_counters')::int >= 0 and not exists (select 1 from jsonb_object_keys(r) k where k like '%error') from sw),
  (select r::text from sw));
select pg_temp.check('G: base lessons kept = the first one, the recent replay, the one inside a loan, the recent one',
  (select array_agg(kind || ':' || replay order by started_at) = array['lesson:false', 'pinball:false', 'basket:false', 'toss:true']
   from public.base_lesson_attempts where user_id = pg_temp.u(9)),
  (select string_agg(kind || ':' || replay || ':' || extract(day from now() - started_at)::int, ' ' order by started_at) from public.base_lesson_attempts where user_id = pg_temp.u(9)));
select pg_temp.check('G: recent rows survive in the other tables',
  (select count(*) = 1 from public.guided_tour_events where user_id = pg_temp.u(10))
  and (select count(*) = 1 from public.credit_facility_access_attempts)
  and (select count(*) = 160 from public.messenger_handoff_attempts));
select pg_temp.check('G: a second sweep finds nothing more',
  (select not exists (select 1 from jsonb_each_text(app_private.flood_guard_sweep()) e where e.key not like 'flood_guard_counters' and e.value <> '0')));

-- ════ H. size report and the once-a-day claim ═════════════════════════════════════════════════════════════
create temp table rep as select public.db_size_report(false) as r, public.db_size_report(true) as rs;
select pg_temp.check('H: report has the database size and at most 10 tables, biggest first',
  (select (r ->> 'db_bytes')::bigint > 0 and jsonb_array_length(r -> 'top') between 1 and 10
          and (r -> 'top' -> 0 ->> 'bytes')::bigint >= (r -> 'top' -> -1 ->> 'bytes')::bigint and not (r ? 'swept') from rep),
  (select left(r::text, 400) from rep));
select pg_temp.check('H: report with the sweep carries what was swept', (select rs ? 'swept' from rep));
select pg_temp.check('H: claim: warn once a day, urgent once a day, nonsense never',
  public.db_size_alarm_claim('warn') and not public.db_size_alarm_claim('warn')
  and public.db_size_alarm_claim('urgent') and not public.db_size_alarm_claim('urgent')
  and not public.db_size_alarm_claim('loud') and not public.db_size_alarm_claim(null));
update app_private.db_size_alarm_sent set day_on = day_on - 1;
select pg_temp.check('H: the next day the level can be claimed again', public.db_size_alarm_claim('warn'));

select name, ok, detail from results where not ok;
select (count(*) filter (where ok)) || '/' || count(*) || ' passed' as summary from results;
\else
-- ── part 2 of the stand-ins (run supabase/tests/base_lessons.test.sql's part 1 first) ──
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists extensions;
alter table public.loans add column if not exists created_at timestamptz not null default now();
create table if not exists public.contact_verification_codes (
  id uuid primary key default gen_random_uuid(), code text, channel text, verified_at timestamptz, expires_at timestamptz,
  created_at timestamptz not null default now(), chat_opened_at timestamptz);
create table if not exists public.credit_facility_access_attempts (id bigserial primary key, attempted_at timestamptz not null default now(), ok boolean not null);
create table if not exists public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, files jsonb not null default '[]'::jsonb,
  note text, created_at timestamptz not null default now());
create table if not exists public.pre_screenings (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default md5(random()::text),
  name text not null,
  status text not null default 'open',
  questions jsonb not null default '[]'::jsonb,
  answers jsonb not null default '[]'::jsonb,
  user_id uuid,
  ip text,
  browser text,
  asks jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now());
\endif
