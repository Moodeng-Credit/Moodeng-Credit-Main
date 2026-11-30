-- Statement step (spec 3.11 update, Emma + George 2026-11-30): every borrower shows a bank or pay-app
-- history covering about the last 30 days, at registration AND before every loan request when the one on
-- file is older than history_refresh_days. Indonesia (users.market = 'ID') is never asked, when exempt
-- (app_private.is_id_exempt, from the ladder file: no loan ever asked off the Indonesia track; fix round
-- 2026-11-30, review).
-- "I can't do any of these" (status no_statement) is NOT a fresh history: it covers the ONE loan request
-- that follows it, then the next request asks again (fix round 2026-11-30, review). Decided from the
-- borrower's loans themselves (the first request after the mark), not from whether the team card linked it.
--
-- Switch: telegram_bot_settings.statement_required = off | test | on. Default off = today's behaviour exactly
-- (my_statement_state() says required: false and the app shows nothing new). test = only the user ids in
-- statement_test_users (a JSON array). history_refresh_days (30) and statement_min_days_covered (28 of the
-- last 35 days) tune it without a deploy.
--
-- Files: registration uploads go to the pre-screening's own folder ({token}/intake-gcash-…, bucket
-- pre-screenings, existing rules); loan-request uploads to the borrower's own folder in income-docs
-- ({user id}/statement-…, existing rules: they can upload, never list or read back; admins read). The AI read
-- happens in check-loan-input (kind statement_read, _shared/statementRead.ts); only a SUMMARY is kept here.
-- The extracted rows of an open statement sit in borrower_statement_drafts (service role only) so overlapping
-- screenshots are counted once; they are deleted on submit and swept after 2 days.
--
-- No trigger on loans (the 2026-11-25 outage came from a loans trigger reading app_private as the borrower).
-- A request is linked to the borrower's fresh statement by loan-request-telegram-notification (service role,
-- statement_link_loan). A request that arrives without one (an old app version) is NOT rejected: the team
-- card says so.
--
-- Safe to run twice. Nothing here reads or writes real borrower data.

-- ── 1. switches ─────────────────────────────────────────────────────────────────────────────────────────
insert into public.telegram_bot_settings (key, value) values
  ('statement_required', 'off'),
  ('statement_test_users', '[]'),
  ('history_refresh_days', '30'),
  ('statement_min_days_covered', '28')
on conflict (key) do nothing;

-- ── 2. tables ───────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.borrower_statements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  context text not null default 'loan_request' check (context in ('registration', 'loan_request')),
  pre_screening_id uuid,
  loan_id uuid,
  status text not null default 'open' check (status in ('open', 'complete', 'partial', 'no_statement', 'alternative')),
  source_app text check (source_app is null or source_app ~ '^[a-z0-9_]{2,20}$'),
  route text check (route is null or route in ('file', 'screenshots', 'photo', 'website', 'messenger', 'alternative')),
  alternative text check (alternative is null or alternative in ('passbook', 'remittance', 'atm_receipts', 'employer_chat_deposits', 'none')),
  files jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array'),
  files_count smallint not null default 0,
  income_in_php integer,
  date_from date,
  date_to date,
  days_covered smallint,
  gaps jsonb not null default '{}'::jsonb,
  bet_total_php integer not null default 0,
  bet_days smallint not null default 0,
  bet_names text[] not null default '{}',
  bet_hold boolean not null default false,
  lender_out_php integer not null default 0,
  lender_names text[] not null default '{}',
  holder_match boolean,
  holder_said_mine boolean not null default false,
  unlock text check (unlock is null or unlock in ('standard', 'typed', 'failed')),
  unlock_surname_match boolean,
  that_is_all boolean not null default false,
  howto text check (howto is null or howto in ('asked', 'idle_60s', 'wrong_doc')),
  followup text check (followup is null or followup in ('bet_yes', 'bet_less', 'bet_more', 'bet_not_me')),
  problems text[] not null default '{}',
  page_capped boolean not null default false,
  first_try_days_covered smallint,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists borrower_statements_user_idx on public.borrower_statements (user_id, submitted_at desc);
