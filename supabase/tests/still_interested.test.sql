-- Who may be asked "are you still interested?" (20261228140000_still_interested.sql, 20261228150000_still_interested_after_call_reminder.sql). Run with still_interested.sh.
\if :{?stand_ins}
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
create table public.users (id uuid primary key default gen_random_uuid(), username text, is_test boolean default false, user_role text default 'borrower', account_status text default 'active',
  loan_access_status text default 'none', blocked_for_good_at timestamptz, ghosted_at timestamptz, messenger_psid text, messenger_verified_at timestamptz, whatsapp_verified_at timestamptz,
  prescreen_path boolean default true, prescreen_start_nudges integer default 2, created_at timestamptz default now());
create table public.messenger_contacts (contact_id text primary key, last_seen_at timestamptz, stopped_at timestamptz, last_out_at timestamptz, team_typed_at timestamptz);
create table public.stuck_chats (user_id uuid primary key, problem text default 'none', problem_at timestamptz, answered boolean default true);
alter table public.users add column email text;
create function public.same_email_accounts(p uuid) returns table (id uuid) language sql stable as $f$ select o.id from public.users o, public.users u where u.id = p and o.id <> p and o.email = u.email $f$;
create table public.person_updates (id uuid default gen_random_uuid(), user_id uuid, ways text[], created_at timestamptz default now());
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, status text, team_decision text, draft_at timestamptz, book_nudged_at timestamptz, book_nudge_result text);
create table public.intake_interviews (pre_screening_id uuid, updated_at timestamptz, not_now_until date, help jsonb);
create table public.betting_goals (pre_screening_id uuid, user_id uuid, state text, asked_at timestamptz);
create table public.telegram_bot_settings (key text primary key, value text);
-- Our reminders as 20261227191000 left them, with a line somebody else added since.
create schema app_private;
create function app_private.our_reminders(p_user uuid) returns table (at timestamptz) language sql stable security definer set search_path to '' as $f$
  select x.at from (
    select n.created_at as at from public.person_updates n where n.user_id = p_user and cardinality(n.ways) > 0
    union all select g.asked_at from public.betting_goals g where g.user_id = p_user
    union all select p.draft_at from public.pre_screenings p where p.user_id = p_user and p.status = 'somebody else'
  ) x where x.at is not null and x.at <= now();
$f$;
\endif
\if :{?run_tests}
begin;
create function pg_temp.person(p_name text, p_hours numeric default 20) returns uuid language sql as $$
  with u as (insert into public.users (username, messenger_psid, messenger_verified_at) values (p_name, p_name, now() - interval '3 days') returning id),
  c as (insert into public.messenger_contacts (contact_id, last_seen_at) values (p_name, now() - make_interval(mins => (p_hours * 60)::int)))
  select id from u;
$$;
create function pg_temp.skip(p_name text) returns text language sql as $$
  select coalesce(r.skip, 'ask') from public.users u, public.still_interested_rows(array[u.id]) r where u.username = p_name;
$$;
create function pg_temp.due(p_name text) returns boolean language sql as $$ select exists (select 1 from public.still_interested_rows() r where r.contact_id = p_name); $$;
create function pg_temp.want(p_what text, p_is text, p_want text) returns void language plpgsql as $$
begin
  if p_is is distinct from p_want then raise exception '% : got %, wanted %', p_what, p_is, p_want; end if;
  raise notice 'ok %', p_what;
end $$;

