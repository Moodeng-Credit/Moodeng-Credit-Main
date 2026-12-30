-- Checks for 20261230230000_payslips_both_halves (run by payslips_both_halves.sh). Made-up people and papers only.
\if :{?stand_ins}
alter table public.users add column payday_days smallint[], add column payday_days_at timestamptz;
alter table public.pre_screenings add column id uuid default gen_random_uuid(), add column payslip_month jsonb, add column team_decision text, add column team_rejected_at timestamptz;
create table public.intake_interviews (pre_screening_id uuid, state jsonb);
drop function app_private.paper_slips_full(uuid);
\endif

\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.ok(p boolean, p_what text) returns text language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', p_what; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000801'::uuid $$;
create function pg_temp.l() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-0000000008a1'::uuid $$;
insert into public.users (id, market) values (pg_temp.u(), 'PH');
select set_config('t.uid', pg_temp.u()::text, false) \g /dev/null
create function pg_temp.fresh() returns void language sql as $$
  delete from public.income_documents; delete from public.paper_sends; delete from public.document_scans; delete from public.proof_requests; delete from public.pre_screenings; delete from public.intake_interviews; delete from public.rule;
  update public.users set payday_days = null, payday_days_at = null;
  insert into public.rule values (pg_temp.u(), false, '[{"id": "papers_payslips", "label": "Payslips for the whole month", "done": false}, {"id": "papers_history", "label": "One month", "done": false}]', null) $$;
create function pg_temp.slip(a date, z date, p_more jsonb default '{}') returns jsonb language sql immutable as $$ select jsonb_build_object('period_start', a, 'period_end', z, 'net_pay', 5000, 'employer', 'Sample Trading') || p_more $$;
create function pg_temp.slips(variadic p jsonb[]) returns jsonb language sql immutable as $$ select jsonb_build_object('readable', true, 'doc_type', 'payslip', 'currency', 'PHP', 'slips', to_jsonb(p)) $$;
-- a payslip on a link, two days ago
create function pg_temp.link(p_path text, p_read jsonb, p_h int default 48) returns void language sql as $$
  insert into public.proof_requests (id, user_id, items, status, created_by, sent_at) values (pg_temp.l(), pg_temp.u(), '[{"id": "papers_payslips", "kind": "proof", "label": "Payslips for the whole month"}]', 'open', 'Sample', now() - interval '3 days') on conflict (id) do nothing;
  insert into public.document_scans (user_id, origin, slot, paths, readable, extracted, doc_type, created_at) values (pg_temp.u(), 'proof_request', pg_temp.l()::text, array[p_path], true, p_read, 'payslip', now() - make_interval(hours => p_h));
  update public.proof_requests set files = coalesce(files, '[]') || jsonb_build_array(jsonb_build_object('item', 'papers_payslips', 'path', p_path)), status = 'submitted', submitted_at = now() - make_interval(hours => p_h) where id = pg_temp.l() $$;
create function pg_temp.again(p_by text) returns void language sql as $$ update public.proof_requests set review = 'ask_again', reviewed_by = p_by, reviewed_at = now() - interval '30 hours', status = 'open' where id = pg_temp.l() $$;
create function pg_temp.form(p_read jsonb, p_more jsonb default '{}') returns void language sql as $$
  with d as (insert into public.income_documents (user_id, doc_type, status, extracted, created_at, decision, verdict, doc_checks) values (pg_temp.u(), 'payslip', 'done', p_read, now() - interval '1 hour', p_more ->> 'decision', p_more ->> 'verdict', p_more -> 'checks') returning id)
  insert into public.paper_sends select id, pg_temp.u(), 'papers_payslips', now() - interval '1 hour' from d $$;
create function pg_temp.said(p_word text, p_ago interval default '3 days') returns void language sql as $$ insert into public.pre_screenings (user_id, intake, sent_at) values (pg_temp.u(), jsonb_build_object('payday', p_word), now() - p_ago) $$;
create function pg_temp.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Manila')::date $$;

-- ── A: half a month on a link ──
select pg_temp.fresh(); select pg_temp.link('f1', pg_temp.slips(pg_temp.slip(pg_temp.today() - 34, pg_temp.today() - 20)));
select pg_temp.again('Papers ask again');
select pg_temp.ok(not app_private.paper_slips_full(pg_temp.u()), 'one half on a link, the app asked again: not a month');
select pg_temp.link('f2', pg_temp.slips(pg_temp.slip(pg_temp.today() - 19, pg_temp.today() - 5)), 2);
select pg_temp.ok(app_private.paper_slips_full(pg_temp.u()), 'the other half on the same link: the month is there');
select pg_temp.fresh(); select pg_temp.link('f1', pg_temp.slips(pg_temp.slip(pg_temp.today() - 34, pg_temp.today() - 20)));
select pg_temp.again('Papers ask again'); select pg_temp.form(pg_temp.slips(pg_temp.slip(pg_temp.today() - 19, pg_temp.today() - 5)));
select pg_temp.ok(app_private.paper_slips_full(pg_temp.u()), 'or on the loan form');
select pg_temp.fresh(); select pg_temp.link('f1', pg_temp.slips(pg_temp.slip(pg_temp.today() - 34, pg_temp.today() - 20)));
select pg_temp.again('Sample'); select pg_temp.link('f2', pg_temp.slips(pg_temp.slip(pg_temp.today() - 19, pg_temp.today() - 5)), 2);
select pg_temp.ok(not app_private.paper_slips_full(pg_temp.u()), 'a person asked again: the first half stays out, as today');

