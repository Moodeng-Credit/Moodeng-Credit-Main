-- Tests of 20261227140000 (what is missing, person by person). Run: stuck_what_is_missing.sh. Made-up people only.
\if :{?run_tests}
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception E'% \n  got:  %\n  want: %', p_name, coalesce(p_got, '(null)'), coalesce(p_want, '(null)'); end if;
  raise notice 'ok %', p_name;
end $$;
-- a row of person_papers
create function pg_temp.p(id text, label text, state text, code text default null, days int default null, tone text default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('id', id, 'label', label, 'state', state, 'code', code, 'days', days,
    'tone', coalesce(tone, case state when 'done' then 'done' when 'waiting_team' then 'ours' when 'reading' then 'reading' else 'theirs' end))) $$;
create function pg_temp.words(p_stage jsonb, p_rows jsonb, p_asked text[] default '{}', p_extra text[] default '{}', f jsonb default '{}') returns text language sql as $$
  select app_private.stuck_missing_words(app_private.stuck_gaps(p_stage, p_rows, p_asked, p_extra, f)) $$;
\set hist '''papers_history'', ''One month of GCash or bank history'''
\set slips '''papers_payslips'', ''Payslips for the whole month'''

-- asked and not here / here and ours / nobody asked yet
select pg_temp.is('three kinds', pg_temp.words('{"stage": "decision", "blocker": "team_decision"}',
  jsonb_build_array(pg_temp.p(:hist, 'missing'), pg_temp.p(:slips, 'waiting_team'), pg_temp.p('papers_electric', 'Your electric bill', 'missing')), array['papers_history']),
  'Missing from them: one month of GCash or bank history. For us to look at: payslips for the whole month. Not asked for yet: electric bill.');
select pg_temp.is('the loan form asks for all of them', pg_temp.words('{"stage": "team_check", "blocker": "team_check_papers"}',
  jsonb_build_array(pg_temp.p(:hist, 'missing'))), 'Missing from them: one month of GCash or bank history.');
select pg_temp.is('too short, with the days', pg_temp.words('{"stage": "decision"}', jsonb_build_array(pg_temp.p(:hist, 'not_enough', 'short_history', 9))),
  'Missing from them: one month of GCash or bank history (only 9 days came).');
select pg_temp.is('one day', pg_temp.words('{"stage": "decision"}', jsonb_build_array(pg_temp.p(:hist, 'not_enough', 'short_history', 1))),
  'Missing from them: one month of GCash or bank history (only 1 day came).');
select pg_temp.is('a locked file and a different paper', pg_temp.words('{"stage": "decision"}',
  jsonb_build_array(pg_temp.p(:hist, 'waiting_team'), pg_temp.p(:slips, 'waiting_team')), '{}', '{}', '{"locked": true, "wrong": {"papers_payslips": "other"}}'),
  'Missing from them: one month of GCash or bank history (their file is locked) and payslips for the whole month (they sent a different paper).');
select pg_temp.is('half a month', pg_temp.words('{"stage": "decision"}', jsonb_build_array(pg_temp.p(:slips, 'not_enough', 'half_month'))),
  'Missing from them: payslips for the whole month (only half a month came).');
select pg_temp.is('half a month, but the other half came another way', pg_temp.words('{"stage": "decision"}', jsonb_build_array(pg_temp.p(:slips, 'not_enough', 'half_month')), '{}', '{}', '{"slips": true}'),
  'For us to look at: payslips for the whole month.');
select pg_temp.is('no health in a paper''s name', pg_temp.words('{"stage": "decision"}', jsonb_build_array(pg_temp.p('papers_bill', 'The prescription or hospital bill', 'missing'))),
  'Not asked for yet: the bill this loan is for.');
select pg_temp.is('a call they did not confirm', pg_temp.words('{"stage": "decision", "blocker": "answer_not_read", "detail": {"after": "good"}}', jsonb_build_array(pg_temp.p(:slips, 'missing'))),
  'Missing from them: a time for the video call. Not asked for yet: payslips for the whole month.');
select pg_temp.is('a call that is booked', pg_temp.words('{"stage": "decision", "blocker": "answer_not_read", "detail": {"after": "good", "call_at": "2026-12-28"}}', jsonb_build_array(pg_temp.p(:slips, 'done'))),
  'No paper is missing.');