create index if not exists borrower_statements_loan_idx on public.borrower_statements (loan_id) where loan_id is not null;
-- One open statement per borrower (reused by statement_open).
create unique index if not exists borrower_statements_one_open on public.borrower_statements (user_id) where status = 'open';

create table if not exists public.borrower_statement_drafts (
  statement_id uuid primary key references public.borrower_statements (id) on delete cascade,
  rows jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.borrower_statements enable row level security;
alter table public.borrower_statement_drafts enable row level security;
-- No borrower policies and no borrower grants: everything goes through the functions below.
revoke all on public.borrower_statements, public.borrower_statement_drafts from public, anon, authenticated;
grant select, insert, update, delete on public.borrower_statements, public.borrower_statement_drafts to service_role;

comment on table public.borrower_statements is
  'Statement step (spec 3.11 update): one row per 30-day bank / pay-app history a borrower gave (registration or before a loan request). A summary of the AI read only; files in pre-screenings or income-docs. Borrowers reach it only through my_statement_state / statement_open / statement_mark / statement_submit.';
comment on table public.borrower_statement_drafts is
  'The rows read so far for an OPEN statement (service role only), so overlapping screenshots count once. Deleted on submit; swept after 2 days.';

-- ── 3. settings ─────────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.statement_setting_int(p_key text, p_default integer, p_min integer, p_max integer)
returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  v integer;
begin
  begin
    select nullif(trim(s.value), '')::integer into v from public.telegram_bot_settings s where s.key = p_key;
  exception when others then
    v := null;
  end;
  return least(p_max, greatest(p_min, coalesce(v, p_default)));
end;
$$;

-- off | test | on (anything else, or nothing, = off).
create or replace function app_private.statement_mode()
returns text
language sql
stable
set search_path = ''
as $$
  select case lower(trim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'statement_required'), 'off')))
           when 'on' then 'on' when 'test' then 'test' else 'off' end
$$;

-- Is this borrower asked for a statement? Never in Indonesia; in test mode only the listed ids.
create or replace function app_private.statement_required_for(p_user uuid)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_mode text := app_private.statement_mode();
  v_listed boolean := false;
  v_market text;
begin
  if p_user is null or v_mode = 'off' then
    return false;
  end if;
  select u.market into v_market from public.users u where u.id = p_user;
  if upper(coalesce(v_market, '')) = 'ID' and app_private.is_id_exempt(p_user) then
    return false;
  end if;
  if v_mode = 'on' then
    return true;
  end if;
  begin
    select exists (
      select 1 from jsonb_array_elements_text((select s.value from public.telegram_bot_settings s where s.key = 'statement_test_users')::jsonb) x
      where x = p_user::text) into v_listed;
  exception when others then
    v_listed := false;
  end;
  return coalesce(v_listed, false);
end;
$$;

-- The loan request a closed statement row covers when it is a no_statement mark: the first request the
-- borrower made after the mark (null = none yet). Any other row: null (not limited to one request).
create or replace function app_private.statement_used_by(p_row public.borrower_statements)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_row.status = 'no_statement' and p_row.submitted_at is not null then (
    select l.id from public.loans l
     where l.borrower_user_id = p_row.user_id and l.created_at > p_row.submitted_at
     order by l.created_at, l.id limit 1) end;
$$;
revoke all on function app_private.statement_used_by(public.borrower_statements) from public, anon, authenticated;

-- ── 4. borrower functions ───────────────────────────────────────────────────────────────────────────────
-- {required, stale, last_at, reason ('never' | 'older_than' | 'partial' | null), source_hint, min_days,
--  refresh_days, open_id, test}. The app FAILS OPEN: on any error, or without this function, it behaves as
-- required: false.
create or replace function public.my_statement_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_min integer := app_private.statement_setting_int('statement_min_days_covered', 28, 1, 30);
  v_refresh integer := app_private.statement_setting_int('history_refresh_days', 30, 1, 365);
  v_last public.borrower_statements;
  v_open public.borrower_statements;
  v_stale boolean;