do $$
declare v uuid; s uuid;
begin
  perform pg_temp.person('plain');
  perform pg_temp.want('plain', pg_temp.skip('plain') || pg_temp.due('plain'), 'asktrue');
  perform pg_temp.person('fresh', 2);
  perform pg_temp.want('wrote 2 hours ago: not on the list yet', pg_temp.due('fresh')::text, 'false');
  perform pg_temp.person('closed', 23.5);
  perform pg_temp.want('chat closed', pg_temp.skip('closed') || pg_temp.due('closed'), 'chat_closedfalse');

  v := pg_temp.person('approved'); update public.users set loan_access_status = 'approved' where id = v;
  perform pg_temp.want('approved', pg_temp.skip('approved') || pg_temp.due('approved'), 'settledfalse');
  v := pg_temp.person('rejected'); update public.users set loan_access_status = 'rejected' where id = v;
  perform pg_temp.want('rejected', pg_temp.skip('rejected'), 'settled');
  v := pg_temp.person('blocked'); update public.users set blocked_for_good_at = now() where id = v;
  perform pg_temp.want('blocked', pg_temp.skip('blocked'), 'settled');
  v := pg_temp.person('tester'); update public.users set is_test = true where id = v;
  perform pg_temp.want('test account', pg_temp.skip('tester'), 'test');
  v := pg_temp.person('lender'); update public.users set user_role = 'lender' where id = v;
  perform pg_temp.want('lender', pg_temp.skip('lender'), 'not_a_borrower');
  perform pg_temp.person('twin'); insert into public.users (username, messenger_psid, loan_access_status) values ('twin2', 'twin', 'approved');
  perform pg_temp.want('the same chat, approved on another account', pg_temp.skip('twin'), 'other_account');

  v := pg_temp.person('mail'); update public.users set email = 'a@example.com' where id = v;
  insert into public.users (username, email, loan_access_status) values ('mail2', 'a@example.com', 'approved');
  perform pg_temp.want('the same email, approved on another account', pg_temp.skip('mail'), 'other_account');
  v := pg_temp.person('question'); insert into public.stuck_chats values (v, 'question', now() - interval '20 hours', false);
  perform pg_temp.want('asked us something, nobody answered', pg_temp.skip('question') || pg_temp.due('question'), 'waits_for_usfalse');
  update public.stuck_chats set answered = true where user_id = v;
  perform pg_temp.want('answered', pg_temp.skip('question'), 'ask');
  v := pg_temp.person('noloan'); insert into public.stuck_chats values (v, 'no_loan', now() - interval '20 hours', true);
  perform pg_temp.want('said they do not want the loan', pg_temp.skip('noloan'), 'said_no_loan');
  perform pg_temp.person('hand'); update public.messenger_contacts set team_typed_at = now() - interval '15 hours' where contact_id = 'hand';
  perform pg_temp.want('the team wrote by hand 15 hours ago', pg_temp.skip('hand') || pg_temp.due('hand'), 'team_in_chatfalse');
  update public.messenger_contacts set team_typed_at = now() - interval '21 hours' where contact_id = 'hand';
  perform pg_temp.want('21 hours ago', pg_temp.skip('hand'), 'ask');

  perform pg_temp.person('stop'); update public.messenger_contacts set stopped_at = now() - interval '1 hour' where contact_id = 'stop';
  perform pg_temp.want('wrote stop', pg_temp.skip('stop'), 'stopped');
  perform pg_temp.person('back'); update public.messenger_contacts set stopped_at = now() - interval '2 days' where contact_id = 'back';
  perform pg_temp.want('stopped, then wrote again', pg_temp.skip('back'), 'ask');

  v := pg_temp.person('lately'); insert into public.still_interested (user_id, contact_id, step, asked_at) values (v, 'lately', 'reading', now() - interval '5 hours');
  perform pg_temp.want('asked 5 hours ago', pg_temp.skip('lately'), 'asked_lately');
  v := pg_temp.person('yes'); insert into public.still_interested (user_id, contact_id, step, asked_at, answer) values (v, 'yes', 'reading', now() - interval '21 hours', 'yes');
  perform pg_temp.want('said yes yesterday', (select coalesce(skip, 'ask') || asked || last_step from public.still_interested_rows(array[v])), 'ask1reading');
  v := pg_temp.person('three'); insert into public.still_interested (user_id, contact_id, step, asked_at) select v, 'three', 'reading', now() - i * interval '1 day' from generate_series(1, 3) i;
  perform pg_temp.want('three times already', pg_temp.skip('three') || pg_temp.due('three'), 'asked_enoughfalse');
  perform pg_temp.want('counts as our reminder, once each', (select count(*)::text from app_private.our_reminders(v)), '3');
  insert into public.pre_screenings (user_id, status, draft_at) values (v, 'somebody else', now() - interval '1 day');
  perform pg_temp.want('the line of somebody else is still there', (select count(*)::text from app_private.our_reminders(v)), '4');
  v := pg_temp.person('no'); insert into public.still_interested (user_id, contact_id, step, asked_at, answer) values (v, 'no', 'reading', now() - interval '40 days', 'no');
  perform pg_temp.want('said no 40 days ago', pg_temp.skip('no'), 'said_no');

  v := pg_temp.person('typing'); insert into public.pre_screenings (user_id, status, draft_at) values (v, 'open', now() - interval '5 minutes');
  perform pg_temp.want('answering now', pg_temp.skip('typing'), 'answering');
  v := pg_temp.person('later'); insert into public.pre_screenings (user_id, status) values (v, 'graded') returning id into s;
  insert into public.intake_interviews values (s, now() - interval '3 days', current_date + 20, '{"closed": "not_now"}');
  perform pg_temp.want('told to come back later', pg_temp.skip('later'), 'not_now');
  v := pg_temp.person('bets'); insert into public.betting_goals values (gen_random_uuid(), v, 'asked');
  perform pg_temp.want('a betting question is open', pg_temp.skip('bets'), 'betting_question');
  update public.betting_goals set state = 'done' where user_id = v;
  perform pg_temp.want('betting question answered', pg_temp.skip('bets'), 'ask');

  v := pg_temp.person('signup'); update public.users set prescreen_start_nudges = 1 where id = v;
  perform pg_temp.want('the sign-up reminder still has one: not on the list, but it may ask', pg_temp.skip('signup') || pg_temp.due('signup'), 'askfalse');
  insert into public.pre_screenings (user_id, status) values (v, 'graded');
  perform pg_temp.want('interview sent: on the list', pg_temp.due('signup')::text, 'true');
