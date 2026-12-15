-- Helpers for supabase/tests/signup_no_papers_cap_race.sh (copied from signup_no_papers.test.sql).
create temp table if not exists results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
-- The rule, switched on `ago` ago. The trigger never takes a typed on_since, so the test steps around it.
create or replace function pg_temp.on_since(ago interval, extra jsonb default '{}'::jsonb) returns void language plpgsql as $$
begin
  alter table public.telegram_bot_settings disable trigger signup_no_papers_switch_stamp;
  perform pg_temp.sw('signup_no_papers', (jsonb_build_object('on', true, 'remind_days', jsonb_build_array(2, 5), 'reject_days', 7,
                                                             'on_since', now() - ago) || extra)::text);
  alter table public.telegram_bot_settings enable trigger signup_no_papers_switch_stamp;
end $$;
create or replace function pg_temp.daytime(p_on boolean) returns void language plpgsql as $$
begin
  execute format('create or replace function app_private.no_papers_daytime(p_now timestamptz default now()) returns boolean language sql stable set search_path = '''' as $f$ select %s $f$', case when p_on then 'true' else 'false' end);
end $$;
create or replace function pg_temp.reset() returns void language plpgsql as $$
begin
  delete from public.signup_no_papers_steps; delete from public.loans; delete from public.proof_requests; delete from public.paper_passes;
  delete from public.income_documents; delete from public.borrower_statements; delete from public.borrower_evidence; delete from public.evidence_card_attempts;
  delete from public.paper_sends; delete from public.messenger_attachments; delete from public.messenger_contact_events; delete from public.messenger_contacts;
  delete from public.messenger_inbound; delete from public.messenger_meta_links; delete from public.linked_account_alerts; delete from public.loan_access_requests;
  delete from public.call_events; delete from public.pre_screenings; delete from public.loan_checkins; delete from storage.objects; delete from public.users;
  delete from public.telegram_bot_settings where key in ('income_doc_passes', 'returning_card_home', 'returning_card');
  perform pg_temp.sw('signup_no_papers', '{"on": false, "remind_days": [2, 5], "reject_days": 7}');
  perform pg_temp.daytime(true);
  perform set_config('request.jwt.claim.sub', '', false);
end $$;
-- A new sign-up who started pre-screening `ago` ago and never sent anything.
create or replace function pg_temp.person(n int, ago interval default '10 days') returns uuid language plpgsql as $$
begin
  insert into public.users (id, username, display_name, created_at, loan_access_status, messenger_psid)
  values (pg_temp.u(n), 'maria' || n, 'Maria Santos', now() - ago, 'none', 'contact-' || n);
  insert into public.pre_screenings (user_id, created_at, token, status, name) values (pg_temp.u(n), now() - ago, 'tok' || n, 'open', 'Maria');
  return pg_temp.u(n);
end $$;
create or replace function pg_temp.verdict(n int) returns text language sql as $$
  select coalesce(r->>'verdict', '?') || coalesce(':' || (r->>'why'), '') from (select app_private.no_papers_state(pg_temp.u(n), app_private.no_papers_switch(), now()) r) x $$;
-- The day 5 reminder (and day 2), sent `ago` ago with these channels, for the person's current clock; deadline yesterday.
create or replace function pg_temp.reminded(n int, ago interval, ways text[] default array['Messenger']) returns void language plpgsql as $$
declare v_clock timestamptz := app_private.no_papers_clock(pg_temp.u(n), app_private.no_papers_switch());
begin
  insert into public.signup_no_papers_steps (user_id, step, clock_at, claimed_at, ways, sent_at, result)
  values (pg_temp.u(n), 'day2', v_clock, now() - ago - interval '3 days', array['Messenger'], now() - ago - interval '3 days', 'sent');
  insert into public.signup_no_papers_steps (user_id, step, clock_at, claimed_at, deadline, ways, sent_at, result)
  values (pg_temp.u(n), 'day5', v_clock, now() - ago, ((now() at time zone 'Asia/Manila')::date - 1), ways,
          case when cardinality(ways) > 0 then now() - ago end, case when cardinality(ways) > 0 then 'sent' else 'unreached' end);
end $$;
create or replace function pg_temp.status(n int) returns text language sql as $$
  select loan_access_status || coalesce(':' || loan_access_reject_reason, '') from public.users where id = pg_temp.u(n) $$;
-- One run as the server makes it (signupNoPapers.ts): the void step first, then the sweep. Dry: the sweep alone.
create or replace function pg_temp.sweep(p_dry boolean) returns jsonb language plpgsql as $$
declare n integer := 0;
begin
  if not p_dry then n := public.signup_no_papers_void(); end if;
  return public.signup_no_papers_sweep(p_dry) || case when n > 0 then jsonb_build_object('restarted', n) else '{}' end;
end $$;
create or replace function pg_temp.items(r jsonb) returns text language sql as $$
  select coalesce(string_agg(right(x->>'user_id', 2) || ':' || (x->>'step'), ',' order by x->>'user_id'), '') from jsonb_array_elements(r->'items') x $$;
create or replace function pg_temp.rejects(r jsonb) returns text language sql as $$
  select coalesce(string_agg(right(x #>> '{}', 2), ',' order by x #>> '{}'), '') from jsonb_array_elements(r->'rejects') x $$;
-- A person due to be turned down: started 20 days ago, switch on 20 days, both reminders sent, the deadline over.
create or replace function pg_temp.due(n int) returns void language plpgsql as $$
begin
  perform pg_temp.person(n, '20 days');
  perform pg_temp.reminded(n, '30 hours');
end $$;

