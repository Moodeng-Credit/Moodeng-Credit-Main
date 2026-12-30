-- Checks for 20261230140000_papers_say_what_we_saw (run by papers_say_what_we_saw.sh). Made-up people, papers and words only.
\if :{?stand_ins}
alter table public.income_documents add column flags jsonb, add column doc_checks jsonb, add column decided_by text, add column password_tries int not null default 0;
alter table public.document_scans add column id uuid not null default gen_random_uuid(), add column doc_type text, add column created_at timestamptz default now(), add column doc_checks jsonb;
alter table public.pre_screenings add column created_at timestamptz default now(), add column intake_reads jsonb;
create table public.locked_pdfs (bucket text, path text, user_id uuid, source_id uuid, opened_at timestamptz);
create table public.borrower_statements (user_id uuid, status text, days_covered int, submitted_at timestamptz default now(), source_app text, date_from date, date_to date, files jsonb, gaps jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
-- A paper is held while its checks say so.
create function app_private.paper_held(p_checks jsonb, text default null, text default null) returns boolean language sql stable as $$ select coalesce(p_checks ->> 'held' = 'yes', false) $$;
create function app_private.paper_file_held(text) returns boolean language sql stable as $$ select false $$;
create function app_private.evidence_intake_read(jsonb, jsonb, text) returns jsonb language sql stable as $$ select null::jsonb $$;
create function app_private.evidence_read_days(jsonb) returns int language sql stable as $$ select 0 $$;
create function app_private.bet_fresh_since(uuid) returns timestamptz language sql stable as $$ select null::timestamptz $$;
create function app_private.bet_app(uuid) returns text language sql stable as $$ select nullif(current_setting('t.bet', true), '') $$;
create function app_private.earnings_paid_days(uuid) returns int language sql stable as $$ select 0 $$;
-- Two months or one, by a setting.
drop function app_private.history_two_months(uuid);
create function app_private.history_two_months(p_user uuid) returns boolean language sql stable as $$ select coalesce(current_setting('t.two', true), '') = 'yes' $$;
create function app_private.history_two_months_rule(out over_usd numeric, out from_at timestamptz) language sql stable as $$ select 20::numeric, now() $$;
-- The real ones take the place of these stand-ins.
drop function app_private.history_two_months_seen(uuid); drop function app_private.history_days_list(uuid); drop function app_private.history_days_together(uuid);
drop function app_private.paper_span_days(jsonb, timestamptz); drop function app_private.paper_link_scans(uuid);
drop function app_private.papers_history_ok(uuid);
set check_function_bodies = off;
-- papers_history_ok as the migrations leave it on 2026-12-30 (20261215250000, then the pieces of 20261218120000, 20261223190000 and 20261223200000).
create or replace function app_private.papers_history_ok(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Signed a betting limit: a new history for every loan, from the app the betting was in.
  v_since timestamptz := greatest(now() - interval '90 days', app_private.bet_fresh_since(p_user));
  v_app text := app_private.bet_app(p_user);
begin
  if app_private.history_two_months(p_user) then
    return app_private.history_days_together(p_user) >= 56
      or exists (select 1 from public.pre_screenings p
                 cross join lateral (select app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'gcash') as read) r
                 where p.user_id = p_user and p.created_at >= greatest(now() - interval '60 days', v_since) and r.read is not null
                   and app_private.evidence_read_days(r.read) >= 56 and not app_private.paper_file_held(r.read->>'path'));
  end if;
  return exists (
      select 1 from public.income_documents d
      where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since
        and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and (v_app is null or d.doc_type = v_app || '_history')
        and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
        and coalesce(d.extracted->>'readable', 'true') <> 'false'
        and not app_private.paper_held(d.doc_checks, d.decision, d.decided_by)
        and coalesce(app_private.paper_days_in_window(d.extracted, d.created_at), 0) >= 28)
    or exists (
      select 1 from public.borrower_statements b
      where b.user_id = p_user and b.status in ('complete', 'partial') and b.submitted_at >= v_since and (v_app is null or b.source_app = v_app) and coalesce(b.days_covered, 0) >= 28
        and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(to_jsonb(b)->'files') = 'array' then to_jsonb(b)->'files' else '[]'::jsonb end) f
                        where jsonb_typeof(f) = 'object' and app_private.paper_file_held(f->>'path')))
    or exists (
      select 1 from public.pre_screenings p
      cross join lateral (select app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'gcash') as read) r
      where p.user_id = p_user and p.created_at >= v_since and r.read is not null and app_private.evidence_read_days(r.read) >= 28 and not app_private.paper_file_held(r.read->>'path'))
    or exists (
      select 1 from app_private.paper_link_scans(p_user) s
      where s.s_type in ('gcash_history', 'maya_history', 'bank_statement') and s.s_created >= v_since and (v_app is null or s.s_type = v_app || '_history')
        and coalesce(app_private.paper_days_in_window(s.s_extracted, s.s_created), 0) >= 28);
