-- Checks for 20261231235500_sent_before_we_read (run by sent_before_we_read.sh). Made-up people and papers only.
\if :{?stand_ins}
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema app_private; create schema private; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.me', true), '')::uuid $$;
create table public.telegram_bot_settings (key text primary key, value text);
insert into public.telegram_bot_settings values ('proof_guard', 'on'), ('income_doc_min_score', '50'), ('decline', 'on'),
  ('income_doc_tiers', '[{"min": 1, "months": 0, "fresh": false}, {"min": 60, "months": 2, "fresh": false}]');
create table public.users (id uuid primary key, is_test boolean, market text, loan_access_status text default 'approved', video_call_starts_at timestamptz);
create table public.loans (id uuid primary key default gen_random_uuid(), borrower_user_id uuid, lender_user_id uuid, loan_status text default 'Requested', loan_amount numeric,
  reason text, tracking_id text, market text, is_test boolean, funded_at timestamptz, created_at timestamptz default now(), on_hold_since timestamptz, on_hold_reason text);
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, status text default 'done', doc_type text default 'gcash_history', score int, verdict text,
  decision text, flags jsonb, metrics jsonb default '{}', questions jsonb, answers jsonb, questions_settled jsonb, error text, read_retry_at timestamptz, read_tries int default 0,
  analyzed_at timestamptz, created_at timestamptz default now());
create table public.proof_requests (id uuid primary key default gen_random_uuid(), user_id uuid, status text, created_by text, items jsonb default '[]', files jsonb default '[]', review text,
  reviewed_by text, reviewed_at timestamptz, submitted_at timestamptz, sent_at timestamptz, expires_at timestamptz default now() + interval '7 days', created_at timestamptz default now());