end $$;

-- told_at: when they last heard from us where they stand, in hours ago ('-' = never).
create function pg_temp.told(p_user uuid) returns text language sql as $$
  select coalesce(round(extract(epoch from now() - r.told_at) / 3600)::text, '-') || coalesce(r.skip, ' ask') from public.still_interested_rows(array[p_user]) r;
$$;
do $$
declare v uuid; s uuid; o uuid;
begin
  v := pg_temp.person('told');
  perform pg_temp.want('nothing told yet', pg_temp.told(v), '- ask');
  insert into public.pre_screenings (user_id, status, team_decision) values (v, 'graded', 'good') returning id into s;
  perform pg_temp.want('a yes for a call, no reminder yet', pg_temp.told(v), '- ask');
  update public.pre_screenings set book_nudged_at = now() - interval '1 hour', book_nudge_result = 'Messenger+text' where id = s;
  perform pg_temp.want('call reminder an hour ago', pg_temp.told(v), '1 ask');
  update public.pre_screenings set book_nudge_result = null where id = s;
  perform pg_temp.want('call offer after 12 quiet hours (no result saved)', pg_temp.told(v), '1 ask');
  update public.pre_screenings set book_nudge_result = 'unreached' where id = s;
  perform pg_temp.want('the reminder reached nobody', pg_temp.told(v), '- ask');
  update public.pre_screenings set book_nudge_result = 'past_steps' where id = s;
  perform pg_temp.want('the reminder was not sent', pg_temp.told(v), '- ask');
  insert into public.person_updates (user_id, ways, created_at) values (v, '{Messenger}', now() - interval '5 hours');
  perform pg_temp.want('an update 5 hours ago, no reminder', pg_temp.told(v), '5 ask');
  update public.pre_screenings set book_nudge_result = 'text' where id = s;
  perform pg_temp.want('both: the newest one', pg_temp.told(v), '1 ask');
  update public.pre_screenings set book_nudged_at = now() - interval '30 hours' where id = s;
  perform pg_temp.want('an old reminder does not hide a newer update', pg_temp.told(v), '5 ask');
  o := pg_temp.person('told2');
  perform pg_temp.want('the reminder of somebody else', pg_temp.told(o), '- ask');
end $$;

do $$ begin
  if has_table_privilege('authenticated', 'public.still_interested', 'select') or has_table_privilege('anon', 'public.still_interested', 'select') then raise exception 'table open'; end if;
  if has_function_privilege('authenticated', 'public.still_interested_rows(uuid[])', 'execute') or has_function_privilege('anon', 'public.still_interested_rows(uuid[])', 'execute') then raise exception 'function open'; end if;
  if not has_function_privilege('service_role', 'public.still_interested_rows(uuid[])', 'execute') then raise exception 'service role shut out'; end if;
end $$;
rollback;
\echo all ok
\endif
