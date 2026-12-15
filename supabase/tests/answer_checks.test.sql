-- Tests for 20261215270000_answer_checks.sql ("How do you pay it?" under the rent). Run on ONE throwaway local Postgres:
--   1. evidence_dashboard_send.test.sql (its stand-ins, the \else block), then THIS file (one more stand-in);
--   2. 20261207100000_evidence_switches_and_record, 20261207170000_evidence_dashboard_cards,
--      20261207183000_evidence_dashboard_send, then 20261215270000_answer_checks twice (it must be safe to re-run);
--   3. this file with -v run_tests=1; then evidence_dashboard_send.test.sql with -v run_tests=1 again (the bill and the
--      GScore sends must be as they were).
-- Expected last line "N/N passed". Everyone here is made up.

\if :{?run_tests}
\set ON_ERROR_STOP 1
begin;
create temp table results (name text, ok boolean, detail text);
grant all on results to authenticated, anon, service_role;
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.p(n int, card text, id text default 'a1b2') returns text language sql immutable as $$
  select pg_temp.u(n)::text || '/evidence/' || card || '-' || id || '.jpg' $$;
-- As the signed-in borrower (the phone), through the authenticated role. 0 = signed out.
create or replace function pg_temp.how(n int) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', case when n = 0 then '' else pg_temp.u(n)::text end, false);
  execute 'set role authenticated';
  r := public.rent_how();
  reset role;
  return r;
end $$;
create or replace function pg_temp.say(n int, p_via text) returns boolean language plpgsql as $$
declare r boolean;
begin
  perform set_config('request.jwt.claim.sub', case when n = 0 then '' else pg_temp.u(n)::text end, false);
  execute 'set role authenticated';
  r := public.save_rent_how(p_via);
  reset role;
  return r;
end $$;
-- As the edge function (service role).
create or replace function pg_temp.gate(n int, p_card text, p_path text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  execute 'set role service_role';
  r := public.evidence_card_begin(pg_temp.u(n), p_card, p_path);
  reset role;
  return r;
end $$;

-- 1) Off is the default, and anything but 'on' is off
select pg_temp.check('the migration leaves the switch off', (select value from public.telegram_bot_settings where key = 'rent_how') = 'off');
select pg_temp.check('off: nothing to show', pg_temp.how(1) = '{"on": false}'::jsonb);
select pg_temp.check('off: an answer is refused, not an error', pg_temp.say(1, 'cash') = false);
select pg_temp.check('off: the receipt is refused', pg_temp.gate(1, 'rent', pg_temp.p(1, 'rent')) ->> 'reason' = 'off');
select pg_temp.sw('evidence_dashboard', 'on'); select pg_temp.sw('raise_needs_proof', 'on'); select pg_temp.sw('papers_rule', 'on');
select pg_temp.check('off: the other switches never open the receipt', pg_temp.gate(1, 'rent', pg_temp.p(1, 'rent')) ->> 'reason' = 'off');
select pg_temp.sw('evidence_dashboard', 'off'); select pg_temp.sw('raise_needs_proof', 'off'); select pg_temp.sw('papers_rule', 'off');
select pg_temp.sw('rent_how', 'yes');
select pg_temp.check('an odd value = off', pg_temp.how(1) = '{"on": false}'::jsonb);
delete from public.telegram_bot_settings where key = 'rent_how';
select pg_temp.check('a missing row = off', pg_temp.how(1) = '{"on": false}'::jsonb);
select pg_temp.check('nothing was written', not exists (select 1 from public.borrower_evidence) and not exists (select 1 from public.evidence_card_attempts));

-- 2) On
select pg_temp.sw('rent_how', ' On ');
select pg_temp.check('on: nothing said yet', pg_temp.how(1) = '{"on": true, "via": null, "paper": false}'::jsonb, pg_temp.how(1)::text);
select pg_temp.check('signed out: off', pg_temp.how(0) = '{"on": false}'::jsonb and pg_temp.say(0, 'cash') = false);
select pg_temp.check('Indonesia: off', pg_temp.how(4) = '{"on": false}'::jsonb and pg_temp.say(4, 'cash') = false);
select pg_temp.check('cash is saved', pg_temp.say(1, 'cash') and pg_temp.how(1) ->> 'via' = 'cash');
select pg_temp.check('the newest tap wins, one row', pg_temp.say(1, 'bank') and pg_temp.how(1) ->> 'via' = 'bank'
  and (select count(*) from public.borrower_evidence where user_id = pg_temp.u(1)) = 1);