-- ── B: how they are paid ──
create function pg_temp.ask(p_today date default '2026-12-30') returns text language sql stable as $$ select app_private.payslip_ask(pg_temp.u(), false, p_today)::text $$;
create function pg_temp.paid() returns text language sql stable as $$ select app_private.payslip_ask(pg_temp.u()) ->> 'paid' $$;
create function pg_temp.word(p text) returns text language plpgsql as $$ begin perform pg_temp.fresh(); perform pg_temp.said(p); return coalesce(pg_temp.paid(), '-'); end $$;
select pg_temp.is_(concat_ws(' ', pg_temp.word('d1530'), pg_temp.word('end'), pg_temp.word('week'), pg_temp.word('day'), pg_temp.word('changes'), pg_temp.word('project'), pg_temp.word('Juana Sample')), 'twice month week day - - -', 'the sign-up card; "it changes" is no answer we can use');
select pg_temp.fresh(); select pg_temp.is_(pg_temp.ask(), '{}', 'nothing said, nothing sent: no key');
create function pg_temp.exact(variadic p int[]) returns text language plpgsql as $$ begin perform pg_temp.fresh(); update public.users set payday_days = p::smallint[], payday_days_at = now(); return pg_temp.ask(); end $$;
select pg_temp.is_(pg_temp.exact(15, 30), '{"paid": "twice", "want": [{"to": "2026-12-15", "from": "2026-12-01"}, {"to": "2026-11-30", "from": "2026-11-16"}]}', 'their exact days, the 15th and the 30th: the newest two halves that are out');
select pg_temp.is_(pg_temp.exact(10, 25), '{"paid": "twice"}', 'the 10th and the 25th: twice, but we do not know which days a payslip is for');
select pg_temp.is_(pg_temp.exact(5), '{"paid": "month", "want": [{"to": "2026-11-30", "from": "2026-11-01"}]}', 'one day: once a month');
select pg_temp.is_(pg_temp.exact(15), '{"paid": "month"}', 'the 15th: once a month, from which day we do not know');
select pg_temp.fresh(); select pg_temp.said('end', '20 days'); update public.users set payday_days = '{15,31}', payday_days_at = now() - interval '2 days';
select pg_temp.is_(pg_temp.paid(), 'twice', 'two answers: the newest');
update public.users set payday_days_at = now() - interval '30 days';
select pg_temp.is_(pg_temp.paid(), 'month', 'also the other way round');
select pg_temp.fresh(); insert into public.pre_screenings (id, user_id, intake) values ('00000000-0000-4000-8000-0000000008b1', pg_temp.u(), '{}');
insert into public.intake_interviews values ('00000000-0000-4000-8000-0000000008b1', '{"facts": {"payday": {"status": "said", "value": "week"}}}');
select pg_temp.is_(pg_temp.paid(), 'week', 'said in the interview');
update public.intake_interviews set state = '{"facts": {"payday": {"status": "refused", "value": null}}}';
select pg_temp.is_(pg_temp.paid(), null, 'not said there: no key');
create function pg_temp.read(p jsonb) returns text language plpgsql as $$ begin perform pg_temp.fresh(); perform pg_temp.form(p); return coalesce(pg_temp.ask()::jsonb ->> 'paid', '-'); end $$;
select pg_temp.is_(concat_ws(' ', pg_temp.read(pg_temp.slips(pg_temp.slip('2026-12-01', '2026-12-15'))), pg_temp.read(pg_temp.slips(pg_temp.slip('2026-11-01', '2026-11-30'))), pg_temp.read(pg_temp.slips(pg_temp.slip('2026-12-14', '2026-12-20'))), pg_temp.read(pg_temp.slips(pg_temp.slip('2026-12-01', '2026-12-10')))),
  'twice month week -', 'never answered: the days on their payslip, when they are plain');