exception when others then
  raise warning 'papers_history_ok(%): %', p_user, sqlerrm;
  return false;
end;
$$;
-- The rule's list: the table "rule", with the history done when the real function says so.
create or replace function app_private.papers_check(p uuid, text) returns jsonb language sql stable as $$
  select (select jsonb_agg(case when x ->> 'id' = 'papers_history' then x || jsonb_build_object('done', app_private.papers_history_ok(p)) else x end order by o) from jsonb_array_elements(r.papers) with ordinality t(x, o))
    from public.rule r where r.user_id = p $$;
create function public.my_papers(p_reason text) returns jsonb language sql stable as $$ select jsonb_build_object('on', true, 'papers', app_private.paper_states(auth.uid(), p_reason)) $$;
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000401'::uuid $$;
create function pg_temp.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Manila')::date $$;
create function pg_temp.d(n int) returns text language sql stable as $$ select (pg_temp.today() - n)::text $$;
insert into public.users (id, market) values (pg_temp.u(), 'PH');
create function pg_temp.fresh() returns void language sql as $$
  delete from public.income_documents; delete from public.paper_sends; delete from public.document_scans; delete from public.proof_requests; delete from public.link_says;
  delete from public.locked_pdfs; delete from public.borrower_statements; delete from public.pay_landings; delete from public.rule;
  insert into public.rule values (pg_temp.u(), false, '[{"id": "papers_history", "label": "One month", "done": false}, {"id": "papers_payslips", "label": "Payslips for the whole month", "done": false}, {"id": "papers_pay_lands", "label": "L", "done": false}]', null) $$;
-- A file sent on the form for this paper. `more` = columns of income_documents next to the read.
create function pg_temp.send(p_paper text, p_type text, p_read jsonb, p_more jsonb default '{}', p_ago interval default '1 hour') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.income_documents (user_id, doc_type, status, extracted, created_at, verdict, resend_reason, decision, flags, files, password_tries, doc_checks, metrics)
  values (pg_temp.u(), p_type, coalesce(p_more ->> 'status', 'done'), p_read, now() - p_ago, p_more ->> 'verdict', p_more ->> 'resend_reason', p_more ->> 'decision', p_more -> 'flags', coalesce(p_more -> 'files', '[{"path": "a", "mime": "image/jpeg"}]'),
          coalesce((p_more ->> 'tries')::int, 0), p_more -> 'checks', p_more -> 'metrics') returning id into v;
  insert into public.paper_sends values (v, pg_temp.u(), p_paper, now() - p_ago);
  return v;
end $$;
create function pg_temp.days(p_from int, p_to int, p_more jsonb default '{}') returns jsonb language sql stable as $$ select jsonb_build_object('readable', true, 'period_start', pg_temp.d(p_from), 'period_end', pg_temp.d(p_to)) || p_more $$;
create function pg_temp.row_of(p_paper text) returns jsonb language sql stable as $$ select x from jsonb_array_elements(app_private.paper_states(pg_temp.u(), '')) x where x ->> 'id' = p_paper $$;
create function pg_temp.saw(p_paper text) returns text language sql stable as $$ select pg_temp.row_of(p_paper) ->> 'saw' $$;
create function pg_temp.code(p_paper text) returns text language sql stable as $$ select concat_ws(' ', x ->> 'state', x ->> 'code') from pg_temp.row_of(p_paper) x $$;
create function pg_temp.need() returns jsonb language sql stable as $$ select x from jsonb_array_elements(app_private.still_needed(pg_temp.u()) -> 'papers') x where x ->> 'id' = 'papers_history' $$;
select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null

-- ── one month from several files ──
select pg_temp.fresh(); select pg_temp.send('papers_history', 'gcash_history', pg_temp.days(29, 16), '{}', '2 hours') \g /dev/null
select pg_temp.is_(pg_temp.code('papers_history'), 'not_enough short_history', 'the first half of a month: not enough');
select pg_temp.is_(pg_temp.saw('papers_history'), jsonb_build_object('provider', 'gcash', 'from', pg_temp.d(29), 'to', pg_temp.d(16), 'adds_up', true)::text, 'and it says which days, which app, and that the rest is enough');
select pg_temp.ok((select x -> 'window' = jsonb_build_object('from', pg_temp.d(29), 'to', pg_temp.d(0), 'seen', jsonb_build_array(jsonb_build_object('from', pg_temp.d(29), 'to', pg_temp.d(16))))
  from jsonb_array_elements(public.my_papers_for('', 10) -> 'papers') x where x ->> 'id' = 'papers_history'), 'the loan form gets the days we have of the last 30');
select pg_temp.ok(pg_temp.need() -> 'missing' = jsonb_build_array(jsonb_build_object('from', pg_temp.d(15), 'to', pg_temp.d(0))) and pg_temp.need() ->> 'account' = 'gcash'
  and pg_temp.need() -> 'have' = jsonb_build_array(jsonb_build_object('from', pg_temp.d(29), 'to', pg_temp.d(16))), 'the one list names the missing days');