select pg_temp.check('the row the admin page reads', (select claim = 'bills' and key = 'bills:rent_via' and value ->> 'via' = 'bank' and value ? 'at'
  from public.borrower_evidence where user_id = pg_temp.u(1)));
select pg_temp.check('odd answers are refused', pg_temp.say(1, 'gcash') = false and pg_temp.say(1, '') = false and pg_temp.say(1, null) = false
  and pg_temp.how(1) ->> 'via' = 'bank');
select pg_temp.check('someone else sees only their own', pg_temp.how(2) ->> 'via' is null);

-- 3) The receipt's gate: its own card, its own six tries a day, apart from the bill's
select pg_temp.check('on: the receipt is let through', (pg_temp.gate(1, 'rent', pg_temp.p(1, 'rent')) ->> 'ok')::boolean);
select pg_temp.check('only their own folder and this card', pg_temp.gate(1, 'rent', pg_temp.p(2, 'rent')) ->> 'reason' = 'bad_path'
  and pg_temp.gate(1, 'rent', pg_temp.p(1, 'bill')) ->> 'reason' = 'bad_path');
select pg_temp.check('Indonesia: refused', pg_temp.gate(4, 'rent', pg_temp.p(4, 'rent')) ->> 'reason' = 'off');
select pg_temp.check('this switch does not open the bill or the GScore', pg_temp.gate(1, 'bill', pg_temp.p(1, 'bill')) ->> 'reason' = 'off'
  and pg_temp.gate(1, 'gscore', pg_temp.p(1, 'gscore')) ->> 'reason' = 'off');
select pg_temp.check('an unknown card is refused', pg_temp.gate(1, 'lease', pg_temp.p(1, 'lease')) ->> 'reason' = 'bad_card');
select count(pg_temp.gate(1, 'rent', pg_temp.p(1, 'rent', 'x' || g))) as ignored from generate_series(1, 5) g \gset
select pg_temp.check('the seventh today is over the limit', pg_temp.gate(1, 'rent', pg_temp.p(1, 'rent', 'y')) ->> 'reason' = 'limit');
select pg_temp.sw('papers_rule', 'on');
select pg_temp.check('...and takes nothing from the bill''s tries', (pg_temp.gate(1, 'bill', pg_temp.p(1, 'bill')) ->> 'ok')::boolean);
select pg_temp.check('six receipt tries, one bill try', (select string_agg(card || n, ',' order by card) from
  (select card, count(*) as n from public.evidence_card_attempts where user_id = pg_temp.u(1) group by card) x) = 'bill1,rent6');

-- 4) A receipt that was read shows as sent; an unreadable one does not
insert into public.borrower_evidence (user_id, claim, key, value, source) values (pg_temp.u(2), 'bills', 'bills:rent_paper', '{"readable": false}', 'dashboard');
select pg_temp.check('unreadable: not sent', (pg_temp.how(2) -> 'paper') = 'false'::jsonb);
update public.borrower_evidence set value = '{"readable": true, "kind": "receipt", "amount": 3500}' where user_id = pg_temp.u(2) and key = 'bills:rent_paper';
select pg_temp.check('read: sent, and the phone hears nothing that is on it', pg_temp.how(2) = '{"on": true, "via": null, "paper": true}'::jsonb);

-- 5) Who may call what
select pg_temp.check('borrowers call rent_how and save_rent_how; visitors cannot',
  has_function_privilege('authenticated', 'public.rent_how()', 'execute') and has_function_privilege('authenticated', 'public.save_rent_how(text)', 'execute')
  and not has_function_privilege('anon', 'public.rent_how()', 'execute') and not has_function_privilege('anon', 'public.save_rent_how(text)', 'execute'));
select pg_temp.check('the switch and the gate are not for phones',
  not has_function_privilege('authenticated', 'app_private.rent_how_on(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.evidence_card_begin(uuid, text, text)', 'execute')
  and has_function_privilege('service_role', 'public.evidence_card_begin(uuid, text, text)', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
rollback;

\else
-- Stand-in for the papers rule's switch (20261215220000_papers_rule.sql, the same body): the gate asks it.
create or replace function app_private.papers_rule_on() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select lower(btrim(s.value)) = 'on' from public.telegram_bot_settings s where s.key = 'papers_rule'), false) $$;
\endif
