-- Tests for 20261216190000_send_links.sql (and what later migrations add to get_send_link). Run with supabase/tests/send_links.sh (a throwaway local Postgres).
-- Made-up people only.
\set ON_ERROR_STOP 1
\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
grant all on results to public;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.fails(p_sql text, p_like text) returns boolean language plpgsql as $$
begin
  execute p_sql; return false;
exception when others then return sqlerrm like p_like; end $$;
create or replace function pg_temp.put(p_name text) returns boolean language plpgsql as $$
begin
  insert into storage.objects (bucket_id, name) values ('income-docs', p_name); return true;
exception when insufficient_privilege then return false; end $$;

\set a '00000000-0000-0000-0000-00000000000a'
\set b '00000000-0000-0000-0000-00000000000b'
\set l '00000000-0000-0000-0000-00000000000c'
insert into auth.users values (:'a'), (:'b'), (:'l');
insert into public.users (id, user_role) values (:'a', 'borrower'), (:'b', null), (:'l', 'lender');

-- Making a link
select set_config('request.jwt.claim.sub', :'a', false);
select public.my_send_link() as ta \gset
select pg_temp.check('a borrower gets a link', length(:'ta') = 24);
select pg_temp.check('asking again gives the same link', public.my_send_link() = :'ta');
select public.my_send_link('papers_payslips') as tp \gset
select pg_temp.check('a paper has its own link', :'tp' <> :'ta');
select pg_temp.check('an unknown paper is any paper', public.my_send_link('drop table') = :'ta');
select set_config('request.jwt.claim.sub', :'l', false);
select pg_temp.check('a lender gets none', public.my_send_link() is null);
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('signed out gets none', public.my_send_link() is null);
select pg_temp.check('the bot gets the same link for them', public.send_link_for_user(:'a') = :'ta');
select public.send_link_for_user(:'b') as tb \gset
update public.telegram_bot_settings set value = 'off' where key = 'website_uploads';
select pg_temp.check('switch off: no link', public.send_link_for_user(:'a') is null);
select pg_temp.check('switch off: a link already sent still works', public.get_send_link(:'ta')->>'stage' = 'open');
update public.telegram_bot_settings set value = 'on' where key = 'website_uploads';

-- Who may call what
select pg_temp.check('anon cannot make links', not has_function_privilege('anon', 'public.my_send_link(text)', 'execute'));
select pg_temp.check('a borrower cannot make links for others', not has_function_privilege('authenticated', 'public.send_link_for_user(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.send_link_for_user(uuid)', 'execute'));
select pg_temp.check('the table is closed', not has_table_privilege('anon', 'public.send_links', 'select') and not has_table_privilege('authenticated', 'public.send_links', 'select'));

-- The page, signed out
set role anon;
select pg_temp.check('a wrong link is nothing', public.get_send_link('nope') is null);
select pg_temp.check('the page says open and where files go', public.get_send_link(:'ta')->>'folder' = :'a' || '/link-' || :'ta' and public.get_send_link(:'ta')->'last' = 'null'::jsonb);
select pg_temp.check('a file goes into the link''s folder', pg_temp.put(:'a' || '/link-' || :'ta' || '/one.jpg'));
select pg_temp.check('not into the person''s own folder', not pg_temp.put(:'a' || '/one.jpg'));
select pg_temp.check('not into someone else''s', not pg_temp.put(:'b' || '/link-' || :'ta' || '/one.jpg'));
select pg_temp.check('not with a made-up token', not pg_temp.put(:'a' || '/link-000000000000000000000000/one.jpg'));
select pg_temp.check('not deeper', not pg_temp.put(:'a' || '/link-' || :'ta' || '/x/one.jpg'));
select pg_temp.check('a file never uploaded is refused', pg_temp.fails(format('select public.submit_send_link(%L, %L)', :'ta', jsonb_build_array(jsonb_build_object('path', :'a' || '/link-' || :'ta' || '/ghost.jpg'))), 'file not found'));
select pg_temp.check('another folder is refused', pg_temp.fails(format('select public.submit_send_link(%L, %L)', :'tb', jsonb_build_array(jsonb_build_object('path', :'a' || '/link-' || :'ta' || '/one.jpg'))), 'file not found'));
select pg_temp.check('no files is refused', pg_temp.fails(format('select public.submit_send_link(%L, %L)', :'ta', '[]'), 'send 1 to 10 files'));
select pg_temp.check('11 files is refused', pg_temp.fails(format('select public.submit_send_link(%L, %L)', :'ta', (select jsonb_agg(jsonb_build_object('path', :'a' || '/link-' || :'ta' || '/one.jpg')) from generate_series(1, 11))), 'send 1 to 10 files'));
select pg_temp.check('null files is refused', pg_temp.fails(format('select public.submit_send_link(%L, null)', :'ta'), 'send 1 to 10 files'));
select public.submit_send_link(:'ta', jsonb_build_array(jsonb_build_object('path', :'a' || '/link-' || :'ta' || '/one.jpg', 'name', 'one.jpg', 'mime', 'image/jpeg', 'size', '12')));
select pg_temp.check('then it says checking', public.get_send_link(:'ta')->'last'->>'stage' = 'checking' and public.get_send_link(:'ta')->'last'->>'files' = '1');
select pg_temp.check('another link of theirs does not show it', public.get_send_link(:'tp')->'last' = 'null'::jsonb);
reset role;
select pg_temp.check('it is the owner''s income document', (select count(*) from public.income_documents where user_id = :'a' and note = 'Sent on the website link' and files->0->>'size' = '12') = 1);
select pg_temp.check('the check was started', (select count(*) from net.calls where body ? 'income_doc') = 1);