select pg_temp.is('being read is not "nothing missing"', pg_temp.words('{"stage": "decision"}', jsonb_build_array(pg_temp.p(:slips, 'reading'))), 'Our AI is reading: payslips for the whole month.');
select pg_temp.is('no papers known, nothing to say', pg_temp.words('{"stage": "decision"}', '[]'), null);
select pg_temp.is('they say they have none: ours', pg_temp.words('{"stage": "papers"}', jsonb_build_array(pg_temp.p('papers_electric', 'Your electric bill', 'waiting_team') || '{"none": "said"}')),
  'For us to look at: electric bill (they say they have none).');

-- the chat
select pg_temp.is('a question nobody answered', app_private.stuck_chat_words('{"problem": "question", "problem_at": "2026-12-27T07:46:00Z", "waits": true, "asked": []}'),
  'They asked us something (Dec 27, 2:46 PM), nobody answered yet.');
select pg_temp.is('an answered question is over, what we asked stays', app_private.stuck_chat_words('{"problem": "question", "problem_at": "2026-12-27T07:46:00Z", "waits": false, "asked": ["payslip", "call"], "asked_at": "2026-12-27T08:00:00Z"}'),
  'Last asked in the chat (Dec 27): payslips and a time for the video call.');
select pg_temp.is('no loan wanted stays, answered or not', app_private.stuck_chat_words('{"problem": "no_loan", "problem_at": "2026-12-25T04:00:00Z", "waits": false}'),
  'They said they do not want the loan any more (Dec 25, 11:00 AM).');
select pg_temp.is('nothing', app_private.stuck_chat_words('{"problem": "none", "asked": []}'), null);
select pg_temp.is('not read', app_private.stuck_chat_words('{"problem": "none", "asked": [], "unread": true}'), 'Their Messenger chat could not be read: open it.');

-- with the tables: one person, a graded interview, a link answered with a locked file and a paper of another kind
insert into public.users (id, username, display_name) values (pg_temp.u(901), 'made-up-901', 'Made Up');
insert into public.messenger_contacts (user_id, contact_id, last_seen_at, team_typed_at) values (pg_temp.u(901), 'c901', now() - interval '40 minutes', null);
insert into public.pre_screenings (user_id, status, created_at, sent_at, graded_at) values (pg_temp.u(901), 'graded', now() - interval '2 days', now() - interval '1 day', now() - interval '1 day');
insert into public.proof_requests (id, user_id, status, items, files, created_at, sent_at, submitted_at) values
  (pg_temp.u(902), pg_temp.u(901), 'submitted', '[{"id": "papers_history"}, {"id": "papers_payslips"}]',
   '[{"item": "papers_history", "path": "a"}, {"item": "papers_payslips", "path": "b"}]', now() - interval '5 hours', now() - interval '5 hours', now() - interval '3 hours');
insert into public.document_scans (user_id, origin, slot, paths, doc_type, readable, extracted) values
  (pg_temp.u(901), 'proof_request', pg_temp.u(902)::text, array['b'], 'other', true, '{"doc_type": "other"}');
insert into public.test_papers values (pg_temp.u(901), jsonb_build_array(pg_temp.p(:hist, 'waiting_team'), pg_temp.p(:slips, 'waiting_team')));
insert into public.test_locked values (pg_temp.u(902));
create function pg_temp.row() returns jsonb language sql as $$ select x from jsonb_array_elements(app_private.stuck_people_rows(45)) x where x ->> 'user_id' = pg_temp.u(901)::text $$;
select pg_temp.is('the list carries it', pg_temp.row() ->> 'missing',
  'Missing from them: one month of GCash or bank history (their file is locked) and payslips for the whole month (they sent a different paper).');
select pg_temp.is('no chat read yet', pg_temp.row() ->> 'chat', null);
update public.document_scans set doc_type = 'payslip';
select pg_temp.is('the right kind of paper is ours to look at', app_private.paper_came_wrong(pg_temp.u(901), 'papers_payslips'), null);
update public.document_scans set doc_type = 'other', readable = false;
select pg_temp.is('not readable', app_private.paper_came_wrong(pg_temp.u(901), 'papers_payslips'), 'unreadable');
select pg_temp.is('a file nobody read yet: not known', app_private.paper_came_wrong(pg_temp.u(901), 'papers_history'), null);