select pg_temp.ok(pg_temp.need() -> 'saw' = pg_temp.row_of('papers_history') -> 'saw', 'and carries what we saw');
select pg_temp.send('papers_history', 'gcash_history', pg_temp.days(15, 0)) \g /dev/null
select pg_temp.is_(pg_temp.code('papers_history'), 'done', 'the other half from the same app: done');
select pg_temp.ok(not app_private.papers_history_ok_before(pg_temp.u()), 'before, it was not');

create function pg_temp.two(p_type1 text, p_read1 jsonb, p_type2 text, p_read2 jsonb, p_more jsonb default '{}') returns boolean language plpgsql as $$
begin
  perform pg_temp.fresh();
  perform pg_temp.send('papers_history', p_type1, pg_temp.days(29, 16, p_read1), p_more, '2 hours'); perform pg_temp.send('papers_history', p_type2, pg_temp.days(15, 0, p_read2));
  return app_private.papers_history_ok(pg_temp.u());
end $$;
select pg_temp.ok(not pg_temp.two('gcash_history', '{}', 'maya_history', '{}'), 'GCash and Maya: two accounts, not a month');
select pg_temp.ok(pg_temp.two('bank_statement', '{"institution": "BDO Unibank, Inc."}', 'bank_statement', '{"institution": "BDO"}'), 'one bank, its name written in two ways: a month');
select pg_temp.ok(not pg_temp.two('bank_statement', '{"institution": "BDO"}', 'bank_statement', '{"institution": "BPI"}'), 'two banks: not a month');
select pg_temp.ok(not pg_temp.two('bank_statement', '{}', 'bank_statement', '{}') and not pg_temp.two('bank_statement', '{"institution": "BDO"}', 'bank_statement', '{"institution": "Unknown"}'), 'a page with no bank name never adds up');
select pg_temp.ok(pg_temp.two('bank_statement', '{"institution_guess": "BDO"}', 'bank_statement', '{"institution": "BDO"}') and pg_temp.two('bank_statement', '{"institution": "Sample Rural Bank"}', 'bank_statement', '{"institution": "SAMPLE RURAL BANK"}'), 'the bank a page looks like, and a bank we have no guide for, count too');
select pg_temp.ok(not pg_temp.two('bank_statement', '{"institution": "BDO", "fields": [{"key": "account_last4", "value": "1234"}]}', 'bank_statement', '{"institution": "BDO", "fields": [{"key": "account_last4", "value": "9876"}]}'), 'one bank, two account numbers: not a month');
select pg_temp.ok(pg_temp.two('gcash_history', '{"fields": [{"key": "account_last4", "value": "0917 *** 1234"}]}', 'gcash_history', '{}'), 'a number on one of them only: a month');
select pg_temp.ok(not pg_temp.two('bank_statement', '{"institution": "BDO", "currency": "USD"}', 'bank_statement', '{"institution": "BDO", "currency": "PHP"}'), 'two kinds of money: not a month');
select pg_temp.ok(not pg_temp.two('gcash_history', '{}', 'gcash_history', '{}', '{"checks": {"held": "yes"}}'), 'a held file does not count');
select pg_temp.ok(not pg_temp.two('gcash_history', '{}', 'gcash_history', '{}', '{"decision": "declined"}') and not pg_temp.two('gcash_history', '{}', 'gcash_history', '{}', '{"verdict": "resend", "resend_reason": "unreadable"}'), 'nor one that was turned down, or is to be sent again');
select pg_temp.ok(not pg_temp.two('gcash_history', '{}', 'gcash_history', '{}', '{"flags": [{"code": "name_mismatch"}]}'), 'a file in another name does not add up with their own');
select pg_temp.fresh(); select pg_temp.send('papers_history', 'gcash_history', pg_temp.days(75, 60)), pg_temp.send('papers_history', 'gcash_history', pg_temp.days(14, 0)) \g /dev/null
select pg_temp.ok(not app_private.papers_history_ok(pg_temp.u()), '31 days of two different months: not a month');
select pg_temp.fresh(); select pg_temp.send('papers_history', 'gcash_history', pg_temp.days(29, 13)), pg_temp.send('papers_history', 'gcash_history', pg_temp.days(9, 0)) \g /dev/null
select pg_temp.ok(not app_private.papers_history_ok(pg_temp.u()), 'three days missing in the middle: 27 of 30, as for one file');
select pg_temp.fresh();
select pg_temp.send('papers_history', 'gcash_history', jsonb_build_object('period_start', date_trunc('month', pg_temp.today())::date - interval '1 month', 'period_end', (date_trunc('month', pg_temp.today()) - interval '1 month' + interval '14 days')::date)),
       pg_temp.send('papers_history', 'gcash_history', jsonb_build_object('period_start', (date_trunc('month', pg_temp.today()) - interval '1 month' + interval '15 days')::date, 'period_end', date_trunc('month', pg_temp.today())::date - 1)) \g /dev/null
