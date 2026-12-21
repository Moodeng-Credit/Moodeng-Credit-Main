-- Behaviour tests for migration 20261129200000_income_intake.sql (on top of
-- 20261128190100_limit_spin_hardening.sql and 20261129100000_ladder_five_groups.sql).
--
-- Run against a THROWAWAY Postgres database only (never production):
--
--   createdb intaketest
--   psql -d intaketest -f supabase/tests/income_intake.test.sql                        -- part 1 creates stubs
--   psql -d intaketest -f supabase/migrations/20261128190100_limit_spin_hardening.sql
--   psql -d intaketest -f supabase/migrations/20261129100000_ladder_five_groups.sql
--   psql -d intaketest -f supabase/migrations/20261129200000_income_intake.sql
--   psql -d intaketest -f supabase/migrations/20261129200000_income_intake.sql         -- again: safe twice
--   psql -d intaketest -v run_tests=1 -f supabase/tests/income_intake.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up (numbered).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon;
-- The ladder gate is open here (DEPLOY_NOTES G1): with it closed the tiers, the $10 start and the tier
-- ceilings do not apply at all (checked at the end of this file).
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07', backfill_done_at = timestamptz '2026-10-01 00:05:00+07';
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Runs p_sql; passes when it fails with an error message containing p_err.
create or replace function pg_temp.raises(p_name text, p_sql text, p_err text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    insert into results values (p_name, position(p_err in sqlerrm) > 0, sqlerrm);
    return;
  end;
  insert into results values (p_name, false, 'no error');
end $$;
create or replace function pg_temp.switch(p_on boolean) returns void language sql as $$
  update public.telegram_bot_settings set value = (value::jsonb || jsonb_build_object('intake', p_on))::text where key = 'prescreen_config' $$;
create or replace function pg_temp.tok(p_user int) returns text language sql as $$
  select token from public.pre_screenings where user_id = pg_temp.u(p_user) order by created_at desc limit 1 $$;
create or replace function pg_temp.row_of(p_user int) returns public.pre_screenings language sql as $$
  select * from public.pre_screenings where user_id = pg_temp.u(p_user) order by created_at desc limit 1 $$;
create or replace function pg_temp.save(p_user int, p_card text, p_value jsonb) returns jsonb language sql as $$
  select public.pre_screening_intake_save(pg_temp.tok(p_user), p_card, p_value) $$;
-- An uploaded file in this link's folder (storage stand-in).
create or replace function pg_temp.put(p_path text) returns void language sql as $$
  insert into storage.objects (bucket_id, name) values ('pre-screenings', p_path) $$;
create or replace function pg_temp.file(p_user int, p_card text, n int default 1) returns jsonb language sql as $$
  select jsonb_build_object('files', jsonb_build_array(jsonb_build_object(
    'path', pg_temp.tok(p_user) || '/intake-' || p_card || '-' || n || '.jpg', 'name', 'a.jpg', 'mime', 'image/jpeg', 'size', 1000))) $$;

-- People: 1-9 made up, all joined after the ladder's legacy date.
insert into public.users (id, cs, created_at) select pg_temp.u(n), 15, '2026-11-20+07' from generate_series(1, 30) n;
insert into public.test_admins values (pg_temp.u(99));
insert into public.users (id, cs, created_at) values (pg_temp.u(99), 15, '2026-11-20+07');

-- ════ A. switch OFF: nothing changes ════════════════════════════════════════════════════════════════════
select pg_temp.switch(false);
select pg_temp.as_user(pg_temp.u(1));
select pg_temp.check('off: the "ready" reply is identical with and without the intake cap',
  public.pre_screening_start(null, null, null, array['v2', 'intake']) = public.pre_screening_start(null, null, null, array['v2']),
  public.pre_screening_start(null, null, null, array['v2', 'intake'])::text);
select pg_temp.check('off: the reply has no intake keys and still asks borrowed / purpose / grow',
  (select not (r ? 'intake') and not (r ? 'draft_intake') and r->>'proof' = 'true'
     and (select array_agg(q->>'id' order by n) from jsonb_array_elements(r->'questions') with ordinality t(q, n)) = array['intro', 'borrowed', 'purpose', 'grow', 'job', 'medical']
   from (select public.pre_screening_start(null, null, null, array['v2', 'intake']) r) x));
create temp table off_reply as select public.pre_screening_start('Test One', null, null, array['v2', 'intake']) r;
select pg_temp.check('off: a new row is not stamped and keeps every question', (select not intake_flow and jsonb_array_length(questions) = 6 and draft_intake = '{}'::jsonb from pg_temp.row_of(1)));
select pg_temp.check('off: the open reply has exactly the keys it had before',
  (select array_agg(k order by k) from off_reply, jsonb_object_keys(r) k) = array['proof', 'questions', 'status', 'token', 'v2', 'video', 'videos']);
select pg_temp.check('off: intake save on an unstamped row does nothing', pg_temp.save(1, 'work', '"job"') = '{"status": "off"}'::jsonb
  and (select draft_intake = '{}'::jsonb from pg_temp.row_of(1)));
-- an unstamped row sends exactly as before
select pg_temp.put(pg_temp.tok(1) || '/intro-a.mp4');
select pg_temp.put(pg_temp.tok(1) || '/income-a.jpg');
do $$ declare t text := pg_temp.tok(1); begin
  perform public.pre_screening_submit(t, true,
    replace('[{"q":"intro","video":"TOK/intro-a.mp4"},{"q":"borrowed","text":"no never"},{"q":"purpose","text":"for bills"},{"q":"grow","text":"No"},{"q":"job","text":"cashier"},{"q":"medical","text":"No","choice":"none"}]', 'TOK', t)::jsonb,
    jsonb_build_array(jsonb_build_object('path', t || '/income-a.jpg', 'name', 'p.jpg', 'mime', 'image/jpeg', 'size', 5, 'kind', 'bill')), 3);
end $$;
select pg_temp.check('off: send works as before (no intake copied)',
  (select status = 'sent' and intake is null and intake_at is null and jsonb_array_length(answers) = 6 from pg_temp.row_of(1)));
select pg_temp.check('off: income_files keep exactly their old shape (a kind sent by a phone is not stored)',
  (select array_agg(k order by k) from pg_temp.row_of(1) r, jsonb_object_keys(r.income_files->0) k) = array['mime', 'name', 'path', 'size'],
  (select income_files::text from pg_temp.row_of(1)));
select pg_temp.as_user(pg_temp.u(2));
select public.pre_screening_start('Test Two', null, null, array['v2', 'intake']);
select pg_temp.raises('off: a missing answer still stops the send',
  format('select public.pre_screening_submit(%L, true, %L::jsonb, %L::jsonb, 0)', pg_temp.tok(2), '[{"q":"borrowed","text":"no never"}]', '[]'), 'missing_answer');

-- the migrated functions against the live ones, switch off: same replies, same rows, same send
select pg_temp.as_user(pg_temp.u(20));
select pg_temp.check('off vs live: the "ready" reply is the same as the live function''s',
  public.pre_screening_start(null, null, null, array['v2', 'intake']) = public.old_pre_screening_start(null, null, null, array['v2', 'intake']));
create temp table new_open as select public.pre_screening_start('Test Twenty', null, null, array['v2', 'intake']) r;
select pg_temp.as_user(pg_temp.u(21));
create temp table old_open as select public.old_pre_screening_start('Test Twenty', null, null, array['v2', 'intake']) r;
select pg_temp.check('off vs live: the open reply is the same apart from the token',
  (select r - 'token' from new_open) = (select r - 'token' from old_open));
select pg_temp.check('off vs live: the stored rows are the same (new columns at their defaults)',
  (select to_jsonb(p) - array['id', 'token', 'user_id', 'created_at', 'claimed_at', 'intake', 'draft_intake', 'intake_reads', 'intake_result', 'intake_at', 'intake_flow'] from pg_temp.row_of(20) p)
  = (select to_jsonb(p) - array['id', 'token', 'user_id', 'created_at', 'claimed_at', 'intake', 'draft_intake', 'intake_reads', 'intake_result', 'intake_at', 'intake_flow'] from pg_temp.row_of(21) p)
  and (select not intake_flow and draft_intake = '{}'::jsonb and intake is null from pg_temp.row_of(20)));
select pg_temp.put(pg_temp.tok(20) || '/intro-a.mp4'), pg_temp.put(pg_temp.tok(20) || '/income-a.jpg');
select pg_temp.put(pg_temp.tok(21) || '/intro-a.mp4'), pg_temp.put(pg_temp.tok(21) || '/income-a.jpg');
do $$ declare t text; f text := '[{"q":"intro","video":"TOK/intro-a.mp4"},{"q":"borrowed","text":"no never"},{"q":"purpose","text":"for bills"},{"q":"grow","text":"No"},{"q":"job","text":"cashier"},{"q":"medical","text":"No","choice":"none"}]'; begin
  t := pg_temp.tok(20);
  perform public.pre_screening_submit(t, true, replace(f, 'TOK', t)::jsonb, jsonb_build_array(jsonb_build_object('path', t || '/income-a.jpg', 'name', 'p.jpg', 'mime', 'image/jpeg', 'size', 5)), 1);
  t := pg_temp.tok(21);
  perform public.old_pre_screening_submit(t, true, replace(f, 'TOK', t)::jsonb, jsonb_build_array(jsonb_build_object('path', t || '/income-a.jpg', 'name', 'p.jpg', 'mime', 'image/jpeg', 'size', 5)), 1);
end $$;
select pg_temp.check('off vs live: the sent rows are the same (answers, files, questions, status, videos)',
  (select replace((to_jsonb(p) - array['id', 'token', 'user_id', 'created_at', 'claimed_at', 'sent_at', 'draft_at', 'intake', 'draft_intake', 'intake_reads', 'intake_result', 'intake_at', 'intake_flow'])::text, p.token, 'T') from pg_temp.row_of(20) p)
  = (select replace((to_jsonb(p) - array['id', 'token', 'user_id', 'created_at', 'claimed_at', 'sent_at', 'draft_at', 'intake', 'draft_intake', 'intake_reads', 'intake_result', 'intake_at', 'intake_flow'])::text, p.token, 'T') from pg_temp.row_of(21) p),
  (select income_files::text from pg_temp.row_of(20)));

-- ════ B. switch ON ═════════════════════════════════════════════════════════════════════════════════════
select pg_temp.switch(true);
select pg_temp.as_user(pg_temp.u(3));
select pg_temp.check('on: the ready reply says intake, no proof stage, and drops borrowed / purpose / grow',
  (select r->'intake' = 'true'::jsonb and r->'proof' = 'false'::jsonb
     and (select array_agg(q->>'id' order by n) from jsonb_array_elements(r->'questions') with ordinality t(q, n)) = array['intro', 'job', 'medical']
   from (select public.pre_screening_start(null, null, null, array['v2', 'intake']) r) x));
select pg_temp.check('on: a page that does not send the intake cap gets the old flow',
  (select not (r ? 'intake') and jsonb_array_length(r->'questions') = 6 from (select public.pre_screening_start(null, null, null, array['v2']) r) x));
select pg_temp.as_user(null);
select pg_temp.check('on: signed out never gets the income questions',
  (select not (r ? 'intake') from (select public.pre_screening_start(null, null, null, array['v2', 'intake']) r) x));
select pg_temp.as_user(pg_temp.u(3));
create temp table on_reply as select public.pre_screening_start('Test Three', null, null, array['v2', 'intake']) r;
select pg_temp.check('on: the new row is stamped and the reply carries an empty draft',
  (select intake_flow and jsonb_array_length(questions) = 3 from pg_temp.row_of(3))
  and (select r->'draft_intake' = '{}'::jsonb and r->'intake' = 'true'::jsonb from on_reply));

-- whitelist + shape
select pg_temp.raises('save: an unknown card id is refused', format('select public.pre_screening_intake_save(%L, %L, %L::jsonb)', pg_temp.tok(3), 'salary', '"x"'), 'bad_card');
select pg_temp.raises('save: a null card id is refused', format('select public.pre_screening_intake_save(%L, null, %L::jsonb)', pg_temp.tok(3), '"x"'), 'bad_card');
select pg_temp.raises('save: a bad link is refused', format('select public.pre_screening_intake_save(%L, %L, %L::jsonb)', 'nope', 'work', '"job"'), 'bad_link');
select pg_temp.raises('save shape: work must be one of its options', format('select pg_temp.save(3, %L, %L::jsonb)', 'work', '"rich"'), 'bad_value');
select pg_temp.raises('save shape: band as a number is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'band', '3'), 'bad_value');
select pg_temp.raises('save shape: worktime days 8 is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'worktime', '{"type":"full","days":8}'), 'bad_value');
select pg_temp.raises('save shape: an extra key is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'rent', '{"mode":"pay","amount":3000,"x":1}'), 'bad_value');
select pg_temp.raises('save shape: a negative peso amount is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'rent', '{"mode":"pay","amount":-5}'), 'bad_value');
select pg_temp.raises('save shape: centavos are refused (whole pesos only)', format('select pg_temp.save(3, %L, %L::jsonb)', 'bills', '{"none":false,"amount":12.5}'), 'bad_value');
select pg_temp.raises('save shape: 8 digits is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'bills', '{"none":false,"amount":12345678}'), 'bad_value');
select pg_temp.raises('save shape: debts yes without an amount is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'debts', '{"has":"yes","who":["app"],"monthly":null,"late":"no"}'), 'bad_value');
select pg_temp.raises('save shape: purpose "other" needs what for', format('select pg_temp.save(3, %L, %L::jsonb)', 'purpose', '{"v":"other","other":""}'), 'bad_value');
select pg_temp.raises('save size: a 61-character "other" is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'purpose', jsonb_build_object('v', 'other', 'other', repeat('x', 61))::text), 'bad_value');
select pg_temp.raises('save size: anything over 2,000 characters is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'billsby', jsonb_build_object('who', 'family', 'pad', repeat('x', 2100))::text), 'bad_value');
select pg_temp.raises('upload: a path in another link''s folder is refused',
  format('select pg_temp.save(3, %L, %L::jsonb)', 'proof', '{"files":[{"path":"othertoken/intake-proof-1.jpg","name":"a","mime":"image/jpeg","size":1}]}'), 'bad_value');
select pg_temp.raises('upload: a path for another card is refused',
  format('select pg_temp.save(3, %L, %L::jsonb)', 'bill', (pg_temp.file(3, 'proof'))::text), 'bad_value');
select pg_temp.raises('upload: a second bill file is refused',
  format('select pg_temp.save(3, %L, %L::jsonb)', 'bill', jsonb_build_object('files', (pg_temp.file(3, 'bill', 1)->'files') || (pg_temp.file(3, 'bill', 2)->'files'))::text), 'bad_value');
select pg_temp.raises('upload: a video is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'proof',
  jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', pg_temp.tok(3) || '/intake-proof-1.mp4', 'name', 'a', 'mime', 'video/mp4', 'size', 1)))::text), 'bad_value');
select pg_temp.check('upload: "can''t add a file" is taken only with no files',
  pg_temp.save(3, 'gcash', '{"files":[],"skipped":true}')->>'status' = 'saved');
select pg_temp.raises('upload: skipped with a file is refused',
  format('select pg_temp.save(3, %L, %L::jsonb)', 'gcash', (pg_temp.file(3, 'gcash') || '{"skipped":true}')::text), 'bad_value');
select pg_temp.raises('upload: no files and not skipped is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'gcash', '{"files":[]}'), 'bad_value');
select pg_temp.save(3, 'gcash', null);
select pg_temp.check('save: the "Why add Moodeng?" answers (spec 3.7) are taken', pg_temp.save(3, 'appdebt', '{"total":3000,"why":"options"}')->>'status' = 'saved');
select pg_temp.raises('save: an unknown lending-app reason is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'appdebt', '{"total":3000,"why":"bored"}'), 'bad_value');
select pg_temp.save(3, 'appdebt', null);
-- spec 3.8: sales, the "help us understand" card (the worked case: said ₱40,000, proof ₱11,773)
select pg_temp.check('3.8 save: sales and each "help us understand" answer are taken',
  pg_temp.save(3, 'sales', '40000')->>'status' = 'saved'
  and pg_temp.save(3, 'mismatch', '{"v":"proof_right"}')->>'status' = 'saved'
  and pg_temp.save(3, 'mismatch', '{"v":"sales","kept":14000}')->>'status' = 'saved'
  and pg_temp.save(3, 'mismatch', '{"v":"cash"}')->>'status' = 'saved'
  and pg_temp.save(3, 'mismatch', jsonb_build_object('v', 'other_account', 'files', pg_temp.file(3, 'extra')->'files'))->>'status' = 'saved'
  and pg_temp.save(3, 'mismatch2', '{"v":"cash"}')->>'status' = 'saved');
select pg_temp.raises('3.8 save: "sales" without the kept amount is refused', format('select pg_temp.save(3, %L, %L::jsonb)', 'mismatch', '{"v":"sales"}'), 'bad_value');
select pg_temp.raises('3.8 save: another account with a file from another card is refused',
  format('select pg_temp.save(3, %L, %L::jsonb)', 'mismatch', jsonb_build_object('v', 'other_account', 'files', pg_temp.file(3, 'proof')->'files')::text), 'bad_value');
select pg_temp.raises('3.8 save: the second card takes no further upload', format('select pg_temp.save(3, %L, %L::jsonb)', 'mismatch2',
  jsonb_build_object('v', 'other_account', 'files', pg_temp.file(3, 'extra')->'files')::text), 'bad_value');
select pg_temp.raises('3.8 save: sales must be whole pesos', format('select pg_temp.save(3, %L, %L::jsonb)', 'sales', '"lots"'), 'bad_value');
select pg_temp.check('3.8: the other account goes in the send as proof', app_private.intake_docs(jsonb_build_object('work', 'sell',
  'mismatch', jsonb_build_object('v', 'other_account', 'files', '[{"path":"t/intake-extra-1.jpg","name":"a","mime":"image/jpeg","size":1}]'::jsonb)))->0->>'kind' = 'proof');
select pg_temp.save(3, 'sales', null), pg_temp.save(3, 'mismatch', null), pg_temp.save(3, 'mismatch2', null);
select pg_temp.check('save: good answers are merged in', pg_temp.save(3, 'work', '"job"') = '{"status": "saved"}'::jsonb
  and pg_temp.save(3, 'payday', '"end"')->>'status' = 'saved'
  and pg_temp.save(3, 'worktime', '{"type":"full","days":5}')->>'status' = 'saved'
  and pg_temp.save(3, 'band', '"b20"')->>'status' = 'saved'
  and pg_temp.save(3, 'proof', pg_temp.file(3, 'proof'))->>'status' = 'saved'
  and pg_temp.save(3, 'debts', '{"has":"no","who":[],"monthly":null,"late":null}')->>'status' = 'saved'
  and pg_temp.save(3, 'purpose', '{"v":"health","forWho":"me"}')->>'status' = 'saved'
  and pg_temp.save(3, 'payback', '"payday"')->>'status' = 'saved',
  (select draft_intake::text from pg_temp.row_of(3)));
select pg_temp.check('save: JSON null clears one card', pg_temp.save(3, 'payday', 'null')->>'status' = 'saved'
  and (select not (draft_intake ? 'payday') and draft_intake ? 'work' from pg_temp.row_of(3)));
select pg_temp.save(3, 'payday', '"end"');
-- anon / authenticated may call it (the token is the key), like pre_screening_save
select pg_temp.check('grants: anon and authenticated can call pre_screening_intake_save',
  has_function_privilege('anon', 'public.pre_screening_intake_save(text, text, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.pre_screening_intake_save(text, text, jsonb)', 'execute'));
select set_config('test.tok', pg_temp.tok(3), false);
set role anon;
create temp table anon_save as select public.pre_screening_intake_save(current_setting('test.tok'), 'people', '"me"') r;
reset role;
select pg_temp.check('anon with the token saves a card', (select r->>'status' = 'saved' from anon_save));
select pg_temp.save(3, 'people', null);

-- resume on another phone
select pg_temp.check('resume: start again returns the saved cards and reads',
  (select r->'draft_intake'->>'band' = 'b20' and r->'draft_intake'->'worktime'->>'days' = '5' and r ? 'intake_reads' and r->>'token' = pg_temp.tok(3)
   from (select public.pre_screening_start('Test Three', null, null, array['v2', 'intake']) r) x));
select pg_temp.check('resume: even with the switch now off, a stamped row keeps its income questions',
  (select pg_temp.switch(false) is not null or true) and
  (select r->'intake' = 'true'::jsonb from (select public.pre_screening_start('Test Three', null, null, array['v2', 'intake']) r) x));
select pg_temp.switch(true);

-- reads (service role only)
select pg_temp.check('reads: anon and authenticated cannot write a read or a placement',
  not has_function_privilege('anon', 'public.intake_save_read(uuid, text, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.intake_save_read(uuid, text, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.intake_place(uuid, jsonb, jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.intake_place(uuid, jsonb, jsonb)', 'execute'));
select pg_temp.check('reads: saved by card', public.intake_save_read((pg_temp.row_of(3)).id, 'proof', '{"path":"x","status":"read","monthly_php":22000}'::jsonb)
  and (select intake_reads->'proof'->>'monthly_php' = '22000' from pg_temp.row_of(3)));
select pg_temp.raises('reads: an unknown card is refused', format('select public.intake_save_read(%L, %L, %L::jsonb)', (pg_temp.row_of(3)).id, 'salary', '{}'), 'bad_read');

-- submit: copies the draft; uploads come from the cards with their kind; the phone's list is ignored
select pg_temp.put(pg_temp.tok(3) || '/intro-a.mp4');
select pg_temp.put(pg_temp.tok(3) || '/intake-proof-1.jpg');
do $$ declare t text := pg_temp.tok(3); begin
  perform public.pre_screening_submit(t, true,
    replace('[{"q":"intro","video":"TOK/intro-a.mp4"},{"q":"job","text":"cashier"},{"q":"medical","text":"No","choice":"none"}]', 'TOK', t)::jsonb,
    jsonb_build_array(jsonb_build_object('path', t || '/intro-a.mp4', 'name', 'x', 'mime', 'video/mp4', 'size', 1)), 2);
end $$;
select pg_temp.check('submit on: intake = the draft, intake_at set, files from the proof card (kind proof = no kind)',
  (select status = 'sent' and intake = draft_intake and intake_at is not null
     and jsonb_array_length(income_files) = 1 and income_files->0->>'path' like '%/intake-proof-1.jpg' and not (income_files->0 ? 'kind')
   from pg_temp.row_of(3)), (select income_files::text from pg_temp.row_of(3)));
select pg_temp.check('submit on: the grader is called as before', exists (select 1 from public.test_http where body ? 'prescreen'));

-- family money: the proof is a history; bill and GCash keep their kinds
select pg_temp.as_user(pg_temp.u(4));
select public.pre_screening_start('Test Four', null, null, array['v2', 'intake']);
select pg_temp.save(4, 'work', '"family"'), pg_temp.save(4, 'famwho', '"children"'), pg_temp.save(4, 'proof', pg_temp.file(4, 'proof')),
       pg_temp.save(4, 'bill', pg_temp.file(4, 'bill'));
select pg_temp.put(pg_temp.tok(4) || '/intro-a.mp4'), pg_temp.put(pg_temp.tok(4) || '/intake-proof-1.jpg'), pg_temp.put(pg_temp.tok(4) || '/intake-bill-1.jpg');
do $$ declare t text := pg_temp.tok(4); begin
  perform public.pre_screening_submit(t, true,
    replace('[{"q":"intro","video":"TOK/intro-a.mp4"},{"q":"job","text":"none"},{"q":"medical","text":"No","choice":"none"}]', 'TOK', t)::jsonb, '[]'::jsonb, 0);
end $$;
select pg_temp.check('submit on: family proof = history, bill = bill',
  (select array_agg(f->>'kind' order by n) from pg_temp.row_of(4) r, jsonb_array_elements(r.income_files) with ordinality t(f, n)) = array['history', 'bill']);
-- a file that never arrived still stops the send
select pg_temp.as_user(pg_temp.u(5));
select public.pre_screening_start('Test Five', null, null, array['v2', 'intake']);
select pg_temp.save(5, 'work', '"job"'), pg_temp.save(5, 'proof', pg_temp.file(5, 'proof'));
select pg_temp.put(pg_temp.tok(5) || '/intro-a.mp4');
select pg_temp.raises('submit on: an upload that is not in storage stops the send',
  format('select public.pre_screening_submit(%L, true, %L::jsonb, %L::jsonb, 0)', pg_temp.tok(5),
    replace('[{"q":"intro","video":"TOK/intro-a.mp4"},{"q":"job","text":"cashier"},{"q":"medical","text":"No","choice":"none"}]', 'TOK', pg_temp.tok(5)), '[]'), 'file_not_found');
select pg_temp.raises('submit on: a missing medical answer still stops a send that is not "Not yet"',
  format('select public.pre_screening_submit(%L, true, %L::jsonb, %L::jsonb, 0)', pg_temp.tok(5),
    replace('[{"q":"intro","video":"TOK/intro-a.mp4"},{"q":"job","text":"cashier"}]', 'TOK', pg_temp.tok(5)), '[]'), 'missing_answer');
-- "Not yet" ends before the medical question
select pg_temp.as_user(pg_temp.u(6));
select public.pre_screening_start('Test Six', null, null, array['v2', 'intake']);
select pg_temp.save(6, 'work', '"student"');
select pg_temp.put(pg_temp.tok(6) || '/intro-a.mp4');
do $$ declare t text := pg_temp.tok(6); begin
  perform public.pre_screening_submit(t, true, replace('[{"q":"intro","video":"TOK/intro-a.mp4"},{"q":"job","text":"student"}]', 'TOK', t)::jsonb, '[]'::jsonb, 0);
end $$;
select pg_temp.check('submit not yet: sent without the medical question, which is dropped from the list',
  (select status = 'sent' and intake->>'work' = 'student' and not jsonb_path_exists(questions, '$[*] ? (@.id == "medical")') and jsonb_array_length(income_files) = 0
   from pg_temp.row_of(6)));
select pg_temp.check('not yet rule (same as notYetReason)',
  app_private.intake_not_yet('{"work":"student"}') and app_private.intake_not_yet('{"work":"none"}')
  and app_private.intake_not_yet('{"work":"family","famwho":"parents"}')
  and app_private.intake_not_yet('{"work":"family","famwho":"relatives","famoften":"changes"}')
  and not app_private.intake_not_yet('{"work":"family","famwho":"relatives","famoften":"month"}')
  and not app_private.intake_not_yet('{"work":"family","famwho":"children","famoften":"changes"}')
  and not app_private.intake_not_yet('{"work":"job"}') and not app_private.intake_not_yet('{}'));

-- ════ C. placement, the tier, the tier 1 pass and the start amount ═════════════════════════════════════════════════════════════════════
create temp table place3 as select public.intake_place((pg_temp.row_of(3)).id, '{"outcome":"result","tier":"b20","group":"g4"}'::jsonb,
  '{"monthly_income":"20_25k","income_type":"full-time","payday_type":"end-of-month","payday_start":25,"payday_end":30,"profession":"x","monthly_expenses":"lots","other_income":"Selling things, about ₱2,000 a month"}'::jsonb) r;
select pg_temp.check('place: whitelisted profile answers are written, others skipped',
  (select r->>'ok' = 'true' and r->'skipped' = '["profession", "monthly_expenses"]'::jsonb from place3)
  and (select monthly_income = '20_25k' and income_type = 'full-time' and payday_type = 'end-of-month' and payday_start = 25 and payday_end = 30
         and other_income like 'Selling%' and monthly_expenses is null from public.users where id = pg_temp.u(3))
  and (select intake_result->>'group' = 'g4' and intake_result ? 'at' from pg_temp.row_of(3)),
  (select r::text from place3));
select pg_temp.raises('place: a result without an outcome is refused', format('select public.intake_place(%L, %L::jsonb, %L::jsonb)', (pg_temp.row_of(3)).id, '{"tier":"b20"}', '{}'), 'bad_result');
select pg_temp.check('place: an unstamped pre-screening is left alone',
  (select public.intake_place((pg_temp.row_of(1)).id, '{"outcome":"result"}'::jsonb, '{"monthly_income":"under_10k"}'::jsonb)->>'ok' = 'false')
  and (select monthly_income is null from public.users where id = pg_temp.u(1)));
-- the service role may move the income answer UP (the borrower guard is for anon / authenticated only)
update public.users set monthly_income = 'under_10k' where id = pg_temp.u(3);
select public.intake_place((pg_temp.row_of(3)).id, '{"outcome":"result"}'::jsonb, '{"monthly_income":"14_20k"}'::jsonb);
select pg_temp.check('place: the server can set the answer above an earlier one', (select monthly_income = '14_20k' from public.users where id = pg_temp.u(3)));
select pg_temp.check('place: the five tiers'' band answers are accepted (under_10k, 10_14k, 14_20k, 20_25k, 25k_plus); the first build''s 15_20k / 10_15k are skipped',
  (select bool_and((public.intake_place((pg_temp.row_of(3)).id, '{"outcome":"result"}'::jsonb, jsonb_build_object('monthly_income', v))->'skipped') = '[]'::jsonb)
   from unnest(array['under_10k', '10_14k', '20_25k', '25k_plus', '14_20k']) v)
  and (select bool_and((public.intake_place((pg_temp.row_of(3)).id, '{"outcome":"result"}'::jsonb, jsonb_build_object('monthly_income', v))->'skipped') = '["monthly_income"]'::jsonb)
       from unnest(array['15_20k', '10_15k', 'b14']) v)
  and (select monthly_income = '14_20k' from public.users where id = pg_temp.u(3)));
select pg_temp.check('the band card takes the new ids (b14) and no longer the old one (b15)',
  app_private.intake_value_ok('band', '"b14"'::jsonb, 'tok') and not app_private.intake_value_ok('band', '"b15"'::jsonb, 'tok'));

-- ── placement -> the ladder: the tier is the lower of said and what the SERVER read, at most tier 4 ──
create temp table tiers (name text, c jsonb);
do $$
declare
  r record;
begin
  for r in select * from (values
      ('said 14_20k, proof 17,000', '14_20k', '{"outcome":"result","shownPhp":17000}'),
      ('said 20_25k, proof 22,000', '20_25k', '{"outcome":"result","shownPhp":22000}'),
      ('said 25k_plus, proof 30,000', '25k_plus', '{"outcome":"result","shownPhp":30000}'),
      ('said 20_25k, proof 12,000 (held)', '20_25k', '{"outcome":"held","shownPhp":12000}'),
      ('said 10_14k, proof 22,000', '10_14k', '{"outcome":"result","shownPhp":22000}'),
      ('said 20_25k, nothing read', '20_25k', '{"outcome":"held","shownPhp":null}'),
      ('said 20_25k, proof 22,000, not yet', '20_25k', '{"outcome":"not_yet","shownPhp":22000}'),
      ('said under_10k, proof 8,000', 'under_10k', '{"outcome":"held","shownPhp":8000,"tier1":{"pass":true,"reasons":[]}}')) v(name, said, result)
  loop
    perform public.intake_place((pg_temp.row_of(3)).id, r.result::jsonb, jsonb_build_object('monthly_income', r.said));
    insert into tiers values (r.name, app_private.limit_ceiling(pg_temp.u(3)));
  end loop;
end $$;
select pg_temp.check('placement to tier: ' || t.name || ' -> ' || v.want, t.c->>'group' = v.want and (t.c->>'ceiling')::numeric = v.cap and t.c->>'source' = v.source, t.c::text)
from tiers t join (values
  ('said 14_20k, proof 17,000', 'g3', 35, 'ai_evidence'),
  ('said 20_25k, proof 22,000', 'g4', 60, 'ai_evidence'),
  ('said 25k_plus, proof 30,000', 'g4', 60, 'ai_evidence'),
  ('said 20_25k, proof 12,000 (held)', 'g2', 25, 'ai_evidence'),
  ('said 10_14k, proof 22,000', 'g2', 25, 'ai_evidence'),
  ('said 20_25k, nothing read', 'g2', 25, 'sign_up'),
  ('said 20_25k, proof 22,000, not yet', 'g2', 25, 'sign_up'),
  ('said under_10k, proof 8,000', 'g1', 15, 'ai_evidence')) v(name, want, cap, source) on v.name = t.name;
select pg_temp.check('placement to tier: the evidence is named "intake", over 25,000 is flagged for a person (tier 5), and it counts for has_proof',
  (select c->>'evidence' = 'intake' and c->>'review_for' = 'g5' from tiers where name = 'said 25k_plus, proof 30,000')
  and (select c->>'evidence' = 'intake' and not (c ? 'review_for') from tiers where name = 'said 14_20k, proof 17,000'));
select public.intake_place((pg_temp.row_of(3)).id, '{"outcome":"result","shownPhp":17000}'::jsonb, '{"monthly_income":"14_20k"}'::jsonb);
select pg_temp.check('has_proof: true once the income questions proved a figure; the team turning the pre-screening down takes it away again',
  app_private.has_income_proof(pg_temp.u(3)) and not app_private.has_income_proof(pg_temp.u(7)));
update public.pre_screenings set team_decision = 'not_fit' where id = (pg_temp.row_of(3)).id;
select pg_temp.check('placement to tier: a pre-screening the team turned down proves nothing (back to tier 2, no proof)',
  app_private.limit_ceiling(pg_temp.u(3))->>'group' = 'g2' and not app_private.has_income_proof(pg_temp.u(3)), app_private.limit_ceiling(pg_temp.u(3))::text);
update public.pre_screenings set team_decision = null where id = (pg_temp.row_of(3)).id;

-- tier 1 by the income questions (the harsh check passed): a person approves -> the pass is recorded, tier 2, $10
select public.intake_place((pg_temp.row_of(4)).id, '{"outcome":"held","tier":"u10","group":"g2","start":10,"shownPhp":8000,"tier1":{"pass":true,"reasons":[]}}'::jsonb, '{"monthly_income":"under_10k","income_type":"none"}'::jsonb);
update public.users set loan_access_status = 'pending' where id in (pg_temp.u(4), pg_temp.u(3), pg_temp.u(7), pg_temp.u(6));
select pg_temp.check('tier 1 before approval: no loan tier, frozen, no pass yet',
  app_private.limit_ceiling(pg_temp.u(4))->>'group' = 'g1' and not exists (select 1 from public.tier1_passes where user_id = pg_temp.u(4)), app_private.limit_ceiling(pg_temp.u(4))::text);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(4);
select pg_temp.check('tier 1, the harsh check passed, approved by a person: the "tier 1 pass" is recorded (source intake), they are treated as tier 2, limit $10',
  (select cs = 10 from public.users where id = pg_temp.u(4))
  and (select source = 'intake' and note like 'approved by a person; the harsh check had passed%' from public.tier1_passes where user_id = pg_temp.u(4))
  and app_private.limit_ceiling(pg_temp.u(4))->>'group' = 'g2' and (app_private.limit_ceiling(pg_temp.u(4))->>'tier1_pass')::boolean
  and (app_private.limit_ceiling(pg_temp.u(4))->>'ceiling')::numeric = 25, app_private.limit_ceiling(pg_temp.u(4))::text);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(3);
select pg_temp.check('start amount: placed in tier 3 (said 14_20k, proof 17,000) -> the limit stays $15, no pass row',
  (select cs = 15 from public.users where id = pg_temp.u(3)) and app_private.limit_ceiling(pg_temp.u(3))->>'group' = 'g3'
  and not exists (select 1 from public.tier1_passes where user_id = pg_temp.u(3)));
update public.users set monthly_income = 'under_10k' where id = pg_temp.u(7);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(7);
select pg_temp.check('start amount: someone NOT placed by the income questions who SAID under 10k (tier 1, nobody proved or confirmed anything) is untouched: no $10, no pass row',
  (select cs = 15 from public.users where id = pg_temp.u(7)) and not exists (select 1 from public.tier1_passes where user_id = pg_temp.u(7))
  and app_private.limit_ceiling(pg_temp.u(7))->>'group' = 'g1');
select public.intake_place((pg_temp.row_of(6)).id, '{"outcome":"not_yet"}'::jsonb, '{}'::jsonb);
update public.users set monthly_income = 'under_10k' where id = pg_temp.u(6);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(6);
select pg_temp.check('start amount: a "Not yet" row gives no pass (tier 1 by what they said stays tier 1: no $10, no pass row)',
  (select cs = 15 from public.users where id = pg_temp.u(6)) and not exists (select 1 from public.tier1_passes where user_id = pg_temp.u(6)));
-- tier 1 where the harsh check said NOT NOW, and a person approved anyway: recorded as such
update public.users set loan_access_status = 'pending', monthly_income = 'under_10k' where id = pg_temp.u(6);
select public.intake_place((pg_temp.row_of(6)).id, '{"outcome":"held","tier":"u10","group":"g1","start":null,"shownPhp":7000,"tier1":{"pass":false,"reasons":["No bill was read"]}}'::jsonb, '{"monthly_income":"under_10k"}'::jsonb);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(6);
select pg_temp.check('tier 1, the harsh check said not now, a person approved anyway: the pass row says so (with the reasons), tier 2, $10',
  (select note like 'approved by a person although the harsh check said not now:%No bill was read%' from public.tier1_passes where user_id = pg_temp.u(6))
  and (select cs = 10 from public.users where id = pg_temp.u(6)) and app_private.limit_ceiling(pg_temp.u(6))->>'group' = 'g2');
update public.users set loan_access_status = 'pending' where id = pg_temp.u(4);
update public.users set cs = 15 where id = pg_temp.u(4);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(4);
insert into public.loans (borrower_user_id, loan_amount, loan_status, funded_at) values (pg_temp.u(4), 10, 'Lent', now());
update public.users set loan_access_status = 'pending' where id = pg_temp.u(4);
update public.users set cs = 15 where id = pg_temp.u(4);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(4);
select pg_temp.check('start amount: never after a funded loan', (select cs = 15 from public.users where id = pg_temp.u(4)));

-- S7 (the reviewer's x1). The start amount at approval is for EVERYONE never funded, placed by the income
-- questions or not: a tier 2 borrower starts at $10, the others at the default $15.
insert into public.users (id, cs, monthly_income, income_type, created_at, loan_access_status) values
  (pg_temp.u(9301), 15, '10_14k', 'full-time', '2026-11-10+07', 'none'),      -- said 10-14k, no intake at all: tier 2
  (pg_temp.u(9302), 15, null, 'full-time', '2026-11-10+07', 'none'),          -- never answered, no intake: tier 2 (no proof)
  (pg_temp.u(9303), null, null, 'full-time', '2026-11-10+07', 'none'),        -- the same with no limit saved
  (pg_temp.u(9304), 15, '20_25k', 'full-time', '2026-11-10+07', 'none'),      -- "Not yet" by the income questions, says 20-25k: tier 2 (no proof)
  (pg_temp.u(9305), 15, '10_14k', 'full-time', '2026-08-01+07', 'none'),      -- a legacy joiner
  (pg_temp.u(9306), 15, '10_14k', 'full-time', '2026-11-10+07', 'none'),      -- tier 2, but already had a funded loan
  (pg_temp.u(9307), 20, '10_14k', 'full-time', '2026-11-10+07', 'none'),      -- tier 2, a limit that is not the default
  (pg_temp.u(9308), 15, '20_25k', 'full-time', '2026-11-10+07', 'none'),      -- tier 4 by an approved payslip, no intake
  (pg_temp.u(9309), 15, 'under_10k', 'full-time', '2026-11-10+07', 'none'),   -- tier 1 result with a pass that is not true / false
  (pg_temp.u(9310), 15, '10_14k', 'full-time', '2026-10-15+07', 'none');      -- Indonesia
update public.users set market = 'ID' where id = pg_temp.u(9310);
insert into public.pre_screenings (user_id, intake_flow, intake_result) values
  (pg_temp.u(9304), true, '{"outcome":"not_yet"}'),
  (pg_temp.u(9309), true, '{"outcome":"held","shownPhp":8000,"tier1":{"pass":"maybe","reasons":["the bill was unclear"]}}');
insert into public.loans (borrower_user_id, loan_amount, loan_status, funded_at) values (pg_temp.u(9306), 15, 'Lent', now() - interval '40 days');
insert into public.income_documents (user_id, doc_type, decision, status, risk, verdict, score, flags, metrics, extracted, created_at)
values (pg_temp.u(9308), 'payslip', 'approved', 'done', 'green', 'looks_good', 90, '[]'::jsonb,
  jsonb_build_object('net_pay', 22000, 'months_covered', 1, 'monthly_in', 22000), jsonb_build_object('currency', 'PHP'), now() - interval '3 days');
create temp table s7 (n int, err text);
do $$
declare n int;
begin
  for n in 9301..9310 loop
    begin
      update public.users set loan_access_status = 'approved' where id = pg_temp.u(n);
      insert into s7 values (n, 'ok');
    exception when others then
      insert into s7 values (n, sqlstate || ' ' || sqlerrm);
    end;
  end loop;
end $$;
select pg_temp.check('S7: every approval went through (also the one whose tier 1 result carries "pass": "maybe", which raised "invalid input syntax for type boolean" and blocked the approval before)',
  (select count(*) = 10 and bool_and(err = 'ok') from s7) and (select bool_and(loan_access_status = 'approved') from public.users where id in (select pg_temp.u(n) from generate_series(9301, 9310) n)),
  (select string_agg(n || ': ' || err, ' | ') from s7 where err <> 'ok'));
select pg_temp.check('S7: a tier 2 borrower approved WITHOUT the income questions (switched off) starts at $10: said 10-14k, never answered, no limit saved, and "Not yet" (15 / none -> 10; they started at 15 before)',
  (select array_agg(cs order by id) from public.users where id in (pg_temp.u(9301), pg_temp.u(9302), pg_temp.u(9303), pg_temp.u(9304))) = array[10, 10, 10, 10]
  and (select bool_and(app_private.limit_ceiling(id)->>'group' = 'g2' and (app_private.limit_ceiling(id)->>'start')::numeric = 10) from public.users where id in (pg_temp.u(9301), pg_temp.u(9302), pg_temp.u(9303), pg_temp.u(9304)))
  and not exists (select 1 from public.tier1_passes where user_id in (pg_temp.u(9301), pg_temp.u(9302), pg_temp.u(9303), pg_temp.u(9304))),
  (select string_agg(coalesce(cs::text, 'null'), ',' order by id) from public.users where id in (pg_temp.u(9301), pg_temp.u(9302), pg_temp.u(9303), pg_temp.u(9304))));
select pg_temp.check('S7: the others keep $15 (or what they have): a legacy joiner, someone already funded, a limit that is not the default (20), tier 4 by an approved payslip, Indonesia',
  (select cs = 15 from public.users where id = pg_temp.u(9305)) and (select cs = 15 from public.users where id = pg_temp.u(9306))
  and (select cs = 20 from public.users where id = pg_temp.u(9307)) and (select cs = 15 from public.users where id = pg_temp.u(9308))
  and app_private.limit_ceiling(pg_temp.u(9308))->>'group' = 'g4' and (select cs = 15 from public.users where id = pg_temp.u(9310)),
  (select string_agg(coalesce(cs::text, 'null'), ',' order by id) from public.users where id in (pg_temp.u(9305), pg_temp.u(9306), pg_temp.u(9307), pg_temp.u(9308), pg_temp.u(9310))));
select pg_temp.check('S7: a tier 1 result whose "pass" is not a plain true reads as "the harsh check said not now": the pass row is recorded as such, tier 2, $10',
  (select note like 'approved by a person although the harsh check said not now:%the bill was unclear%' from public.tier1_passes where user_id = pg_temp.u(9309))
  and (select cs = 10 from public.users where id = pg_temp.u(9309)) and app_private.limit_ceiling(pg_temp.u(9309))->>'group' = 'g2');
-- approved again later (rejected, then approved): still never funded, still the default -> nothing odd happens
update public.users set loan_access_status = 'rejected' where id = pg_temp.u(9301);
update public.users set loan_access_status = 'approved' where id = pg_temp.u(9301);
select pg_temp.check('S7: approving the same never-funded borrower again leaves the $10 as it is', (select cs = 10 from public.users where id = pg_temp.u(9301)));
-- (the two pre-screening rows made for S7 are removed: the admin list below counts the rows of sections A to C)
delete from public.pre_screenings where user_id in (pg_temp.u(9304), pg_temp.u(9309));

-- (row 6 back to "Not yet", as the admin list below expects one of each outcome)
select public.intake_place((pg_temp.row_of(6)).id, '{"outcome":"not_yet"}'::jsonb, '{}'::jsonb);

-- ════ D. admin ════════════════════════════════════════════════════════════════════════════════════════
select pg_temp.as_user(pg_temp.u(5));
select pg_temp.raises('admin list: not an admin → refused', 'select * from public.admin_income_checks()', 'Admins only');
select pg_temp.raises('admin one: not an admin → refused', format('select public.admin_income_check(%L)', (pg_temp.row_of(3)).id), 'Admins only');
select pg_temp.check('admin: anon cannot even call them',
  not has_function_privilege('anon', 'public.admin_income_checks(text, integer)', 'execute')
  and not has_function_privilege('anon', 'public.admin_income_check(uuid)', 'execute'));
select pg_temp.as_user(pg_temp.u(99));
select pg_temp.check('admin list: held and undecided first, then newest first',
  (select (array_agg(outcome order by ord))[1] = 'held' and array_agg(outcome order by outcome) = array['held', 'not_yet', 'result']
   from (select outcome, row_number() over () ord from public.admin_income_checks()) x),
  (select string_agg(outcome || ':' || team_status, ',') from public.admin_income_checks()));
select pg_temp.check('admin list: filter by outcome and by team status',
  (select count(*) = 1 from public.admin_income_checks('held')) and (select count(*) = 3 from public.admin_income_checks('pending'))
  and (select count(*) = 1 from public.admin_income_checks(null, 1)));
select pg_temp.check('admin one: answers, reads, result and file paths',
  (select v->'intake'->>'band' = 'b20' and v->'reads' ? 'proof' and v->'result'->>'outcome' = 'result' and v->'files'->0->>'path' like '%intake-proof-1.jpg'
   from (select public.admin_income_check((pg_temp.row_of(3)).id) v) x));

-- ════ E. the 30-day statement from every applicant (section 8: prescreen_config.history_all) ═════════════
select pg_temp.switch(true);
-- fresh people with no pre-screening yet
insert into public.users (id, cs, created_at) select pg_temp.u(n), 15, '2026-11-20+07' from generate_series(41, 45) n;
select pg_temp.as_user(pg_temp.u(41));
create temp table hist_off as select public.pre_screening_start('Test TwentyOne', null, null, array['v2', 'intake']) r;
select pg_temp.check('history_all missing: no rule stamped, the reply is as before',
  (select intake_reads is null from pg_temp.row_of(41)) and (select r->'intake_reads' = '{}'::jsonb from hist_off),
  (select coalesce((select intake_reads::text from pg_temp.row_of(41)), 'NULL') || ' / ' || (select r::text from hist_off)));
update public.telegram_bot_settings set value = (value::jsonb || jsonb_build_object('history_all', jsonb_build_array(pg_temp.u(42)::text)))::text where key = 'prescreen_config';
select pg_temp.as_user(pg_temp.u(42));
create temp table hist_test as select public.pre_screening_start('Test TwentyTwo', null, null, array['v2', 'intake']) r;
select pg_temp.as_user(pg_temp.u(43));
select public.pre_screening_start('Test TwentyThree', null, null, array['v2', 'intake']);
select pg_temp.check('history_all = a list of test accounts: only those are stamped, and the reply carries it',
  (select intake_reads = '{"rules": {"history30": true}}'::jsonb from pg_temp.row_of(42))
  and (select r->'intake_reads'->'rules'->'history30' = 'true'::jsonb from hist_test)
  and (select intake_reads is null from pg_temp.row_of(43)));
update public.telegram_bot_settings set value = (value::jsonb || '{"history_all": true}'::jsonb)::text where key = 'prescreen_config';
select pg_temp.as_user(pg_temp.u(44));
select public.pre_screening_start('Test TwentyFour', null, null, array['v2', 'intake']);
select pg_temp.check('history_all = true: everyone new is stamped; a row is stamped once, at its start',
  (select intake_reads->'rules'->'history30' = 'true'::jsonb from pg_temp.row_of(44))
  and (select intake_reads is null from pg_temp.row_of(43)));
select public.intake_save_read((pg_temp.row_of(42)).id, 'proof', '{"path": "x/intake-proof-1.jpg", "status": "read"}'::jsonb);
select pg_temp.check('a saved read keeps the stamp',
  (select intake_reads->'rules'->'history30' = 'true'::jsonb and intake_reads ? 'proof' from pg_temp.row_of(42)));
update public.telegram_bot_settings set value = (value::jsonb || '{"history_all": [], "intake": false}'::jsonb)::text where key = 'prescreen_config';
select pg_temp.as_user(pg_temp.u(45));
select public.pre_screening_start('Test TwentyFive', null, null, array['v2', 'intake']);
select pg_temp.check('the income questions off: no row is stamped whatever history_all says',
  (select intake_reads is null and not intake_flow from pg_temp.row_of(45)));
select pg_temp.switch(true);
update public.telegram_bot_settings set value = (value::jsonb || '{"history_all": "yes"}'::jsonb)::text where key = 'prescreen_config';
select pg_temp.check('history_all: anything but true or a list is off', not app_private.intake_history_all(pg_temp.u(42)));
update public.telegram_bot_settings set value = (value::jsonb - 'history_all')::text where key = 'prescreen_config';
select pg_temp.check('history_all: borrowers cannot call the rule', not has_function_privilege('authenticated', 'app_private.intake_history_all(uuid)', 'execute'));
delete from public.pre_screenings where user_id in (pg_temp.u(41), pg_temp.u(42), pg_temp.u(43), pg_temp.u(44), pg_temp.u(45));

-- Fix round 2026-11-30 (review s6): with the ladder gate CLOSED approval gives staging's start ($15 stays) and
-- the ceiling is staging's; with it open the same borrower starts at $10.
update public.ladder_deploy_state set functions_deployed_at = null;
insert into public.users (id, cs, monthly_income, income_type, created_at, loan_access_status) values
  (pg_temp.u(9401), 15, '10_14k', 'full-time', '2026-11-10+07', 'none'), (pg_temp.u(9402), 15, '10_14k', 'full-time', '2026-11-10+07', 'none');
update public.users set loan_access_status = 'approved' where id = pg_temp.u(9401);
select pg_temp.check('review fix: gate closed: a never-funded tier 2 borrower approved keeps $15, and the ceiling is staging''s ($60, "group": null)',
  (select cs = 15 from public.users where id = pg_temp.u(9401))
  and app_private.limit_ceiling(pg_temp.u(9401)) = app_private.limit_ceiling_legacy(pg_temp.u(9401)) || '{"group": null}'::jsonb
  and (app_private.limit_ceiling(pg_temp.u(9401))->>'ceiling')::numeric = 60,
  app_private.limit_ceiling(pg_temp.u(9401))::text);
update public.ladder_deploy_state set functions_deployed_at = timestamptz '2026-10-01 00:00:00+07';
update public.users set loan_access_status = 'approved' where id = pg_temp.u(9402);
select pg_temp.check('review fix: gate open: the same kind of borrower approved starts at $10 (tier 2, cap 25)',
  (select cs = 10 from public.users where id = pg_temp.u(9402)) and (app_private.limit_ceiling(pg_temp.u(9402))->>'ceiling')::numeric = 25);

select name, ok, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' as summary from results;
\else
-- Minimal stand-ins for the Supabase pieces the three migrations depend on (the ladder file's stand-ins, copied
-- from supabase/tests/ladder5.test.sql, plus pre-screening, storage and settings). Originally: the pieces the two ladder migrations depend on, shaped like the live database
-- BEFORE they are applied (the old limit_ceiling, the old guard, the 3-argument admin_set_limit_ceiling, the
-- ">= 15" check, the old notify trigger, the loan-request gate, the facility-link trigger).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create schema if not exists app_private;
create schema if not exists private;
-- As on live: borrowers reach public and (for the admin check) private, but NOT app_private. A trigger that
-- runs as the borrower and calls into app_private fails here exactly as it would live.
grant usage on schema public, private to anon, authenticated;
create type public.loan_status as enum ('Requested', 'Lent', 'Cancelled');
create type public.repayment_status as enum ('Unpaid', 'Partial', 'Paid');
create table public.users (
  id uuid primary key, cs integer default 15, credit_progression_paused boolean, loan_access_status text default 'approved',
  monthly_income text, income_type text, is_world_id text, is_didit text default 'ACTIVE', mal integer default 3, market text, market_set_at timestamptz,
  payday_type text, payday_start integer, payday_end integer, monthly_expenses text, other_income text, profession text,
  created_at timestamptz not null default now());
create table public.loans (
  id uuid primary key default gen_random_uuid(), borrower_user_id uuid references public.users(id), loan_amount numeric,
  credit_limit_at_repayment numeric, loan_status public.loan_status not null default 'Requested',
  repayment_status public.repayment_status default 'Unpaid', repaid_amount numeric default 0, total_repayment_amount numeric,
  funded_at timestamptz, repaid_at timestamptz, due_date timestamptz, refunded_at timestamptz, created_at timestamptz not null default now(),
  lender_user_id uuid, lender_wallet text, hash text[] default '{}', onchain_loan_id text, onchain_request_id text,
  is_sellable boolean not null default false, listing_price numeric, listing_tx_hash text, loan_note_owner_wallet text,
  interest_returned_at timestamptz, interest_return_hash text, is_test boolean default false, market text,
  repay_idr numeric, repaid_idr numeric);
create table public.limit_boost_spins (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id) on delete cascade,
  loan_id uuid references public.loans(id) on delete set null, drawn numeric not null, from_limit numeric not null,
  to_limit numeric not null, created_at timestamptz not null default now(), seen_at timestamptz,
  unlocks_at timestamptz not null default now(), applied_at timestamptz default now(), waited boolean not null default false,
  bonus numeric not null default 0);
create unique index limit_boost_spins_loan_uniq on public.limit_boost_spins (loan_id) where loan_id is not null;
create table public.limit_spin_bonus_bank (
  user_id uuid primary key references public.users(id) on delete cascade, banked_at timestamptz not null default now());
create table public.admin_audit_logs (
  actor_user_id uuid, action text, target_table text, target_user_id uuid, metadata jsonb, created_at timestamptz default now());
create table public.borrower_limit_ceilings (
  user_id uuid primary key references public.users(id) on delete cascade, ceiling_usd numeric not null check (ceiling_usd >= 15),
  note text, set_by uuid, set_at timestamptz not null default now());
create table public.income_documents (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id), doc_type text,
  decision text, status text, risk text, verdict text, score numeric, flags jsonb, metrics jsonb, extracted jsonb,
  created_at timestamptz not null default now());
-- pre_screenings with the columns the live functions use (as on live before this migration).
create table public.pre_screenings (
  id uuid primary key default gen_random_uuid(), user_id uuid references public.users(id), grade jsonb, graded_at timestamptz,
  verdict text, team_decision text, team_rejected_at timestamptz, created_at timestamptz not null default now(),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''), ref_code text, name text, status text not null default 'open',
  video_id text, video_watched boolean, videos_watched integer, questions jsonb not null default '[]'::jsonb, answers jsonb,
  income_files jsonb, ip text, browser text, claimed_at timestamptz, sent_at timestamptz, asks jsonb not null default '{}'::jsonb,
  team_reason text, auto_check jsonb, draft_answers jsonb not null default '{}'::jsonb, draft_docs jsonb, draft_videos integer,
  draft_at timestamptz);
revoke all on public.users, public.loans, public.limit_boost_spins, public.limit_spin_bonus_bank, public.borrower_limit_ceilings,
  public.income_documents, public.pre_screenings, public.admin_audit_logs from anon, authenticated;
-- The admin check: here, one table of made-up admins.
create table public.test_admins (user_id uuid primary key);
create or replace function private.current_user_is_admin() returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.test_admins a where a.user_id = auth.uid()) $$;
grant execute on function private.current_user_is_admin() to authenticated;
-- pg_net and the vault: the call is recorded instead of sent.
create schema if not exists net;
create schema if not exists vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
insert into vault.decrypted_secrets values ('SUPABASE_PROJECT_URL', 'http://test'), ('SUPABASE_SECRET_KEY', 'k'), ('ADMIN_API_TOKEN', 't');
create table public.test_http (id serial primary key, url text, body jsonb);
create or replace function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint
language plpgsql as $$ begin insert into public.test_http (url, body) values (url, body); return 1; end $$;
-- Existing helpers, copied from the live definitions (20261128000000).
create or replace function app_private.safe_date(p_text text) returns date language plpgsql immutable set search_path to '' as $function$
begin
  if p_text is null or p_text !~ '^\d{4}-\d{2}-\d{2}' then
    return null;
  end if;
  return left(p_text, 10)::date;
exception when others then
  return null;
end;
$function$;
create or replace function app_private.income_doc_monthly_php(p_metrics jsonb, p_currency text, p_doc_type text)
returns numeric language plpgsql immutable set search_path to '' as $function$
declare
  v_net numeric;
  v_months numeric;
  v_regular numeric;
  v_in numeric;
begin
  if coalesce(upper(p_currency), 'PHP') <> 'PHP' then
    return null;
  end if;
  begin
    v_net := nullif(p_metrics->>'net_pay', '')::numeric;
    v_months := nullif(p_metrics->>'months_covered', '')::numeric;
    v_regular := nullif(p_metrics->'regular_deposits'->0->>'amount', '')::numeric;
    v_in := nullif(p_metrics->>'monthly_in', '')::numeric;
  exception when others then
    return null;
  end;
  if p_doc_type = 'payslip' and coalesce(v_net, 0) > 0 then
    return round(v_net / case when coalesce(v_months, 0) between 0.2 and 3 then v_months else 1 end);
  end if;
  if coalesce(v_regular, 0) > 0 then
    return round(v_regular);
  end if;
  if coalesce(v_in, 0) > 0 then
    return round(v_in);
  end if;
  if coalesce(v_net, 0) > 0 then
    return round(v_net);
  end if;
  return null;
end;
$function$;
-- The real one returns the start of the loan's second half; here: halfway between funding and the due date.
-- Live helpers the tier rules read (20261109160000): the end of the due day, and "fully repaid on time".
create or replace function app_private.loan_past_due_at(p_loan public.loans) returns timestamptz language sql stable set search_path to '' as $$
  select (((p_loan.due_date at time zone 'UTC')::date + 1)::timestamp at time zone 'Asia/Manila') $$;
create or replace function app_private.is_loan_repaid_on_time(p_loan public.loans) returns boolean language sql stable set search_path to '' as $$
  select p_loan.repayment_status::text = 'Paid' and p_loan.repaid_at < app_private.loan_past_due_at(p_loan) $$;
create or replace function app_private.loan_reward_from_at(l public.loans) returns timestamptz language sql stable as $$
  select l.funded_at + (l.due_date - l.funded_at) / 2 $$;
-- The ceiling as it is live today (20261128030000), twice: under its real name (the migration replaces it)
-- and as public.old_limit_ceiling, which nothing replaces, to compare legacy joiners against.
create or replace function app_private.limit_ceiling(p_user uuid)
returns jsonb language sql stable security definer set search_path to '' as $function$
  with team as (
    select c.ceiling_usd from public.borrower_limit_ceilings c where c.user_id = p_user
  ),
  docs as (
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
      d.created_at
    from public.income_documents d
    where d.user_id = p_user and d.decision = 'approved'
  ),
  doc as (
    select php, dated from docs
    where php > 0 and dated >= current_date - 90
    order by dated desc, created_at desc
    limit 1
  ),
  me as (
    select u.monthly_income, u.income_type from public.users u where u.id = p_user
  )
  select case
    when (select ceiling_usd from team) is not null
      then jsonb_build_object('ceiling', (select ceiling_usd from team), 'source', 'team')
    when (select php from doc) is not null
      then jsonb_build_object(
        'ceiling', case when (select php from doc) >= 23000 then 140 when (select php from doc) >= 12000 then 60 else 35 end,
        'source', 'income_proof',
        'monthly_php', (select php from doc),
        'proof_until', ((select dated from doc) + 90))
    else jsonb_build_object(
      'ceiling', case when (select income_type from me) = 'none' or (select monthly_income from me) = 'under_200' then 35 else 60 end,
      'source', 'sign_up',
      'answered', (select monthly_income from me) is not null)
  end;
$function$;
create or replace function public.old_limit_ceiling(p_user uuid)
returns jsonb language sql stable security definer set search_path to '' as $function$
  with team as (
    select c.ceiling_usd from public.borrower_limit_ceilings c where c.user_id = p_user
  ),
  docs as (
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
      d.created_at
    from public.income_documents d
    where d.user_id = p_user and d.decision = 'approved'
  ),
  doc as (
    select php, dated from docs
    where php > 0 and dated >= current_date - 90
    order by dated desc, created_at desc
    limit 1
  ),
  me as (
    select u.monthly_income, u.income_type from public.users u where u.id = p_user
  )
  select case
    when (select ceiling_usd from team) is not null
      then jsonb_build_object('ceiling', (select ceiling_usd from team), 'source', 'team')
    when (select php from doc) is not null
      then jsonb_build_object(
        'ceiling', case when (select php from doc) >= 23000 then 140 when (select php from doc) >= 12000 then 60 else 35 end,
        'source', 'income_proof',
        'monthly_php', (select php from doc),
        'proof_until', ((select dated from doc) + 90))
    else jsonb_build_object(
      'ceiling', case when (select income_type from me) = 'none' or (select monthly_income from me) = 'under_200' then 35 else 60 end,
      'source', 'sign_up',
      'answered', (select monthly_income from me) is not null)
  end;
$function$;
create or replace function public.my_limit_ceiling() returns jsonb language sql stable security definer set search_path to '' as $$
  select case when auth.uid() is null then null else app_private.limit_ceiling(auth.uid()) end $$;
revoke all on function public.my_limit_ceiling() from public, anon;
grant execute on function public.my_limit_ceiling() to authenticated;
-- The 3-argument admin setter as live (the migration must leave exactly one admin_set_limit_ceiling).
create or replace function public.admin_set_limit_ceiling(p_user uuid, p_ceiling numeric, p_note text default null)
returns jsonb language sql security definer set search_path to '' as $$ select '{"old": true}'::jsonb $$;
grant execute on function public.admin_set_limit_ceiling(uuid, numeric, text) to authenticated;
-- The guard trigger as live (the migration replaces the function only).
create or replace function app_private.guard_ladder_inputs() returns trigger language plpgsql set search_path to '' as $$
begin return new; end $$;
create trigger guard_ladder_inputs before insert or update on public.users
  for each row execute function app_private.guard_ladder_inputs();
-- The limit-up trigger as live.
create or replace function private.notify_limit_up() returns trigger language plpgsql security definer set search_path = '' as $$
begin return new; end $$;
create trigger zz_notify_limit_up after update of cs on public.users for each row
  when (new.cs > greatest(coalesce(old.cs, 15), 15) and new.loan_access_status = 'approved')
  execute function private.notify_limit_up();
-- The loan-request gate as live (body replaced by the migration; the trigger stays).
create or replace function public.enforce_borrower_credit_limits() returns trigger language plpgsql security definer set search_path = public as $$
begin return new; end $$;
create trigger trg_enforce_borrower_credit_limits before insert on public.loans
  for each row execute function public.enforce_borrower_credit_limits();
-- Lender credit facilities, enough for link_credit_facility_loan.
create table public.credit_facilities (id uuid primary key default gen_random_uuid(), lender_user_id uuid, start_date date);
create table public.credit_facility_loans (facility_id uuid, loan_id uuid primary key, rationale text);
create or replace function app_private.draft_facility_rationale(p_loan uuid) returns text language sql as $$ select 'test'::text $$;
create or replace function app_private.link_credit_facility_loan() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin return null; end $$;
create trigger zz_link_credit_facility_loan after insert or update of loan_status, funded_at, lender_user_id on public.loans
  for each row execute function app_private.link_credit_facility_loan();
-- Functions the migrations leave alone but the tests call, as they are live.
create or replace function public.my_unseen_limit_spin() returns jsonb language sql stable security definer set search_path to '' as $$
  select to_jsonb(s) - 'user_id' from public.limit_boost_spins s
  where s.user_id = auth.uid() and s.applied_at is not null and s.seen_at is null and s.applied_at > now() - interval '14 days'
  order by s.applied_at desc limit 1 $$;
grant execute on function public.my_unseen_limit_spin() to authenticated;
-- Settings, storage and the pre-screening helpers as live (the grader call is recorded, not sent).
create table public.telegram_bot_settings (key text primary key, value text);
insert into public.telegram_bot_settings values ('prescreen', 'on'),
  ('prescreen_config', '{"v2": true, "v2_money": true, "questions": [{"id":"intro","text":"Introduce yourself."},{"id":"borrowed","kind":"text","min":1,"text":"Have you borrowed before?"},{"id":"purpose","kind":"text","text":"What is this loan for?"},{"id":"grow","kind":"text","min":1,"text":"Side job?"}], "v2_questions": [{"id":"job","kind":"job","min":3,"text":"What is your job?"},{"id":"medical","kind":"medical","min":2,"text":"Medical?"}], "videos": [{"id":"v1","title":"One"}]}');
create schema if not exists storage;
create table storage.objects (bucket_id text, name text, created_at timestamptz not null default now());
create or replace function app_private.pre_screening_videos(cfg jsonb) returns jsonb language sql immutable set search_path to '' as $$
  select coalesce(cfg->'videos', '[]'::jsonb) $$;
create or replace function app_private.pre_screening_public_questions(p_questions jsonb) returns jsonb language sql immutable set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', q->>'id', 'text', q->>'text', 'kind', q->>'kind', 'min', q->'min')) order by n), '[]'::jsonb)
  from jsonb_array_elements(p_questions) with ordinality t(q, n) $$;
create or replace function app_private.pre_screening_call(p_body jsonb) returns void language sql security definer set search_path to '' as $$
  insert into public.test_http (url, body) values ('kyc-cross-check', p_body) $$;

-- The live pre-screening functions (20261128093000 start/save, 20261128190000 submit), unchanged.
create or replace function public.pre_screening_start(p_name text default null::text, p_ref text default null::text, p_browser text default null::text, p_caps text[] default null::text[])
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  cfg jsonb;
  qs jsonb;
  vids jsonb;
  ask_proof boolean;
  uid uuid := auth.uid();
  mine public.pre_screenings;
  clean_name text := nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 80), '');
  clean_ref text := nullif(left(regexp_replace(coalesce(p_ref, ''), '[^A-Za-z0-9._-]', '', 'g'), 40), '');
  caller_ip text := nullif(btrim(split_part(coalesce(
      current_setting('request.headers', true)::jsonb ->> 'cf-connecting-ip',
      current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ''), ',', 1)), '');
  daily_max integer;
  new_row public.pre_screenings;
begin
  if coalesce((select value from public.telegram_bot_settings where key = 'prescreen'), 'off') <> 'on' then
    return jsonb_build_object('status', 'closed');
  end if;
  begin
    cfg := (select value from public.telegram_bot_settings where key = 'prescreen_config')::jsonb;
  exception when others then
    cfg := null;
  end;
  qs := coalesce(cfg->'questions', '[]'::jsonb);
  if jsonb_typeof(qs) <> 'array' or jsonb_array_length(qs) = 0 then
    return jsonb_build_object('status', 'closed');
  end if;
  -- v2: job (+ the follow-ups the AI adds after it) and medical, after the usual questions.
  if uid is not null and 'v2' = any(coalesce(p_caps, '{}'::text[]))
     and coalesce((cfg->>'v2')::boolean, false) and jsonb_typeof(cfg->'v2_questions') = 'array' then
    qs := qs || (cfg->'v2_questions');
  end if;
  vids := coalesce(app_private.pre_screening_videos(cfg), '[]'::jsonb);
  ask_proof := coalesce((cfg->>'proof')::boolean, true);

  if uid is not null and exists (select 1 from public.pre_screenings where user_id = uid and status <> 'open') then
    return jsonb_build_object('status', 'sent');
  end if;

  if clean_name is null then
    return jsonb_build_object('status', 'ready', 'video', vids->0->>'id', 'videos', vids, 'proof', ask_proof,
                              'questions', app_private.pre_screening_public_questions(qs),
                              'v2', jsonb_path_exists(qs, '$[*] ? (@.kind == "job")'));
  end if;
  if length(clean_name) < 2 then raise exception 'bad_name'; end if;

  if uid is not null then
    select * into mine from public.pre_screenings
     where user_id = uid and status = 'open' and created_at > now() - interval '20 hours'
     order by created_at desc limit 1;
    if mine.id is not null then
      -- Picking up where they left off (another phone, a cleared page): the answers saved so far that
      -- still match their question, the proof files, and how many videos they watched.
      return jsonb_build_object('status', 'open', 'token', mine.token, 'video', vids->0->>'id', 'videos', vids, 'proof', ask_proof,
                                'questions', app_private.pre_screening_public_questions(mine.questions),
                                'v2', jsonb_path_exists(mine.questions, '$[*] ? (@.kind == "job")'),
                                'draft', coalesce((select jsonb_agg(e.value - '_text') from jsonb_each(mine.draft_answers) e
                                                    where exists (select 1 from jsonb_array_elements(mine.questions) x
                                                                   where x->>'id' = e.key and x->>'text' is not distinct from e.value->>'_text')), '[]'::jsonb),
                                'draft_docs', mine.draft_docs,
                                'draft_videos', mine.draft_videos);
    end if;
  end if;

  if uid is null then
    daily_max := coalesce(nullif((select value from public.telegram_bot_settings where key = 'prescreen_daily_max'), '')::integer, 40);
    if (select count(*) from public.pre_screenings where created_at > now() - interval '1 day' and user_id is null) >= daily_max then
      return jsonb_build_object('status', 'busy');
    end if;
    if caller_ip is not null
       and (select count(*) from public.pre_screenings where ip = caller_ip and created_at > now() - interval '1 day') >= 10 then
      return jsonb_build_object('status', 'busy');
    end if;
  end if;

  insert into public.pre_screenings (name, ref_code, video_id, questions, ip, browser, user_id, claimed_at)
  values (clean_name, clean_ref, (select string_agg(v->>'id', ',') from jsonb_array_elements(vids) v), qs, caller_ip,
          nullif(left(btrim(coalesce(p_browser, '')), 80), ''), uid, case when uid is not null then now() end)
  returning * into new_row;

  return jsonb_build_object('status', 'open', 'token', new_row.token, 'video', vids->0->>'id', 'videos', vids, 'proof', ask_proof,
                            'questions', app_private.pre_screening_public_questions(new_row.questions),
                            'v2', jsonb_path_exists(new_row.questions, '$[*] ? (@.kind == "job")'));
end;
$function$;
create or replace function public.pre_screening_save(
   p_token text,
   p_answer jsonb default null,
   p_docs jsonb default null,
   p_videos integer default null,
   p_drop text default null
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  s public.pre_screenings;
  q jsonb;
  d jsonb;
  qid text;
  docs jsonb := '[]'::jsonb;
  v_answers jsonb;
  saved_docs jsonb;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  if s.status <> 'open' then return jsonb_build_object('status', 'done'); end if;
  v_answers := coalesce(s.draft_answers, '{}'::jsonb);
  saved_docs := s.draft_docs;

  if p_drop is not null then
    v_answers := v_answers - left(p_drop, 40);
  end if;

  if jsonb_typeof(p_answer) = 'object' then
    qid := left(p_answer->>'q', 40);
    select x into q from jsonb_array_elements(s.questions) x where x->>'id' = qid limit 1;
    if q is not null then
      v_answers := v_answers || jsonb_build_object(qid, jsonb_strip_nulls(jsonb_build_object(
        'q', qid,
        'video', left(p_answer->>'video', 200),
        'audio', left(p_answer->>'audio', 200),
        'seconds', case when jsonb_typeof(p_answer->'seconds') = 'number' then least(greatest((p_answer->>'seconds')::numeric, 0), 600) end,
        'text', left(p_answer->>'text', 600),
        'first', left(p_answer->>'first', 600),
        'coach', left(p_answer->>'coach', 300),
        'choice', left(p_answer->>'choice', 20),
        'photo', left(p_answer->>'photo', 200),
        'source', left(p_answer->>'source', 10),
        'taken_at', left(p_answer->>'taken_at', 40),
        'file_modified_at', left(p_answer->>'file_modified_at', 40),
        'alt', case when p_answer->>'alt' = 'true' then true end,
        'skip', case when p_answer->>'skip' = 'true' then true end,
        'skip_reason', left(p_answer->>'skip_reason', 200),
        'doc', left(p_answer->>'doc', 200),
        'doc_mime', left(p_answer->>'doc_mime', 60),
        '_text', q->>'text')));
    end if;
  end if;

  if jsonb_typeof(p_docs) = 'array' and jsonb_array_length(p_docs) <= 6 then
    for d in select * from jsonb_array_elements(p_docs) loop
      if jsonb_typeof(d) = 'object' and d->>'path' is not null then
        docs := docs || jsonb_build_array(jsonb_build_object(
          'path', left(d->>'path', 200),
          'name', left(coalesce(d->>'name', ''), 200),
          'mime', left(coalesce(d->>'mime', ''), 60),
          'size', case when jsonb_typeof(d->'size') = 'number' then greatest((d->>'size')::numeric, 0)::bigint else 0 end));
      end if;
    end loop;
    saved_docs := docs;
  end if;

  update public.pre_screenings
     set draft_answers = v_answers,
         draft_docs = saved_docs,
         draft_videos = case when p_videos is null then draft_videos
                             else greatest(coalesce(draft_videos, 0), least(greatest(p_videos, 0), 20)) end,
         draft_at = now()
   where id = s.id;
  return jsonb_build_object('status', 'saved');
end;
$function$;
create or replace function public.pre_screening_submit(p_token text, p_watched boolean, p_files jsonb, p_docs jsonb default '[]'::jsonb, p_videos integer default null::integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  s public.pre_screenings;
  q jsonb;
  f jsonb;
  d jsonb;
  saved jsonb;
  clean jsonb := '[]'::jsonb;
  docs jsonb := '[]'::jsonb;
  in_docs jsonb;
  dropped text[] := '{}';
  path text;
  kind text;
  uploaded timestamptz;
  asked timestamptz;
  extra jsonb;
  selfie text;
  watched_n integer;
  video_n integer;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  if s.status <> 'open' then return jsonb_build_object('status', 'done'); end if;
  if jsonb_typeof(p_files) <> 'array' then raise exception 'bad_files'; end if;
  -- No files from the phone (a new phone, a lost page): the ones saved as they went.
  in_docs := coalesce(p_docs, '[]'::jsonb);
  if jsonb_typeof(in_docs) = 'array' and jsonb_array_length(in_docs) = 0 and jsonb_typeof(s.draft_docs) = 'array' then
    in_docs := s.draft_docs;
  end if;
  if jsonb_typeof(in_docs) <> 'array' or jsonb_array_length(in_docs) > 6 then
    raise exception 'bad_docs' using detail = 'proof';
  end if;

  for q in select * from jsonb_array_elements(s.questions) loop
    select x into f from jsonb_array_elements(p_files) x where x->>'q' = q->>'id' limit 1;
    -- Not on the phone: the answer saved as they went, if it answered this same question.
    if f is null then
      saved := s.draft_answers->(q->>'id');
      if saved is not null and saved->>'_text' is not distinct from q->>'text' then
        f := saved - '_text';
      end if;
    end if;
    kind := coalesce(q->>'kind', 'video');
    extra := '{}'::jsonb;

    if kind = 'photo' then
      if f is null or (f->>'photo' is null and coalesce((f->>'skip')::boolean, false) is not true) then
        raise exception 'missing_answer' using detail = 'q:' || (q->>'id');
      end if;
      path := f->>'photo';
      uploaded := null;
      asked := null;
      if path is not null then
        if path not like s.token || '/%' then raise exception 'file_not_found' using detail = 'q:' || (q->>'id'); end if;
        select o.created_at into uploaded from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path;
        if uploaded is null then raise exception 'file_not_found' using detail = 'q:' || (q->>'id'); end if;
        select max(t.v::timestamptz) into asked
          from jsonb_array_elements_text(coalesce(s.asks->(q->>'id'), '[]'::jsonb)) t(v)
         where t.v::timestamptz <= uploaded + interval '5 seconds';
      end if;
      extra := jsonb_build_object(
        'photo', path,
        'source', case when f->>'source' in ('camera', 'file') then f->>'source' end,
        'taken_at', left(f->>'taken_at', 40),
        'file_modified_at', left(f->>'file_modified_at', 40),
        'alt', case when (f->>'alt')::boolean then true end,
        'skip', case when path is null then true end,
        'skip_reason', case when path is null then left(btrim(coalesce(f->>'skip_reason', '')), 200) end,
        'asked_at', asked,
        'uploaded_at', uploaded,
        'late', case when path is not null then asked is null or uploaded - asked > interval '5 minutes 30 seconds' end,
        'tries', jsonb_array_length(coalesce(s.asks->(q->>'id'), '[]'::jsonb)));
    elsif kind = 'doc' then
      path := f->>'doc';
      if path is null then
        if not coalesce((q->>'optional')::boolean, false) then raise exception 'missing_answer' using detail = 'q:' || (q->>'id'); end if;
        clean := clean || jsonb_build_array(jsonb_build_object('q', q->>'id', 'skip', true));
        f := null;
        continue;
      end if;
      if path not like s.token || '/%'
         or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path) then
        raise exception 'file_not_found' using detail = 'q:' || (q->>'id');
      end if;
      extra := jsonb_build_object('doc', path, 'doc_mime', left(coalesce(f->>'doc_mime', ''), 60));
    else
      if f is null or (f->>'video' is null and f->>'audio' is null and length(btrim(coalesce(f->>'text', ''))) < 2) then
        if coalesce((q->>'optional')::boolean, false) then
          f := null;
          continue;
        end if;
        -- Money questions fail open on the page, so they never block here either.
        if q->>'id' ~ '^money_q' then
          dropped := dropped || (q->>'id');
          f := null;
          continue;
        end if;
        raise exception 'missing_answer' using detail = 'q:' || (q->>'id');
      end if;
      foreach path in array array[f->>'video', f->>'audio'] loop
        if path is not null and (path not like s.token || '/%'
           or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path)) then
          raise exception 'file_not_found' using detail = 'q:' || (q->>'id');
        end if;
      end loop;
      -- Typed intro: the selfie, kept only when it is really theirs and really there. Never an error.
      -- (`f` is the phone's answer or the saved draft, so both paths keep it.)
      selfie := null;
      if q->>'id' = 'intro' and f->>'photo' like s.token || '/intro-selfie-%'
         and exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = f->>'photo') then
        selfie := f->>'photo';
      end if;
      extra := jsonb_build_object(
        'video', f->>'video', 'audio', f->>'audio', 'photo', selfie,
        'seconds', least(greatest(coalesce((f->>'seconds')::numeric, 0), 0), 600),
        'text', nullif(left(btrim(coalesce(f->>'text', '')), 600), ''),
        'first', nullif(left(btrim(coalesce(f->>'first', '')), 600), ''),
        'coach', nullif(left(btrim(coalesce(f->>'coach', '')), 300), ''),
        'choice', case when kind = 'medical' and f->>'choice' in ('none', 'paid', 'future', 'ongoing') then f->>'choice' end);
    end if;

    clean := clean || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('q', q->>'id') || extra));
    f := null;
  end loop;

  for d in select * from jsonb_array_elements(in_docs) loop
    path := d->>'path';
    if path is null or path not like s.token || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path) then
      raise exception 'file_not_found' using detail = 'proof';
    end if;
    docs := docs || jsonb_build_array(jsonb_build_object(
      'path', path,
      'name', left(coalesce(d->>'name', ''), 200),
      'mime', left(coalesce(d->>'mime', ''), 60),
      'size', greatest(coalesce((d->>'size')::bigint, 0), 0)));
  end loop;

  -- Videos watched: the most either the phone or the saved progress says.
  watched_n := greatest(coalesce(p_videos, 0), coalesce(s.draft_videos, 0));
  video_n := coalesce(array_length(string_to_array(nullif(s.video_id, ''), ','), 1), 0);

  update public.pre_screenings
     set status = 'sent', answers = clean, income_files = docs,
         video_watched = coalesce(p_watched, false) or (video_n > 0 and watched_n >= video_n),
         videos_watched = case when p_videos is null and s.draft_videos is null then null else least(greatest(watched_n, 0), 20) end,
         questions = case when cardinality(dropped) = 0 then questions else
           coalesce((select jsonb_agg(x order by n) from jsonb_array_elements(questions) with ordinality t(x, n)
                      where not (x->>'id' = any(dropped))), '[]'::jsonb) end,
         sent_at = now()
   where id = s.id;
  perform app_private.pre_screening_call(jsonb_build_object('prescreen', s.id));
  return jsonb_build_object('status', 'done');
end;
$function$;
grant execute on function public.pre_screening_start(text, text, text, text[]) to anon, authenticated;
grant execute on function public.pre_screening_save(text, jsonb, jsonb, integer, text) to anon, authenticated;
grant execute on function public.pre_screening_submit(text, boolean, jsonb, jsonb, integer) to anon, authenticated;
grant usage on schema app_private to postgres;

-- The same live start / submit again under old_* names, which nothing replaces: the switch-off tests compare
-- the migrated functions against them (same idea as old_limit_ceiling in ladder5.test.sql).
create or replace function public.old_pre_screening_start(p_name text default null::text, p_ref text default null::text, p_browser text default null::text, p_caps text[] default null::text[])
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  cfg jsonb;
  qs jsonb;
  vids jsonb;
  ask_proof boolean;
  uid uuid := auth.uid();
  mine public.pre_screenings;
  clean_name text := nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 80), '');
  clean_ref text := nullif(left(regexp_replace(coalesce(p_ref, ''), '[^A-Za-z0-9._-]', '', 'g'), 40), '');
  caller_ip text := nullif(btrim(split_part(coalesce(
      current_setting('request.headers', true)::jsonb ->> 'cf-connecting-ip',
      current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ''), ',', 1)), '');
  daily_max integer;
  new_row public.pre_screenings;
begin
  if coalesce((select value from public.telegram_bot_settings where key = 'prescreen'), 'off') <> 'on' then
    return jsonb_build_object('status', 'closed');
  end if;
  begin
    cfg := (select value from public.telegram_bot_settings where key = 'prescreen_config')::jsonb;
  exception when others then
    cfg := null;
  end;
  qs := coalesce(cfg->'questions', '[]'::jsonb);
  if jsonb_typeof(qs) <> 'array' or jsonb_array_length(qs) = 0 then
    return jsonb_build_object('status', 'closed');
  end if;
  -- v2: job (+ the follow-ups the AI adds after it) and medical, after the usual questions.
  if uid is not null and 'v2' = any(coalesce(p_caps, '{}'::text[]))
     and coalesce((cfg->>'v2')::boolean, false) and jsonb_typeof(cfg->'v2_questions') = 'array' then
    qs := qs || (cfg->'v2_questions');
  end if;
  vids := coalesce(app_private.pre_screening_videos(cfg), '[]'::jsonb);
  ask_proof := coalesce((cfg->>'proof')::boolean, true);

  if uid is not null and exists (select 1 from public.pre_screenings where user_id = uid and status <> 'open') then
    return jsonb_build_object('status', 'sent');
  end if;

  if clean_name is null then
    return jsonb_build_object('status', 'ready', 'video', vids->0->>'id', 'videos', vids, 'proof', ask_proof,
                              'questions', app_private.pre_screening_public_questions(qs),
                              'v2', jsonb_path_exists(qs, '$[*] ? (@.kind == "job")'));
  end if;
  if length(clean_name) < 2 then raise exception 'bad_name'; end if;

  if uid is not null then
    select * into mine from public.pre_screenings
     where user_id = uid and status = 'open' and created_at > now() - interval '20 hours'
     order by created_at desc limit 1;
    if mine.id is not null then
      -- Picking up where they left off (another phone, a cleared page): the answers saved so far that
      -- still match their question, the proof files, and how many videos they watched.
      return jsonb_build_object('status', 'open', 'token', mine.token, 'video', vids->0->>'id', 'videos', vids, 'proof', ask_proof,
                                'questions', app_private.pre_screening_public_questions(mine.questions),
                                'v2', jsonb_path_exists(mine.questions, '$[*] ? (@.kind == "job")'),
                                'draft', coalesce((select jsonb_agg(e.value - '_text') from jsonb_each(mine.draft_answers) e
                                                    where exists (select 1 from jsonb_array_elements(mine.questions) x
                                                                   where x->>'id' = e.key and x->>'text' is not distinct from e.value->>'_text')), '[]'::jsonb),
                                'draft_docs', mine.draft_docs,
                                'draft_videos', mine.draft_videos);
    end if;
  end if;

  if uid is null then
    daily_max := coalesce(nullif((select value from public.telegram_bot_settings where key = 'prescreen_daily_max'), '')::integer, 40);
    if (select count(*) from public.pre_screenings where created_at > now() - interval '1 day' and user_id is null) >= daily_max then
      return jsonb_build_object('status', 'busy');
    end if;
    if caller_ip is not null
       and (select count(*) from public.pre_screenings where ip = caller_ip and created_at > now() - interval '1 day') >= 10 then
      return jsonb_build_object('status', 'busy');
    end if;
  end if;

  insert into public.pre_screenings (name, ref_code, video_id, questions, ip, browser, user_id, claimed_at)
  values (clean_name, clean_ref, (select string_agg(v->>'id', ',') from jsonb_array_elements(vids) v), qs, caller_ip,
          nullif(left(btrim(coalesce(p_browser, '')), 80), ''), uid, case when uid is not null then now() end)
  returning * into new_row;

  return jsonb_build_object('status', 'open', 'token', new_row.token, 'video', vids->0->>'id', 'videos', vids, 'proof', ask_proof,
                            'questions', app_private.pre_screening_public_questions(new_row.questions),
                            'v2', jsonb_path_exists(new_row.questions, '$[*] ? (@.kind == "job")'));
end;
$function$;
create or replace function public.old_pre_screening_submit(p_token text, p_watched boolean, p_files jsonb, p_docs jsonb default '[]'::jsonb, p_videos integer default null::integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  s public.pre_screenings;
  q jsonb;
  f jsonb;
  d jsonb;
  saved jsonb;
  clean jsonb := '[]'::jsonb;
  docs jsonb := '[]'::jsonb;
  in_docs jsonb;
  dropped text[] := '{}';
  path text;
  kind text;
  uploaded timestamptz;
  asked timestamptz;
  extra jsonb;
  selfie text;
  watched_n integer;
  video_n integer;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  if s.status <> 'open' then return jsonb_build_object('status', 'done'); end if;
  if jsonb_typeof(p_files) <> 'array' then raise exception 'bad_files'; end if;
  -- No files from the phone (a new phone, a lost page): the ones saved as they went.
  in_docs := coalesce(p_docs, '[]'::jsonb);
  if jsonb_typeof(in_docs) = 'array' and jsonb_array_length(in_docs) = 0 and jsonb_typeof(s.draft_docs) = 'array' then
    in_docs := s.draft_docs;
  end if;
  if jsonb_typeof(in_docs) <> 'array' or jsonb_array_length(in_docs) > 6 then
    raise exception 'bad_docs' using detail = 'proof';
  end if;

  for q in select * from jsonb_array_elements(s.questions) loop
    select x into f from jsonb_array_elements(p_files) x where x->>'q' = q->>'id' limit 1;
    -- Not on the phone: the answer saved as they went, if it answered this same question.
    if f is null then
      saved := s.draft_answers->(q->>'id');
      if saved is not null and saved->>'_text' is not distinct from q->>'text' then
        f := saved - '_text';
      end if;
    end if;
    kind := coalesce(q->>'kind', 'video');
    extra := '{}'::jsonb;

    if kind = 'photo' then
      if f is null or (f->>'photo' is null and coalesce((f->>'skip')::boolean, false) is not true) then
        raise exception 'missing_answer' using detail = 'q:' || (q->>'id');
      end if;
      path := f->>'photo';
      uploaded := null;
      asked := null;
      if path is not null then
        if path not like s.token || '/%' then raise exception 'file_not_found' using detail = 'q:' || (q->>'id'); end if;
        select o.created_at into uploaded from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path;
        if uploaded is null then raise exception 'file_not_found' using detail = 'q:' || (q->>'id'); end if;
        select max(t.v::timestamptz) into asked
          from jsonb_array_elements_text(coalesce(s.asks->(q->>'id'), '[]'::jsonb)) t(v)
         where t.v::timestamptz <= uploaded + interval '5 seconds';
      end if;
      extra := jsonb_build_object(
        'photo', path,
        'source', case when f->>'source' in ('camera', 'file') then f->>'source' end,
        'taken_at', left(f->>'taken_at', 40),
        'file_modified_at', left(f->>'file_modified_at', 40),
        'alt', case when (f->>'alt')::boolean then true end,
        'skip', case when path is null then true end,
        'skip_reason', case when path is null then left(btrim(coalesce(f->>'skip_reason', '')), 200) end,
        'asked_at', asked,
        'uploaded_at', uploaded,
        'late', case when path is not null then asked is null or uploaded - asked > interval '5 minutes 30 seconds' end,
        'tries', jsonb_array_length(coalesce(s.asks->(q->>'id'), '[]'::jsonb)));
    elsif kind = 'doc' then
      path := f->>'doc';
      if path is null then
        if not coalesce((q->>'optional')::boolean, false) then raise exception 'missing_answer' using detail = 'q:' || (q->>'id'); end if;
        clean := clean || jsonb_build_array(jsonb_build_object('q', q->>'id', 'skip', true));
        f := null;
        continue;
      end if;
      if path not like s.token || '/%'
         or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path) then
        raise exception 'file_not_found' using detail = 'q:' || (q->>'id');
      end if;
      extra := jsonb_build_object('doc', path, 'doc_mime', left(coalesce(f->>'doc_mime', ''), 60));
    else
      if f is null or (f->>'video' is null and f->>'audio' is null and length(btrim(coalesce(f->>'text', ''))) < 2) then
        if coalesce((q->>'optional')::boolean, false) then
          f := null;
          continue;
        end if;
        -- Money questions fail open on the page, so they never block here either.
        if q->>'id' ~ '^money_q' then
          dropped := dropped || (q->>'id');
          f := null;
          continue;
        end if;
        raise exception 'missing_answer' using detail = 'q:' || (q->>'id');
      end if;
      foreach path in array array[f->>'video', f->>'audio'] loop
        if path is not null and (path not like s.token || '/%'
           or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path)) then
          raise exception 'file_not_found' using detail = 'q:' || (q->>'id');
        end if;
      end loop;
      -- Typed intro: the selfie, kept only when it is really theirs and really there. Never an error.
      -- (`f` is the phone's answer or the saved draft, so both paths keep it.)
      selfie := null;
      if q->>'id' = 'intro' and f->>'photo' like s.token || '/intro-selfie-%'
         and exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = f->>'photo') then
        selfie := f->>'photo';
      end if;
      extra := jsonb_build_object(
        'video', f->>'video', 'audio', f->>'audio', 'photo', selfie,
        'seconds', least(greatest(coalesce((f->>'seconds')::numeric, 0), 0), 600),
        'text', nullif(left(btrim(coalesce(f->>'text', '')), 600), ''),
        'first', nullif(left(btrim(coalesce(f->>'first', '')), 600), ''),
        'coach', nullif(left(btrim(coalesce(f->>'coach', '')), 300), ''),
        'choice', case when kind = 'medical' and f->>'choice' in ('none', 'paid', 'future', 'ongoing') then f->>'choice' end);
    end if;

    clean := clean || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('q', q->>'id') || extra));
    f := null;
  end loop;

  for d in select * from jsonb_array_elements(in_docs) loop
    path := d->>'path';
    if path is null or path not like s.token || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path) then
      raise exception 'file_not_found' using detail = 'proof';
    end if;
    docs := docs || jsonb_build_array(jsonb_build_object(
      'path', path,
      'name', left(coalesce(d->>'name', ''), 200),
      'mime', left(coalesce(d->>'mime', ''), 60),
      'size', greatest(coalesce((d->>'size')::bigint, 0), 0)));
  end loop;

  -- Videos watched: the most either the phone or the saved progress says.
  watched_n := greatest(coalesce(p_videos, 0), coalesce(s.draft_videos, 0));
  video_n := coalesce(array_length(string_to_array(nullif(s.video_id, ''), ','), 1), 0);

  update public.pre_screenings
     set status = 'sent', answers = clean, income_files = docs,
         video_watched = coalesce(p_watched, false) or (video_n > 0 and watched_n >= video_n),
         videos_watched = case when p_videos is null and s.draft_videos is null then null else least(greatest(watched_n, 0), 20) end,
         questions = case when cardinality(dropped) = 0 then questions else
           coalesce((select jsonb_agg(x order by n) from jsonb_array_elements(questions) with ordinality t(x, n)
                      where not (x->>'id' = any(dropped))), '[]'::jsonb) end,
         sent_at = now()
   where id = s.id;
  perform app_private.pre_screening_call(jsonb_build_object('prescreen', s.id));
  return jsonb_build_object('status', 'done');
end;
$function$;
\endif