create table public.loan_cap_overrides (loan_id uuid);
create table public.video_call_no_shows (user_id uuid, kind text, recorded_at timestamptz, active boolean);
create table public.request_declines (user_id uuid, loan_id uuid, tracking_id text, amount numeric, reasons text[], facts jsonb, mode text);
create table public.calls (seq serial, what text, id uuid);
create function app_private.proof_guard_settings() returns table (is_on boolean) language sql stable as $$ select value = 'on' from public.telegram_bot_settings where key = 'proof_guard' $$;
create function app_private.proof_guard_daytime(p timestamptz) returns timestamptz language sql stable as $$ select case when current_setting('t.night', true) = 'yes' then p + interval '1 hour' else p end $$;
create function app_private.income_doc_min_score() returns int language sql stable as $$ select value::int from public.telegram_bot_settings where key = 'income_doc_min_score' $$;
create function app_private.income_doc_tiers_for(uuid) returns jsonb language sql stable as $$ select value::jsonb from public.telegram_bot_settings where key = 'income_doc_tiers' $$;
create function app_private.loan_funded_anyway(uuid, uuid) returns boolean language sql stable as $$ select false $$;
create function app_private.papers_rule_on() returns boolean language sql stable as $$ select true $$;
create function app_private.papers_pass(uuid) returns boolean language sql stable as $$ select false $$;
create function app_private.papers_loan_reason(uuid, text) returns text language sql stable as $$ select $2 $$;
-- The rows of the loan form: only an open question matters here ("asks" on the person's row).
create table public.form_rows (user_id uuid, rows jsonb);
create function app_private.paper_states(p uuid, text) returns jsonb language sql stable as $$ select coalesce((select rows from public.form_rows where user_id = p), '[]') $$;
create function app_private.papers_with_questions(uuid, p jsonb) returns jsonb language sql stable as $$ select p $$;
create function app_private.papers_with_names(uuid, p jsonb) returns jsonb language sql stable as $$ select p $$;
create function app_private.paper_asks_open(p jsonb) returns int language sql immutable as $$ select coalesce((p ->> 'asks')::int, 0) $$;
create function app_private.paper_question_optional(p text) returns boolean language sql immutable as $$ select p in ('p1', 'p2') $$;
create function app_private.papers_recheck(public.loans) returns void language sql as $$ select $$;
create function app_private.proof_request_call(p_key text, p_id uuid) returns void language sql as $$ insert into public.calls (what, id) values (p_key, p_id) $$;
create function private.announce_loan_request(p_id uuid, p_lenders boolean) returns void language sql as $$ insert into public.calls (what, id) values (case when p_lenders then 'lenders' else 'team' end, p_id) $$;
-- Betting: what a read paper says. Under 1,000 a person looks (team_check), over it the request is turned down.
create function app_private.request_decline_settings() returns table (mode text) language sql stable as $$ select value from public.telegram_bot_settings where key = 'decline' $$;
create function app_private.bets(p uuid) returns numeric language sql stable as $$
  select max((f -> 'bet' ->> 'php')::numeric) from public.income_documents d, jsonb_array_elements(coalesce(d.flags, '[]')) f where d.user_id = p and d.status = 'done' and f ->> 'code' = 'gambling' $$;
create function app_private.request_decline_reasons(p uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('hold', coalesce(app_private.bets(p) < 1000, false), 'reasons', case when app_private.bets(p) >= 1000 then '["gambling"]'::jsonb else '[]'::jsonb end, 'facts', '{}'::jsonb) $$;
create function app_private.bet_gate_state(uuid) returns jsonb language sql stable as $$ select null::jsonb $$;
create function app_private.team_check() returns trigger language plpgsql as $$ begin
  if new.on_hold_since is null and (tg_op = 'INSERT' or old.on_hold_since is not null and old.on_hold_reason <> 'team_check') and (app_private.request_decline_reasons(new.borrower_user_id) ->> 'hold')::boolean then
    new.on_hold_since := now(); new.on_hold_reason := 'team_check';
  end if; return new; end $$;
create function app_private.papers_link_parks(p uuid) returns boolean language plpgsql stable as $$ declare n public.proof_requests; begin
  select * into n from public.proof_requests q where q.user_id = p order by coalesce(q.sent_at, q.created_at) desc limit 1; return app_private.proof_link_holds(n, p); end $$;
-- As live on 2026-12-31.
create function app_private.proof_hold_needed(p_loan public.loans) returns boolean language plpgsql stable security definer set search_path to '' as $$
declare
  pr public.proof_requests;
begin
  if p_loan.loan_status is distinct from 'Requested' or p_loan.lender_user_id is not null or p_loan.funded_at is not null
     or p_loan.borrower_user_id is null or coalesce(p_loan.is_test, false) or p_loan.market is not distinct from 'ID'
     or not (select s.is_on from app_private.proof_guard_settings() s) then
    return false;
  end if;
  select * into pr from public.proof_requests p
  where p.user_id = p_loan.borrower_user_id and p.created_by is distinct from 'Web Pay check'
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  if not found or app_private.loan_funded_anyway(p_loan.borrower_user_id, p_loan.id) then
    return false;
  end if;
  return app_private.proof_link_holds(pr, p_loan.borrower_user_id);
end;
$$;
create function app_private.papers_items(p_papers jsonb, p_states text[], p_waiting boolean default false) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', x->>'id', 'waiting', case when p_waiting then true end)) order by o), '[]'::jsonb)
  from jsonb_array_elements(p_papers) with ordinality t(x, o) where x->>'state' = any(p_states);
$$;
create function app_private.paper_words(p jsonb) returns text language sql stable as $$ select case when p ->> 'none' = 'said' then 'they say they have none'
                          else 'sent, nobody has looked yet' end $$;
create function app_private.paper_gap(p jsonb, f jsonb, p_asked boolean) returns jsonb language sql stable as $$ select case when p ->> 'state' = 'done' then null
    when p ->> 'tone' = 'reading' then '{"who": "reading"}'::jsonb else '{"who": "us"}'::jsonb end $$;
create function app_private.proof_guard_rows(timestamptz) returns table (id uuid) language sql stable as $$
  select n.id from public.proof_requests n
  where n.status = 'submitted'
  order by 1;
$$;
-- These only show things; here they are just the text the migration changes. They never run.
set check_function_bodies = off;
create function app_private.papers_settle_links(uuid, text) returns void language plpgsql as $$ begin /*
        update public.proof_requests p set items = v_waiting, papers = v_papers where p.id = r.id;
*/ end $$;
create function app_private.last_check(uuid) returns jsonb language plpgsql as $$ begin /*
    if x ->> 'tone' = 'reading' then return o || jsonb_build_object('state', 'wait', 'why', v_text); end if;
*/ return null; end $$;
create function public.admin_request_approve(uuid, text, timestamptz) returns jsonb language plpgsql as $$ declare p_user uuid := $1; v_loan uuid; v_req public.loans; begin
  select l.id into v_loan from public.loans l where l.borrower_user_id = p_user and l.loan_status = 'Requested' order by l.created_at desc limit 1;
  perform app_private.sync_proof_holds(p_user);

  select * into v_req from public.loans l where l.id = v_loan; return to_jsonb(v_req); end $$;
create function app_private.person_stage(uuid) returns jsonb language plpgsql as $$ declare
  v_betting jsonb;
begin /*
        v_papers := app_private.stage_papers(u.id, l.reason, v_market);
        v_missing := coalesce(v_papers -> 'missing', '[]'::jsonb);
        v_ours := coalesce(v_papers -> 'ours', '[]'::jsonb);
          v_detail := v_detail || jsonb_build_object('reader', 'claude');
        end if;
                            when coalesce((v_papers ->> 'question')::boolean, false) then 'paper_question_open'
                            else 'paper_missing' end;
          v_since := case when k.id is not null
*/ return null; end $$;
create function app_private.stage_team_line(jsonb) returns text language plpgsql as $$ begin /*
  v_ask := case
    when dt ? 'asked_at' then
*/ return null; end $$;
create function public.my_request_status() returns jsonb language plpgsql as $$ begin /*
        else 'checking' end);
  end if;
*/ return null; end $$;
create function public.my_info_needed() returns jsonb language plpgsql as $$ begin /*
      where w.waits is not null order by w.at desc limit 1)
  );
*/ return null; end $$;
create function public.admin_request_pipeline(integer) returns jsonb language plpgsql as $$ begin /*
'hold', l.on_hold_reason, 'hold_since', l.on_hold_since,
             'check',
'removed_at', pr.loan_removed_at,
*/ return null; end $$;
create function public.admin_unsent_why(uuid[]) returns jsonb language plpgsql as $$ begin /*
'hold_since', l.on_hold_since, 'created_at', l.created_at)
*/ return null; end $$;
\elif :{?triggers}
create trigger zz_hold_request_p1_team_check before insert or update of on_hold_since on public.loans for each row execute function app_private.team_check();
create trigger zz_hold_request_proof before insert or update of on_hold_since on public.loans for each row execute function app_private.hold_request_awaiting_proof();
update public.telegram_bot_settings set value = 'on' where key = 'request_read_wait';
\else
create temp table t (n serial, name text, got text, want text);
create function pg_temp.is_(p_name text, p_got text, p_want text) returns void language sql as $$ insert into t (name, got, want) values (p_name, coalesce(p_got, '-'), p_want) $$;
-- A person who sent one photo 20 minutes ago that is not read, and then their request.
create function pg_temp.sends(p_n int, p_amount numeric default 20) returns uuid language plpgsql as $$
declare v uuid := ('00000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid; l uuid;
begin
  insert into public.users (id) values (v) on conflict do nothing;
  insert into public.income_documents (user_id, status, error, read_retry_at, created_at) values (v, 'failed', 'waits for Claude', now() + interval '1 hour', now() - interval '20 minutes');
  perform set_config('t.me', v::text, false);
  insert into public.loans (borrower_user_id, loan_amount, reason) values (v, p_amount, 'made up') returning id into l;
  perform set_config('t.me', '', false);
  return l;
end $$;
create function pg_temp.reads(p_loan uuid, p_score int, p_flags jsonb default '[]', p_verdict text default 'needs_review', p_q jsonb default null, p_ago interval default '5 minutes') returns void language sql as $$
  update public.income_documents d set status = 'done', error = null, read_retry_at = null, score = p_score, flags = p_flags, verdict = p_verdict, questions = p_q, analyzed_at = now() - p_ago
   where d.user_id = (select borrower_user_id from public.loans where id = p_loan) $$;
create function pg_temp.sweep() returns void language sql as $$ select app_private.sync_proof_holds() $$;
create function pg_temp.at(p_loan uuid) returns text language sql as $$ select coalesce((select coalesce(on_hold_reason, 'board') || coalesce(' ' || (app_private.request_read_state(l) ->> 'state'), '') from public.loans l where id = p_loan), 'gone') $$;
create function pg_temp.told(p_loan uuid) returns text language sql as $$ select coalesce(string_agg(what, ',' order by seq), 'nobody') from public.calls where id = p_loan $$;

-- The same table of cases as the browser's check.
do $$ begin execute 'create temp table cases as select null::jsonb as c where false'; end $$;
insert into cases select jsonb_array_elements(:'cases'::jsonb);
insert into t (name, got, want)
select 'gate: ' || (c ->> 'name'), case when (g ->> 'ok')::boolean then 'ok' else g ->> 'missing' end, c ->> 'want'
  from cases cross join lateral (select app_private.income_gate((c ->> 'amount')::numeric, jsonb_build_object('tiers', c -> 'tiers',
    'doc', case when jsonb_typeof(c -> 'doc') = 'object' then jsonb_build_object('created_at', now() - (c -> 'doc' ->> 'age_min')::numeric * interval '1 minute', 'months', c -> 'doc' -> 'months', 'read', c -> 'doc' -> 'read') end,
    'latest', case when jsonb_typeof(c -> 'latest') = 'object' then (c -> 'latest') || jsonb_build_object('created_at', now() - (c -> 'latest' ->> 'age_min')::numeric * interval '1 minute') end,
    'last_funded_at', now() - (c ->> 'funded_min')::numeric * interval '1 minute')) as g) x;

do $$
declare l uuid; i int;
begin
  l := pg_temp.sends(1);
  perform pg_temp.is_('unread: saved and held', pg_temp.at(l), 'awaiting_proof unread');
  perform pg_temp.sweep();
  perform pg_temp.is_('unread: the sweep keeps it', pg_temp.at(l), 'awaiting_proof unread');
  perform pg_temp.is_('unread: nobody is told', pg_temp.told(l), 'nobody');
  perform pg_temp.reads(l, 70, p_verdict => 'looks_good', p_ago => '30 seconds'); perform pg_temp.sweep();
  perform pg_temp.is_('read this minute: not yet', pg_temp.at(l), 'awaiting_proof unread');
  perform pg_temp.reads(l, 70, p_verdict => 'looks_good'); perform pg_temp.sweep();
  perform pg_temp.is_('read and good: on the board by itself', pg_temp.at(l), 'board');
  perform pg_temp.is_('read and good: lenders and borrower told', pg_temp.told(l), 'lenders,request_up');
  perform pg_temp.sweep();
  perform pg_temp.is_('told once', pg_temp.told(l), 'lenders,request_up');
  perform pg_temp.is_('the message can be taken once', (public.request_read_message(l, 'up') ->> 'amount') || ' ' || coalesce(public.request_read_message(l, 'up')::text, 'none'), '20 none');
  update public.income_documents set score = 10 where user_id = (select borrower_user_id from public.loans where id = l); perform pg_temp.sweep();
  perform pg_temp.is_('once up, this never takes it down', pg_temp.at(l), 'board');

  l := pg_temp.sends(2);
  perform pg_temp.reads(l, 30); perform pg_temp.sweep(); perform pg_temp.sweep();
  perform pg_temp.is_('weak: stays held', pg_temp.at(l), 'awaiting_proof needs');
  perform pg_temp.is_('weak: told once', pg_temp.told(l), 'request_needs');
  insert into public.income_documents (user_id, status, error, read_retry_at) select borrower_user_id, 'failed', 'waits for Claude', now() + interval '1 hour' from public.loans where id = l; perform pg_temp.sweep();
  perform pg_temp.is_('weak, a new one sent: our turn again', pg_temp.at(l), 'awaiting_proof unread');
  update public.income_documents set status = 'done', score = 80, verdict = 'looks_good', analyzed_at = now() - interval '5 minutes', read_retry_at = null where error is not null and user_id = (select borrower_user_id from public.loans where id = l); perform pg_temp.sweep();
  perform pg_temp.is_('weak, then a good one: up', pg_temp.at(l), 'board');

  l := pg_temp.sends(3); perform pg_temp.reads(l, 90, '[{"code": "x", "severity": "red"}]'); perform pg_temp.sweep();
  perform pg_temp.is_('red flag: stays held', pg_temp.at(l), 'awaiting_proof needs');
  l := pg_temp.sends(4); perform pg_temp.reads(l, 90, '[]', 'resend'); perform pg_temp.sweep();
  perform pg_temp.is_('send it again: stays held', pg_temp.at(l), 'awaiting_proof needs');
  perform pg_temp.is_('send it again: the read told them already', pg_temp.told(l), 'nobody');

  l := pg_temp.sends(5); perform pg_temp.reads(l, 90, '[{"code": "gambling", "severity": "red", "bet": {"php": 300}}]'); perform pg_temp.sweep();
  perform pg_temp.is_('a little betting: a person looks', split_part(pg_temp.at(l), ' ', 1), 'team_check');
  perform pg_temp.is_('a little betting: the borrower is not told', pg_temp.told(l), 'nobody');
  l := pg_temp.sends(6); perform pg_temp.reads(l, 90, '[{"code": "gambling", "severity": "amber", "bet": {"php": 5000}}]'); perform pg_temp.sweep();
  perform pg_temp.is_('betting: turned down as a new request is', split_part(pg_temp.at(l), ' ', 1), 'not_sent');
  perform pg_temp.is_('betting: written down, never announced as up', (select mode || ' ' || reasons[1] from public.request_declines where loan_id = l) || ' ' || pg_temp.told(l), 'on gambling team');

  l := pg_temp.sends(7); perform pg_temp.reads(l, 40, p_q => '[{"id": "q1", "en": "?"}]'); perform pg_temp.sweep();
  perform pg_temp.is_('our question: stays held', pg_temp.at(l), 'awaiting_proof question');
  l := pg_temp.sends(8); perform pg_temp.reads(l, 40, p_q => '[{"id": "p2", "en": "?"}]'); perform pg_temp.sweep();
  perform pg_temp.is_('a question that stops nothing is no question', pg_temp.at(l), 'awaiting_proof needs');
  l := pg_temp.sends(9); insert into public.form_rows select borrower_user_id, '[{"id": "papers_history", "state": "done", "asks": 1}]' from public.loans where id = l;
  perform pg_temp.reads(l, 90, p_verdict => 'looks_good'); perform pg_temp.sweep();
  perform pg_temp.is_('good, but we asked about it: stays held', pg_temp.at(l), 'awaiting_proof question');
  update public.form_rows set rows = '[{"id": "papers_history", "state": "done", "asks": 0}]'; perform pg_temp.sweep();
  perform pg_temp.is_('answered: up', pg_temp.at(l), 'board');

  l := pg_temp.sends(10, 70); perform pg_temp.reads(l, 90, p_verdict => 'looks_good'); update public.income_documents set metrics = '{"months_covered": 1}' where user_id = (select borrower_user_id from public.loans where id = l); perform pg_temp.sweep();
  perform pg_temp.is_('one month for a two-month amount: stays held', pg_temp.at(l) || ' ' || (select app_private.request_read_state(x) ->> 'missing' from public.loans x where id = l), 'awaiting_proof needs months');

  l := pg_temp.sends(11);
  perform public.admin_request_approve((select borrower_user_id from public.loans where id = l), 'a reason', now());
  perform pg_temp.is_('Approve with a reason lets it go', pg_temp.at(l), 'board');

  l := pg_temp.sends(12);
  insert into public.proof_requests (user_id, status, review, reviewed_by, reviewed_at) select borrower_user_id, 'reviewed', 'ok', 'A Person', now() + interval '1 minute' from public.loans where id = l; perform pg_temp.sweep();
  perform pg_temp.is_('"Looks good" never lets an unread paper through', pg_temp.at(l), 'awaiting_proof unread');
  perform pg_temp.reads(l, 30); perform pg_temp.sweep();
  perform pg_temp.is_('"Looks good" by a person after the read does', pg_temp.at(l), 'board');
  l := pg_temp.sends(13); perform pg_temp.reads(l, 30);
  insert into public.proof_requests (user_id, status, review, reviewed_by, reviewed_at, submitted_at, files) select borrower_user_id, 'reviewed', 'ok', 'Papers last check', now() + interval '1 minute', now() + interval '1 minute', '[{"path": "x"}]' from public.loans where id = l; perform pg_temp.sweep();
  perform pg_temp.is_('another paper came on a link: a person decides', pg_temp.at(l), 'awaiting_proof team');

  l := pg_temp.sends(14); perform set_config('t.night', 'yes', false); perform pg_temp.reads(l, 30); perform pg_temp.sweep();
  perform pg_temp.is_('at night nobody is told', pg_temp.told(l), 'nobody');
  perform set_config('t.night', '', false); perform pg_temp.sweep();
  perform pg_temp.is_('in the morning they are', pg_temp.told(l), 'request_needs');
  for i in 1..2 loop
    insert into public.income_documents (user_id, score, verdict, analyzed_at, created_at) select borrower_user_id, 20, 'needs_review', now() - interval '5 minutes', now() + i * interval '1 second' from public.loans where id = l; perform pg_temp.sweep();
  end loop;
  perform pg_temp.is_('told three times: a person decides', pg_temp.at(l) || ' ' || pg_temp.told(l), 'awaiting_proof team request_needs,request_needs,request_needs');

  -- What must stay as it was.
  insert into public.users (id) values ('00000000-0000-0000-0000-000000000020');
  insert into public.income_documents (user_id, status, error, read_retry_at) values ('00000000-0000-0000-0000-000000000020', 'failed', 'waits for Claude', now() + interval '1 hour');
  insert into public.loans (borrower_user_id, loan_amount) values ('00000000-0000-0000-0000-000000000020', 20) returning id into l;
  perform pg_temp.is_('put in by the team: not held', pg_temp.at(l), 'board');
  insert into public.users (id) values ('00000000-0000-0000-0000-000000000021');
  insert into public.income_documents (user_id, score, verdict, analyzed_at, created_at) values ('00000000-0000-0000-0000-000000000021', 80, 'looks_good', now() - interval '9 days', now() - interval '9 days');
  l := pg_temp.sends(21);
  perform pg_temp.is_('an older good paper: straight on the board', pg_temp.at(l) || ' ' || (select count(*) from app_private.request_read_waits where loan_id = l), 'board 0');
  update public.telegram_bot_settings set value = 'off' where key = 'request_read_wait';
  perform set_config('t.me', '00000000-0000-0000-0000-000000000021', false);
  perform pg_temp.is_('switch off: the form is told no', public.get_income_doc_requirement() ->> 'hold_unread', 'false');
  l := pg_temp.sends(22);
  perform pg_temp.is_('switch off: nothing is held by this', pg_temp.at(l), 'board');
  update public.telegram_bot_settings set value = 'on' where key = 'request_read_wait';
  l := pg_temp.sends(23);
  update public.telegram_bot_settings set value = 'off' where key = 'request_read_wait'; perform pg_temp.sweep();
  perform pg_temp.is_('switched off meanwhile: an unread one still waits', pg_temp.at(l), 'awaiting_proof unread');
  update public.telegram_bot_settings set value = 'on' where key = 'request_read_wait';
  perform set_config('t.me', '00000000-0000-0000-0000-000000000021', false);
  perform pg_temp.is_('switch on: the form is told yes', public.get_income_doc_requirement() ->> 'hold_unread', 'true');
  update public.users set is_test = true where id = '00000000-0000-0000-0000-000000000021';
  perform pg_temp.is_('a test person: no', public.get_income_doc_requirement() ->> 'hold_unread', 'false');
  delete from public.loans where id = l;
  perform pg_temp.is_('a removed request leaves nothing behind', (select count(*)::text from app_private.request_read_waits where loan_id = l), '0');

  -- The team's posts.
  perform pg_temp.is_('with Claude: marked so', app_private.papers_items('[{"id": "a", "state": "waiting_team", "wait": "claude"}, {"id": "b", "state": "waiting_team"}]', array['waiting_team'], true)::text,
    '[{"id": "a", "claude": true, "waiting": true}, {"id": "b", "waiting": true}]');
  perform pg_temp.is_('only Claude: nobody has to look', app_private.papers_for_person('[{"id": "a", "claude": true}, {"id": "c", "later": "night"}]')::text, 'false');
  perform pg_temp.is_('one for a person: somebody has', app_private.papers_for_person('[{"id": "a", "claude": true}, {"id": "b"}]')::text, 'true');
  delete from public.proof_requests;
  insert into public.proof_requests (user_id, status, items) values (gen_random_uuid(), 'submitted', '[{"id": "papers_history", "claude": true}]');
  perform pg_temp.is_('no "nobody reviewed it" while Claude reads', (select count(*)::text from app_private.proof_guard_rows(now())), '0');
  update public.proof_requests set items = '[{"id": "papers_history"}]';
  perform pg_temp.is_('and again when a person must', (select count(*)::text from app_private.proof_guard_rows(now())), '1');
  perform pg_temp.is_('the words', app_private.paper_words('{"wait": "claude"}'), 'sent, Claude reads it at the next batch');
  perform pg_temp.is_('not work for us on the stuck list', app_private.paper_gap('{"tone": "ours", "wait": "claude"}', '{}', true) ->> 'who', 'reading');
end $$;
select 'FAIL ' || name || ': got [' || got || '], want [' || want || ']' from t where got is distinct from want order by n;
select count(*) filter (where got is not distinct from want) || ' of ' || count(*) || ' ok' from t;
do $$ begin if exists (select 1 from t where got is distinct from want) then raise exception 'not all ok'; end if; end $$;
\endif