select pg_temp.ok(app_private.papers_history_ok(pg_temp.u()), 'all of last month in two files: a month');
select pg_temp.fresh(); select pg_temp.send('papers_history', 'gcash_history', pg_temp.days(29, 16));
insert into public.proof_requests (id, user_id, status) values ('00000000-0000-4000-8000-0000000004a1', pg_temp.u(), 'submitted');
insert into public.document_scans (user_id, origin, slot, paths, readable, extracted, doc_type) values (pg_temp.u(), 'proof_request', '00000000-0000-4000-8000-0000000004a1', '{p1}', true, pg_temp.days(15, 0), 'gcash_history');
select pg_temp.ok(app_private.papers_history_ok(pg_temp.u()), 'one half on the form, the other on a link: a month');
select set_config('t.bet', 'maya', false) \g /dev/null
select pg_temp.ok(not app_private.papers_history_ok(pg_temp.u()), 'signed a betting limit on another app: not from this one');
select set_config('t.bet', '', false) \g /dev/null

-- ── the same as before, for one file and for two months ──
create function pg_temp.compare(p_rounds int) returns table (n int, one_file int, two_months int) language plpgsql as $$
declare k int; i int; a int; b int; files int; t text;
begin
  n := 0; one_file := 0; two_months := 0;
  perform setseed(0.42);
  for i in 1 .. p_rounds loop
    perform pg_temp.fresh();
    files := 1 + (i % 4);
    for k in 1 .. files loop
      a := (random() * 110)::int; b := greatest(0, a - (random() * 70)::int);
      t := (array['gcash_history', 'maya_history', 'bank_statement'])[1 + floor(random() * 3)::int];
      perform pg_temp.send('papers_history', t, pg_temp.days(a, b, jsonb_build_object('institution', (array['BDO', 'BPI', null])[1 + floor(random() * 3)::int])
          || case when random() < 0.2 then jsonb_build_object('unseen', jsonb_build_array(jsonb_build_object('from', pg_temp.d(a - (a - b) / 3), 'to', pg_temp.d(b + (a - b) / 3)))) else '{}' end
          || case when random() < 0.2 then jsonb_build_object('accounts', jsonb_build_array(pg_temp.days(a, greatest(0, a - 10), '{"doc_type": "bank_statement", "institution": "CIMB"}'))) else '{}' end),
        case when random() < 0.1 then '{"decision": "declined"}'::jsonb when random() < 0.1 then '{"checks": {"held": "yes"}}' else '{}' end, make_interval(days => (random() * greatest(0, b))::int));
    end loop;
    n := n + 1;
    if files = 1 and app_private.papers_history_ok(pg_temp.u()) is distinct from app_private.papers_history_ok_before(pg_temp.u()) then one_file := one_file + 1; end if;
    if (select coalesce(jsonb_agg(l order by l.kind, l.day), '[]') from app_private.history_days_list(pg_temp.u()) l) is distinct from (select coalesce(jsonb_agg(l order by l.kind, l.day), '[]') from app_private.history_days_list_before(pg_temp.u()) l) then two_months := two_months + 1; end if;
    if app_private.papers_history_ok_before(pg_temp.u()) and not app_private.papers_history_ok(pg_temp.u()) then raise exception 'FAILED: a month of before is no month now'; end if;
  end loop;
  return next;
end $$;
create temp table compared as select * from pg_temp.compare(case when :full = 1 then 5000 else 800 end);
select pg_temp.ok(one_file = 0, 'one file: the same answer as before, in ' || n / 4 || ' made-up cases') from compared;
select pg_temp.ok(two_months = 0, 'the days of two months: the same list as before, in ' || n || ' cases') from compared;
select set_config('t.two', 'yes', false) \g /dev/null
select pg_temp.fresh(); select pg_temp.send('papers_history', 'bank_statement', pg_temp.days(61, 30, '{"institution": "BPI"}')), pg_temp.send('papers_history', 'bank_statement', pg_temp.days(29, 0, '{"institution": "BDO"}')) \g /dev/null
select pg_temp.ok(app_private.papers_history_ok(pg_temp.u()) and app_private.papers_history_ok_before(pg_temp.u()), 'two months from two banks: still taken, as before');
select pg_temp.fresh(); select pg_temp.send('papers_history', 'gcash_history', pg_temp.days(40, 1)) \g /dev/null
select pg_temp.ok((pg_temp.row_of('papers_history') -> 'saw' -> 'adds_up')::boolean and pg_temp.row_of('papers_history') ->> 'days' = '40', 'two months: adds up too');
select set_config('t.two', '', false) \g /dev/null

-- ── what we saw ──
select pg_temp.fresh(); select pg_temp.send('papers_history', 'bank_statement', pg_temp.days(20, 5, '{"institution": "SeaBank Philippines"}')) \g /dev/null
select pg_temp.is_(pg_temp.row_of('papers_history') -> 'saw' ->> 'provider', 'maribank', 'a bank by its old name');
select pg_temp.is_((select string_agg(coalesce(app_private.bank_id(b), '-'), ' ') from unnest(array['Bank of the Philippine Islands', 'Metropolitan Bank and Trust', 'Security Bank', 'GoTyme Bank', 'Land Bank of the Philippines', 'Union Bank', 'Rural Bank of Bdoville', 'BDO / BPI', 'GCash', '', null]) b),
  'bpi metrobank securitybank gotyme landbank unionbank - - - - -', 'the banks we can name, and nothing when unsure');