select pg_temp.is_(pg_temp.read(pg_temp.slips('{"period_end": null, "net_pay": 1, "frequency": "semi_monthly"}')), 'twice', 'or how often it says it is paid');
select pg_temp.is_(pg_temp.read(jsonb_build_object('readable', true, 'period_start', '2026-12-01', 'period_end', '2026-12-15', 'payslip', '{"net_pay": 5}'::jsonb)), 'twice', 'a read from before payslips were a list');
select pg_temp.fresh(); select pg_temp.said('changes'); select pg_temp.form(pg_temp.slips(pg_temp.slip('2026-12-01', '2026-12-15')));
select pg_temp.is_(pg_temp.paid(), null, 'they said it changes: a payslip does not overrule them');

-- ── B: which payslips ──
create function pg_temp.want(p_today date) returns text language sql stable as $$
  select string_agg((w ->> 'from') || '..' || right(w ->> 'to', 5) || case when w ->> 'have' = 'true' then ' have' else '' end, ', ' order by o) from jsonb_array_elements(pg_temp.ask(p_today)::jsonb -> 'want') with ordinality t(w, o) $$;
select pg_temp.fresh(); select pg_temp.said('d1530');
select pg_temp.is_(pg_temp.want('2026-12-24'), '2026-11-16..11-30, 2026-11-01..11-15', 'on the 24th the half to the 15th is not surely out');
select pg_temp.is_(pg_temp.want('2026-12-25'), '2026-12-01..12-15, 2026-11-16..11-30', 'on the 25th it is');
select pg_temp.is_(pg_temp.want('2027-01-09'), '2026-12-01..12-15, 2026-11-16..11-30', 'a new year, early');
select pg_temp.is_(pg_temp.want('2027-01-10'), '2026-12-16..12-31, 2026-12-01..12-15', 'a new year: December''s last day is the 31st');
select pg_temp.is_(pg_temp.want('2027-03-12'), '2027-02-16..02-28, 2027-02-01..02-15', 'February');
select pg_temp.fresh(); select pg_temp.said('end');
select pg_temp.is_(pg_temp.want('2027-01-09') || ' | ' || pg_temp.want('2027-01-10'), '2026-11-01..11-30 | 2026-12-01..12-31', 'once a month: the newest whole month that is out');
select pg_temp.fresh(); select pg_temp.said('week'); select pg_temp.is_(pg_temp.ask(), '{"paid": "week"}', 'every week: too many to list');
create function pg_temp.hold(p_today date, variadic p jsonb[]) returns text language plpgsql as $$ begin perform pg_temp.fresh(); perform pg_temp.said('d1530'); perform pg_temp.form(pg_temp.slips(variadic p)); return coalesce(pg_temp.want(p_today), '-'); end $$;
select pg_temp.is_(pg_temp.hold('2026-12-30', pg_temp.slip('2026-12-01', '2026-12-15')), '2026-12-01..12-15 have, 2026-11-16..11-30', 'we hold 1 to 15: the half before it is missing');
select pg_temp.is_(pg_temp.hold('2027-01-12', pg_temp.slip('2026-12-01', '2026-12-15')), '2026-12-16..12-31, 2026-12-01..12-15 have', 'two weeks later: the half after it, which is out now');
select pg_temp.is_(pg_temp.hold('2026-12-30', pg_temp.slip('2026-11-26', '2026-12-10')), '2026-11-26..12-10 have, 2026-11-11..11-25', 'their payslips run from the 26th and the 11th: so does what we ask');
select pg_temp.is_(pg_temp.hold('2026-12-30', pg_temp.slip('2026-11-29', '2026-12-12')), '2026-11-29..12-12 have, 2026-11-15..11-28', 'every two weeks');
select pg_temp.is_(pg_temp.hold('2026-12-30', pg_temp.slip('2026-09-01', '2026-09-15')), '2026-12-01..12-15, 2026-11-16..11-30', 'an old one: the newest two');
select pg_temp.is_(pg_temp.hold('2026-12-30', pg_temp.slip('2026-08-26', '2026-09-10')), '-', 'an old one from other days: not named');
select pg_temp.is_(pg_temp.hold('2026-12-30', '{"period_end": null, "net_pay": 5}'), '-', 'one we hold prints no days: not named');
select pg_temp.is_(pg_temp.hold('2026-12-30', pg_temp.slip('2026-11-01', '2026-11-30')), '-', 'they say twice, the payslip is a whole month: not named');
select pg_temp.is_(pg_temp.hold('2026-12-30', pg_temp.slip('2026-12-01', '2026-12-15'), pg_temp.slip('2026-11-10', '2026-11-20')), '-', 'another payslip runs over those days: not named');
select pg_temp.is_(pg_temp.hold('2026-12-30', pg_temp.slip('2026-12-01', '2026-12-15'), pg_temp.slip('2026-11-16', '2026-11-30')), '-', 'both are here: nothing to ask');
select pg_temp.fresh(); select pg_temp.said('end'); select pg_temp.form(pg_temp.slips(pg_temp.slip('2026-12-01', '2026-12-15')));
select pg_temp.is_(pg_temp.ask(), '{"paid": "month"}', 'they say once a month, the payslip is a half: their word, and no days');

