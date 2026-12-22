-- Agency flow (George + Emma, 2026-12-20; go-ahead relayed 2026-12-22): a company confirms that a person works
-- there and their pay day, the person agrees up front that each repayment comes out of their pay, the company
-- gets a pay day list (name, amount, date, total to send), and when the company says pay will be late the due
-- dates of its confirmed staff move with it. Moodeng lends; the company is never liable for a loan.
--
-- SWITCH: telegram_bot_settings 'agency_flow' = off | test | on. Missing or anything else = off. Created here as off.
--   off   nothing shows, no link opens, no loan is tagged, no date moves. The team can still set companies up.
--   test  only companies marked is_test, and only people with users.is_test.
--   on    everyone (a test company still takes test people only). A person with no company yet sees the card
--         only once a company they could join exists, so with no company set up nothing shows to anyone.
-- Numbers (telegram_bot_settings; a MISSING row = the default; present but empty, not a whole number, 0 or below =
-- refused, so the action answers 'off'; above its ceiling = the ceiling). None is inserted here.
--   agency_flow_move_max_days        default 7  (at most 14)  days a company may move one pay day by itself, once
--   agency_flow_sent_days            default 3  (at most 7)   days "Sent" adds, once per pay day (money on the way)
--   agency_flow_max_total_days       default 14 (at most 30)  a company's own move or "Sent" never puts a due day
--                                                             more than this past the loan's FIRST due day
--   agency_flow_team_max_total_days  default 30 (at most 30)  the same line for a move made by the team. 30 = the
--                                                             credit line's write-off point after its own date
--
-- GEORGE'S ANSWERS (2026-12-22, about the three promises on the live For companies page: "Yes, keep them"):
--   the company pays nothing (staff pay 10% per loan); the company never covers a loan, also when someone leaves
--   (the loan stays between that person and Moodeng); a late pay day, told to us before pay day, moves the date so
--   staff are not marked late.
-- STILL GEORGE'S (built on my recommended answers; not confirmed):
--   2 where a bank / Wise / Payoneer batch goes, who pays the transfer fee, and the wallet that closes the loans.
--     Nothing here moves a company's money: each company gets a free-text "how to send the total" line the team
--     writes when it adds the company, so this is needed before the first real company is added;
--   3 "Sent" = 3 more days, once; 4 the numbers: a company moves a pay day by up to 7 days, once, and never more
--   than 14 days past a loan's first due day; 5 the consent wording below, that it can be turned off, and that the
--   company sees the person's full name.
--
-- WHAT A COMPANY CONTACT CAN EVER READ (public.agency_page, by private link, no sign-in): the company's own name,
-- staff code and pay days; for people who asked to be confirmed or are confirmed there: name and status; for each
-- pay day: name, amount to take, date, total; and the company's own activity (who confirmed, moved or sent what,
-- with names and dates). Never a user id, loan id, username, wallet, email, phone, the reason
-- for a loan, papers, limit or record. Rows carry an opaque key (md5 of the link's secret + the row), so a key from
-- one link means nothing to another.
--
-- NOTHING EXISTING IS REDEFINED. No trigger is added to public.loans or public.users. A loan becomes an "agency
-- loan" only as a row in app_private.employer_loans, written by app_private.agency_sync (called when a list is
-- read). No consent before the request = no row = a normal loan with its fixed date.
--
-- A moved date is the team extension's own write (public.admin_extend_loan): one public.loan_extensions row (old
-- date, new date, days; source stays 'team', its default), then loans.due_date + N whole days on the loan's clock,
-- and loans.due_moved_days + N so the reward windows still count from the first date (as the paid extension does).
-- app_private.is_loan_repaid_on_time reads the current due date, so a loan moved BEFORE it was late and paid by the
-- new date is on time by itself, and one that was not moved stays late. A loan already late is never moved here.
-- Who, when, old date and new date are also kept in app_private.employer_due_moves.
--
-- Pay day: the company's answer is kept in the users.payday_days format (1 or 2 days of the month, 31 = last day).
-- On "works with us" it is written to users.payday_days, so the request form's "day after pay day" follows the
-- confirmed day (the one idea of pay day, 20261213190000). What the person had said before is kept on the link
-- (worker_payday_days) and shown to the team when it differs. No approval or limit function is touched.
--
-- Two-part loans (over $60) are left out: they stay normal loans. The credit line's own due date (on chain) never
-- moves, so its page shows a moved loan as overdue.
--
-- ROLLBACK: set 'agency_flow' to off (everything stops; rows stay). To remove: drop the public.agency_* /
-- public.my_agency / public.admin_agency_* functions and the app_private.agency_* functions below, then
-- drop table app_private.employer_events, app_private.employer_due_moves, app_private.employer_loans,
-- app_private.employer_paydays, app_private.employer_pay_consents, app_private.employer_workers,
-- app_private.employer_contacts, app_private.employers; delete the 'agency_flow%' settings rows.
-- Dates already moved stay moved (their public.loan_extensions rows remain).

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'loans' and column_name = 'due_moved_days')
     or to_regclass('public.loan_extensions') is null
     or to_regprocedure('app_private.loan_past_due_at(public.loans)') is null then
    raise exception 'Apply 20261220210000 first';
  end if;
end $$;

-- The foreign keys below take a short lock on loans / users / loan_extensions. Not granted in 3 s = stop, nothing
-- changes; run again. Reset at the end.
set lock_timeout = '3s';

insert into public.telegram_bot_settings (key, value) values ('agency_flow', 'off') on conflict (key) do nothing;

-- ── 1. Tables (no direct access for anyone: every read and write goes through the functions below) ──────────────
create table if not exists app_private.employers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  -- What staff type in the app to ask this company. 8 of 23456789ABCDEFGHJKLMNPQRSTUVWXYZ.
  staff_code text not null unique,
  pay_rail text not null default 'bank' check (pay_rail in ('bank', 'wise', 'payoneer', 'usdc', 'other')),
  payday_days smallint[],
  is_test boolean not null default false,
  active boolean not null default true,
  note text check (note is null or char_length(note) <= 500),
  -- Shown to the company under each list: how to send the total (written by the team, per company).
  pay_note text check (pay_note is null or char_length(pay_note) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint employers_payday_days_check check (
    payday_days is null
    or (coalesce(array_length(payday_days, 1), 0) between 1 and 2
        and 1 <= all (payday_days) and 31 >= all (payday_days)
        and array_position(payday_days, null) is null))
);
comment on table app_private.employers is
  'Companies in the agency flow (switch agency_flow). Added by the team after a talk. Never shown in public.';

