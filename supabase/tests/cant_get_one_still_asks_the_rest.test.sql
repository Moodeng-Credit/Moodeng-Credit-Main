-- Run with cant_get_one_still_asks_the_rest.sh. Made-up people only. Every line must begin with "ok".
\if :{?stand_ins}
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema app_private;
create table public.users (id uuid primary key, display_name text);
create table public.proof_requests (id uuid primary key, user_id uuid, token text, status text default 'submitted', review text, reviewed_at timestamptz, reviewed_by text, review_note text,
  submitted_at timestamptz default now() - interval '1 hour', created_at timestamptz default now() - interval '2 hours', opened_at timestamptz, expires_at timestamptz default now() + interval '5 days',
  items jsonb, answers jsonb default '{}', files jsonb default '[]', ai_read jsonb, ai_ask jsonb, message text, created_by text, papers jsonb);
create table public.document_scans (user_id uuid, origin text, slot text, paths text[], readable boolean, extracted jsonb, doc_type text, created_at timestamptz default now());
create table public.pay_landings (user_id uuid, status text);
create table public.team_post_rules (id bigint generated always as identity, position integer not null default 100, pattern text not null, level text not null, label text not null, chat_key text, urgent boolean not null default false, active boolean not null default true, note text, created_at timestamptz default now());
insert into public.team_post_rules (position, pattern, level, label) values (68, '^🟢 AI read of ', 'fyi', 'AI reads with nothing odd');
-- what our own count says of a person: set by each story
create table public.said (history boolean default false, slips boolean default false, asks int default 0);
insert into public.said default values;
create function app_private.stage_ts(t text) returns timestamptz language sql stable as $$ select t::timestamptz $$;
create function app_private.paper_of_item(i jsonb) returns text language sql immutable as $$ select case when i ->> 'id' in ('wallet', 'web_pay_pdf') then 'papers_history' when i ->> 'id' = 'papers_bill' and i ->> 'paper_kind' = 'medical' then 'papers_bill_medical' when i ->> 'id' like 'papers\_%' then i ->> 'id' end $$;
create function app_private.paper_link_items(p text) returns text[] language sql immutable as $$ select array[p] || case p when 'papers_history' then array['wallet', 'web_pay_pdf'] else '{}' end $$;
create function app_private.papers_history_ok(p uuid) returns boolean language sql stable as $$ select history from public.said $$;
create function app_private.paper_slips_full(p uuid) returns boolean language sql stable as $$ select slips from public.said $$;
create function app_private.link_stop(p_user uuid, p_paper text, p_sent timestamptz, p_missing jsonb) returns jsonb language sql stable as $$ select case when (select asks from public.said) >= 3 then '{"mark": "person", "enough": true}'::jsonb else p_missing end $$;
create function app_private.link_files_left(p uuid) returns table (name text) language sql stable as $$ select null::text where false $$;
create function app_private.link_files_now(p uuid, k text) returns table (path text, own boolean, turn text) language sql stable as $$ select null::text, null::boolean, null::text where false $$;
create function app_private.web_pay_link_done(p uuid, i jsonb) returns boolean language sql stable as $$ select true $$;
create function app_private.papers_not_looked(p uuid, l uuid) returns text language sql stable as $$ select null::text $$;
create function app_private.link_signs(p uuid) returns text language sql stable as $$ select null::text $$;
create function app_private.unread_state(p timestamptz) returns text language sql stable as $$ select case when p > now() - interval '3 minutes' then 'reading' else 'waiting_team' end $$;
create function app_private.paper_span_days(p jsonb, a timestamptz) returns int language sql stable as $$ select (p ->> 'span')::int $$;
create function app_private.evidence_try_date(p text) returns date language sql stable as $$ select p::date $$;
create function app_private.history_two_months(p uuid) returns boolean language sql stable as $$ select false $$;
create function app_private.link_paper_is_another(l uuid, p text) returns boolean language sql stable as $$ select true $$;
create function app_private.link_asks(i jsonb, k text) returns boolean language sql stable as $$ select false $$;
create function app_private.bet_contract_text(l text, i jsonb) returns text language sql as $$ select l $$;
create function app_private.bet_promise_text(l text) returns text language sql as $$ select l $$;
\else
create function pg_temp.want(p_name text, p_got text, p_want text) returns text language plpgsql as $$ begin
  if p_got is distinct from p_want then raise exception 'FAILED: % · got %, want %', p_name, coalesce(p_got, 'null'), coalesce(p_want, 'null'); end if;
  return 'ok - ' || p_name; end $$;