select pg_temp.fresh(); select pg_temp.send('papers_history', 'bank_statement', pg_temp.days(20, 5, '{"institution_guess": "BDO"}')) \g /dev/null
select pg_temp.ok(not pg_temp.row_of('papers_history') -> 'saw' ? 'provider' and (pg_temp.row_of('papers_history') -> 'saw' ->> 'adds_up')::boolean, 'the bank it only looks like is never named');
select pg_temp.fresh(); select pg_temp.send('papers_history', 'gcash_history', pg_temp.days(29, 10), '{}', '3 hours'), pg_temp.send('papers_history', 'bank_statement', pg_temp.days(9, 4, '{"institution": "BPI"}')) \g /dev/null
select pg_temp.ok(not pg_temp.row_of('papers_history') -> 'saw' ? 'provider' and pg_temp.need() ->> 'account' = 'gcash', 'the missing days are those of GCash: the newer BPI is not named next to them');
select pg_temp.fresh(); select pg_temp.send('papers_history', 'bank_statement', pg_temp.days(20, 5)) \g /dev/null
select pg_temp.is_(pg_temp.saw('papers_history'), jsonb_build_object('from', pg_temp.d(20), 'to', pg_temp.d(5))::text, 'no bank name: the days, and no promise that it adds up');
select pg_temp.ok(pg_temp.need() -> 'missing' = '[]', 'and the list names no missing days');
select pg_temp.fresh(); select pg_temp.send('papers_history', 'gcash_history', pg_temp.days(20, 5, jsonb_build_object('accounts', jsonb_build_array(pg_temp.days(12, 2, '{"doc_type": "bank_statement", "institution": "BPI"}'))))) \g /dev/null
select pg_temp.ok(not pg_temp.row_of('papers_history') -> 'saw' ? 'from', 'two accounts in one send: no single pair of days');
select pg_temp.fresh(); select pg_temp.send('papers_history', 'gcash_history', pg_temp.days(120, 80), '{"verdict": "resend", "resend_reason": "old_document"}') \g /dev/null
select pg_temp.is_(pg_temp.code('papers_history') || ' ' || pg_temp.saw('papers_history'), 'not_enough old_history ' || jsonb_build_object('provider', 'gcash', 'from', pg_temp.d(120), 'to', pg_temp.d(80))::text, 'too old: until when, and it does not add up');
select pg_temp.fresh(); select pg_temp.send('papers_payslips', 'payslip', '{"readable": true}'::jsonb || jsonb_build_object('slips', jsonb_build_array(jsonb_build_object('period_start', pg_temp.d(140), 'period_end', pg_temp.d(126)), jsonb_build_object('period_start', pg_temp.d(125), 'period_end', pg_temp.d(111)))), '{"verdict": "resend", "resend_reason": "old_document"}') \g /dev/null
select pg_temp.is_(pg_temp.saw('papers_payslips'), jsonb_build_object('from', pg_temp.d(125), 'to', pg_temp.d(111))::text, 'an old payslip: the newest one on it');

create function pg_temp.half(p_slips jsonb) returns text language plpgsql as $$
begin perform pg_temp.fresh(); perform pg_temp.send('papers_payslips', 'payslip', jsonb_build_object('readable', true, 'slips', p_slips), '{"metrics": {"pay_month": {"status": "part"}}}');
  return pg_temp.code('papers_payslips') || ' ' || coalesce(pg_temp.saw('papers_payslips'), '-'); end $$;
create function pg_temp.slip(p_from int, p_to int, p_net int, p_who text default 'Sample Trading') returns jsonb language sql stable as $$ select jsonb_build_object('period_start', pg_temp.d(p_from), 'period_end', pg_temp.d(p_to), 'net_pay', p_net, 'employer', p_who) $$;
create function pg_temp.pair(p_from int, p_to int) returns jsonb language sql stable as $$ select jsonb_build_object('from', pg_temp.d(p_from), 'to', pg_temp.d(p_to)) $$;
select pg_temp.is_(pg_temp.half(jsonb_build_array(pg_temp.slip(20, 6, 5000))), 'not_enough half_month ' || jsonb_build_object('slips', jsonb_build_array(pg_temp.pair(20, 6)))::text, 'half a month: its days');
select pg_temp.is_(pg_temp.half(jsonb_build_array(pg_temp.slip(20, 6, 5000), pg_temp.slip(20, 6, 5000))), 'not_enough half_month ' || jsonb_build_object('same', true, 'slips', jsonb_build_array(pg_temp.pair(20, 6)))::text, 'the same payslip twice');
select pg_temp.is_(pg_temp.half(jsonb_build_array(pg_temp.slip(20, 6, 5000), pg_temp.slip(20, 6, 5100))), 'not_enough half_month ' || jsonb_build_object('slips', jsonb_build_array(pg_temp.pair(20, 6)))::text, 'the same days with another pay: not the same payslip');
select pg_temp.is_(pg_temp.half(jsonb_build_array(pg_temp.slip(20, 6, 5000), '{"period_end": null, "net_pay": 5000}'::jsonb)), 'not_enough half_month -', 'one without its days: none of them');