create table if not exists app_private.employer_contacts (
  id uuid primary key default gen_random_uuid(),
  employer_id uuid not null references app_private.employers (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  email text check (email is null or char_length(email) <= 200),
  -- sha256 of the private link's secret. The secret itself is shown once, when the link is made, and never stored.
  token_hash text unique,
  link_made_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists employer_contacts_employer_idx on app_private.employer_contacts (employer_id);

create table if not exists app_private.employer_workers (
  id uuid primary key default gen_random_uuid(),
  employer_id uuid not null references app_private.employers (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  -- asked (the person typed the staff code and agreed) → confirmed | declined (by the company or the team);
  -- confirmed → left (the company says they no longer work there) | withdrawn (the person turned it off).
  status text not null default 'asked' check (status in ('asked', 'confirmed', 'declined', 'left', 'withdrawn')),
  asked_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by_contact uuid references app_private.employer_contacts (id) on delete set null,
  decided_by_admin uuid,
  -- The pay day(s) the company confirmed, and what the person had said themselves before (for the team).
  payday_days smallint[],
  worker_payday_days smallint[],
  ended_at timestamptz
);
-- One live link per person: they work for one company at a time here.
create unique index if not exists employer_workers_one_live on app_private.employer_workers (user_id) where status in ('asked', 'confirmed');
create index if not exists employer_workers_employer_idx on app_private.employer_workers (employer_id, status);

create table if not exists app_private.employer_pay_consents (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references app_private.employer_workers (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  employer_id uuid not null references app_private.employers (id) on delete cascade,
  -- The exact words they agreed to, with the company's name in them, and which wording it was.
  wording text not null,
  wording_version text not null,
  agreed_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
create index if not exists employer_pay_consents_worker_idx on app_private.employer_pay_consents (worker_id, agreed_at desc);
comment on table app_private.employer_pay_consents is
  'The person''s own yes, before borrowing, that the repayment comes out of their pay: when, and the exact words. No live row = no agency loan.';

-- One row per company per planned pay day: the list's header, the record of a moved pay day, and the late-pay log.
create table if not exists app_private.employer_paydays (
  id uuid primary key default gen_random_uuid(),
  employer_id uuid not null references app_private.employers (id) on delete cascade,
  pay_on date not null,
  moved_to date,
  moved_at timestamptz,
  moved_by_contact uuid references app_private.employer_contacts (id) on delete set null,
  moved_by_admin uuid,
  -- Told before the planned pay day was over (Manila)?
  moved_in_time boolean,
  agency_moves int not null default 0,
  sent_at timestamptz,
  sent_on date,
  sent_ref text check (sent_ref is null or char_length(sent_ref) <= 80),
  sent_amount numeric,
  sent_by_contact uuid references app_private.employer_contacts (id) on delete set null,
  -- Set by the team only: the pay (or the company's transfer) really landed, and what was expected then.
  landed_on date,
  landed_amount numeric,
  expected_amount numeric,
  landed_note text check (landed_note is null or char_length(landed_note) <= 300),
  landed_at timestamptz,
  landed_by uuid,
  no_pay_at timestamptz,
  no_pay_by uuid,
  no_pay_note text check (no_pay_note is null or char_length(no_pay_note) <= 300),
  created_at timestamptz not null default now(),
  unique (employer_id, pay_on)
);

-- A loan on the agency path. state: listed (on the pay day list) | not_taken (the company could not take it) |
-- self (the person pays it themselves: due before any pay day, the list was already sent, consent turned off, or
-- they left). pay_on = the pay day the loan was listed against (the real one, if that pay day had already moved).
create table if not exists app_private.employer_loans (
  loan_id uuid primary key references public.loans (id) on delete cascade,
  employer_id uuid not null references app_private.employers (id) on delete cascade,
  worker_id uuid not null references app_private.employer_workers (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  consent_id uuid not null references app_private.employer_pay_consents (id) on delete cascade,
  payday_id uuid references app_private.employer_paydays (id) on delete set null,
  pay_on date,
  -- The loan's due day when it was put on the list (its distance from pay_on is kept when the pay day moves).
  due_on date not null,
  state text not null default 'listed' check (state in ('listed', 'not_taken', 'self')),
  state_reason text check (state_reason is null or state_reason in ('before_payday', 'list_closed', 'consent_off', 'left', 'no_pay', 'other')),
  state_at timestamptz,
  state_by_contact uuid references app_private.employer_contacts (id) on delete set null,
  state_by_admin uuid,
  created_at timestamptz not null default now()
);
create index if not exists employer_loans_payday_idx on app_private.employer_loans (payday_id);
create index if not exists employer_loans_user_idx on app_private.employer_loans (user_id);

-- Every moved date: who, when, old date, new date. kind: pay_late (the company said pay is late) | in_transit
-- (the company tapped "Sent") | team (the team moved the pay day).
create table if not exists app_private.employer_due_moves (
  extension_id uuid primary key references public.loan_extensions (id) on delete cascade,
  loan_id uuid not null references public.loans (id) on delete cascade,
  payday_id uuid references app_private.employer_paydays (id) on delete set null,
  employer_id uuid references app_private.employers (id) on delete set null,
  kind text not null check (kind in ('pay_late', 'in_transit', 'team')),
  days int not null check (days between 1 and 60),
  previous_due_date timestamptz not null,
  new_due_date timestamptz not null,
  by_contact uuid references app_private.employer_contacts (id) on delete set null,
  by_admin uuid,
  created_at timestamptz not null default now()
);
create index if not exists employer_due_moves_loan_idx on app_private.employer_due_moves (loan_id);

create table if not exists app_private.employer_events (
  id bigint generated always as identity primary key,
  employer_id uuid,
  contact_id uuid,
  admin_id uuid,
  user_id uuid,
  payday_id uuid,
  loan_id uuid,
  kind text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists employer_events_employer_idx on app_private.employer_events (employer_id, created_at desc);
create index if not exists employer_events_user_idx on app_private.employer_events (user_id, kind, created_at desc);

do $$
declare
  t text;
begin
  foreach t in array array['employers', 'employer_contacts', 'employer_workers', 'employer_pay_consents',
                           'employer_paydays', 'employer_loans', 'employer_due_moves', 'employer_events'] loop
    execute format('alter table app_private.%I enable row level security', t);
    execute format('revoke all on table app_private.%I from public', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on table app_private.%I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on table app_private.%I from authenticated', t);
    end if;
  end loop;
end $$;

-- ── 2. The switch, its numbers and small helpers ────────────────────────────────────────────────────────────────
create or replace function app_private.agency_mode()
returns text
language sql
stable
set search_path to ''
as $$
  select case v when 'on' then 'on' when 'test' then 'test' else 'off' end
    from (select coalesce((select lower(btrim(replace(s.value, '"', ''))) from public.telegram_bot_settings s
                            where s.key = 'agency_flow'), 'off') as v) x;
$$;

-- Is a company usable now? test = only companies marked is_test.
create or replace function app_private.agency_employer_open(p_is_test boolean)
returns boolean
language sql
stable
set search_path to ''
as $$
  select case app_private.agency_mode() when 'on' then true when 'test' then coalesce(p_is_test, false) else false end;
$$;

-- Is the flow on for this person? Never Indonesia. It is only ever asked about the caller, and a guest session
-- (public.current_user_is_guest(): a sign-in anyone can start with no email) is "no account", as it is for names
-- since 20261222180000: no card, no company name for a staff code, no agreement stored.
create or replace function app_private.agency_worker_open(p_user uuid)
returns boolean
language sql
stable
set search_path to ''
as $$
  select not coalesce(public.current_user_is_guest(), false)
     and case app_private.agency_mode()
           when 'on' then exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID')
           when 'test' then exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID' and coalesce(u.is_test, false))
           else false end;
$$;

-- A number setting: missing = the default; unusable = null (the caller refuses); above the ceiling = the ceiling.
create or replace function app_private.agency_rule(p_key text, p_default int, p_max int)
returns int
language plpgsql
stable
set search_path to ''
as $$
declare
  v_raw text;
  v_found boolean;
begin
  select true, s.value into v_found, v_raw from public.telegram_bot_settings s where s.key = p_key;
  if not coalesce(v_found, false) then
    return p_default;
  end if;
  if v_raw is null or btrim(v_raw) !~ '^[0-9]{1,6}$' or btrim(v_raw)::int < 1 then
    return null;
  end if;
  return least(btrim(v_raw)::int, p_max);
end;
$$;

create or replace function app_private.agency_consent_version(p_usdc boolean)
returns text
language sql
immutable
set search_path to ''
as $$
  select case when p_usdc then '2026-12-22 usdc' else '2026-12-22' end;
$$;

-- The words a person agrees to, with the company's name in them. Change agency_consent_version when they change:
-- a yes given to older words is refused, so nobody agrees to words they did not read.
-- Two wordings, each with its own version: a company that pays in USDC takes and sends nothing (the repayment comes
-- out of the person's own Moodeng wallet), every other company takes it from their pay and sends it.
create or replace function app_private.agency_consent_wording(p_company text, p_usdc boolean)
returns text
language sql
immutable
set search_path to ''
as $$
  select case when p_usdc
         then 'I agree that each Moodeng repayment comes out of my Moodeng wallet by itself when ' || p_company || ' pays me on pay day. '
         else 'I agree that ' || p_company || ' takes each Moodeng repayment from my pay on pay day and sends it to Moodeng. ' end
      || p_company || ' sees my name, the amount and the date. It never sees why I borrow, my papers or my record. '
      || 'If my pay is late or not enough, I still pay Moodeng myself. I can turn this off at any time.';
$$;

-- Pay days as the company gave them: 1 or 2 days of the month, 31 = the last day. Anything else is refused.
create or replace function app_private.agency_clean_days(p_days int[])
returns smallint[]
language plpgsql
immutable
set search_path to ''
as $$
declare
  v smallint[];
begin
  select coalesce(array_agg(distinct d order by d), '{}')::smallint[] into v
    from unnest(coalesce(p_days, '{}')) d where d is not null;
  if coalesce(array_length(v, 1), 0) not between 1 and 2 or exists (select 1 from unnest(v) d where d < 1 or d > 31)
     or coalesce(array_length(p_days, 1), 0) > 4 then
    raise exception 'pick 1 or 2 pay days from 1 to 31' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- The latest pay day after p_after and on or before p_upto (a 29/30/31 in a short month is its last day).
create or replace function app_private.agency_payday_before(p_days smallint[], p_after date, p_upto date)
returns date
language sql
immutable
set search_path to ''
as $$
  select max(x.d)
    from (select least(m::date + (p::int - 1), (m + interval '1 month - 1 day')::date) as d
            from generate_series(date_trunc('month', p_after::timestamp), date_trunc('month', p_upto::timestamp), interval '1 month') m,
                 unnest(p_days) p) x
   where x.d > p_after and x.d <= p_upto;
$$;

-- The due day the reminders name (the loan's own zone; a zone Postgres does not know = Manila).
create or replace function app_private.agency_due_day(p_loan public.loans)
returns date
language sql
stable
set search_path to ''
as $$
  select (p_loan.due_date at time zone case when app_private.is_usable_timezone(p_loan.due_timezone) then p_loan.due_timezone else 'Asia/Manila' end)::date;
$$;

-- What is left to pay, as the Repay screen asks it (an attached fee discount taken off).
create or replace function app_private.agency_owed(p_loan public.loans)
returns numeric
language sql
stable
set search_path to ''
as $$
  select round(greatest(coalesce(p_loan.total_repayment_amount, 0) - coalesce(p_loan.repaid_amount, 0)
                        - coalesce((select d.amount from public.loan_fee_discounts d where d.loan_id = p_loan.id and d.state = 'attached'), 0), 0), 2);
$$;

-- Still to be paid by the borrower? (funded, not paid, not refunded, not settled outside.)
create or replace function app_private.agency_loan_open(p_loan public.loans)
returns boolean
language sql
stable
set search_path to ''
as $$
  select p_loan.loan_status::text = 'Lent' and p_loan.repayment_status::text in ('Unpaid', 'Partial')
     and p_loan.due_date is not null and p_loan.refunded_at is null and p_loan.offplatform_settled_at is null
     and app_private.agency_owed(p_loan) > 0;
$$;

-- The name a company needs to find the person in its payroll: the name on their checked ID, else the name they
-- gave us. Nothing else about them.
create or replace function app_private.agency_person_name(p_user uuid)
returns text
language sql
stable
set search_path to ''
as $$
  select coalesce(
    (select btrim(regexp_replace(
              case when k.first_name = upper(k.first_name) then initcap(lower(k.first_name)) else k.first_name end || ' ' ||
              case when k.last_name = upper(k.last_name) then initcap(lower(k.last_name)) else k.last_name end, '\s+', ' ', 'g'))
       from public.kyc_identities k
      where k.user_id = p_user and k.session_status = 'Approved'
        and nullif(btrim(k.first_name), '') is not null and nullif(btrim(k.last_name), '') is not null
      order by k.session_created_at desc nulls last, k.fetched_at desc nulls last
      limit 1),
    (select coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), '')) from public.users u where u.id = p_user),
    'Staff member');
$$;

-- "15th", "15th & last day".
create or replace function app_private.agency_days_label(p_days smallint[])
returns text
language sql
immutable
set search_path to ''
as $$
  select coalesce(string_agg(case when d = 31 then 'last day'
                                  else d::text || case when d % 100 between 11 and 13 then 'th' when d % 10 = 1 then 'st'
                                                       when d % 10 = 2 then 'nd' when d % 10 = 3 then 'rd' else 'th' end end,
                             ' & ' order by d), '')
    from unnest(coalesce(p_days, '{}')) d;
$$;

create or replace function app_private.agency_new_token()
returns text
language sql
volatile
set search_path to ''
as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

create or replace function app_private.agency_token_hash(p_token text)
returns text
language sql
immutable
set search_path to ''
as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

create or replace function app_private.agency_new_staff_code()
returns text
language plpgsql
volatile
set search_path to ''
as $$
declare
  v_chars constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_code text;
  v_hex text;
  i int;
begin
  for attempt in 1..20 loop
    v_hex := replace(gen_random_uuid()::text, '-', '');
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_chars, (('x' || substr(v_hex, i * 2 + 1, 2))::bit(8)::int % 32) + 1, 1);
    end loop;
    if not exists (select 1 from app_private.employers e where e.staff_code = v_code) then
      return v_code;
    end if;
  end loop;
  raise exception 'could not make a staff code';
end;
$$;

-- An opaque key for one row, as one link sees it. The secret never leaves the database.
create or replace function app_private.agency_key(p_secret text, p_kind text, p_id text)
returns text
language sql
immutable
set search_path to ''
as $$
  select 'k' || md5(coalesce(p_secret, '') || ':' || p_kind || ':' || p_id);
$$;

-- The contact behind a private link, or a row of nulls: unknown, turned off, expired, the company closed, or the
-- switch off for that company.
create or replace function app_private.agency_contact(p_token text)
returns app_private.employer_contacts
language sql
stable
security definer
set search_path to ''
as $$
  select c.*
    from app_private.employer_contacts c
    join app_private.employers e on e.id = c.employer_id
   where p_token is not null and char_length(p_token) between 32 and 128
     and c.token_hash = app_private.agency_token_hash(p_token)
     and c.revoked_at is null and (c.expires_at is null or c.expires_at > now())
     and e.active and app_private.agency_employer_open(e.is_test)
   limit 1;
$$;

create or replace function app_private.agency_log(
  p_kind text, p_employer uuid, p_contact uuid, p_admin uuid, p_user uuid, p_payday uuid, p_loan uuid, p_detail jsonb)
returns void
language sql
volatile
security definer
set search_path to ''
as $$
  insert into app_private.employer_events (kind, employer_id, contact_id, admin_id, user_id, payday_id, loan_id, detail)
  values (p_kind, p_employer, p_contact, p_admin, p_user, p_payday, p_loan, p_detail);
$$;

-- One line in the team's Telegram chat (the existing helper). Never stops the action it reports.
create or replace function app_private.agency_team_line(p_text text)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $$
begin
  begin
    perform private.viber_team_post(p_text);
  exception when others then
    raise warning 'agency team line skipped: %', sqlerrm;
  end;
end;
$$;

-- ── 3. Which loans are agency loans (called whenever a list is read) ────────────────────────────────────────────
-- A funded, open, one-payment loan of a person the company confirmed, asked for AFTER they agreed, goes on the list
-- of the latest confirmed pay day after funding and on or before its due day (else a pay day the company already
-- moved into that window). None there = they pay it themselves. A list already sent, landed or closed takes no new
-- loan. A loan that lands on a pay day the company had ALREADY said is late gets that move too (told before its due
-- date), through app_private.agency_move_loans.
create or replace function app_private.agency_sync(p_employer uuid default null, p_user uuid default null)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  r record;
  p app_private.employer_paydays%rowtype;
  v_pay date;
  v_cap int;
begin
  if app_private.agency_mode() = 'off' then
    return;
  end if;
  for r in
    select l.id as loan_id, w.id as worker_id, w.employer_id, w.user_id, c.id as consent_id, w.payday_days,
           app_private.agency_due_day(l) as due_on,
           (coalesce(l.funded_at, l.created_at) at time zone 'Asia/Manila')::date as funded_on
      from app_private.employer_workers w
      join app_private.employers e on e.id = w.employer_id and e.active
      join app_private.employer_pay_consents c on c.worker_id = w.id and c.withdrawn_at is null
      join public.loans l on l.borrower_user_id = w.user_id
     where w.status = 'confirmed'
       and (p_employer is null or w.employer_id = p_employer)
       and (p_user is null or w.user_id = p_user)
       and app_private.agency_employer_open(e.is_test)
       and app_private.agency_loan_open(l)
       and l.funded_at is not null
       and l.market is distinct from 'ID'
       and (l.repayment_schedule is null or jsonb_typeof(l.repayment_schedule) <> 'array' or jsonb_array_length(l.repayment_schedule) = 0)
       and nullif(btrim(coalesce(l.repayment_plan_note, '')), '') is null
       and l.created_at >= c.agreed_at
       and not exists (select 1 from app_private.employer_loans x where x.loan_id = l.id)
     order by l.id
  loop
    p := null;
    v_pay := app_private.agency_payday_before(r.payday_days, r.funded_on, r.due_on);
    if v_pay is not null then
      insert into app_private.employer_paydays (employer_id, pay_on) values (r.employer_id, v_pay)
      on conflict (employer_id, pay_on) do update set pay_on = excluded.pay_on
      returning * into p;
    else
      select x.* into p from app_private.employer_paydays x
       where x.employer_id = r.employer_id and x.moved_to > r.funded_on and x.moved_to <= r.due_on
       order by x.moved_to desc limit 1;
      v_pay := p.moved_to;
    end if;
    if p.id is null then
      insert into app_private.employer_loans (loan_id, employer_id, worker_id, user_id, consent_id, payday_id, pay_on, due_on, state, state_reason, state_at)
      values (r.loan_id, r.employer_id, r.worker_id, r.user_id, r.consent_id, null, null, r.due_on, 'self', 'before_payday', now())
      on conflict (loan_id) do nothing;
    elsif p.sent_at is not null or p.landed_on is not null or p.no_pay_at is not null then
      insert into app_private.employer_loans (loan_id, employer_id, worker_id, user_id, consent_id, payday_id, pay_on, due_on, state, state_reason, state_at)
      values (r.loan_id, r.employer_id, r.worker_id, r.user_id, r.consent_id, p.id, v_pay, r.due_on, 'self', 'list_closed', now())
      on conflict (loan_id) do nothing;
    else
      insert into app_private.employer_loans (loan_id, employer_id, worker_id, user_id, consent_id, payday_id, pay_on, due_on)
      values (r.loan_id, r.employer_id, r.worker_id, r.user_id, r.consent_id, p.id, v_pay, r.due_on)
      on conflict (loan_id) do nothing;
      if found and p.moved_to is not null and p.moved_to > v_pay then
        v_cap := case when p.moved_by_admin is not null then app_private.agency_rule('agency_flow_team_max_total_days', 30, 30)
                      else app_private.agency_rule('agency_flow_max_total_days', 14, 30) end;
        if v_cap is not null then
          perform app_private.agency_move_loans(p.id, p.moved_to, null, case when p.moved_by_admin is not null then 'team' else 'pay_late' end,
                                                v_cap, p.moved_by_contact, p.moved_by_admin);
        end if;
      end if;
    end if;
  end loop;
end;
$$;

-- ── 4. Moving the dates of one pay day's list ───────────────────────────────────────────────────────────────────
-- p_new_pay_on set: each loan keeps its distance from the pay day (a loan the person already moved further needs
-- nothing). Else p_days for every loan. Skipped: not open, already late (on either calendar), or past the cap
-- counted from the loan's FIRST due day with every earlier extension of any kind.
create or replace function app_private.agency_move_loans(
  p_payday uuid, p_new_pay_on date, p_days int, p_kind text, p_cap int, p_contact uuid, p_admin uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  r record;
  l public.loans%rowtype;
  v_tz text;
  v_due date;
  v_first date;
  v_want int;
  v_days int;
  v_new timestamptz;
  v_ext uuid;
  v_moved int := 0;
  v_late int := 0;
  v_capped int := 0;
begin
  for r in
    select el.loan_id, el.employer_id, el.pay_on, el.due_on
      from app_private.employer_loans el
     where el.payday_id = p_payday and el.state = 'listed'
     order by el.loan_id
  loop
    select * into l from public.loans x where x.id = r.loan_id for update;
    continue when not found or not app_private.agency_loan_open(l)
      or not (l.repayment_schedule is null or jsonb_typeof(l.repayment_schedule) <> 'array' or jsonb_array_length(l.repayment_schedule) = 0);
    v_tz := case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end;
    v_due := (l.due_date at time zone v_tz)::date;
    if now() >= app_private.loan_past_due_at(l) or (now() at time zone v_tz)::date > v_due then
      v_late := v_late + 1;
      continue;
    end if;
    v_want := case when p_new_pay_on is not null then (p_new_pay_on + greatest(r.due_on - r.pay_on, 0)) - v_due else p_days end;
    continue when v_want is null or v_want < 1;
    select coalesce(min((e.previous_due_date at time zone v_tz)::date), v_due) into v_first
      from public.loan_extensions e where e.loan_id = l.id;
    v_days := least(v_want, p_cap - (v_due - v_first));
    if v_days < 1 then
      v_capped := v_capped + 1;
      continue;
    end if;
    -- Whole days on the loan's clock, exactly as the team's and the borrower's own moves.
    v_new := ((l.due_date at time zone v_tz) + make_interval(days => v_days)) at time zone v_tz;
    insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason)
    values (l.id, p_admin, l.due_date, v_new, v_days, 'Pay day moved')
    returning id into v_ext;
    update public.loans set due_date = v_new, due_moved_days = due_moved_days + v_days where id = l.id;
    insert into app_private.employer_due_moves (extension_id, loan_id, payday_id, employer_id, kind, days, previous_due_date, new_due_date, by_contact, by_admin)
    values (v_ext, l.id, p_payday, r.employer_id, p_kind, v_days, l.due_date, v_new, p_contact, p_admin);
    v_moved := v_moved + 1;
  end loop;
  return jsonb_build_object('moved', v_moved, 'late', v_late, 'capped', v_capped);
end;
$$;

-- A person leaves the agency path (they left, the company said "not with us" later, or they turned it off):
-- the link ends, the consent ends, and their loans come off the lists. Their dates stay as they are.
create or replace function app_private.agency_end_link(p_worker uuid, p_status text, p_reason text, p_contact uuid, p_admin uuid)
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $$
begin
  update app_private.employer_workers
     set status = p_status, ended_at = now(),
         decided_at = case when p_status in ('declined', 'left') then now() else decided_at end,
         decided_by_contact = case when p_status in ('declined', 'left') then p_contact else decided_by_contact end,
         decided_by_admin = case when p_status in ('declined', 'left') then p_admin else decided_by_admin end
   where id = p_worker;
  update app_private.employer_pay_consents set withdrawn_at = now() where worker_id = p_worker and withdrawn_at is null;
  update app_private.employer_loans
     set state = 'self', state_reason = p_reason, state_at = now(), state_by_contact = p_contact, state_by_admin = p_admin
   where worker_id = p_worker and state in ('listed', 'not_taken');
end;
$$;

-- ── 5. What a company contact sees ──────────────────────────────────────────────────────────────────────────────
-- One pay day's list as jsonb. p_secret null = the team's view (real ids added by the caller, not here).
create or replace function app_private.agency_payday_rows(p_payday uuid, p_secret text)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', app_private.agency_key(p_secret, 'l', x.loan_id::text),
           'name', x.name,
           'status', x.status,
           'amount', case when x.status = 'take' then x.owed end,
           'reason', case when x.status = 'not_taken' then x.state_reason end)
           order by x.name, x.loan_id), '[]'::jsonb)
    from (select el.loan_id, el.state_reason, app_private.agency_person_name(el.user_id) as name, app_private.agency_owed(l) as owed,
                 case when el.state = 'self' then 'do_not_take'
                      when not app_private.agency_loan_open(l) then 'done'
                      when el.state = 'not_taken' then 'not_taken'
                      else 'take' end as status
            from app_private.employer_loans el
            join public.loans l on l.id = el.loan_id
           where el.payday_id = p_payday) x;
$$;

create or replace function public.agency_page(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  c app_private.employer_contacts%rowtype;
  e app_private.employers%rowtype;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_move int := app_private.agency_rule('agency_flow_move_max_days', 7, 14);
  v_sent int := app_private.agency_rule('agency_flow_sent_days', 3, 7);
begin
  select * into c from app_private.agency_contact(p_token);
  if c.id is null then
    return jsonb_build_object('ok', false);
  end if;
  select * into e from app_private.employers x where x.id = c.employer_id;
  perform app_private.agency_sync(e.id, null);
  update app_private.employer_contacts set last_seen_at = now() where id = c.id;
  return jsonb_build_object(
    'ok', true,
    'today', v_today,
    'company', jsonb_build_object('name', e.name, 'pay_rail', e.pay_rail, 'staff_code', e.staff_code, 'payday_days', to_jsonb(e.payday_days), 'pay_note', e.pay_note),
    'contact', jsonb_build_object('name', c.name),
    'rules', jsonb_build_object('move_max_days', v_move, 'sent_days', v_sent),
    'staff', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'key', app_private.agency_key(c.token_hash, 'w', w.id::text),
               'name', app_private.agency_person_name(w.user_id),
               'status', w.status,
               'asked_on', (w.asked_at at time zone 'Asia/Manila')::date,
               'payday_days', to_jsonb(w.payday_days))
               order by (w.status = 'asked') desc, (w.status = 'confirmed') desc, w.asked_at desc), '[]'::jsonb)
        from app_private.employer_workers w
       where w.employer_id = e.id
         and (w.status in ('asked', 'confirmed') or coalesce(w.ended_at, w.decided_at, w.asked_at) > now() - interval '60 days')),
    'paydays', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'key', app_private.agency_key(c.token_hash, 'p', p.id::text),
               'pay_on', p.pay_on,
               'new_pay_on', p.moved_to,
               'status', case when p.no_pay_at is not null then 'closed' when p.landed_on is not null then 'landed'
                              when not exists (select 1 from jsonb_array_elements(pr.r) x where x ->> 'status' in ('take', 'not_taken'))
                                   and exists (select 1 from jsonb_array_elements(pr.r) x where x ->> 'status' = 'done') then 'paid'
                              when p.sent_at is not null then 'sent' else 'open' end,
               'auto', e.pay_rail = 'usdc',
               'can_move', v_move is not null and p.agency_moves = 0 and p.landed_on is null and p.no_pay_at is null and p.sent_at is null
                           and exists (select 1 from jsonb_array_elements(pr.r) x where x ->> 'status' = 'take'),
               'can_send', v_sent is not null and e.pay_rail <> 'usdc' and p.sent_at is null and p.landed_on is null and p.no_pay_at is null
                           and exists (select 1 from jsonb_array_elements(pr.r) x where x ->> 'status' = 'take'),
               'sent_on', p.sent_on,
               'sent_ref', p.sent_ref,
               'landed_on', p.landed_on,
               'total', (select coalesce(sum((x ->> 'amount')::numeric), 0) from jsonb_array_elements(pr.r) x where x ->> 'status' = 'take'),
               'rows', pr.r)
               order by coalesce(p.moved_to, p.pay_on), p.id), '[]'::jsonb)
        from app_private.employer_paydays p
        cross join lateral (select app_private.agency_payday_rows(p.id, c.token_hash) as r) pr
       where p.employer_id = e.id
         and jsonb_array_length(pr.r) > 0
         and coalesce(p.moved_to, p.pay_on) >= v_today - 45),
    -- What happened on this company's page: fixed kinds, a name, who did it, and a few dates and amounts.
    'activity', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'at', x.created_at,
               'kind', x.kind,
               'name', case when x.user_id is not null then app_private.agency_person_name(x.user_id) end,
               'by', case when x.admin_id is not null then 'Moodeng'
                          when x.contact_id = c.id then 'You'
                          when x.contact_id is not null then (select cc.name from app_private.employer_contacts cc where cc.id = x.contact_id)
                          when x.user_id is not null then 'Staff' end,
               'info', case x.kind
                         when 'pay_late' then jsonb_build_object('from', x.detail -> 'from', 'to', x.detail -> 'to', 'moved', x.detail -> 'moved', 'late', x.detail -> 'late')
                         when 'sent' then jsonb_build_object('amount', x.detail -> 'amount', 'sent_on', x.detail -> 'sent_on')
                         when 'landed' then jsonb_build_object('landed_on', x.detail -> 'landed_on')
                         when 'row_not_taken' then jsonb_build_object('reason', x.detail -> 'reason')
                         else '{}'::jsonb end)
               order by x.created_at desc, x.id desc), '[]'::jsonb)
        from (select ev.* from app_private.employer_events ev
               where ev.employer_id = e.id
                 and ev.kind in ('asked', 'confirmed', 'declined', 'left', 'withdrawn', 'row_not_taken', 'row_take', 'pay_late', 'sent', 'landed', 'no_pay')
               order by ev.created_at desc, ev.id desc
               limit 40) x));