create function pg_temp.id() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.mark() returns text language sql as $$ select concat_ws(' | ', j ->> 'mark', j ->> 'code', j ->> 'why', j ->> 'also') from (select app_private.link_mark(pg_temp.id()) j) x $$;
create function pg_temp.rows() returns text language sql as $$ select (public.get_proof_request(repeat('m', 32)) -> 'rows')::text $$;
-- the read's marks, in the order of the link: history, bill, where the pay arrives
create function pg_temp.reads(p_history text, p_bill text, p_lands text, p_more jsonb default '{}') returns void language sql as $$
  update public.proof_requests set ai_read = jsonb_build_object('at', now() - interval '50 minutes', 'worry', 'some', 'marks', jsonb_build_array(
    jsonb_build_object('item', 'papers_history', 'mark', p_history), jsonb_build_object('item', 'papers_bill', 'mark', p_bill), jsonb_build_object('item', 'papers_pay_lands', 'mark', p_lands))) || p_more $$;
insert into public.users values (pg_temp.id(), 'Maria Santos');
insert into public.proof_requests (id, user_id, token, created_by, items, files, answers) values (pg_temp.id(), pg_temp.id(), repeat('m', 32), 'Papers rule',
  '[{"id": "papers_history", "kind": "proof", "label": "One month of GCash or bank history"}, {"id": "papers_bill", "kind": "proof", "label": "The prescription or hospital bill", "paper_kind": "medical"}, {"id": "papers_pay_lands", "kind": "proof", "label": "Where your pay arrives"}]',
  '[{"item": "papers_history", "path": "m/1.jpg"}, {"item": "papers_history", "path": "m/2.jpg"}, {"item": "papers_bill", "path": "m/3.jpg"}]',
  '{"papers_pay_lands": {"text": "My pay is in cash", "missing": true}}');
insert into public.document_scans (user_id, origin, slot, paths, readable, extracted, doc_type)
  values (pg_temp.id(), 'proof_request', pg_temp.id()::text, '{m/1.jpg,m/2.jpg}', true, '{"span": 1, "period_start": "2026-12-20"}', 'gcash_history');

-- ── the mark ──
select pg_temp.reads('missing', 'ok', 'missing');
select pg_temp.want('the history is asked for, and what they cannot get is said', pg_temp.mark(), 'missing | read | something missing: One month of GCash or bank history | they say they cannot get: Where your pay arrives');
\set person 'person | they say they cannot get one of them: a person decides'
select pg_temp.reads('ok', 'ok', 'missing');
select pg_temp.want('only the one they cannot get: a person', pg_temp.mark(), :'person');
select pg_temp.want('our own count of the days never opens an ask next to it', pg_temp.mark(), :'person');
select pg_temp.reads('missing', 'problem', 'missing');
select pg_temp.want('a problem next to it: a person', pg_temp.mark(), :'person');
select pg_temp.reads('missing', 'ok', 'missing', '{"worry": "serious"}');
select pg_temp.want('something serious: a person', pg_temp.mark(), :'person');
select pg_temp.reads('missing', 'ok', 'missing', '{"unchecked": true}');
select pg_temp.want('numbers not copied: a person', pg_temp.mark(), :'person');
select pg_temp.reads('missing', 'ok', 'missing', '{"checks": [{"tone": "warn"}]}');
select pg_temp.want('a check that is off: a person', pg_temp.mark(), :'person');
select pg_temp.reads('missing', 'ok', 'missing', '{"reasons": ["edited"]}');
select pg_temp.want('a reason of the read: a person', pg_temp.mark(), :'person');
select pg_temp.reads('unseen', 'missing', 'missing');
select pg_temp.want('a paper the read could not see comes first: a person', pg_temp.mark(), :'person');
select pg_temp.reads('missing', 'ok', 'missing');
update public.said set asks = 3;
select pg_temp.want('asked three times today: a person, as before', pg_temp.mark(), 'person');
update public.said set asks = 0;
create function pg_temp.without() returns text language plpgsql as $$ declare r text; begin
  begin update public.proof_requests set answers = '{}'; r := pg_temp.mark(); raise exception 'undo'; exception when others then return r; end; end $$;