update public.income_documents set status = 'done', verdict = 'looks_good', doc_type = 'payslip';
select pg_temp.check('read: got', public.get_send_link(:'ta')->'last'->>'stage' = 'got');
select pg_temp.check('read: no reason', public.get_send_link(:'ta')->'last'->>'reason' is null);
update public.income_documents set questions = '[{"id":"q1","en":"a"},{"id":"q2","en":"b"}]', answers = '[{"id":"q1"}]';
select pg_temp.check('one question still open: the number, not the words', public.get_send_link(:'ta')->'last'->>'questions' = '1' and public.get_send_link(:'ta')::text not like '%"en"%');
update public.income_documents set decision = 'approved', decided_by = '@team';
select pg_temp.check('a person decided: no question', public.get_send_link(:'ta')->'last'->>'questions' = '0');
update public.income_documents set decision = null, decided_by = null, questions = null, answers = '[]';
update public.income_documents set status = 'failed', verdict = 'resend', resend_reason = 'not_financial';
select pg_temp.check('not a paper: unclear', public.get_send_link(:'ta')->'last'->>'stage' = 'unclear');
-- 20261225190000: why, as the check's own code, so the page can say "a different paper" and not "a clearer photo"
select pg_temp.check('not a paper: the reason too', public.get_send_link(:'ta')->'last'->>'reason' = 'not_financial');
update public.income_documents set resend_reason = 'Juan sent a loan app screen';
select pg_temp.check('a reason the list does not know is never passed on', public.get_send_link(:'ta')->'last'->>'stage' = 'unclear' and public.get_send_link(:'ta')->'last'->>'reason' is null);
update public.income_documents set status = 'processing', resend_reason = 'not_financial';
select pg_temp.check('being read again: checking, no old reason', public.get_send_link(:'ta')->'last'->>'stage' = 'checking' and public.get_send_link(:'ta')->'last'->>'reason' is null);
update public.income_documents set status = 'failed';
update public.income_documents set resend_reason = 'password_protected';
select pg_temp.check('locked', public.get_send_link(:'ta')->'last'->>'stage' = 'locked' and public.get_send_link(:'ta')->'last'->>'reason' is null);
update public.income_documents set resend_reason = null, verdict = 'needs_review';
select pg_temp.check('our reader failed: got (a person looks)', public.get_send_link(:'ta')->'last'->>'stage' = 'got');

-- Which paper it is for
set role anon;
select pg_temp.put(:'a' || '/link-' || :'tp' || '/pay.pdf');
select public.submit_send_link(:'tp', jsonb_build_array(jsonb_build_object('path', :'a' || '/link-' || :'tp' || '/pay.pdf', 'size', 'x')));
reset role;
select pg_temp.check('the paper is remembered', (select paper from public.paper_sends where user_id = :'a') = 'papers_payslips');

-- Follow-up questions waiting for their answers: what they add on the link is an answer of that round
insert into public.pre_screenings (id, user_id, followup_sent_at, followup_card, team_decision, asks) values
  ('00000000-0000-0000-0000-0000000000f1', :'a', now() - interval '3 hours', '{"chat":1,"msg":2}', null, '{}');
create temp view fu as select jsonb_array_length(followup_answers) n, followup_answers->-1->>'photo' last, followup_answers->-1->>'at' stamped
  from public.pre_screenings where id = '00000000-0000-0000-0000-0000000000f1';
create function pg_temp.sent(p_note text default 'Sent on the website link') returns void language sql as $$
  insert into public.income_documents (user_id, files, note)
  values ('00000000-0000-0000-0000-00000000000a', '[{"path":"p/one.jpg"},{"path":"p/two.jpg"}]', p_note) $$;