select pg_temp.is('off: nobody is read, nobody is named', (select count(*) from public.stuck_chats_due(5))::text || public.stuck_chats_to_tell()::text, '0[]');
update public.telegram_bot_settings set value = 'on' where key in ('stuck_chats', 'stuck_chats_notice');
select pg_temp.is('on: their chat is due', (select string_agg(contact_id, ',') from public.stuck_chats_due(5)), 'c901');
select public.stuck_chats_save(pg_temp.u(901), 'c901', now(), jsonb_build_object('problem', 'question', 'problem_at', now() - interval '40 minutes', 'answered', false, 'asked', '["history"]'::jsonb, 'asked_at', now() - interval '5 hours'));
select pg_temp.is('read once', (select count(*) from public.stuck_chats_due(5))::text, '0');
do $$ begin
  if (select x ->> 'chat' from jsonb_array_elements(app_private.stuck_people_rows(45)) x where x ->> 'user_id' like '%901')
     not like 'They asked us something (%), nobody answered yet. Last asked in the chat (%): GCash, Maya or bank history.' then raise exception 'chat line'; end if;
  raise notice 'ok the chat is on the list';
end $$;
-- the notice only by day: the hour is the real one, so both ways are fine here
select pg_temp.is('named by day only', jsonb_array_length(public.stuck_chats_to_tell())::text,
  case when extract(hour from now() at time zone 'Asia/Bangkok') between 8 and 21 then '1' else '0' end);
select public.stuck_chats_told(jsonb_build_array(jsonb_build_object('user_id', c.user_id, 'problem_at', c.problem_at, 'files_at', k.submitted_at)))
  from public.stuck_chats c join public.proof_requests k on k.user_id = c.user_id where c.user_id = pg_temp.u(901);
select pg_temp.is('named once', public.stuck_chats_to_tell()::text, '[]');
-- one person can have two Messenger rows, and the team's typing may be on the other one
insert into public.messenger_contacts (user_id, contact_id, last_seen_at, team_typed_at) values (pg_temp.u(901), 'c902', now() - interval '3 days', now());
select pg_temp.is('two rows, one person: due once at most', (select count(*) from public.stuck_chats_due(20))::text, '0');
select pg_temp.is('the team wrote: nobody waits', app_private.stuck_chat_waits(c)::text, 'false') from public.stuck_chats c where c.user_id = pg_temp.u(901);
select public.stuck_chats_failed(pg_temp.u(901), 'c901', now()) from generate_series(1, 4);
select pg_temp.is('four times not read: it says so', app_private.stuck_chat_line(pg_temp.u(901)), 'Their Messenger chat could not be read: open it.');
do $$ begin
  begin perform public.stuck_chats_save('00000000-0000-0000-0000-000000000901', 'c901', now(), '{"problem": "cancer"}'); raise exception 'a word that is not on the list was saved';
  exception when check_violation then raise notice 'ok only words on the list are saved'; end;
end $$;
select pg_temp.is('nobody outside can call it', bool_or(has_function_privilege('authenticated', p.oid, 'execute'))::text, 'false')
  from pg_proc p where p.proname like 'stuck_chat%' or p.proname in ('person_gaps', 'paper_gap', 'stuck_gaps', 'stuck_missing_line', 'stuck_missing_words');
select 'all passed';
\else
-- stand-ins for what the two updates of stuck_people.sh do not bring
create table if not exists public.messenger_contacts (user_id uuid, contact_id text);
alter table public.messenger_contacts add column if not exists contact_id text, add column if not exists last_seen_at timestamptz, add column if not exists team_typed_at timestamptz, add column if not exists last_out_at timestamptz;
alter table public.pre_screenings add column if not exists sent_at timestamptz, add column if not exists graded_at timestamptz;
alter table public.proof_requests add column if not exists files jsonb, add column if not exists sent_at timestamptz, add column if not exists submitted_at timestamptz, add column if not exists declined_at timestamptz, add column if not exists expires_at timestamptz;
create table public.document_scans (user_id uuid, origin text, slot text, paths text[], doc_type text, readable boolean, extracted jsonb, created_at timestamptz default now());
create table public.test_locked (id uuid);
drop function app_private.link_pdf_waits(uuid);
create function app_private.link_pdf_waits(p uuid) returns jsonb language sql stable as $$ select '{"files": []}'::jsonb from public.test_locked where id = p $$;
create or replace function app_private.person_papers(p uuid) returns jsonb language sql stable as $$ select jsonb_build_object('rows', papers) from public.test_papers where user_id = p $$;
create function app_private.evidence_try_date(t text) returns date language sql stable as $$ select t::date $$;
create function app_private.paper_link_items(p text) returns text[] language sql stable as $$ select case p when 'papers_history' then array['papers_history', 'wallet'] when 'papers_payslips' then array['papers_payslips', 'work'] else array[p] end $$;
\endif