end;
$$;

-- "Works with us" + their pay day, or "Not with us". Only for someone who asked. No pay days given = the company's
-- own pay days (set by the team when the company was added); none there either = refused.
create or replace function public.agency_confirm_staff(p_token text, p_key text, p_works boolean, p_payday_days int[] default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  c app_private.employer_contacts%rowtype;
  e app_private.employers%rowtype;
  w app_private.employer_workers%rowtype;
  v_days smallint[];
  v_said smallint[];
  v_name text;
begin
  select * into c from app_private.agency_contact(p_token);
  if c.id is null then return jsonb_build_object('status', 'closed'); end if;
  if p_works is null or p_key is null then raise exception 'bad answer' using errcode = '22023'; end if;
  select * into e from app_private.employers x where x.id = c.employer_id;
  select x.* into w from app_private.employer_workers x
   where x.employer_id = c.employer_id and app_private.agency_key(c.token_hash, 'w', x.id::text) = p_key
   for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if w.status <> 'asked' then return jsonb_build_object('status', 'already', 'now', w.status); end if;
  v_name := app_private.agency_person_name(w.user_id);
  if p_works then
    v_days := case when coalesce(array_length(p_payday_days, 1), 0) = 0 then e.payday_days else app_private.agency_clean_days(p_payday_days) end;
    if v_days is null then
      raise exception 'pick 1 or 2 pay days from 1 to 31' using errcode = '22023';
    end if;
    select u.payday_days into v_said from public.users u where u.id = w.user_id;
    update app_private.employer_workers
       set status = 'confirmed', decided_at = now(), decided_by_contact = c.id, payday_days = v_days, worker_payday_days = v_said
     where id = w.id;
    -- The one idea of pay day: the request form's "day after pay day" now follows the confirmed day.
    update public.users set payday_days = v_days, payday_days_at = now() where id = w.user_id;
    perform app_private.agency_log('confirmed', e.id, c.id, null, w.user_id, null, null,
      jsonb_build_object('payday_days', to_jsonb(v_days), 'said_before', to_jsonb(v_said)));
    perform app_private.agency_team_line('🏢 ' || e.name || ' confirmed ' || v_name || ': works there, pay day '
      || app_private.agency_days_label(v_days)
      || case when v_said is not null and v_said <> v_days
              then E'\n⚠️ They had told us ' || case when coalesce(array_length(v_said, 1), 0) = 0 then '"my pay day changes"' else app_private.agency_days_label(v_said) end || '.'
              else '' end
      || E'\nOne more signal. Their papers and video are checked as always.');
    return jsonb_build_object('status', 'confirmed');
  end if;
  perform app_private.agency_end_link(w.id, 'declined', 'left', c.id, null);
  perform app_private.agency_log('declined', e.id, c.id, null, w.user_id, null, null, null);
  perform app_private.agency_team_line('🏢 ' || e.name || ' says ' || v_name || ' is NOT with them. Look at this person.');
  return jsonb_build_object('status', 'declined');
end;
$$;

-- "No longer with us": the person's loans come off the lists and stay between them and Moodeng.
create or replace function public.agency_staff_left(p_token text, p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  c app_private.employer_contacts%rowtype;
  e app_private.employers%rowtype;
  w app_private.employer_workers%rowtype;
  v_open int;
begin
  select * into c from app_private.agency_contact(p_token);
  if c.id is null then return jsonb_build_object('status', 'closed'); end if;
  if p_key is null then raise exception 'bad answer' using errcode = '22023'; end if;
  select * into e from app_private.employers x where x.id = c.employer_id;
  select x.* into w from app_private.employer_workers x
   where x.employer_id = c.employer_id and app_private.agency_key(c.token_hash, 'w', x.id::text) = p_key
   for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if w.status <> 'confirmed' then return jsonb_build_object('status', 'already', 'now', w.status); end if;
  select count(*) into v_open from app_private.employer_loans el join public.loans l on l.id = el.loan_id
   where el.worker_id = w.id and el.state in ('listed', 'not_taken') and app_private.agency_loan_open(l);
  perform app_private.agency_end_link(w.id, 'left', 'left', c.id, null);
  perform app_private.agency_log('left', e.id, c.id, null, w.user_id, null, null, jsonb_build_object('open_loans', v_open));
  perform app_private.agency_team_line('🏢 ' || e.name || ' says ' || app_private.agency_person_name(w.user_id)
    || ' no longer works there. ' || v_open || ' open loan' || case when v_open = 1 then '' else 's' end
    || ' off the pay day list: they pay us themselves, same date.');
  return jsonb_build_object('status', 'left');
end;
$$;

-- "Could not take" for one row of a list (and back). reason: no_pay | left | other. 'left' also ends their link.
create or replace function public.agency_row_state(p_token text, p_key text, p_take boolean, p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  c app_private.employer_contacts%rowtype;
  e app_private.employers%rowtype;
  el app_private.employer_loans%rowtype;
  p app_private.employer_paydays%rowtype;
begin
  select * into c from app_private.agency_contact(p_token);
  if c.id is null then return jsonb_build_object('status', 'closed'); end if;
  if p_take is null or p_key is null or (not p_take and (p_reason is null or p_reason not in ('no_pay', 'left', 'other'))) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  select * into e from app_private.employers x where x.id = c.employer_id;
  select x.* into el from app_private.employer_loans x
   where x.employer_id = c.employer_id and x.payday_id is not null and app_private.agency_key(c.token_hash, 'l', x.loan_id::text) = p_key
   for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into p from app_private.employer_paydays x where x.id = el.payday_id;
  if el.state = 'self' or p.landed_on is not null or p.no_pay_at is not null then
    return jsonb_build_object('status', 'closed');
  end if;
  if p_take then
    update app_private.employer_loans set state = 'listed', state_reason = null, state_at = now(), state_by_contact = c.id, state_by_admin = null
     where loan_id = el.loan_id;
    perform app_private.agency_log('row_take', e.id, c.id, null, el.user_id, el.payday_id, el.loan_id, null);
    return jsonb_build_object('status', 'listed');
  end if;
  update app_private.employer_loans set state = 'not_taken', state_reason = p_reason, state_at = now(), state_by_contact = c.id, state_by_admin = null
   where loan_id = el.loan_id;
  perform app_private.agency_log('row_not_taken', e.id, c.id, null, el.user_id, el.payday_id, el.loan_id, jsonb_build_object('reason', p_reason));
  if p_reason = 'left' then
    perform app_private.agency_end_link(el.worker_id, 'left', 'left', c.id, null);
  end if;
  perform app_private.agency_team_line('🏢 ' || e.name || ' could not take ' || app_private.agency_person_name(el.user_id)
    || '''s repayment from pay on ' || to_char(coalesce(p.moved_to, p.pay_on), 'FMDD Mon')
    || ' (' || case p_reason when 'no_pay' then 'no pay this time' when 'left' then 'left the company' else 'other' end
    || '). They pay us themselves, same date.');
  return jsonb_build_object('status', 'not_taken');
end;
$$;

-- "Pay will be late": the new pay day. Once per pay day, up to agency_flow_move_max_days. Loans already late stay late.
create or replace function public.agency_pay_late(p_token text, p_key text, p_new_date date)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  c app_private.employer_contacts%rowtype;
  e app_private.employers%rowtype;
  p app_private.employer_paydays%rowtype;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_max int := app_private.agency_rule('agency_flow_move_max_days', 7, 14);
  v_cap int := app_private.agency_rule('agency_flow_max_total_days', 14, 30);
  v_now date;
  v_res jsonb;
begin
  select * into c from app_private.agency_contact(p_token);
  if c.id is null then return jsonb_build_object('status', 'closed'); end if;
  if p_key is null or p_new_date is null then raise exception 'bad answer' using errcode = '22023'; end if;
  if v_max is null or v_cap is null then return jsonb_build_object('status', 'off'); end if;
  select * into e from app_private.employers x where x.id = c.employer_id;
  select x.* into p from app_private.employer_paydays x
   where x.employer_id = c.employer_id and app_private.agency_key(c.token_hash, 'p', x.id::text) = p_key
   for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if p.landed_on is not null or p.no_pay_at is not null or p.sent_at is not null then return jsonb_build_object('status', 'closed'); end if;
  if p.agency_moves > 0 then return jsonb_build_object('status', 'used_up', 'pay_on', coalesce(p.moved_to, p.pay_on)); end if;
  v_now := coalesce(p.moved_to, p.pay_on);
  if p_new_date <= v_now or p_new_date - v_now > v_max then
    return jsonb_build_object('status', 'too_far', 'from', v_now + 1, 'to', v_now + v_max);
  end if;
  v_res := app_private.agency_move_loans(p.id, p_new_date, null, 'pay_late', v_cap, c.id, null);
  update app_private.employer_paydays
     set moved_to = p_new_date, moved_at = now(), moved_by_contact = c.id, moved_by_admin = null,
         moved_in_time = v_today <= v_now, agency_moves = agency_moves + 1
   where id = p.id;
  perform app_private.agency_log('pay_late', e.id, c.id, null, null, p.id, null,
    v_res || jsonb_build_object('from', v_now, 'to', p_new_date, 'in_time', v_today <= v_now));
  perform app_private.agency_team_line('🏢 ' || e.name || ' says pay is late: ' || to_char(v_now, 'FMDD Mon') || ' → ' || to_char(p_new_date, 'FMDD Mon')
    || ' (+' || (p_new_date - v_now) || '). ' || (v_res ->> 'moved') || ' due date' || case when (v_res ->> 'moved')::int = 1 then '' else 's' end || ' moved'
    || case when (v_res ->> 'late')::int > 0 then ', ' || (v_res ->> 'late') || ' already late and NOT moved' else '' end
    || case when (v_res ->> 'capped')::int > 0 then ', ' || (v_res ->> 'capped') || ' at the limit and NOT moved' else '' end
    || case when v_today > v_now then E'\n⚠️ Told after the pay day.' else '' end);
  return jsonb_build_object('status', 'moved', 'pay_on', p_new_date) || v_res;
end;
$$;

-- "Sent": the company took the money from pay and sent the total. Once per pay day; gives the list
-- agency_flow_sent_days while the money is on the way (not for a company that pays in USDC: that comes out by itself).
-- p_total = the total the page showed; if the list changed since (someone paid, a loan was added) nothing is saved
-- and the answer is 'changed' with the new total.
create or replace function public.agency_mark_sent(p_token text, p_key text, p_sent_on date, p_total numeric, p_ref text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  c app_private.employer_contacts%rowtype;
  e app_private.employers%rowtype;
  p app_private.employer_paydays%rowtype;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_days int := app_private.agency_rule('agency_flow_sent_days', 3, 7);
  v_cap int := app_private.agency_rule('agency_flow_max_total_days', 14, 30);
  v_ref text := nullif(left(btrim(regexp_replace(coalesce(p_ref, ''), '\s+', ' ', 'g')), 80), '');
  v_total numeric;
  v_res jsonb;
begin
  select * into c from app_private.agency_contact(p_token);
  if c.id is null then return jsonb_build_object('status', 'closed'); end if;
  if p_key is null or p_sent_on is null or p_total is null or p_sent_on > v_today or p_sent_on < v_today - 10 then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  if v_days is null or v_cap is null then return jsonb_build_object('status', 'off'); end if;
  select * into e from app_private.employers x where x.id = c.employer_id;
  if e.pay_rail = 'usdc' then return jsonb_build_object('status', 'auto'); end if;
  select x.* into p from app_private.employer_paydays x
   where x.employer_id = c.employer_id and app_private.agency_key(c.token_hash, 'p', x.id::text) = p_key
   for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if p.landed_on is not null or p.no_pay_at is not null then return jsonb_build_object('status', 'closed'); end if;
  if p.sent_at is not null then return jsonb_build_object('status', 'already', 'sent_on', p.sent_on); end if;
  select coalesce(sum(app_private.agency_owed(l)), 0) into v_total
    from app_private.employer_loans el join public.loans l on l.id = el.loan_id
   where el.payday_id = p.id and el.state = 'listed' and app_private.agency_loan_open(l);
  if v_total <= 0 then return jsonb_build_object('status', 'nothing'); end if;
  if abs(p_total - v_total) >= 0.005 then return jsonb_build_object('status', 'changed', 'total', v_total); end if;
  v_res := app_private.agency_move_loans(p.id, null, v_days, 'in_transit', v_cap, c.id, null);
  update app_private.employer_paydays
     set sent_at = now(), sent_on = p_sent_on, sent_ref = v_ref, sent_amount = v_total, sent_by_contact = c.id
   where id = p.id;
  perform app_private.agency_log('sent', e.id, c.id, null, null, p.id, null,
    v_res || jsonb_build_object('amount', v_total, 'sent_on', p_sent_on, 'ref', v_ref));
  perform app_private.agency_team_line('🏢 ' || e.name || ' says it sent $' || to_char(v_total, 'FM999990.00') || ' on ' || to_char(p_sent_on, 'FMDD Mon')
    || coalesce(' (ref ' || v_ref || ')', '') || ' for pay day ' || to_char(coalesce(p.moved_to, p.pay_on), 'FMDD Mon') || '. '
    || (v_res ->> 'moved') || ' due date' || case when (v_res ->> 'moved')::int = 1 then '' else 's' end || ' +' || v_days || ' while it is on the way.'
    || E'\nMark it landed in Admin → Agencies when the money is with us.');
  return jsonb_build_object('status', 'sent', 'amount', v_total) || v_res;
end;
$$;

-- ── 6. The person's side ────────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.agency_clean_code(p_code text)
returns text
language sql
immutable
set search_path to ''
as $$
  select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

-- The company behind a staff code, for this person, or nothing. Wrong codes are counted: 5 an hour.
create or replace function app_private.agency_employer_for_code(p_user uuid, p_code text)
returns app_private.employers
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  e app_private.employers%rowtype;
  v_code text := app_private.agency_clean_code(p_code);
begin
  if (select count(*) from app_private.employer_events ev
       where ev.user_id = p_user and ev.kind = 'code_miss' and ev.created_at > now() - interval '1 hour') >= 5 then
    return null;
  end if;
  select x.* into e from app_private.employers x
   where x.staff_code = v_code and x.active and app_private.agency_employer_open(x.is_test)
     -- A test company takes test people only.
     and (not x.is_test or exists (select 1 from public.users u where u.id = p_user and coalesce(u.is_test, false)));
  if not found then
    perform app_private.agency_log('code_miss', null, null, null, p_user, null, null, null);
    return null;
  end if;
  return e;
end;
$$;

-- {on: false} | {on, state: none|asked|confirmed|declined|left|withdrawn, company, payday_days, consent, loans}.
create or replace function public.my_agency()
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  w record;
begin
  if v_uid is null or not app_private.agency_worker_open(v_uid) then
    return jsonb_build_object('on', false);
  end if;
  perform app_private.agency_sync(null, v_uid);
  select x.id, x.status, x.asked_at, x.payday_days, e.name as company, e.pay_rail into w
    from app_private.employer_workers x
    join app_private.employers e on e.id = x.employer_id
   where x.user_id = v_uid
   order by (x.status in ('asked', 'confirmed')) desc, x.asked_at desc
   limit 1;
  if not found then
    -- Nobody is shown a card that leads nowhere: it appears once there is a company this person could join.
    if not exists (select 1 from app_private.employers e
                    where e.active and app_private.agency_employer_open(e.is_test)
                      and (not e.is_test or exists (select 1 from public.users u where u.id = v_uid and coalesce(u.is_test, false)))) then
      return jsonb_build_object('on', false);
    end if;
    return jsonb_build_object('on', true, 'state', 'none', 'version', app_private.agency_consent_version(false));
  end if;
  return jsonb_build_object(
    'on', true,
    'state', w.status,
    'version', app_private.agency_consent_version(w.pay_rail = 'usdc'),
    'company', w.company,
    'auto', w.pay_rail = 'usdc',
    'payday_days', to_jsonb(w.payday_days),
    'asked_on', (w.asked_at at time zone 'Asia/Manila')::date,
    'consent', (select jsonb_build_object('agreed_at', c.agreed_at, 'wording', c.wording, 'withdrawn_at', c.withdrawn_at)
                  from app_private.employer_pay_consents c where c.worker_id = w.id order by c.agreed_at desc limit 1),
    'loans', (select coalesce(jsonb_agg(jsonb_build_object(
                       'loan_id', el.loan_id,
                       'state', el.state,
                       'reason', el.state_reason,
                       'pay_on', coalesce(p.moved_to, p.pay_on),
                       'planned_pay_on', p.pay_on,
                       'moved', p.moved_to is not null,
                       'sent', p.sent_at is not null,
                       'amount', app_private.agency_owed(l),
                       'due_on', app_private.agency_due_day(l))
                       order by l.due_date), '[]'::jsonb)
                from app_private.employer_loans el
                join public.loans l on l.id = el.loan_id
                left join app_private.employer_paydays p on p.id = el.payday_id
               where el.user_id = v_uid and el.worker_id = w.id and app_private.agency_loan_open(l)));
end;
$$;

-- The company's name and the exact words to agree to, for a staff code. {ok: false} for a wrong code.
create or replace function public.agency_code_check(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  e app_private.employers%rowtype;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not app_private.agency_worker_open(v_uid) then return jsonb_build_object('ok', false, 'off', true); end if;
  e := app_private.agency_employer_for_code(v_uid, p_code);
  if e.id is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'company', e.name, 'auto', e.pay_rail = 'usdc',
    'wording', app_private.agency_consent_wording(e.name, e.pay_rail = 'usdc'), 'version', app_private.agency_consent_version(e.pay_rail = 'usdc'));
end;
$$;

-- "I agree": asks the company to confirm them and stores the consent (time + exact words). {status}:
--   asked | already (they have a live link) | changed (the words changed: show them again) | wrong_code | off
create or replace function public.agency_join(p_code text, p_version text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  e app_private.employers%rowtype;
  v_worker uuid;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not app_private.agency_worker_open(v_uid)
     or exists (select 1 from public.users u where u.id = v_uid and u.user_role::text = 'lender') then
    return jsonb_build_object('status', 'off');
  end if;
  if exists (select 1 from app_private.employer_workers x where x.user_id = v_uid and x.status in ('asked', 'confirmed')) then
    return jsonb_build_object('status', 'already');
  end if;
  e := app_private.agency_employer_for_code(v_uid, p_code);
  if e.id is null then return jsonb_build_object('status', 'wrong_code'); end if;
  if p_version is distinct from app_private.agency_consent_version(e.pay_rail = 'usdc') then
    return jsonb_build_object('status', 'changed', 'wording', app_private.agency_consent_wording(e.name, e.pay_rail = 'usdc'),
      'version', app_private.agency_consent_version(e.pay_rail = 'usdc'));
  end if;
  begin
    insert into app_private.employer_workers (employer_id, user_id) values (e.id, v_uid) returning id into v_worker;
  exception when unique_violation then
    return jsonb_build_object('status', 'already');
  end;
  insert into app_private.employer_pay_consents (worker_id, user_id, employer_id, wording, wording_version)
  values (v_worker, v_uid, e.id, app_private.agency_consent_wording(e.name, e.pay_rail = 'usdc'), app_private.agency_consent_version(e.pay_rail = 'usdc'));
  perform app_private.agency_log('asked', e.id, null, null, v_uid, null, null, null);
  perform app_private.agency_team_line('🏢 ' || app_private.agency_person_name(v_uid) || ' asked ' || e.name
    || ' to confirm them, and agreed that repayments come out of their pay.');
  return jsonb_build_object('status', 'asked');
end;
$$;

-- "Turn this off": no new agency loans, and their open loans come off the lists (they pay them themselves, same date).
create or replace function public.agency_leave()
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
  w app_private.employer_workers%rowtype;
  v_company text;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select x.* into w from app_private.employer_workers x where x.user_id = v_uid and x.status in ('asked', 'confirmed') for update;
  if not found then return jsonb_build_object('status', 'none'); end if;
  select e.name into v_company from app_private.employers e where e.id = w.employer_id;
  perform app_private.agency_end_link(w.id, 'withdrawn', 'consent_off', null, null);
  perform app_private.agency_log('withdrawn', w.employer_id, null, null, v_uid, null, null, null);
  perform app_private.agency_team_line('🏢 ' || app_private.agency_person_name(v_uid) || ' turned off pay-day repayments with ' || v_company
    || '. Their open loans are off the list: they pay us themselves, same date.');
  return jsonb_build_object('status', 'off');
end;
$$;

-- ── 7. The team's side (admins only) ────────────────────────────────────────────────────────────────────────────
create or replace function app_private.agency_admin_only()
returns uuid
language plpgsql
stable
set search_path to ''
as $$
begin
  if auth.uid() is null or not app_private.is_moodeng_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

create or replace function public.admin_agency_board()
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  perform app_private.agency_admin_only();
  perform app_private.agency_sync(null, null);
  return jsonb_build_object(
    'mode', app_private.agency_mode(),
    'today', v_today,
    'rules', jsonb_build_object(
      'move_max_days', app_private.agency_rule('agency_flow_move_max_days', 7, 14),
      'sent_days', app_private.agency_rule('agency_flow_sent_days', 3, 7),
      'max_total_days', app_private.agency_rule('agency_flow_max_total_days', 14, 30),
      'team_max_total_days', app_private.agency_rule('agency_flow_team_max_total_days', 30, 30)),
    'employers', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', e.id, 'name', e.name, 'staff_code', e.staff_code, 'pay_rail', e.pay_rail, 'payday_days', to_jsonb(e.payday_days),
               'is_test', e.is_test, 'active', e.active, 'note', e.note, 'pay_note', e.pay_note, 'created_at', e.created_at,
               'asked', (select count(*) from app_private.employer_workers w where w.employer_id = e.id and w.status = 'asked'),
               'confirmed', (select count(*) from app_private.employer_workers w where w.employer_id = e.id and w.status = 'confirmed'),
               'contacts', (select coalesce(jsonb_agg(jsonb_build_object(
                                     'id', c.id, 'name', c.name, 'email', c.email,
                                     'link', case when c.token_hash is null then 'none' when c.revoked_at is not null then 'off'
                                                  when c.expires_at is not null and c.expires_at <= now() then 'expired' else 'live' end,
                                     'link_made_at', c.link_made_at, 'expires_at', c.expires_at, 'last_seen_at', c.last_seen_at)
                                     order by c.created_at), '[]'::jsonb)
                              from app_private.employer_contacts c where c.employer_id = e.id))
               order by e.active desc, e.name), '[]'::jsonb)
        from app_private.employers e),
    'workers', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', w.id, 'employer_id', w.employer_id, 'employer', e.name, 'user_id', w.user_id,
               'name', app_private.agency_person_name(w.user_id),
               'username', (select u.username from public.users u where u.id = w.user_id),
               'status', w.status, 'asked_at', w.asked_at, 'decided_at', w.decided_at,
               'decided_by', case when w.decided_by_admin is not null then 'team'
                                  else (select c.name from app_private.employer_contacts c where c.id = w.decided_by_contact) end,
               'payday_days', to_jsonb(w.payday_days), 'said_before', to_jsonb(w.worker_payday_days),
               'payday_differs', w.status = 'confirmed' and w.worker_payday_days is not null and w.worker_payday_days <> w.payday_days,
               'consent_at', (select max(c.agreed_at) from app_private.employer_pay_consents c where c.worker_id = w.id),
               'consent_off_at', (select max(c.withdrawn_at) from app_private.employer_pay_consents c where c.worker_id = w.id))
               order by (w.status = 'asked') desc, w.asked_at desc), '[]'::jsonb)
        from app_private.employer_workers w join app_private.employers e on e.id = w.employer_id),
    'paydays', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'employer_id', p.employer_id, 'employer', e.name, 'pay_rail', e.pay_rail,
               'pay_on', p.pay_on, 'moved_to', p.moved_to, 'moved_at', p.moved_at, 'moved_in_time', p.moved_in_time,
               'moved_by', case when p.moved_by_admin is not null then 'team'
                                else (select c.name from app_private.employer_contacts c where c.id = p.moved_by_contact) end,
               'sent_at', p.sent_at, 'sent_on', p.sent_on, 'sent_ref', p.sent_ref, 'sent_amount', p.sent_amount,
               'landed_on', p.landed_on, 'landed_amount', p.landed_amount, 'expected_amount', p.expected_amount, 'landed_note', p.landed_note,
               'no_pay_at', p.no_pay_at, 'no_pay_note', p.no_pay_note,
               'to_take', s.to_take, 'open_count', s.open_count, 'paid_count', s.paid_count, 'last_paid_on', s.last_paid_on,
               -- The late-pay log: days after the planned day that the pay landed (team mark), else how late it is so far.
               'days_late', case when p.landed_on is not null then greatest(p.landed_on - p.pay_on, 0)
                                 when p.no_pay_at is not null then null
                                 when s.open_count = 0 and s.paid_count > 0 then greatest(s.last_paid_on - p.pay_on, 0)
                                 when s.open_count > 0 and v_today > p.pay_on then v_today - p.pay_on end,
               -- yes = the team marked it; paid = nobody marked it but every loan on the list is paid.
               'landed', case when p.no_pay_at is not null then 'no' when p.landed_on is not null then 'yes'
                              when s.open_count = 0 and s.paid_count > 0 then 'paid' else 'not yet' end,
               'rows', s.loan_rows)
               order by p.pay_on desc, e.name), '[]'::jsonb)
        from app_private.employer_paydays p
        join app_private.employers e on e.id = p.employer_id
        cross join lateral (
          select coalesce(sum(app_private.agency_owed(l)) filter (where el.state = 'listed' and app_private.agency_loan_open(l)), 0) as to_take,
                 count(*) filter (where el.state <> 'self' and app_private.agency_loan_open(l)) as open_count,
                 count(*) filter (where el.state <> 'self' and l.repayment_status::text = 'Paid') as paid_count,
                 max((l.repaid_at at time zone 'Asia/Manila')::date) filter (where el.state <> 'self' and l.repayment_status::text = 'Paid') as last_paid_on,
                 coalesce(jsonb_agg(jsonb_build_object(
                   'loan_id', l.id, 'tracking_id', l.tracking_id, 'user_id', el.user_id, 'name', app_private.agency_person_name(el.user_id),
                   'state', el.state, 'reason', el.state_reason, 'amount', app_private.agency_owed(l),
                   'paid', l.repayment_status::text = 'Paid', 'paid_on', (l.repaid_at at time zone 'Asia/Manila')::date,
                   'due_on', app_private.agency_due_day(l),
                   'late', app_private.agency_loan_open(l) and now() >= app_private.loan_past_due_at(l),
                   'vault', l.vault_address is not null)
                   order by app_private.agency_person_name(el.user_id), l.id), '[]'::jsonb) as loan_rows
            from app_private.employer_loans el join public.loans l on l.id = el.loan_id
           where el.payday_id = p.id) s),
    'self_loans', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'loan_id', l.id, 'tracking_id', l.tracking_id, 'user_id', el.user_id, 'name', app_private.agency_person_name(el.user_id),
               'employer', e.name, 'state', el.state, 'reason', el.state_reason, 'pay_on', el.pay_on,
               'amount', app_private.agency_owed(l), 'due_on', app_private.agency_due_day(l))
               order by l.due_date), '[]'::jsonb)
        from app_private.employer_loans el
        join public.loans l on l.id = el.loan_id
        join app_private.employers e on e.id = el.employer_id
       where el.state in ('self', 'not_taken') and app_private.agency_loan_open(l)),
    'moves', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
        from (select m.created_at, m.kind, m.days, m.previous_due_date, m.new_due_date, m.loan_id, l.tracking_id, l.borrower_user_id as user_id,
                     app_private.agency_person_name(l.borrower_user_id) as name, e.name as employer,
                     case when m.by_admin is not null then 'team'
                          else (select c.name from app_private.employer_contacts c where c.id = m.by_contact) end as moved_by
                from app_private.employer_due_moves m
                join public.loans l on l.id = m.loan_id
                left join app_private.employers e on e.id = m.employer_id
               order by m.created_at desc
               limit 200) x),
    'events', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
        from (select ev.created_at, ev.kind, ev.detail, e.name as employer,
                     case when ev.user_id is not null then app_private.agency_person_name(ev.user_id) end as name,
                     case when ev.admin_id is not null then 'team'
                          when ev.contact_id is not null then (select c.name from app_private.employer_contacts c where c.id = ev.contact_id)
                          when ev.user_id is not null then 'the person' end as actor
                from app_private.employer_events ev
                left join app_private.employers e on e.id = ev.employer_id
               where ev.kind <> 'code_miss'
               order by ev.created_at desc
               limit 80) x));
end;
$$;

-- Add a company (p_id null) or change one. A new company gets its staff code here. {id, staff_code}.
create or replace function public.admin_agency_save_employer(
  p_id uuid, p_name text, p_pay_rail text, p_payday_days int[], p_is_test boolean, p_active boolean, p_note text, p_pay_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_admin uuid := app_private.agency_admin_only();
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_days smallint[] := case when p_payday_days is null or coalesce(array_length(p_payday_days, 1), 0) = 0 then null
                            else app_private.agency_clean_days(p_payday_days) end;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  v_pay_note text := nullif(left(btrim(regexp_replace(coalesce(p_pay_note, ''), '\s+', ' ', 'g')), 300), '');
  v_id uuid;
  v_code text;
begin
  if char_length(v_name) not between 2 and 80 or p_pay_rail is null or p_pay_rail not in ('bank', 'wise', 'payoneer', 'usdc', 'other') then
    raise exception 'a company needs a name and how it pays' using errcode = '22023';
  end if;
  if p_id is null then
    insert into app_private.employers (name, staff_code, pay_rail, payday_days, is_test, active, note, pay_note, created_by)
    values (v_name, app_private.agency_new_staff_code(), p_pay_rail, v_days, coalesce(p_is_test, false), coalesce(p_active, true), v_note, v_pay_note, v_admin)
    returning id, staff_code into v_id, v_code;
    perform app_private.agency_log('employer_added', v_id, null, v_admin, null, null, null, jsonb_build_object('name', v_name));
  else
    -- People agreed to the words for how this company pays. To or from USDC would make those words untrue.
    if exists (select 1 from app_private.employers e join app_private.employer_workers x on x.employer_id = e.id
                where e.id = p_id and (e.pay_rail = 'usdc') <> (p_pay_rail = 'usdc') and x.status in ('asked', 'confirmed')) then
      raise exception 'Staff already agreed to how this company pays. Add it again as a new company.' using errcode = '22023';
    end if;
    update app_private.employers
       set name = v_name, pay_rail = p_pay_rail, payday_days = v_days, is_test = coalesce(p_is_test, is_test),
           active = coalesce(p_active, active), note = v_note, pay_note = v_pay_note
     where id = p_id
    returning id, staff_code into v_id, v_code;
    if v_id is null then raise exception 'company not found' using errcode = '22023'; end if;
    perform app_private.agency_log('employer_changed', v_id, null, v_admin, null, null, null, null);
  end if;
  return jsonb_build_object('id', v_id, 'staff_code', v_code);
end;
$$;

-- A contact person and their private link. The link's secret is returned ONCE and never stored.
-- p_contact null = a new person; else a new link for that person (the old one stops working).
create or replace function public.admin_agency_new_link(p_employer uuid, p_contact uuid, p_name text, p_email text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_admin uuid := app_private.agency_admin_only();
  v_token text := app_private.agency_new_token();
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_id uuid;
begin
  if p_contact is null then
    if not exists (select 1 from app_private.employers e where e.id = p_employer) or char_length(v_name) not between 1 and 80 then
      raise exception 'a contact needs a company and a name' using errcode = '22023';
    end if;
    insert into app_private.employer_contacts (employer_id, name, email, token_hash, link_made_at, expires_at, created_by)
    values (p_employer, v_name, v_email, app_private.agency_token_hash(v_token), now(), now() + interval '180 days', v_admin)
    returning id into v_id;
  else
    update app_private.employer_contacts
       set token_hash = app_private.agency_token_hash(v_token), link_made_at = now(), expires_at = now() + interval '180 days', revoked_at = null,
           name = case when char_length(v_name) between 1 and 80 then v_name else name end,
           email = coalesce(v_email, email)
     where id = p_contact
    returning id into v_id;
    if v_id is null then raise exception 'contact not found' using errcode = '22023'; end if;
  end if;
  perform app_private.agency_log('link_made', (select c.employer_id from app_private.employer_contacts c where c.id = v_id), v_id, v_admin, null, null, null, null);
  return jsonb_build_object('contact_id', v_id, 'token', v_token);
end;
$$;

create or replace function public.admin_agency_revoke_link(p_contact uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_admin uuid := app_private.agency_admin_only();
  v_employer uuid;
begin
  update app_private.employer_contacts set revoked_at = now() where id = p_contact and revoked_at is null and token_hash is not null
  returning employer_id into v_employer;
  if v_employer is null then return false; end if;
  perform app_private.agency_log('link_off', v_employer, p_contact, v_admin, null, null, null, null);
  return true;
end;
$$;

-- The team answers for the company (heard by phone or email): confirmed (+ pay days) | declined | left.
create or replace function public.admin_agency_decide_worker(p_worker uuid, p_status text, p_payday_days int[] default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_admin uuid := app_private.agency_admin_only();
  w app_private.employer_workers%rowtype;
  v_days smallint[];
  v_said smallint[];
begin
  if p_status is null or p_status not in ('confirmed', 'declined', 'left') then raise exception 'bad answer' using errcode = '22023'; end if;
  select x.* into w from app_private.employer_workers x where x.id = p_worker for update;
  if not found then raise exception 'not found' using errcode = '22023'; end if;
  if p_status = 'confirmed' then
    if w.status <> 'asked' then return jsonb_build_object('status', 'already', 'now', w.status); end if;
    v_days := app_private.agency_clean_days(p_payday_days);
    select u.payday_days into v_said from public.users u where u.id = w.user_id;
    update app_private.employer_workers
       set status = 'confirmed', decided_at = now(), decided_by_admin = v_admin, decided_by_contact = null, payday_days = v_days, worker_payday_days = v_said
     where id = w.id;
    update public.users set payday_days = v_days, payday_days_at = now() where id = w.user_id;
    perform app_private.agency_log('confirmed', w.employer_id, null, v_admin, w.user_id, null, null,
      jsonb_build_object('payday_days', to_jsonb(v_days), 'said_before', to_jsonb(v_said)));
  elsif p_status = 'declined' then
    if w.status <> 'asked' then return jsonb_build_object('status', 'already', 'now', w.status); end if;
    perform app_private.agency_end_link(w.id, 'declined', 'left', null, v_admin);
    perform app_private.agency_log('declined', w.employer_id, null, v_admin, w.user_id, null, null, null);
  else
    if w.status <> 'confirmed' then return jsonb_build_object('status', 'already', 'now', w.status); end if;
    perform app_private.agency_end_link(w.id, 'left', 'left', null, v_admin);
    perform app_private.agency_log('left', w.employer_id, null, v_admin, w.user_id, null, null, null);
  end if;
  return jsonb_build_object('status', p_status);
end;
$$;

-- The team moves a pay day (the company told us by phone, or needs more than its own 7 days). Loans already late
-- stay late; nothing goes past agency_flow_team_max_total_days from a loan's first due day.
create or replace function public.admin_agency_move_payday(p_payday uuid, p_new_date date, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_admin uuid := app_private.agency_admin_only();
  p app_private.employer_paydays%rowtype;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_cap int := app_private.agency_rule('agency_flow_team_max_total_days', 30, 30);
  v_now date;
  v_res jsonb;
begin
  if p_new_date is null then raise exception 'bad answer' using errcode = '22023'; end if;
  if v_cap is null then return jsonb_build_object('status', 'off'); end if;
  select x.* into p from app_private.employer_paydays x where x.id = p_payday for update;
  if not found then raise exception 'not found' using errcode = '22023'; end if;
  if p.landed_on is not null or p.no_pay_at is not null then return jsonb_build_object('status', 'closed'); end if;
  v_now := coalesce(p.moved_to, p.pay_on);
  if p_new_date <= v_now or p_new_date - p.pay_on > 30 then
    return jsonb_build_object('status', 'too_far', 'from', v_now + 1, 'to', p.pay_on + 30);
  end if;
  v_res := app_private.agency_move_loans(p.id, p_new_date, null, 'team', v_cap, null, v_admin);
  update app_private.employer_paydays
     set moved_to = p_new_date, moved_at = now(), moved_by_admin = v_admin, moved_by_contact = null, moved_in_time = v_today <= v_now
   where id = p.id;
  perform app_private.agency_log('pay_late', p.employer_id, null, v_admin, null, p.id, null,
    v_res || jsonb_build_object('from', v_now, 'to', p_new_date, 'in_time', v_today <= v_now, 'note', nullif(left(btrim(coalesce(p_note, '')), 300), '')));
  return jsonb_build_object('status', 'moved', 'pay_on', p_new_date) || v_res;
end;
$$;

-- The pay (or the company's transfer) landed: the day, what arrived, and how it compares with the list.
-- {status: landed, expected, received, diff, match: matched | short | over | none}. Marks nothing as paid:
-- a loan is paid only by its own payment, recorded the usual way.
create or replace function public.admin_agency_landed(p_payday uuid, p_landed_on date, p_amount numeric default null, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_admin uuid := app_private.agency_admin_only();
  p app_private.employer_paydays%rowtype;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_expected numeric;
begin
  if p_landed_on is null or p_landed_on > v_today or (p_amount is not null and (p_amount < 0 or p_amount <> round(p_amount, 2))) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  select x.* into p from app_private.employer_paydays x where x.id = p_payday for update;
  if not found then raise exception 'not found' using errcode = '22023'; end if;
  -- The pay came after all: the people the "pay did not come" mark took off the list are on it again
  -- (not the ones the company itself said it could not take).
  if p.no_pay_at is not null then
    update app_private.employer_loans
       set state = 'listed', state_reason = null, state_at = now(), state_by_admin = v_admin
     where payday_id = p.id and state = 'not_taken' and state_reason = 'no_pay'
       and state_by_admin is not null and state_by_contact is null;
  end if;
  -- Expected = what the company said it sent, else what the list asks for now.
  select coalesce(p.sent_amount, coalesce(sum(app_private.agency_owed(l)), 0)) into v_expected
    from app_private.employer_loans el join public.loans l on l.id = el.loan_id
   where el.payday_id = p.id and el.state = 'listed' and app_private.agency_loan_open(l);
  update app_private.employer_paydays
     set landed_on = p_landed_on, landed_amount = p_amount, expected_amount = v_expected,
         landed_note = nullif(left(btrim(coalesce(p_note, '')), 300), ''), landed_at = now(), landed_by = v_admin,
         no_pay_at = null, no_pay_by = null, no_pay_note = null
   where id = p.id;
  perform app_private.agency_log('landed', p.employer_id, null, v_admin, null, p.id, null,
    jsonb_build_object('landed_on', p_landed_on, 'received', p_amount, 'expected', v_expected, 'days_late', greatest(p_landed_on - p.pay_on, 0)));
  return jsonb_build_object('status', 'landed', 'expected', v_expected, 'received', p_amount,
    'diff', case when p_amount is not null then round(p_amount - v_expected, 2) end,
    'match', case when p_amount is null then 'none' when abs(p_amount - v_expected) < 0.005 then 'matched'
                  when p_amount < v_expected then 'short' else 'over' end,
    'days_late', greatest(p_landed_on - p.pay_on, 0));
end;
$$;

-- The pay never landed. The loans stay with the people, on their dates: everyone still on the list now pays by
-- themselves ('not_taken', reason 'no_pay'), so their card stops saying "comes out of your pay" at once.
create or replace function public.admin_agency_no_pay(p_payday uuid, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_admin uuid := app_private.agency_admin_only();
  v_employer uuid;
begin
  update app_private.employer_paydays
     set no_pay_at = now(), no_pay_by = v_admin, no_pay_note = nullif(left(btrim(coalesce(p_note, '')), 300), '')
   where id = p_payday and landed_on is null
  returning employer_id into v_employer;
  if v_employer is null then return jsonb_build_object('status', 'closed'); end if;
  update app_private.employer_loans
     set state = 'not_taken', state_reason = 'no_pay', state_at = now(), state_by_contact = null, state_by_admin = v_admin
   where payday_id = p_payday and state = 'listed';
  perform app_private.agency_log('no_pay', v_employer, null, v_admin, null, p_payday, null, null);
  return jsonb_build_object('status', 'no_pay');
end;
$$;

-- ── 8. Who may call what ────────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  f text;
  v_private text[] := array[
    'app_private.agency_mode()', 'app_private.agency_employer_open(boolean)', 'app_private.agency_worker_open(uuid)',
    'app_private.agency_rule(text, integer, integer)', 'app_private.agency_consent_version(boolean)', 'app_private.agency_consent_wording(text, boolean)',
    'app_private.agency_clean_days(integer[])', 'app_private.agency_payday_before(smallint[], date, date)',
    'app_private.agency_due_day(public.loans)', 'app_private.agency_owed(public.loans)', 'app_private.agency_loan_open(public.loans)',
    'app_private.agency_person_name(uuid)', 'app_private.agency_days_label(smallint[])', 'app_private.agency_new_token()',
    'app_private.agency_token_hash(text)', 'app_private.agency_new_staff_code()', 'app_private.agency_key(text, text, text)',
    'app_private.agency_contact(text)', 'app_private.agency_log(text, uuid, uuid, uuid, uuid, uuid, uuid, jsonb)',
    'app_private.agency_team_line(text)', 'app_private.agency_sync(uuid, uuid)',
    'app_private.agency_move_loans(uuid, date, integer, text, integer, uuid, uuid)',
    'app_private.agency_end_link(uuid, text, text, uuid, uuid)', 'app_private.agency_payday_rows(uuid, text)',
    'app_private.agency_clean_code(text)', 'app_private.agency_employer_for_code(uuid, text)', 'app_private.agency_admin_only()'];
  v_link text[] := array[
    'public.agency_page(text)', 'public.agency_confirm_staff(text, text, boolean, integer[])', 'public.agency_staff_left(text, text)',
    'public.agency_row_state(text, text, boolean, text)', 'public.agency_pay_late(text, text, date)',
    'public.agency_mark_sent(text, text, date, numeric, text)'];
  v_signed_in text[] := array[
    'public.my_agency()', 'public.agency_code_check(text)', 'public.agency_join(text, text)', 'public.agency_leave()',
    'public.admin_agency_board()', 'public.admin_agency_save_employer(uuid, text, text, integer[], boolean, boolean, text, text)',
    'public.admin_agency_new_link(uuid, uuid, text, text)', 'public.admin_agency_revoke_link(uuid)',
    'public.admin_agency_decide_worker(uuid, text, integer[])', 'public.admin_agency_move_payday(uuid, date, text)',
    'public.admin_agency_landed(uuid, date, numeric, text)', 'public.admin_agency_no_pay(uuid, text)'];
  v_anon boolean := exists (select 1 from pg_roles where rolname = 'anon');
  v_auth boolean := exists (select 1 from pg_roles where rolname = 'authenticated');
begin
  foreach f in array v_private || v_link || v_signed_in loop
    execute format('revoke all on function %s from public', f);
    if v_anon then execute format('revoke all on function %s from anon', f); end if;
    if v_auth then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  -- The company's page needs no sign-in: the private link is the key.
  foreach f in array v_link loop
    if v_anon then execute format('grant execute on function %s to anon', f); end if;
    if v_auth then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
  foreach f in array v_signed_in loop
    if v_auth then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;

reset lock_timeout;