begin
  if v_uid is null or not app_private.statement_required_for(v_uid) then
    return jsonb_build_object('required', false, 'stale', false, 'last_at', null, 'reason', null, 'source_hint', null,
                              'min_days', v_min, 'refresh_days', v_refresh, 'open_id', null, 'test', false);
  end if;
  select * into v_last from public.borrower_statements s
   where s.user_id = v_uid and s.status <> 'open' and s.submitted_at is not null
   order by s.submitted_at desc limit 1;
  select * into v_open from public.borrower_statements s where s.user_id = v_uid and s.status = 'open' limit 1;
  -- A no_statement mark is fresh for the next request only: once a request was made after it, ask again.
  v_stale := v_last.id is null or v_last.submitted_at < now() - make_interval(days => v_refresh)
    or app_private.statement_used_by(v_last) is not null;
  return jsonb_build_object(
    'required', true,
    'stale', v_stale,
    'last_at', v_last.submitted_at,
    'reason', case when v_last.id is null then 'never' when v_stale then 'older_than' when v_last.status = 'partial' then 'partial' else null end,
    'source_hint', coalesce(v_open.source_app, v_last.source_app),
    'min_days', v_min,
    'refresh_days', v_refresh,
    'open_id', v_open.id,
    'test', app_private.statement_mode() = 'test');
end;
$$;

-- Registration: they could not give a statement ("I can't do any of these", or other proof). The income
-- questions' GCash read is marked statement 'none' so the interviewer and its help rounds never ask for the
-- history again (a person decides). Only on databases with the income questions (intake_reads exists).
create or replace function app_private.statement_intake_person(p_row public.borrower_statements)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_row.context <> 'registration' or p_row.pre_screening_id is null then
    return;
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'pre_screenings' and column_name = 'intake_reads') then
    return;
  end if;
  execute $q$update public.pre_screenings
                set intake_reads = coalesce(intake_reads, '{}'::jsonb) || jsonb_build_object('gcash', jsonb_build_object(
                      'path', '', 'status', 'unreadable', 'readable', false, 'doc_type', null, 'monthly_php', null,
                      'period_days', null, 'currency', null, 'warnings', '[]'::jsonb, 'statement', 'none'))
              where id = $1$q$ using p_row.pre_screening_id;
end;
$$;