select pg_temp.want('no "can''t get this": no "also"', pg_temp.without(), 'missing | read | something missing: One month of GCash or bank history');
select pg_temp.reads('missing', 'problem', 'ok');
select pg_temp.want('and a problem is a problem', pg_temp.without(), 'problem | problem found: The prescription or hospital bill');
update public.proof_requests set ai_read = null;
select pg_temp.want('not read yet: wait', pg_temp.mark(), 'wait | not read yet');

-- ── the words for the page ──
select pg_temp.reads('missing', 'ok', 'missing');
select pg_temp.want('the history needs more, the bill is fine, they told us about the last', pg_temp.rows(), '{"papers_bill": "ok", "papers_history": "more", "papers_pay_lands": "told"}');
select pg_temp.reads('ok', 'problem', 'missing');
select pg_temp.want('a problem looks like ok; our own count beats the read', pg_temp.rows(), '{"papers_bill": "ok", "papers_history": "more", "papers_pay_lands": "told"}');
update public.said set history = true;
select pg_temp.reads('missing', 'missing', 'missing');
select pg_temp.want('the whole month is here, also when it came another way', pg_temp.rows(), '{"papers_bill": "more", "papers_history": "ok", "papers_pay_lands": "told"}');
update public.said set history = false;
update public.proof_requests set submitted_at = now() - interval '1 minute';
select pg_temp.want('sent again a minute ago: being read', pg_temp.rows(), '{"papers_bill": "reading", "papers_history": "reading", "papers_pay_lands": "told"}');
update public.proof_requests set submitted_at = now() - interval '1 hour', ai_ask = jsonb_build_object('done_at', now() - interval '1 minute');
select pg_temp.want('they answered our questions a minute ago: read again', pg_temp.rows(), '{"papers_bill": "reading", "papers_history": "reading", "papers_pay_lands": "told"}');
update public.proof_requests set ai_ask = null, ai_read = null;
select pg_temp.want('a read that never came: no word', pg_temp.rows(), '{"papers_pay_lands": "told"}');
update public.proof_requests set items = '"broken"';
select pg_temp.want('a broken link: nothing, never an error', app_private.link_rows_seen(p)::text, '{}') from public.proof_requests p;

-- ── sent back for the other paper ──
update public.proof_requests set items = '[{"id": "papers_history", "kind": "proof"}, {"id": "papers_pay_lands", "kind": "proof"}]', status = 'open', review = 'ask_again', reviewed_by = 'Papers ask again', reviewed_at = now();
select pg_temp.want('what they said stands: waiting for a person', app_private.paper_link_state(pg_temp.id(), 'papers_pay_lands') ->> 'state', 'waiting_team');
select pg_temp.want('the other paper is missing', app_private.paper_link_state(pg_temp.id(), 'papers_history') ->> 'state', null);
select pg_temp.want('an open link has no words', pg_temp.rows(), null);
update public.proof_requests set reviewed_by = 'Emma';
select pg_temp.want('sent back by a person: as before', app_private.paper_link_state(pg_temp.id(), 'papers_pay_lands') ->> 'state', null);

-- ── the team's posts ──
create function pg_temp.rule(p text) returns text language sql as $$ select coalesce((select level || ': ' || label from public.team_post_rules where active and p ~* pattern order by position, id limit 1), 'other posts') $$;
select pg_temp.want('one rule, also after running twice', count(*)::text, '1') from public.team_post_rules where label = 'link reads that wait for a person';
select pg_temp.want(l, pg_temp.rule(l), 'act: link reads that wait for a person') from unnest(array['🟡 AI read of @maria''s proof · your decision', '🟢 AI read of @maria''s proof · your decision · read by Claude, our backup AI', '🔴 AI read — Maria Santos · your decision']) l;
select pg_temp.want('nothing odd', pg_temp.rule('🟢 AI read of @maria''s proof (not a decision)'), 'fyi: AI reads with nothing odd');
select pg_temp.want('the rest', pg_temp.rule('🟡 AI read of @maria''s proof (not a decision)') || ', ' || pg_temp.rule('🟡 AI read — Maria Santos'), 'other posts, other posts');
select pg_temp.want('nobody calls the helper from outside', has_function_privilege('anon', 'app_private.link_rows_seen(public.proof_requests)', 'execute')::text, 'false');
\endif