select pg_temp.fresh(); select pg_temp.send('papers_payslips', 'payslip', jsonb_build_object('slips', jsonb_build_array(pg_temp.slip(9, 3, 900))), '{"metrics": {"pay_month": {"status": "part", "count": 2}}}') \g /dev/null
select pg_temp.ok(pg_temp.saw('papers_payslips') is null, 'an earlier payslip counts too: the days of this one alone are not said');

-- another paper
create function pg_temp.other(p_paper text, p_type text, p_reason text, p_more jsonb default '{"verdict": "resend", "resend_reason": "not_financial", "status": "failed"}') returns text language plpgsql as $$
begin perform pg_temp.fresh(); perform pg_temp.send(p_paper, p_type, jsonb_build_object('readable', false, 'unreadable_reason', p_reason), p_more);
  return pg_temp.code(p_paper) || ' ' || coalesce(pg_temp.saw(p_paper), '-'); end $$;
select pg_temp.is_(pg_temp.other('papers_history', 'payslip', null, '{"decision": "declined"}'), 'not_enough wrong_paper {"kind": "payslip"}', 'a payslip where a history is asked');
select pg_temp.is_(pg_temp.other('papers_payslips', 'maya_history', null, '{"decision": "declined"}'), 'not_enough wrong_paper {"kind": "history", "provider": "maya"}', 'a history where a payslip is asked');
select pg_temp.is_(pg_temp.other('papers_history', 'other', 'GCrypto home screen, ₱0 balance, no history'), 'not_enough wrong_paper {"kind": "home_screen"}', 'a home screen');
select pg_temp.is_(pg_temp.other('papers_history', 'other', 'A receipt for a payment of ₱1,250 to Juana Sample'), 'not_enough wrong_paper {"kind": "receipt"}', 'one receipt; the name and the amount stay out');
select pg_temp.ok((select bool_and(app_private.read_kind(r) is null) from unnest(array['Several receipts from a store', 'Not a receipt', 'A selfie, with a receipt on the table', 'Moodeng home screen', 'loan app home screen', 'An ID card', 'home screen or receipt', 'A list of orders', 'Wallet balance screen', 'official statement of account', '', null]) r), 'unsure, or another thing: nothing');
select pg_temp.is_(pg_temp.other('papers_history', 'gcash_history', null, '{"decision": "declined", "flags": [{"code": "name_mismatch", "detail": "Name on document \"Juana Sample\" ..."}]}'), 'not_enough wrong_paper {"provider": "gcash", "other_name": true}', 'another name, only when the name check found it');
select pg_temp.is_(pg_temp.other('papers_history', 'gcash_history', null, '{"decision": "declined", "flags": [{"code": "name_unsure"}]}'), 'not_enough wrong_paper {"provider": "gcash"}', 'a name nobody is sure of is not said');

-- unreadable
create function pg_temp.why(p_reason text, p_resend text default 'unreadable') returns text language sql as $$
  select coalesce((pg_temp.other('papers_payslips', 'payslip', p_reason, jsonb_build_object('verdict', 'resend', 'resend_reason', p_resend, 'status', 'failed')))::text, '') $$;
select pg_temp.is_(pg_temp.why('The photo is too blurry to read the name Juana Sample and 12,345.67'), 'not_enough unreadable {"why": "blur"}', 'blurry; nothing else of the sentence comes out');
select pg_temp.is_(pg_temp.why('photo 2 of 3 cannot be read (the photo is too dark). Nothing was counted: ask for it again.'), 'not_enough unreadable {"why": "dark"}', 'too dark');
select pg_temp.is_(pg_temp.why('Strong glare over the amounts'), 'not_enough unreadable {"why": "glare"}', 'glare');
select pg_temp.is_(pg_temp.why('The text is too small to read'), 'not_enough unreadable {"why": "small"}', 'too small');
select pg_temp.is_(pg_temp.why(null, 'unsupported_file'), 'not_enough unreadable {"why": "file"}', 'a file we can not open');
select pg_temp.is_(pg_temp.why('scan', 'scanned_pdf'), 'not_enough unreadable {"why": "file"}', 'a scan');
select pg_temp.ok((select bool_and(app_private.read_why(r) is null) from unnest(array['Too blurry and too dark', 'Clear photo, not blurry, but folded', 'The background is blurred', 'Folded page', 'Dark Coffee Trading payslip, torn', '', null]) r), 'two reasons, a denied one, or none we know: nothing');

