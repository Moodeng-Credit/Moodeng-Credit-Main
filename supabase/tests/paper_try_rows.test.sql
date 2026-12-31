-- Checks for supabase/queries/paper_try_rows.sql (run by paper_try_rows.sh). Made-up answers of the try door only.
\if :{?stand_ins}
create table auth.users (id uuid primary key, email text, created_at timestamptz);
alter table public.users add column if not exists email text, add column if not exists username text, add column if not exists display_name text;
alter table public.loan_request_drafts add column if not exists amount numeric, add column if not exists started_at timestamptz;
alter table public.income_documents add column if not exists file_hashes text[];
create table if not exists public.admin_users (user_id uuid, active boolean, role text);
create or replace function app_private.proof_request_call(text, uuid) returns void language plpgsql as $$ begin raise exception 'SOMETHING WAS SENT'; end $$;
-- As live: the person of the token.
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create or replace function app_private.papers_check(p uuid, text) returns jsonb language sql stable as $$ select jsonb_build_array(jsonb_build_object('id', 'papers_history', 'label', 'One month', 'done', app_private.papers_history_ok(p))) $$;
create or replace function public.my_papers(p_reason text) returns jsonb language sql stable as $$ select jsonb_build_object('on', true, 'papers', app_private.paper_states(auth.uid(), p_reason)) $$;
create or replace function app_private.paper_asks_open(p jsonb) returns integer language sql immutable as $$ select 0 $$;
create function public.link_missing(p_id uuid) returns jsonb language sql stable as $$ select coalesce(app_private.link_mark(q.id), '{}') || jsonb_build_object('app_asks', q.app_asks, 'skip', q.app_asks >= 2 or q.app_ask_skip is not distinct from q.submit_count) from public.proof_requests q where q.id = p_id $$;
-- The team's form: it makes the row and then calls, as the real one does.
create function public.create_proof_request(p_user_id uuid, p_items jsonb, p_message text, p_send boolean, p_why text) returns jsonb language plpgsql as $$
begin
  if exists (select 1 from jsonb_array_elements(app_private.still_needed(p_user_id) -> 'papers') p where (p ->> 'done')::boolean) then raise exception 'We already have: One month'; end if;
  insert into public.proof_requests (id, user_id, items) values (gen_random_uuid(), p_user_id, p_items); return '{}'; end $$;
-- Two answers of the door for papers of this day: 24 days that stop a week ago, then the days the card asks for.
create function public.door_says(p_door text, p_day date) returns jsonb language plpgsql as $$
declare v_first jsonb; v_second jsonb; f jsonb := '[]'; begin
  for i in 1 .. 2 loop
    f := f || jsonb_build_array(jsonb_build_object('path', 'f' || i, 'mime', 'image/png', 'item', 'papers_history'));
    v_second := jsonb_build_object('readable', true, 'doc_type', 'gcash_history', 'period_start', case i when 1 then p_day - 30 else p_day - 36 end, 'period_end', case i when 1 then p_day - 7 else p_day - 31 end, 'list_top', 'shown');
    v_second := case p_door
      when 'form' then jsonb_build_object('income_documents', jsonb_build_array(jsonb_build_object('id', format('00000000-0000-4000-8000-00000000f0f%s', i), 'user_id', '00000000-0000-4000-8000-00000000f00d', 'status', 'done', 'doc_type', 'gcash_history',
             'extracted', v_second, 'files', jsonb_build_array(f -> (i - 1)), 'verdict', 'needs_review', 'questions', null, 'not_a_column', 1, 'created_at', now())), 'paper_sends', jsonb_build_array(jsonb_build_object('doc_id', format('00000000-0000-4000-8000-00000000f0f%s', i), 'paper', 'papers_history')))
      else jsonb_build_object('proof_requests', jsonb_build_array(jsonb_build_object('id', '00000000-0000-4000-8000-00000000f0fa', 'items', '[{"id": "papers_history", "kind": "proof", "label": "One month"}]'::jsonb, 'files', f, 'submit_count', i,
             'ai_read', '{"at": "2020-01-01", "worry": "none", "marks": [{"item": "papers_history", "mark": "ok"}]}'::jsonb)), 'document_scans', jsonb_build_array(jsonb_build_object('id', format('00000000-0000-4000-8000-00000000f0e%s', i), 'origin', 'proof_request',
             'slot', '00000000-0000-4000-8000-00000000f0fa', 'paths', jsonb_build_array('f' || i), 'doc_type', 'gcash_history', 'readable', true, 'extracted', v_second))) end;
    if i = 1 then v_first := v_second; end if;
  end loop;
  return jsonb_build_object('today', p_day, 'paper', 'papers_history', 'amount', 20, 'sends', jsonb_build_array(v_first, v_second)); end $$;
\endif
\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.s(p_name text, n int) returns jsonb language sql stable as $$ select a -> 'steps' -> n from public.answers where name = p_name $$;
create function pg_temp.states(p_name text) returns text language sql stable as $$ select string_agg(concat_ws(' ', x -> 'row' ->> 'state', x -> 'row' ->> 'code', case when (x ->> 'row_done')::boolean then 'DONE' end), ' > ' order by o) from public.answers, jsonb_array_elements(a -> 'steps') with ordinality t(x, o) where name = p_name $$;
create function pg_temp.day(n int) returns text language sql stable as $$ select ((now() at time zone 'Asia/Manila')::date - n)::text $$;
select pg_temp.is_(pg_temp.states('form'), 'missing > not_enough short_history > done DONE', 'the form: nothing, too few days, and what the card asks for finishes it');
select pg_temp.is_((pg_temp.s('form', 1) -> 'list' -> 'missing')::text, jsonb_build_array(jsonb_build_object('from', pg_temp.day(36), 'to', pg_temp.day(31)))::text, 'the list names the days');
select pg_temp.is_(pg_temp.s('form', 1) -> 'row' -> 'saw' ->> 'to', pg_temp.day(7), 'and the card what we saw');
select pg_temp.is_(concat_ws(' / ', pg_temp.s('form', 0) -> 'request_stops_on', pg_temp.s('form', 2) -> 'request_stops_on'), '[{"id": "papers_history", "state": "missing"}] / []', 'what stops the request, before and after');
select pg_temp.is_(concat_ws(' / ', pg_temp.s('form', 1) ->> 'team_form', pg_temp.s('form', 2) ->> 'team_form'), 'MADE / We already have: One month', 'the team''s form, and its link is not there for the next step');
select pg_temp.is_(pg_temp.states('link'), 'missing > not_enough short_history > done DONE', 'a link: the same');
select pg_temp.is_(concat_ws(' / ', pg_temp.s('link', 1) -> 'link' ->> 'would_ask', pg_temp.s('link', 2) -> 'link' -> 'mark' ->> 'mark', pg_temp.s('link', 2) -> 'link' ->> 'would_ask'), 'true / clean / false', 'the job asks once, then the link is clean');
select pg_temp.is_(pg_temp.states('moved'), 'missing > not_enough short_history > done DONE', 'papers of another day, with the clock on that day');
select pg_temp.is_((select a ->> 'day' || ' ' || ((a -> 'clock' ->> 'days')::int = date '2027-02-20' - (now() at time zone 'Asia/Manila')::date) || ' ' || ((a -> 'clock' ->> 'functions')::int > 5) from public.answers where name = 'moved'), '2027-02-20 true true', 'it says how far the clock was moved');
select pg_temp.is_((select string_agg(a ->> 'called', '') from public.answers), '[][][]', 'nothing was called');
\endif