-- Opens (or reuses) the caller's one open statement. {id}. At most 6 new statements a day (each file is a
-- paid AI read). Sweeps drafts older than 2 days on the way.
create or replace function public.statement_open(p_context text, p_source_app text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.borrower_statements;
  v_ps uuid;
begin
  if v_uid is null then
    raise exception 'sign_in' using errcode = '42501';
  end if;
  if p_context is null or p_context not in ('registration', 'loan_request') then
    raise exception 'bad_context' using errcode = '22023';
  end if;
  if p_source_app is not null and p_source_app !~ '^[a-z0-9_]{2,20}$' then
    raise exception 'bad_source_app' using errcode = '22023';
  end if;
  if not app_private.statement_required_for(v_uid) then
    raise exception 'not_required' using errcode = 'P0001';
  end if;
  delete from public.borrower_statement_drafts d where d.updated_at < now() - interval '2 days';
  if p_context = 'registration' then
    select p.id into v_ps from public.pre_screenings p where p.user_id = v_uid and p.status = 'open' order by p.created_at desc limit 1;
  end if;
  select * into v_row from public.borrower_statements s where s.user_id = v_uid and s.status = 'open' limit 1;
  if v_row.id is not null then
    update public.borrower_statements s
       set context = p_context,
           pre_screening_id = coalesce(v_ps, s.pre_screening_id),
           source_app = coalesce(p_source_app, s.source_app)
     where s.id = v_row.id;
    return jsonb_build_object('id', v_row.id);
  end if;
  if (select count(*) from public.borrower_statements s where s.user_id = v_uid and s.created_at > now() - interval '1 day') >= 6 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  insert into public.borrower_statements (user_id, context, pre_screening_id, source_app)
  values (v_uid, p_context, v_ps, p_source_app)
  returning * into v_row;
  return jsonb_build_object('id', v_row.id);
end;
$$;

-- One thing the borrower did, from a fixed list (6m measurement + the routes that end the step).
create or replace function public.statement_mark(p_id uuid, p_what text, p_value text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.borrower_statements;
begin
  if v_uid is null then
    raise exception 'sign_in' using errcode = '42501';
  end if;
  select * into v_row from public.borrower_statements s where s.id = p_id and s.user_id = v_uid;
  if v_row.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  -- The follow-up answer comes after Send (within the hour); everything else only while it is open.
  if p_what = 'followup' then
    if p_value is null or p_value not in ('bet_yes', 'bet_less', 'bet_more', 'bet_not_me') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    if v_row.submitted_at is null or v_row.submitted_at < now() - interval '1 hour' then
      raise exception 'closed' using errcode = 'P0001';
    end if;
    update public.borrower_statements s set followup = p_value where s.id = p_id;
    return jsonb_build_object('ok', true);
  end if;
  if v_row.status <> 'open' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if p_what = 'problem' then
    -- read_failed: the read itself failed (an error / timeout, not the file) and they went on after two retries.
    if p_value is null or p_value not in ('wrong_doc', 'unreadable', 'blank', 'other_name', 'locked', 'old', 'picker_blocked', 'no_screenshot', 'password_failed', 'upload_failed', 'read_failed') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s
       set problems = case when p_value = any (s.problems) then s.problems else s.problems || p_value end
     where s.id = p_id;
  elsif p_what = 'route' then
    if p_value is null or p_value not in ('file', 'screenshots', 'photo', 'website', 'messenger', 'alternative') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set route = p_value where s.id = p_id;
  elsif p_what = 'source_app' then
    if p_value is null or p_value !~ '^[a-z0-9_]{2,20}$' then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set source_app = p_value where s.id = p_id;
  elsif p_what = 'howto' then
    if p_value is null or p_value not in ('asked', 'idle_60s', 'wrong_doc') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set howto = coalesce(s.howto, p_value) where s.id = p_id;
  elsif p_what = 'that_is_all' then
    update public.borrower_statements s set that_is_all = true where s.id = p_id;
  elsif p_what = 'holder_mine' then
    update public.borrower_statements s set holder_said_mine = true where s.id = p_id;
  elsif p_what = 'alternative' then
    if p_value is null or p_value not in ('passbook', 'remittance', 'atm_receipts', 'employer_chat_deposits') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set alternative = p_value, route = 'alternative' where s.id = p_id;
  elsif p_what = 'no_statement' then
    -- "I can't do any of these" / "None of these": a person decides. Closes the statement.
    update public.borrower_statements s
       set status = 'no_statement', alternative = coalesce(s.alternative, 'none'), submitted_at = now()
     where s.id = p_id
     returning * into v_row;
    delete from public.borrower_statement_drafts d where d.statement_id = p_id;
    perform app_private.statement_intake_person(v_row);
    return jsonb_build_object('ok', true, 'status', 'no_statement');
  else
    raise exception 'bad_what' using errcode = '22023';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Send: complete when the server-saved read covers enough days; partial only after "That is all I have";
-- alternative when other proof was attached. Anything else is refused (not_enough).
create or replace function public.statement_submit(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.borrower_statements;
  v_min integer := app_private.statement_setting_int('statement_min_days_covered', 28, 1, 30);
  v_status text;
begin
  if v_uid is null then
    raise exception 'sign_in' using errcode = '42501';
  end if;
  select * into v_row from public.borrower_statements s where s.id = p_id and s.user_id = v_uid;
  if v_row.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_row.status = 'open' then
    v_status := case
      when v_row.alternative is not null and v_row.alternative <> 'none' and v_row.files_count > 0 then 'alternative'
      -- Enough days AND the most recent week is not all missing (the same rule as the read, statementCoverage.ts).
      when coalesce(v_row.days_covered, 0) >= v_min and v_row.date_to >= (now() at time zone 'Asia/Manila')::date - 6 then 'complete'
      when v_row.that_is_all and v_row.files_count > 0 then 'partial'
      else null end;
    if v_status is null then
      raise exception 'not_enough' using errcode = 'P0001';
    end if;
    update public.borrower_statements s set status = v_status, submitted_at = now() where s.id = p_id returning * into v_row;
    delete from public.borrower_statement_drafts d where d.statement_id = p_id;
    if v_status = 'alternative' then
      perform app_private.statement_intake_person(v_row);
    end if;
  end if;
  return jsonb_build_object(
    'status', v_row.status, 'income_in_php', v_row.income_in_php, 'days_covered', v_row.days_covered,
    'date_from', v_row.date_from, 'date_to', v_row.date_to, 'bet_total_php', v_row.bet_total_php,
    'bet_name', v_row.bet_names[1]);
end;
$$;

-- ── 5. service role: the read of each file, saved as a summary ─────────────────────────────────────────
-- p_files: [{path, mime, pages, from, to, problem}] just read; p_summary: the statement's numbers worked out
-- again from ALL its rows (_shared/statementRead.ts). A false holder match / surname match sticks.
create or replace function public.statement_save_read(p_id uuid, p_files jsonb, p_summary jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.borrower_statements;
  v_problems text[];
begin
  if jsonb_typeof(p_files) <> 'array' or jsonb_typeof(p_summary) <> 'object' or length(p_summary::text) > 8000 or length(p_files::text) > 8000 then
    raise exception 'bad_read' using errcode = '22023';
  end if;
  select * into v_row from public.borrower_statements s where s.id = p_id for update;
  if v_row.id is null or v_row.status <> 'open' then
    return false;
  end if;
  select coalesce(array_agg(distinct x), '{}') into v_problems
    from (select unnest(v_row.problems) x
          union select jsonb_array_elements_text(coalesce(p_summary->'problems', '[]'::jsonb))) p
   where x in ('wrong_doc', 'unreadable', 'blank', 'other_name', 'locked', 'old', 'picker_blocked', 'no_screenshot', 'password_failed', 'upload_failed', 'read_failed');
  update public.borrower_statements s set
    -- A file read again (a locked one, once its password is given) replaces its first entry.
    files = (select coalesce(jsonb_agg(f), '[]'::jsonb) from (
               select f from jsonb_array_elements(s.files) f
                where not exists (select 1 from jsonb_array_elements(p_files) n where n->>'path' = f->>'path')
               union all select f from jsonb_array_elements(p_files) f limit 20) z),
    -- Only files that count: read or attached, not locked / failed / the wrong document / unreadable.
    files_count = least(20, (select count(*) from (
               select f from jsonb_array_elements(s.files) f
                where not exists (select 1 from jsonb_array_elements(p_files) n where n->>'path' = f->>'path')
               union all select f from jsonb_array_elements(p_files) f) z
             where coalesce(z.f->>'problem', '') not in ('locked', 'upload_failed', 'wrong_doc', 'unreadable'))),
    income_in_php = coalesce((p_summary->>'income_in_php')::integer, s.income_in_php),
    date_from = coalesce((p_summary->>'date_from')::date, s.date_from),
    date_to = coalesce((p_summary->>'date_to')::date, s.date_to),
    days_covered = coalesce((p_summary->>'days_covered')::smallint, s.days_covered),
    gaps = coalesce(p_summary->'gaps', s.gaps),
    bet_total_php = coalesce((p_summary->>'bet_total_php')::integer, s.bet_total_php),
    bet_days = coalesce((p_summary->>'bet_days')::smallint, s.bet_days),
    bet_names = coalesce((select array_agg(left(x, 40)) from (select jsonb_array_elements_text(p_summary->'bet_names') x limit 8) n), s.bet_names),
    bet_hold = coalesce((p_summary->>'bet_hold')::boolean, s.bet_hold),
    lender_out_php = coalesce((p_summary->>'lender_out_php')::integer, s.lender_out_php),
    lender_names = coalesce((select array_agg(left(x, 40)) from (select jsonb_array_elements_text(p_summary->'lender_names') x limit 8) n), s.lender_names),
    holder_match = case when s.holder_match = false or (p_summary->>'holder_match')::boolean = false then false
                        else coalesce((p_summary->>'holder_match')::boolean, s.holder_match) end,
    unlock = case when p_summary->>'unlock' = 'typed' or s.unlock = 'typed' then 'typed'
                  when p_summary->>'unlock' = 'standard' or s.unlock = 'standard' then 'standard'
                  when p_summary->>'unlock' = 'failed' or s.unlock = 'failed' then 'failed' else null end,
    unlock_surname_match = case when s.unlock_surname_match = false or (p_summary->>'unlock_surname_match')::boolean = false then false
                                else coalesce((p_summary->>'unlock_surname_match')::boolean, s.unlock_surname_match) end,
    page_capped = s.page_capped or coalesce((p_summary->>'page_capped')::boolean, false),
    source_app = coalesce(s.source_app, case when p_summary->>'source_app' ~ '^[a-z0-9_]{2,20}$' then p_summary->>'source_app' end),
    route = coalesce(s.route, case when p_summary->>'route' in ('file', 'screenshots', 'photo', 'website', 'messenger', 'alternative') then p_summary->>'route' end),
    problems = v_problems,
    first_try_days_covered = coalesce(s.first_try_days_covered, (p_summary->>'days_covered')::smallint)
  where s.id = p_id;
  return true;
end;
$$;

-- Links the borrower's newest fresh statement (not yet tied to a loan) to this request. {required, fresh,
-- statement}. required false (switch off / not on the test list / Indonesia) → nothing is linked.
create or replace function public.statement_link_loan(p_user uuid, p_loan uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refresh integer := app_private.statement_setting_int('history_refresh_days', 30, 1, 365);
  v_row public.borrower_statements;
begin
  if p_user is null or not app_private.statement_required_for(p_user) then
    return jsonb_build_object('required', false, 'fresh', false, 'statement', null);
  end if;
  select * into v_row from public.borrower_statements s
   where s.user_id = p_user and s.status <> 'open' and s.submitted_at > now() - make_interval(days => v_refresh)
     -- a no_statement mark covers only the first request after it (this one, or none yet)
     and (s.status <> 'no_statement' or coalesce(app_private.statement_used_by(s), p_loan) is not distinct from p_loan
          or s.loan_id is not distinct from p_loan)
   -- Fresh is fresh whatever it was linked to (a second request inside the window was never asked again);
   -- one already tied to this request first, then the newest. Only an unlinked one is tied to this request.
   order by (s.loan_id is not distinct from p_loan) desc, s.submitted_at desc limit 1;
  if v_row.id is null then
    return jsonb_build_object('required', true, 'fresh', false, 'statement', null);
  end if;
  if v_row.loan_id is null and p_loan is not null then
    update public.borrower_statements s set loan_id = p_loan where s.id = v_row.id returning * into v_row;
  end if;
  return jsonb_build_object('required', true, 'fresh', true, 'statement', to_jsonb(v_row) - 'files');
end;
$$;

-- ── 6. team ─────────────────────────────────────────────────────────────────────────────────────────────
-- Admin user page "Statements" row: every statement of one borrower, newest first (files as paths; the page
-- opens them with the existing signed-URL helpers).
create or replace function public.admin_user_statements(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(s) order by s.created_at desc)
      from (select * from public.borrower_statements s where s.user_id = p_user order by s.created_at desc limit 50) s), '[]'::jsonb);
end;
$$;

-- Behaviour record (spec 6m): what the statement step measured, per loan. No names, no free text, no
-- amounts beyond the totals. Looked up by table name at run time, so the loan_behaviour view (file
-- 20261130120000, not edited here) can join it later in either apply order.
create or replace function app_private.loan_statement_signals(p_loan uuid)
returns table (
  source_app text, route text, files_count smallint, seconds_to_complete integer, first_try_days_covered smallint,
  days_covered smallint, status text, problems text[], unlock text, bet_total_php integer, bet_days smallint,
  lender_out_php integer, howto text, context text)
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_loan is null or to_regclass('public.borrower_statements') is null then
    return query select null::text, null::text, null::smallint, null::integer, null::smallint, null::smallint, null::text,
                        null::text[], null::text, null::integer, null::smallint, null::integer, null::text, null::text;
    return;
  end if;
  return query execute
    'select s.source_app, s.route, s.files_count,
            case when s.submitted_at is null then null else extract(epoch from (s.submitted_at - s.started_at))::integer end,
            s.first_try_days_covered, s.days_covered, s.status, s.problems, s.unlock, s.bet_total_php, s.bet_days,
            s.lender_out_php, s.howto, s.context
       from public.borrower_statements s where s.loan_id = $1 order by s.submitted_at desc nulls last limit 1'
    using p_loan;
end;
$$;
revoke all on function app_private.loan_statement_signals(uuid) from public, anon, authenticated;

create or replace view public.loan_statement_behaviour as
select l.id as loan_id, l.created_at as requested_at, st.*
from public.loans l
left join lateral app_private.loan_statement_signals(l.id) st on true;
revoke all on public.loan_statement_behaviour from public, anon, authenticated;
comment on view public.loan_statement_behaviour is
  'Spec 6m companion to loan_behaviour: the statement step per loan (which app, route, files, seconds to complete, coverage at first try, problems, unlock, betting/lender totals). Ids only. Admins read it via admin_loan_statement_behaviour(from, to).';

create or replace function public.admin_loan_statement_behaviour(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Pick a date range' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(b) order by b.requested_at)
      from (select * from public.loan_statement_behaviour b
             where b.requested_at >= (p_from::timestamp at time zone 'Asia/Manila')
               and b.requested_at < ((p_to + 1)::timestamp at time zone 'Asia/Manila')
             limit 20000) b), '[]'::jsonb);
end;
$$;

-- ── 7. who may call what ────────────────────────────────────────────────────────────────────────────────
revoke all on function app_private.statement_setting_int(text, integer, integer, integer) from public, anon, authenticated;
revoke all on function app_private.statement_mode() from public, anon, authenticated;
revoke all on function app_private.statement_required_for(uuid) from public, anon, authenticated;
revoke all on function app_private.statement_intake_person(public.borrower_statements) from public, anon, authenticated;
revoke all on function public.my_statement_state() from public, anon;
revoke all on function public.statement_open(text, text) from public, anon;
revoke all on function public.statement_mark(uuid, text, text) from public, anon;
revoke all on function public.statement_submit(uuid) from public, anon;
revoke all on function public.statement_save_read(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.statement_link_loan(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_user_statements(uuid) from public, anon;
revoke all on function public.admin_loan_statement_behaviour(date, date) from public, anon;
grant execute on function public.my_statement_state() to authenticated;
grant execute on function public.statement_open(text, text) to authenticated;
grant execute on function public.statement_mark(uuid, text, text) to authenticated;
grant execute on function public.statement_submit(uuid) to authenticated;
grant execute on function public.admin_user_statements(uuid) to authenticated;
grant execute on function public.admin_loan_statement_behaviour(date, date) to authenticated;
grant execute on function public.statement_save_read(uuid, jsonb, jsonb) to service_role;
grant execute on function public.statement_link_loan(uuid, uuid) to service_role;
grant execute on function public.my_statement_state() to service_role;