-- locked, cut off, a paper we can't use, no money
select pg_temp.fresh();
with d as (select pg_temp.send('papers_history', null, null, '{"verdict": "resend", "resend_reason": "password_protected", "status": "failed", "tries": 2}') as id)
insert into public.locked_pdfs select 'income-docs', 'p' || n, pg_temp.u(), d.id, case when n = 3 then now() end from d, generate_series(1, 3) n;
select pg_temp.is_(pg_temp.code('papers_history') || ' ' || pg_temp.saw('papers_history'), 'not_enough locked_pdf {"files": 2, "tries": 2}', 'locked: how many are still locked, how many tries');
select pg_temp.fresh(); select pg_temp.send('papers_history', null, null, '{"verdict": "resend", "resend_reason": "password_protected", "status": "failed"}') \g /dev/null
select pg_temp.ok(not pg_temp.row_of('papers_history') ? 'saw', 'no tries, no count: no field at all');
select pg_temp.is_(pg_temp.other('papers_history', 'gcash_history', 'cut off: …', '{"verdict": "resend", "resend_reason": "cut_off", "status": "failed"}'), 'not_enough cut_off {"provider": "gcash"}', 'cut off without the reader''s own mark: only the app');
select pg_temp.fresh(); select pg_temp.send('papers_history', 'gcash_history', '{"readable": false, "money_cut_off": true}', '{"verdict": "resend", "resend_reason": "cut_off", "status": "failed"}') \g /dev/null
select pg_temp.is_(pg_temp.saw('papers_history'), '{"cut": "amounts", "provider": "gcash"}', 'with it: the amounts');
select pg_temp.is_(pg_temp.other('papers_history', 'gcash_history', 'printed words are wrong: Bnak of Juana', '{"verdict": "resend", "resend_reason": "garbled_print", "status": "failed", "flags": [{"code": "name_mismatch"}], "files": [{"path": "a", "mime": "application/pdf"}]}'), 'not_enough garbled_print {"is_file": true}', 'a paper we can''t use: a file, and never a reason');
select pg_temp.is_(pg_temp.other('papers_history', 'gcash_history', 'printed words are wrong', '{"verdict": "resend", "resend_reason": "garbled_print", "status": "failed", "files": [{"path": "a", "mime": "application/pdf"}, {"path": "b", "mime": "image/png"}]}'), 'not_enough garbled_print -', 'a file and a photo: not said');
select pg_temp.fresh(); select pg_temp.send('papers_history', 'gcash_history', pg_temp.days(29, 0), '{"verdict": "resend", "resend_reason": "no_income", "metrics": {"total_in": 0, "total_out": 900}}') \g /dev/null
select pg_temp.is_(pg_temp.code('papers_history') || ' ' || pg_temp.saw('papers_history'), 'not_enough no_money {"provider": "gcash"}', 'no money: no guess why');
select pg_temp.fresh(); select pg_temp.send('papers_payslips', 'seller_payout', pg_temp.days(25, 2, '{"institution": "Sample Shop"}')) \g /dev/null
select pg_temp.is_(pg_temp.code('papers_payslips') || ' ' || pg_temp.saw('papers_payslips'), 'not_enough short_earnings ' || jsonb_build_object('from', pg_temp.d(25), 'to', pg_temp.d(2), 'adds_up', true)::text, 'too few months of earnings: which days, and they add up');
select pg_temp.send('papers_payslips', 'seller_payout', pg_temp.days(55, 30), '{}', '3 days') \g /dev/null
select pg_temp.is_(pg_temp.saw('papers_payslips'), '{"adds_up": true}', 'an earlier send of earnings counts too: no days of this one alone');

-- a fault on a link
create function pg_temp.link(p_reads jsonb[]) returns text language plpgsql as $$
declare i int; v_at timestamptz := now() - interval '1 hour';
begin
  perform pg_temp.fresh();
  insert into public.proof_requests (id, user_id, status, submitted_at, files) values ('00000000-0000-4000-8000-0000000004a2', pg_temp.u(), 'submitted', v_at,
    (select jsonb_agg(jsonb_build_object('item', 'cf_bank', 'path', 'f' || n)) from generate_series(1, cardinality(p_reads)) n));
  for i in 1 .. cardinality(p_reads) loop
    insert into public.document_scans (user_id, origin, slot, paths, readable, extracted, doc_type) values (pg_temp.u(), 'proof_request', '00000000-0000-4000-8000-0000000004a2', array['f' || i], true, p_reads[i], p_reads[i] ->> 'doc_type'); end loop;
  insert into public.link_says values (pg_temp.u(), 'papers_history', jsonb_build_object('state', 'not_enough', 'code', case when p_reads[1] ->> 'doc_type' = 'payslip' then 'wrong_paper' else 'short_history' end, 'sent', v_at));
  return pg_temp.saw('papers_history');
