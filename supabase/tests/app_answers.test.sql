-- Whose answers from the app are copied into Messenger (20261228160000_app_answers_to_messenger.sql). Run with app_answers.sh.
\if :{?stand_ins}
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create table public.users (id uuid primary key default gen_random_uuid(), username text, display_name text, is_test boolean default false, user_role text default 'borrower',
  account_status text default 'active', loan_access_status text default 'none', blocked_for_good_at timestamptz, ghosted_at timestamptz, messenger_psid text,
  messenger_verified_at timestamptz, preferred_locale text default 'en', market text default 'PH');
create table public.messenger_contacts (contact_id text primary key, last_seen_at timestamptz, stopped_at timestamptz, last_out_at timestamptz, team_typed_at timestamptz);
create table public.stuck_chats (user_id uuid primary key, problem text default 'none', answered boolean default true);
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, questions jsonb, answers jsonb default '[]', questions_asked_at timestamptz default now(), created_at timestamptz default now());
create table public.proof_requests (id uuid primary key default gen_random_uuid(), user_id uuid, items jsonb, answers jsonb, ai_ask jsonb, submitted_at timestamptz);
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, status text, sent_at timestamptz);
create table public.intake_interview_steps (id bigserial primary key, pre_screening_id uuid, channel text default 'app', kind text default 'follow', how text, raw text, server jsonb, created_at timestamptz default now());
create table public.still_interested (contact_id text, answer text, asked_at timestamptz);
create table public.betting_goals (user_id uuid, state text, asked_at timestamptz);
create table public.telegram_bot_settings (key text primary key, value text);
-- As it is live.
create function public.income_doc_question_text(p_question jsonb, p_locale text, p_market text) returns text language sql immutable set search_path to '' as $f$
  select coalesce(case when p_locale = 'en' then null when p_market = 'ID' or p_locale = 'fil' then nullif(trim(p_question->>'local'), '') end, p_question->>'en');
$f$;
-- What the app shows this person now: here every question of their newest paper with no answer.
create function public.my_paper_questions() returns jsonb language sql stable security definer set search_path to '' as $f$
  select jsonb_build_object('doc', d.id, 'open', o.open) from public.income_documents d
  cross join lateral (select jsonb_agg(q) as open from jsonb_array_elements(d.questions) q where not exists (select 1 from jsonb_array_elements(d.answers) a where a->>'id' = q->>'id')) o
  where d.user_id::text = current_setting('request.jwt.claim.sub', true) and o.open is not null order by d.created_at desc limit 1
$f$;
\endif
\if :{?run_tests}
begin;
insert into public.telegram_bot_settings values ('app_answers_since', (now() - interval '3 days')::text);
create function pg_temp.person(p_name text) returns uuid language sql as $$
  with c as (insert into public.messenger_contacts (contact_id, last_seen_at, last_out_at) values (p_name, now() - interval '5 hours', now() - interval '4 hours'))
  insert into public.users (username, display_name, messenger_psid, messenger_verified_at) values (p_name, p_name, p_name, now() - interval '3 days') returning id;
$$;
-- A paper with three questions, p1 answered so many minutes ago.
create function pg_temp.paper(p_user uuid, p_minutes numeric default 10, p_answer text default 'No', p_via text default 'page') returns uuid language sql as $$
  insert into public.income_documents (user_id, questions, answers) values (p_user,
    '[{"id":"p1","en":"Did you edit it?","local":"In-edit mo ba?","kind":"text"},{"id":"p2","en":"Send the chat.","local":"I-send ang chat.","kind":"photo"},{"id":"p3","en":"Which bank?","kind":"text"}]',
    jsonb_build_array(jsonb_build_object('id', 'p1', 'a', p_answer, 'at', now() - make_interval(secs => (p_minutes * 60)::int), 'via', p_via))) returning id;
$$;
create function pg_temp.why(p_name text) returns text language sql as $$
  select coalesce((select coalesce(r.skip, 'copy') from public.users u, public.app_answers_due(array[u.id]) r where u.username = p_name), 'nothing');