select pg_temp.sent();
select pg_temp.check('a round that waits takes the photos as answers', (select n = 2 and last = 'p/two.jpg' and stamped::timestamptz <= now() from fu));
select pg_temp.sent(null);
select pg_temp.check('a send from /documents is not touched', (select n = 2 from fu));
update public.pre_screenings set asks = '{"_loop":{"stopped":"team stepped in"}}';
select pg_temp.sent();
select pg_temp.check('a stopped loop takes nothing', (select n = 2 from fu));
update public.pre_screenings set asks = '{"_loop":{"stopped":null}}', followup_sent_at = now() - interval '25 hours';
select pg_temp.sent();
select pg_temp.check('a round older than a day takes nothing', (select n = 2 from fu));
update public.pre_screenings set followup_sent_at = now() - interval '1 hour', team_decision = 'good';
select pg_temp.sent();
select pg_temp.check('a decided one takes nothing', (select n = 2 from fu));
update public.pre_screenings set team_decision = null;
alter table public.pre_screenings add constraint broken check (jsonb_array_length(followup_answers) <= 2);
select pg_temp.sent();
select pg_temp.check('a failing answer never stops the send', (select n = 2 from fu) and (select count(*) >= 6 from public.income_documents where files->0->>'path' = 'p/one.jpg'));
delete from public.income_documents where files->0->>'path' = 'p/one.jpg';
-- Turned down: told they need to send nothing more, so the link closes and no new one is made
update public.users set loan_access_status = 'rejected' where id = :'a';
select pg_temp.check('turned down: no new link', public.send_link_for_user(:'a') is null);
set role anon;
select pg_temp.check('turned down: the link is closed, no folder', public.get_send_link(:'ta')->>'stage' = 'expired' and public.get_send_link(:'ta')->'folder' = 'null'::jsonb);
select pg_temp.check('turned down: takes no file', not pg_temp.put(:'a' || '/link-' || :'ta' || '/no.jpg'));
select pg_temp.check('turned down: takes no send', pg_temp.fails(format('select public.submit_send_link(%L, %L)', :'ta', jsonb_build_array(jsonb_build_object('path', :'a' || '/link-' || :'ta' || '/one.jpg'))), 'link closed'));
reset role;
update public.users set loan_access_status = 'approved' where id = :'a';
select pg_temp.check('open again: the same link works again', public.send_link_for_user(:'a') = :'ta');

-- Limits
insert into public.income_documents (user_id, files) select :'b', '[]' from generate_series(1, 8);
set role anon;
select pg_temp.put(:'b' || '/link-' || :'tb' || '/one.jpg');
select pg_temp.check('8 sends a day at most', pg_temp.fails(format('select public.submit_send_link(%L, %L)', :'tb', jsonb_build_array(jsonb_build_object('path', :'b' || '/link-' || :'tb' || '/one.jpg'))), 'too many sends today'));
select count(pg_temp.put(:'b' || '/link-' || :'tb' || '/f' || n || '.jpg')) from generate_series(1, 79) n;
select pg_temp.check('80 files a link at most', not pg_temp.put(:'b' || '/link-' || :'tb' || '/f41.jpg'));
reset role;
update public.send_links set expires_at = now() - interval '1 minute' where token = :'ta';
set role anon;
select pg_temp.check('an old link says expired and gives no folder', public.get_send_link(:'ta')->>'stage' = 'expired' and public.get_send_link(:'ta')->'folder' = 'null'::jsonb);
select pg_temp.check('an old link takes no file', not pg_temp.put(:'a' || '/link-' || :'ta' || '/late.jpg'));
select pg_temp.check('an old link takes no send', pg_temp.fails(format('select public.submit_send_link(%L, %L)', :'ta', jsonb_build_array(jsonb_build_object('path', :'a' || '/link-' || :'ta' || '/one.jpg'))), 'link closed'));
reset role;
select pg_temp.check('a new link is made after the old one ends', public.send_link_for_user(:'a') <> :'ta');

select (case when ok then 'ok   ' else 'FAIL ' end) || name || coalesce(' · ' || detail, '') from results;
do $$ begin if exists (select 1 from results where not ok) then raise exception 'send_links: some checks failed'; end if; end $$;
\else
create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage; create schema app_private; create schema extensions; create schema vault; create schema net;
create extension pgcrypto with schema extensions;
grant usage on schema storage, public to anon, authenticated;
create table auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.users (id uuid primary key, user_role text, loan_access_status text);
create table public.telegram_bot_settings (key text primary key, value text, updated_at timestamptz default now(), description text);
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid not null, files jsonb not null, note text,
  status text not null default 'pending', doc_type text, verdict text, resend_reason text, error text, created_at timestamptz not null default now());
create table public.pre_screenings (id uuid primary key, user_id uuid, followup_sent_at timestamptz, followup_card jsonb, team_decision text,
  asks jsonb not null default '{}', followup_answers jsonb not null default '[]');
create table public.paper_sends (doc_id uuid primary key, user_id uuid, paper text, created_at timestamptz default now());
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant insert on storage.objects to anon, authenticated;
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('SUPABASE_PROJECT_URL', 'http://x'), ('ADMIN_API_TOKEN', 't');
create table net.calls (url text, body jsonb);
create or replace function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint language sql as $$
  insert into net.calls values (url, body); select 1::bigint $$;
\endif