end $$;
select pg_temp.is_(pg_temp.link(array[pg_temp.days(20, 5, '{"doc_type": "gcash_history"}')]), jsonb_build_object('provider', 'gcash', 'from', pg_temp.d(20), 'to', pg_temp.d(5), 'adds_up', true)::text, 'a short history on a link: the same words');
select pg_temp.is_(pg_temp.link(array['{"doc_type": "payslip"}'::jsonb]), '{"kind": "payslip"}', 'another paper on a link');
select pg_temp.ok(pg_temp.link(array[pg_temp.days(20, 15, '{"doc_type": "gcash_history"}'), pg_temp.days(10, 5, '{"doc_type": "gcash_history"}')]) is null, 'two reads on it: we can''t say which one, so nothing');

-- nothing but fixed values
create function pg_temp.fixed(p jsonb) returns boolean language sql stable as $$
  select bool_and(case k when 'provider' then v #>> '{}' in ('gcash', 'maya', 'bpi', 'bdo', 'unionbank', 'landbank', 'gotyme', 'cimb', 'maribank', 'metrobank', 'securitybank')
      when 'kind' then v #>> '{}' in ('payslip', 'history', 'receipt', 'home_screen') when 'why' then v #>> '{}' in ('blur', 'dark', 'glare', 'small', 'file') when 'cut' then v = '"amounts"'
      when 'from' then v #>> '{}' ~ '^\d{4}-\d{2}-\d{2}$' when 'to' then v #>> '{}' ~ '^\d{4}-\d{2}-\d{2}$' when 'slips' then not v::text ~ '[A-Za-z]' or v::text ~ '^\[(\{"to": "[-0-9]{10}", "from": "[-0-9]{10}"\}(, )?)+\]$'
      when 'tries' then v::text ~ '^\d{1,2}$' when 'files' then v::text ~ '^\d{1,2}$' else k in ('same', 'adds_up', 'other_name', 'is_file') and v = 'true' end) from jsonb_each(p) t(k, v) $$;
create function pg_temp.poison() returns text language plpgsql as $$
declare c record; r jsonb; n int := 0; v_bad text := 'Juana Sample 98765 home screen receipt blurry';
begin
  for c in select * from unnest(array['gcash_history', 'bank_statement', 'payslip', 'other', 'seller_payout', 'Juana Sample']) t(typ)
     cross join unnest(array['unreadable', 'not_financial', 'cut_off', 'garbled_print', 'no_income', 'old_document', 'short_history', 'password_protected', 'scanned_pdf', null]) q(res)
     cross join unnest(array['papers_history', 'papers_payslips', 'papers_pay_lands']) p(paper) loop
    perform pg_temp.fresh();
    perform pg_temp.send(c.paper, c.typ, pg_temp.days(20, 5, jsonb_build_object('unreadable_reason', v_bad, 'institution', v_bad, 'holder_name', v_bad, 'currency', v_bad, 'fields', jsonb_build_array(jsonb_build_object('key', 'account_last4', 'value', '98765')),
        'slips', jsonb_build_array(jsonb_build_object('period_start', pg_temp.d(20), 'period_end', pg_temp.d(6), 'net_pay', 98765, 'employer', v_bad)))),
      jsonb_build_object('verdict', case when c.res is not null then 'resend' end, 'resend_reason', c.res, 'flags', jsonb_build_array(jsonb_build_object('code', 'name_mismatch', 'detail', v_bad)), 'metrics', '{"pay_month": {"status": "part"}}'::jsonb));
    r := pg_temp.row_of(c.paper); n := n + 1;
    if r::text ~* 'juana|sample|98765' or (r ? 'saw' and not pg_temp.fixed(r -> 'saw')) then raise exception 'FAILED: % came out: %', c, r; end if;
    if app_private.still_needed(pg_temp.u())::text ~* 'juana|sample|98765' then raise exception 'FAILED: the list says it: %', c; end if;
  end loop;
  return 'ok - a name and a number in everything the reader wrote: never in a row, in ' || n || ' cases';
end $$;
select pg_temp.poison();
-- Next to "saw" (and the days of one month) no row changed.
select pg_temp.fresh(); select pg_temp.send('papers_history', 'gcash_history', pg_temp.days(20, 5)), pg_temp.send('papers_payslips', 'other', '{"readable": false, "unreadable_reason": "An ID card"}', '{"verdict": "resend", "resend_reason": "not_financial"}') \g /dev/null
select pg_temp.ok((select jsonb_agg(x - 'saw' order by o) from jsonb_array_elements(app_private.paper_states(pg_temp.u(), '')) with ordinality t(x, o)) = app_private.paper_states_before(pg_temp.u(), ''), 'the rest of each row is as before');
select pg_temp.ok((select count(*) from pg_proc p where p.pronamespace = 'app_private'::regnamespace and p.proname = 'history_days_list') = 1
  and not has_function_privilege('authenticated', 'app_private.paper_saw(uuid, text, text, uuid, timestamptz)', 'execute') and not has_function_privilege('authenticated', 'app_private.history_days_list(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'app_private.history_files(uuid)', 'execute'), 'one list, and only the server');
\endif