-- ── any door ──
select pg_temp.fresh(); select pg_temp.said('d1530'); select pg_temp.link('f1', pg_temp.slips(pg_temp.slip('2026-12-01', '2026-12-15'))); select pg_temp.again('Papers ask again');
select pg_temp.is_(pg_temp.want('2026-12-30'), '2026-12-01..12-15 have, 2026-11-16..11-30', 'on a link the app asked again on: we have it');
select pg_temp.again('Sample'); update public.proof_requests set reviewed_at = now();
select pg_temp.is_(pg_temp.want('2026-12-30'), '2026-12-01..12-15, 2026-11-16..11-30', 'sent back by a person: we do not');
select pg_temp.fresh(); insert into public.pre_screenings (user_id, intake, payslip_month) values (pg_temp.u(), '{"payday": "d1530"}', jsonb_build_object('agreed', true, 'slips', jsonb_build_array(pg_temp.slip('2026-12-01', '2026-12-15'))));
select pg_temp.is_(pg_temp.want('2026-12-30'), '2026-12-01..12-15 have, 2026-11-16..11-30', 'at sign-up: we have it');
create function pg_temp.bad(p jsonb) returns text language plpgsql as $$ begin perform pg_temp.fresh(); perform pg_temp.said('d1530'); perform pg_temp.form(pg_temp.slips(pg_temp.slip('2026-12-01', '2026-12-15')), p); return pg_temp.want('2026-12-30'); end $$;
select pg_temp.is_(concat_ws(' | ', pg_temp.bad('{"decision": "declined"}'), pg_temp.bad('{"verdict": "resend"}'), pg_temp.bad('{"checks": {"held": "yes"}}')), '2026-12-01..12-15, 2026-11-16..11-30 | 2026-12-01..12-15, 2026-11-16..11-30 | 2026-12-01..12-15, 2026-11-16..11-30', 'turned down, to send again, or held: not one we have');

-- ── the rows ──
select pg_temp.fresh(); select pg_temp.said('d1530');
create function pg_temp.row_(p jsonb, p_id text default 'papers_payslips') returns jsonb language sql stable as $$ select x from jsonb_array_elements(p) x where x ->> 'id' = p_id $$;
select pg_temp.ok(pg_temp.row_(app_private.paper_states(pg_temp.u(), '')) ->> 'paid' = 'twice' and jsonb_array_length(pg_temp.row_(app_private.paper_states(pg_temp.u(), '')) -> 'want') = 2
  and not pg_temp.row_(app_private.paper_states(pg_temp.u(), ''), 'papers_history') ? 'paid', 'on the payslips row, and no other');
select pg_temp.ok(pg_temp.row_(app_private.still_needed(pg_temp.u()) -> 'papers') -> 'want' = pg_temp.row_(app_private.paper_states(pg_temp.u(), '')) -> 'want' and pg_temp.row_(app_private.still_needed(pg_temp.u()) -> 'papers') ->> 'paid' = 'twice'
  and pg_temp.row_(public.my_papers_for('', 10) -> 'papers') -> 'want' = pg_temp.row_(app_private.paper_states(pg_temp.u(), '')) -> 'want', 'the one list and the loan form carry both');
select pg_temp.ok((select jsonb_agg(x - '{paid,want}'::text[] order by o) from jsonb_array_elements(app_private.paper_states(pg_temp.u(), '')) with ordinality t(x, o)) = app_private.paper_states_before(pg_temp.u(), '')
  and (select jsonb_agg(x - '{paid,want}'::text[] order by o) from jsonb_array_elements(app_private.still_needed(pg_temp.u()) -> 'papers') with ordinality t(x, o)) = app_private.still_needed_before(pg_temp.u()) -> 'papers', 'nothing else on a row changed');
update public.rule set papers = '[{"id": "papers_payslips", "label": "Payslips for the whole month", "done": true}]';
select pg_temp.ok(pg_temp.row_(app_private.paper_states(pg_temp.u(), '')) ->> 'paid' = 'twice' and not pg_temp.row_(app_private.paper_states(pg_temp.u(), '')) ? 'want', 'done: nothing to send');
update public.rule set papers = '[{"id": "papers_payslips", "label": "Proof of what you earn", "done": false}]';
select pg_temp.ok(not pg_temp.row_(app_private.paper_states(pg_temp.u(), '')) ? 'paid', 'a seller is not asked for payslips');
select pg_temp.ok(not has_function_privilege('authenticated', 'app_private.payslip_ask(uuid, boolean, date)', 'execute') and not has_function_privilege('anon', 'app_private.payslips_held(uuid)', 'execute') and not has_function_privilege('authenticated', 'app_private.how_paid(uuid)', 'execute'), 'only the server');
\endif