$$;
create function pg_temp.now_(p_name text) returns text language sql as $$
  select coalesce((select string_agg((i->>'q') || '=' || coalesce(i->>'a', i->>'files'), ' | ') || ' +' || max(r.open_count) from public.app_answers_due() r, jsonb_array_elements(r.items) i where r.contact_id = p_name), 'nothing');
$$;
create function pg_temp.want(p_what text, p_is text, p_want text) returns void language plpgsql as $$
begin
  if p_is is distinct from p_want then raise exception '% : got %, wanted %', p_what, p_is, p_want; end if;
  raise notice 'ok %', p_what;
end $$;

do $$
declare v uuid; d uuid; s uuid; v_items jsonb; v_other uuid;
begin
  v := pg_temp.person('plain'); d := pg_temp.paper(v);
  perform pg_temp.want('answered 10 minutes ago, two still open', pg_temp.now_('plain'), 'Did you edit it?=No +2');
  perform pg_temp.want('the open paper', (select (r.open_doc = d)::text from public.app_answers_due(array[v]) r), 'true');
  update public.users set preferred_locale = 'fil' where id = v;
  perform pg_temp.want('in the words they saw', pg_temp.now_('plain'), 'In-edit mo ba?=No +2');
  update public.users set preferred_locale = 'en' where id = v;
  update public.income_documents set answers = answers || jsonb_build_array(jsonb_build_object('id', 'p2', 'a', 'photo:x/answers/1.jpg', 'at', now() - interval '8 minutes', 'via', 'page'),
    jsonb_build_object('id', 'p3', 'a', '[Not the borrower''s words: we did not show them this question.]', 'at', now() - interval '8 minutes', 'via', 'page')) where id = d;
  perform pg_temp.want('a photo is said, never its path; a line of our own code is left out; nothing open', pg_temp.now_('plain'), 'Did you edit it?=No | Send the chat.=1 +0');
  perform pg_temp.want('nothing kept of the other person', current_setting('request.jwt.claim.sub', true), '');

  select r.items into v_items from public.app_answers_due() r where r.user_id = v;
  perform pg_temp.want('claimed', public.app_answers_claim(v, 'plain', array[v_items->0->>'ref', v_items->1->>'ref'])::text, 'true');
  perform pg_temp.want('a second run gets nothing', public.app_answers_claim(v, 'plain', array[v_items->1->>'ref'])::text, 'false');
  perform pg_temp.want('no answers, no claim', public.app_answers_claim(v, 'plain', array[]::text[])::text, 'false');
  perform pg_temp.want('copied: not again', pg_temp.now_('plain'), 'nothing');
  update public.income_documents set answers = jsonb_build_array(answers->0, jsonb_build_object('id', 'p3', 'a', 'BPI', 'at', now() - interval '6 minutes')) where id = d;
  perform pg_temp.want('one more answer within half an hour waits', pg_temp.now_('plain') || pg_temp.why('plain'), 'nothingcopied_lately');
  update public.app_answer_copies set copied_at = now() - interval '40 minutes';
  perform pg_temp.want('then only the new one', pg_temp.now_('plain'), 'Which bank?=BPI +1');

  v := pg_temp.person('typing'); perform pg_temp.paper(v, 2);
  perform pg_temp.want('answered 2 minutes ago: maybe more is coming', pg_temp.why('typing') || pg_temp.now_('typing'), 'still_answeringnothing');
  v := pg_temp.person('inchat'); perform pg_temp.paper(v, 10, 'No', 'messenger');
  perform pg_temp.want('answered on Messenger: it is there already', pg_temp.why('inchat'), 'nothing');
  v := pg_temp.person('old'); perform pg_temp.paper(v, 60 * 30);
  perform pg_temp.want('answered 30 hours ago: too late', pg_temp.now_('old'), 'nothing');
  v := pg_temp.person('late'); perform pg_temp.paper(v, 90);
  perform pg_temp.want('held for 90 minutes: only by day', pg_temp.why('late'),
    case when extract(hour from now() at time zone 'Asia/Manila') between 8 and 20 then 'copy' else 'night' end);

  v := pg_temp.person('approved'); perform pg_temp.paper(v); update public.users set loan_access_status = 'approved' where id = v;
  perform pg_temp.want('approved, with a loan request: yes', pg_temp.why('approved'), 'copy');
  v := pg_temp.person('rejected'); perform pg_temp.paper(v); update public.users set loan_access_status = 'rejected' where id = v;
  perform pg_temp.want('turned down', pg_temp.why('rejected') || pg_temp.now_('rejected'), 'closednothing');
  v := pg_temp.person('twin'); perform pg_temp.paper(v); insert into public.users (username, messenger_psid, loan_access_status) values ('twin2', 'twin', 'rejected');
  perform pg_temp.want('turned down on another account of the same chat', pg_temp.why('twin'), 'closed');
  v := pg_temp.person('blocked'); perform pg_temp.paper(v); update public.users set blocked_for_good_at = now() where id = v;
  perform pg_temp.want('blocked', pg_temp.why('blocked'), 'closed');
  v := pg_temp.person('tester'); perform pg_temp.paper(v); update public.users set is_test = true where id = v;
  perform pg_temp.want('test account', pg_temp.why('tester'), 'test');
  insert into public.users (username) values ('nochat') returning id into v; perform pg_temp.paper(v);
  perform pg_temp.want('no Messenger', pg_temp.why('nochat') || pg_temp.now_('nochat'), 'no_messengernothing');

  v := pg_temp.person('closed'); perform pg_temp.paper(v); update public.messenger_contacts set last_seen_at = now() - interval '23.5 hours' where contact_id = 'closed';
  perform pg_temp.want('chat closed', pg_temp.why('closed') || pg_temp.now_('closed'), 'chat_closednothing');
  v := pg_temp.person('stop'); perform pg_temp.paper(v); update public.messenger_contacts set stopped_at = now() where contact_id = 'stop';
  perform pg_temp.want('wrote stop', pg_temp.why('stop'), 'stopped');
  v := pg_temp.person('team'); perform pg_temp.paper(v); update public.messenger_contacts set team_typed_at = now() - interval '1 hour' where contact_id = 'team';
  perform pg_temp.want('the team wrote an hour ago', pg_temp.why('team'), 'team_in_chat');
  update public.messenger_contacts set team_typed_at = now() - interval '3 hours' where contact_id = 'team';
  perform pg_temp.want('three hours ago', pg_temp.why('team'), 'copy');
  v := pg_temp.person('asks'); perform pg_temp.paper(v); insert into public.stuck_chats values (v, 'question', false);
  perform pg_temp.want('asked us something, nobody answered', pg_temp.why('asks'), 'waits_for_us');
  update public.stuck_chats set answered = true where user_id = v;
  perform pg_temp.want('answered', pg_temp.why('asks'), 'copy');
  v := pg_temp.person('wrote'); perform pg_temp.paper(v); update public.messenger_contacts set last_seen_at = now() - interval '20 minutes' where contact_id = 'wrote';
  perform pg_temp.want('wrote 20 minutes ago, nothing from us since', pg_temp.why('wrote'), 'just_wrote');
  v := pg_temp.person('told'); perform pg_temp.paper(v); update public.messenger_contacts set last_out_at = now() - interval '1 minute' where contact_id = 'told';
  perform pg_temp.want('something of ours went out a minute ago', pg_temp.why('told'), 'just_told');
  v := pg_temp.person('taps'); perform pg_temp.paper(v); insert into public.still_interested values ('taps', null, now() - interval '1 hour');
  perform pg_temp.want('two buttons wait for a tap', pg_temp.why('taps'), 'buttons');
  update public.still_interested set answer = 'yes';
  perform pg_temp.want('tapped', pg_temp.why('taps'), 'copy');
  v := pg_temp.person('bets'); perform pg_temp.paper(v); insert into public.betting_goals values (v, 'asked', now() - interval '1 hour');
  perform pg_temp.want('another question of ours waits for an answer', pg_temp.why('bets'), 'betting_question');

  v := pg_temp.person('link');
  insert into public.proof_requests (user_id, items, answers, ai_ask, submitted_at) values (v,
    '[{"id":"w","kind":"question","label":"Who is your boss?"},{"id":"b","kind":"proof","label":"A bill"},{"id":"h","kind":"proof","label":"History"},{"id":"n","kind":"proof","label":"Payslip"}]',
    '{"w":{"text":"Ana"},"b":{"text":"Name on it: my son"},"n":{"missing":true,"text":"site is down"}}',
    jsonb_build_object('list', '[{"id":"q1","en":"Who is Jo?","kind":"text"},{"id":"q2","en":"Send more.","kind":"file"}]'::jsonb,
      'answers', jsonb_build_array(jsonb_build_object('id', 'q1', 'a', 'my son', 'at', now() - interval '7 minutes'), jsonb_build_object('id', 'q2', 'files', 2, 'at', now() - interval '6 minutes'))),
    now() - interval '20 minutes');
  perform pg_temp.want('a proof link: its questions, what they cannot send, and ours after it', pg_temp.now_('link'), 'Who is your boss?=Ana | Payslip=site is down | Who is Jo?=my son | Send more.=2 +0');

  v := pg_temp.person('interview'); insert into public.pre_screenings (user_id, status) values (v, 'open') returning id into s;
  insert into public.intake_interview_steps (pre_screening_id, how, raw, server, created_at) values
    (s, 'ai', '15 & 30', '{"q":"Which days?","a":"15 & 30"}', now() - interval '50 minutes'), (s, 'video', null, '{"q":"Is that profit?"}', now() - interval '49 minutes'),
    (s, 'buttons', null, null, now() - interval '48 minutes'), (s, 'not_given', 'What?', '{"q":"Why?"}', now() - interval '47 minutes');
  insert into public.intake_interview_steps (pre_screening_id, how, raw, server, kind) values (s, 'parser', '3 kids', '{"q":"Household?"}', 'fact');
  perform pg_temp.want('still in the interview: nothing', pg_temp.why('interview'), 'nothing');
  update public.pre_screenings set status = 'graded', sent_at = now() - interval '6 minutes' where id = s;
  perform pg_temp.want('sent: only the follow-ups whose words were kept', (select string_agg((i->>'q') || '=' || coalesce(i->>'a', i->>'video'), ' | ') from public.app_answers_due() r, jsonb_array_elements(r.items) i where r.user_id = v), 'Which days?=15 & 30 | Is that profit?=true');

  update public.telegram_bot_settings set value = (now() - interval '3 minutes')::text;
  perform pg_temp.want('only answers after the start', (select count(*)::text from public.app_answers_due()), '0');
  update public.telegram_bot_settings set value = 'on';
  perform pg_temp.want('no time in it = off', (select count(*)::text from public.app_answers_due()), '0');
  delete from public.telegram_bot_settings;
  perform pg_temp.want('no row = off', (select count(*)::text from public.app_answers_due()), '0');
end $$;

do $$ begin
  if has_table_privilege('authenticated', 'public.app_answer_copies', 'select') or has_table_privilege('anon', 'public.app_answer_copies', 'select') then raise exception 'table open'; end if;
  if has_function_privilege('authenticated', 'public.app_answers_due(uuid[])', 'execute') or has_function_privilege('anon', 'public.app_answers_due(uuid[])', 'execute')
    or has_function_privilege('authenticated', 'public.app_answers_claim(uuid, text, text[])', 'execute') or has_function_privilege('anon', 'public.app_answers_claim(uuid, text, text[])', 'execute') then raise exception 'function open'; end if;
  if not has_function_privilege('service_role', 'public.app_answers_due(uuid[])', 'execute') or not has_function_privilege('service_role', 'public.app_answers_claim(uuid, text, text[])', 'execute') then raise exception 'service role shut out'; end if;
end $$;
rollback;
\echo all ok
\endif
