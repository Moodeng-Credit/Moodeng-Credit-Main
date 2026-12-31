-- Checks for 20261231160000_second_kit_findings (run by second_kit_findings.sh). Made-up people and papers only.
\if :{?run_tests}
\if :{?go_on}
\set ON_ERROR_STOP 0
\else
\set ON_ERROR_STOP 1
\endif
select set_config('t.go_on', case when :'ON_ERROR_STOP' = '0' then '1' else '' end, false) \g /dev/null
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then
    if current_setting('t.go_on') = '1' then return 'NOT OK - ' || p_what || ' (got ' || coalesce(p_got, 'null') || ')'; end if;
    raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if;
  return 'ok - ' || p_what; end $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-000000000a21'::uuid $$;
insert into public.users (id, market) values (pg_temp.u(), 'PH');
create function pg_temp.fresh() returns void language sql as $$ delete from public.income_documents; delete from public.paper_sends; delete from public.document_scans; delete from public.proof_requests; delete from public.pre_screenings; delete from public.rule $$;
create function pg_temp.slip(a date, z date, p_employer text) returns jsonb language sql immutable as $$ select jsonb_build_object('period_start', a, 'period_end', z, 'net_pay', 5000, 'gross_pay', 6000, 'employer', p_employer) $$;
create function pg_temp.send(p_hours int, variadic p jsonb[]) returns uuid language sql as $$
  insert into public.income_documents (id, user_id, doc_type, status, extracted, metrics, created_at)
  values (gen_random_uuid(), pg_temp.u(), 'payslip', 'done', jsonb_build_object('readable', true, 'doc_type', 'payslip', 'currency', 'PHP', 'slips', to_jsonb(p)), '{"pay_month": {"status": "part", "count": 1}}', now() - make_interval(hours => p_hours)) returning id $$;
create function pg_temp.saw(p uuid) returns jsonb language sql stable as $$ select app_private.paper_saw(pg_temp.u(), 'papers_payslips', 'half_month', p) $$;
create function pg_temp.two(p uuid) returns text language sql stable as $$ select coalesce(pg_temp.saw(p) ->> 'employers', '-') || ' ' || coalesce((select string_agg(to_char((x ->> 'from')::date, 'MMDD') || '-' || to_char((x ->> 'to')::date, 'MMDD') || 'x' || (x ->> 'n'), ' ' order by o) from jsonb_array_elements(pg_temp.saw(p) -> 'employer_slips') with ordinality t(x, o)), '-') $$;
create function pg_temp.want(p_today date) returns text language sql stable as $$ select coalesce((select string_agg((x ->> 'from') || '..' || (x ->> 'to') || case when x ->> 'have' = 'true' then ' have' else '' end, ', ' order by o) from jsonb_array_elements(app_private.payslip_ask(pg_temp.u(), false, p_today) -> 'want') with ordinality t(x, o)), '-') $$;
create temp table d (id uuid);

-- ── 1 ── two employers
select pg_temp.fresh(); insert into d select pg_temp.send(1, pg_temp.slip('2026-11-01', '2026-11-15', 'Sample Foods Inc.'), pg_temp.slip('2026-11-16', '2026-11-30', 'Test Laundry Co'));
select pg_temp.is_((select pg_temp.two(id) from d), '2 1116-1130x1 1101-1115x1', 'half a month from each of two employers: how many, and the days of each');
select pg_temp.is_((select (pg_temp.saw(id)::text ~* 'sample|laundry')::text from d), 'false', 'never their names');
select pg_temp.is_(pg_temp.want('2026-12-31'), '2026-12-01..2026-12-15, 2026-11-16..2026-11-30 have', 'the next half of the newest one is out: that one');
select pg_temp.is_(pg_temp.want('2026-12-12'), '2026-11-16..2026-11-30 have, 2026-11-01..2026-11-15', 'not out yet: the half before it, of the SAME employer; the other one''s is not "have"');
truncate d; insert into d select pg_temp.send(1, pg_temp.slip('2026-11-01', '2026-11-15', 'Test Laundry Co'));
select pg_temp.is_(pg_temp.want('2026-12-12'), '-', 'that half came: nothing more to ask');
-- in two sends
select pg_temp.fresh(); select pg_temp.send(30, pg_temp.slip('2026-11-01', '2026-11-15', 'Sample Foods')); truncate d; insert into d select pg_temp.send(1, pg_temp.slip('2026-11-16', '2026-11-30', 'Test Laundry'));
select pg_temp.is_((select pg_temp.two(id) from d), '2 1116-1130x1 1101-1115x1', 'sent one after the other: the same');
-- one employer
select pg_temp.fresh(); truncate d; insert into d select pg_temp.send(1, pg_temp.slip('2026-11-02', '2026-11-08', 'Sample Foods Inc.'), pg_temp.slip('2026-11-16', '2026-11-22', 'SAMPLE FOODS'));
select pg_temp.is_((select pg_temp.two(id) from d), '- -', 'one name written in two ways: one employer');
select pg_temp.fresh(); truncate d; insert into d select pg_temp.send(1, pg_temp.slip('2026-11-01', '2026-11-15', 'Sample Foods'), pg_temp.slip('2026-11-16', '2026-11-22', null));
select pg_temp.is_((select pg_temp.two(id) from d), '- -', 'one payslip prints no employer: nothing is said');
select pg_temp.fresh(); truncate d; insert into d select pg_temp.send(1, pg_temp.slip('2026-09-01', '2026-09-15', 'Sample Foods'), pg_temp.slip('2026-11-16', '2026-11-30', 'Test Laundry'));
select pg_temp.is_((select pg_temp.two(id) from d), '- -', 'the old job, two months before: not two employers now');

-- ── 2 ── why it could not be read
create function pg_temp.why(p_read jsonb) returns text language plpgsql as $$ declare v uuid := gen_random_uuid(); begin
  perform pg_temp.fresh(); insert into public.income_documents (id, user_id, doc_type, status, verdict, resend_reason, extracted, created_at) values (v, pg_temp.u(), 'payslip', 'done', 'resend', 'unreadable', '{"readable": false}'::jsonb || p_read, now());
  return coalesce(app_private.paper_saw(pg_temp.u(), 'papers_payslips', 'unreadable', v) ->> 'why', '-'); end $$;
select pg_temp.is_(pg_temp.why('{"net_pay_hidden": true, "unreadable_reason": "the net pay is covered"}'), 'covered', 'the net pay is covered');
select pg_temp.is_(pg_temp.why('{"low_res": true, "unreadable_reason": "too blurry"}'), 'low_res', 'a tiny picture, whatever the reader called it');
select pg_temp.is_(pg_temp.why('{"unreadable_reason": "the image is a low resolution thumbnail"}'), 'low_res', 'or in the reader''s own words');
select pg_temp.is_(pg_temp.why('{"unreadable_reason": "blurry and pixelated"}'), 'blur', 'blurred: as before');
select pg_temp.is_(pg_temp.why('{"unreadable_reason": "nothing to see"}'), '-', 'no reason we know: as before');
\endif
