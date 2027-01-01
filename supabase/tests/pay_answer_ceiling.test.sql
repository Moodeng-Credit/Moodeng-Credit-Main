-- Run by supabase/tests/pay_answer_ceiling.sh. Everyone here is made up.
\if :{?stand_ins}
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema app_private;
create table public.users (id uuid primary key, cs numeric default 15, created_at timestamptz default now(), monthly_income text, income_type text, market text, payday_type text, payday_start int, payday_end int,
  monthly_expenses text, other_income text, loan_access_status text default 'none');
create table public.pre_screenings (id uuid primary key default gen_random_uuid(), user_id uuid, intake_flow boolean default true, intake_result jsonb, intake_reads jsonb, payslip_month jsonb, team_decision text, team_rejected_at timestamptz, created_at timestamptz default now());
create table public.income_documents (id uuid primary key default gen_random_uuid(), user_id uuid, doc_type text, metrics jsonb, extracted jsonb, decision text, decided_by text, created_at timestamptz default now());
create table public.borrower_limit_ceilings (user_id uuid primary key, ceiling_usd numeric, group_id text);
create table public.tier1_passes (user_id uuid primary key, source text not null default 'admin', note text, passed_by uuid, passed_at timestamptz not null default now());
create table public.loans (borrower_user_id uuid, funded_at timestamptz, refunded_at timestamptz, is_test boolean);
-- Not what this is about: no old joiner, nobody in Indonesia, no other reader's figure, no pace rule.
create function app_private.ladder_live() returns boolean language sql immutable as 'select true';
create function app_private.ladder_legacy_before() returns timestamptz language sql immutable as $$ select timestamptz '2020-01-01' $$;
create function app_private.ladder5_from() returns timestamptz language sql immutable as $$ select timestamptz '2020-01-01' $$;
create function app_private.repay_plus_one_from() returns timestamptz language sql immutable as $$ select timestamptz '2020-01-01' $$;
create function app_private.is_id_exempt(p uuid) returns boolean language sql immutable as 'select false';
create function app_private.limit_ceiling_legacy(p uuid) returns jsonb language sql immutable as $$ select '{}'::jsonb $$;
create function app_private.limit_ceiling_prior(p uuid) returns numeric language sql immutable as 'select 35::numeric';
create function app_private.limit_ai_evidence(p uuid) returns jsonb language sql immutable as 'select null::jsonb';
create function app_private.growth_rule_override(p uuid) returns text language sql immutable as 'select null::text';
create function app_private.php_per_unit(p text) returns numeric language sql immutable as 'select 1::numeric';
\endif

\if :{?run_tests}
create trigger start_on_approve after update of loan_access_status on public.users for each row when (new.loan_access_status = 'approved') execute function app_private.intake_group_start_on_approve();
create temp table results (name text, ok boolean, detail text);
create temp table saved as select :'saved'::jsonb as j;
create function pg_temp.has(p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$ insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
-- What a limit is made of: tier, ceiling, and the limit they have now.
create function pg_temp.lim(p uuid) returns text language sql volatile as $$
  select format('tier %s, at most $%s, now $%s', c ->> 'tier', c ->> 'ceiling', app_private.effective_limit(u.cs)) from public.users u, lateral app_private.limit_ceiling(u.id) c where u.id = p $$;
-- One person, placed by what the server saved; `k` = off | on, `t` changes what the low figure gave (tier 1 with the harsh check passed, or tier 2).
create function pg_temp.person(k text, t text) returns uuid language plpgsql as $$ declare v uuid := gen_random_uuid(); ps uuid := gen_random_uuid(); r jsonb; f jsonb; begin
  select j #> array[k, 'p_result'], j #> array[k, 'p_profile'] into r, f from saved;
  if t = 'passed' then r := jsonb_set(r, '{tier1,pass}', 'true');
  elsif t = 'tier 2' then
    r := (r || '{"shownPhp": 11500}') || jsonb_build_object('tier1', null) || case when k = 'off' then '{"tier": "b10", "group": "g2", "start": 10}'::jsonb else '{}' end;
    f := f || '{"monthly_income": "10_14k"}';
  end if;
  insert into public.users (id) values (v);
  insert into public.pre_screenings (id, user_id, intake_reads) values (ps, v, '{"proof": {"doc_type": "gcash_history", "monthly_php": 4000, "history": {"span_days": 31}}}');
  perform public.intake_place(ps, r, f);
  return v; end $$;
do $t$ declare t text; a uuid; b uuid; begin
  foreach t in array array['tier 1', 'passed', 'tier 2'] loop
    a := pg_temp.person('off', t); b := pg_temp.person('on', t);
    perform pg_temp.has(t || ': while we wait, the limit is today''s', pg_temp.lim(a) = pg_temp.lim(b), pg_temp.lim(a) || ' | ' || pg_temp.lim(b));
    perform pg_temp.has(t || ': and it is the one the low figure gives', app_private.limit_ceiling(b) ->> 'tier' = case when t = 'tier 2' then '2' else '1' end, pg_temp.lim(b));
    update public.users set loan_access_status = 'approved' where id in (a, b);
    perform pg_temp.has(t || ': approved by hand while we wait = approved by hand today', pg_temp.lim(a) = pg_temp.lim(b), pg_temp.lim(a) || ' | ' || pg_temp.lim(b));
    perform pg_temp.has(t || ': never above tier 2 by hand, $10 to start', pg_temp.lim(b) like 'tier 2, at most $25, now $10%', pg_temp.lim(b));
    -- The awaited paper: read, not approved yet = nothing moves; approved = it counts by itself.
    insert into public.income_documents (user_id, doc_type, metrics, extracted) values (b, 'payslip', '{"net_pay": 18000, "gross_pay": 22000, "months_covered": 1}', jsonb_build_object('currency', 'PHP', 'period_end', current_date - 3));
    perform pg_temp.has(t || ': the paper is in, nobody has approved it: as before', pg_temp.lim(a) = pg_temp.lim(b), pg_temp.lim(b));
    update public.income_documents set decision = 'approved', decided_by = '@team' where user_id = b;
    perform pg_temp.has(t || ': read and approved: its own tier', app_private.limit_ceiling(b) ->> 'tier' = '4' and app_private.limit_ceiling(b) ->> 'source' = 'income_proof', pg_temp.lim(b));
  end loop;
end $t$;
select case when ok then 'ok   ' else 'FAIL ' end || name || coalesce('  [' || nullif(detail, '') || ']', '') from results;
select count(*) filter (where ok) || ' of ' || count(*) || ' passed' from results;
do $$ begin if exists (select 1 from results where not ok) then raise exception 'some failed'; end if; end $$;
\endif
