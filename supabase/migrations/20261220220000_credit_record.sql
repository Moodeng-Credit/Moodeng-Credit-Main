-- Credit record (George + Emma, 2026-12-20). Design: docs/CREDIT_RECORD.md (landing PR 2414).
--
-- A page that shows how a worker repays her Moodeng loans. She chooses who sees it: she turns sharing on
-- herself and sends the link (moodeng.app/r/7KQ2-M4XD). It is Moodeng's own record: not a credit score, and
-- nothing is reported to a credit bureau.
--
-- Switch: telegram_bot_settings.credit_record
--   'off'  (default) nothing shows in the app, nobody can share, and every link answers "nothing here".
--   'test' only accounts with users.is_test = true (their card, their links).
--   'on'   everyone.
--
-- THE NUMBERS: ONE RULE (George, 2026-12-20: "Yes, both")
--   Loans that count: funded (loan_status 'Lent'), not loans.is_test, no loans.refunded_at.
--   on_time   app_private.is_loan_repaid_on_time(loan): paid in full before the end of the due day; a
--             two-payment loan never missed a part. The strict rule. No grace hours, no 3 days.
--   late      paid in full, but not on time. "days" = whole calendar days after the date in the loan's own
--             time zone, never 0 (due 15 Nov, paid 16 Nov 00:40 = 1 day).
--   open      not paid in full and the next payment's deadline has not passed.
--   overdue   not paid in full, 1 to 30 days past the date. Its own line on the page ("Overdue now").
--   not_paid  not paid in full, more than 30 days past the date (the same point as the vault write-off).
--             If it is paid later it becomes "late" with the real number of days.
--   Every number comes from app_private.credit_record_loans(). The app never works out "on time" itself.
--
-- WHAT THE SHARED PAGE MAY SHOW: only what public.credit_record_by_code() returns. Never a user id, a
-- username, an amount, a reason, pay, papers, a lender or a limit. The name comes from the passed ID check
-- only (public.kyc_identities), never from the username or display name.
--
-- "Payslip checked" is always false here: the payslip path (PR 2400) is not live. The key is in the answer
-- so the page does not change shape when it is.
--
-- ROLLBACK: drop function public.credit_record_by_code(text), public.my_credit_record(),
--   public.credit_record_share_on(boolean, boolean, text, text), public.credit_record_share_set(boolean, boolean, text),
--   public.credit_record_share_off(), and the app_private.credit_record_* functions; drop table
--   public.credit_record_shares; delete from public.telegram_bot_settings where key = 'credit_record'.

insert into public.telegram_bot_settings (key, value) values ('credit_record', 'off')
on conflict (key) do nothing;

-- ── 1. The share link: its own table ──────────────────────────────────────────────────────────────────────
-- One row per link. At most one live link per person; turning it off and sharing again makes a new code, so
-- an old link stays dead. Nobody reads or writes this table directly: only the functions below.
create table if not exists public.credit_record_shares (
   id uuid primary key default gen_random_uuid(),
   user_id uuid not null references public.users (id) on delete cascade,
   code text not null,
   created_at timestamptz not null default now(),
   turned_off_at timestamptz,
   show_full_name boolean not null default false,
   show_job boolean not null default false,
   job text,
   consent_at timestamptz not null default now(),
   consent_version text not null,
   constraint credit_record_shares_code_shape check (code ~ '^[2-9A-HJ-NP-Z]{8}$'),
   constraint credit_record_shares_job_known check (job is null or job in ('va', 'call_center', 'bpo', 'freelancer', 'employee')),
   constraint credit_record_shares_job_needed check (not show_job or job is not null)
);
create unique index if not exists credit_record_shares_code_key on public.credit_record_shares (code);
create unique index if not exists credit_record_shares_one_live on public.credit_record_shares (user_id) where turned_off_at is null;
create index if not exists credit_record_shares_user_idx on public.credit_record_shares (user_id, created_at desc);

comment on table public.credit_record_shares is
   'Credit record share links. No direct access: public.credit_record_by_code() (anyone) and my_credit_record() / credit_record_share_*() (the owner).';
comment on column public.credit_record_shares.code is 'Random, 8 of 23456789ABCDEFGHJKLMNPQRSTUVWXYZ. Shown as XXXX-XXXX.';
comment on column public.credit_record_shares.turned_off_at is 'Set when she turns the link off. A turned-off link never comes back.';
comment on column public.credit_record_shares.job is 'Her own pick from a fixed list (no free text, so no employer name). Shown only while show_job is true.';
comment on column public.credit_record_shares.consent_at is 'When she turned sharing on herself, on the sharing screen.';
comment on column public.credit_record_shares.consent_version is 'Which wording of "what shows" she read (app_private.credit_record_consent_version()).';

alter table public.credit_record_shares enable row level security;
revoke all on table public.credit_record_shares from public;
do $$ begin
   if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke all on table public.credit_record_shares from anon';
   end if;
   if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute 'revoke all on table public.credit_record_shares from authenticated';
   end if;
end $$;

-- ── 2. The switch ─────────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.credit_record_mode()
returns text
language sql
stable
set search_path to ''
as $$
   select case v when 'on' then 'on' when 'test' then 'test' else 'off' end
   from (
      select coalesce(
         (select lower(btrim(replace(s.value, '"', ''))) from public.telegram_bot_settings s where s.key = 'credit_record'),
         'off') as v
   ) x;
$$;

create or replace function app_private.credit_record_open_for(p_user uuid)
returns boolean
language sql
stable
set search_path to ''
as $$
   select case app_private.credit_record_mode()
      when 'on' then p_user is not null
      when 'test' then coalesce((select u.is_test from public.users u where u.id = p_user), false)
      else false
   end;
$$;

-- The wording of "what shows" on the sharing screen. Change it when those words change: a share made from an
-- older screen is refused, so nobody agrees to words they did not read.
create or replace function app_private.credit_record_consent_version()
returns text
language sql
immutable
set search_path to ''
as $$
   select '2026-12-20';
$$;

-- ── 3. The numbers ────────────────────────────────────────────────────────────────────────────────────────
-- Two-payment loans: how many days after its date the late part was paid. Null when no part was late or the
-- schedule cannot be read.
create or replace function app_private.credit_record_part_days(p_loan public.loans, p_zone text)
returns integer
language plpgsql
stable
set search_path to ''
as $$
declare
   v_due date;
begin
   if p_loan.repayment_schedule_late_at is null
      or p_loan.repayment_schedule is null
      or jsonb_typeof(p_loan.repayment_schedule) <> 'array' then
      return null;
   end if;
   select max((part ->> 'due')::date) into v_due
     from jsonb_array_elements(p_loan.repayment_schedule) part
    where app_private.loan_day_end((part ->> 'due')::date, p_loan.due_timezone) <= p_loan.repayment_schedule_late_at;
   if v_due is null then
      return null;
   end if;
   return (p_loan.repayment_schedule_late_at at time zone p_zone)::date - v_due;
exception when others then
   return null;
end;
$$;

-- One row per loan that counts. p_now is a parameter so the rule can be tested at a fixed moment; the
-- functions people can call always pass now().
--   kind       on_time | late | open | overdue | not_paid
--   paid_day   the day it was paid, in the loan's zone (on_time, late); null otherwise
--   days       late: days after the date; overdue / not_paid: days past the date; null otherwise
--   paid_at    when it was paid (the order of the stamps); null otherwise
--   funded_at  when the loan was funded
create or replace function app_private.credit_record_loans(p_user uuid, p_now timestamptz default now())
returns table (kind text, paid_day date, days integer, paid_at timestamptz, funded_at timestamptz)
language sql
stable
set search_path to ''
as $$
   with counted as (
      select l as loan,
             case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end as zone,
             coalesce(app_private.is_loan_fully_repaid(l), false) as repaid,
             coalesce(app_private.is_loan_repaid_on_time(l), false) as on_time,
             app_private.loan_past_due_at(l) as deadline,
             coalesce(l.repaid_at, l.updated_at) as paid_at
        from public.loans l
       where l.borrower_user_id = p_user
         and l.loan_status::text = 'Lent'
         and not coalesce(l.is_test, false)
         and l.refunded_at is null
   ), dated as (
      select c.*,
             -- The day it was due: the calendar day that ends at the deadline, in the loan's zone.
             ((c.deadline - interval '1 second') at time zone c.zone)::date as due_day,
             (c.paid_at at time zone c.zone)::date as paid_day,
             (p_now at time zone c.zone)::date as today
        from counted c
   )
   select case
             when d.repaid and d.on_time then 'on_time'
             when d.repaid then 'late'
             when p_now < d.deadline then 'open'
             when d.today - d.due_day > 30 then 'not_paid'
             else 'overdue'
          end,
          case when d.repaid then d.paid_day end,
          case
             when d.repaid and d.on_time then null
             when d.repaid then greatest(1, d.paid_day - d.due_day, coalesce(app_private.credit_record_part_days(d.loan, d.zone), 0))
             when p_now < d.deadline then null
             else greatest(1, d.today - d.due_day)
          end,
          case when d.repaid then d.paid_at end,
          coalesce((d.loan).funded_at, (d.loan).created_at)
     from dated d;
$$;

-- The numbers and stamps, as the page shows them. The same answer feeds "My record" and the shared page.
create or replace function app_private.credit_record_numbers(p_user uuid, p_now timestamptz default now())
returns jsonb
language sql
stable
set search_path to ''
as $$
   select jsonb_build_object(
      'loans_repaid', count(*) filter (where r.kind in ('on_time', 'late')),
      'on_time', count(*) filter (where r.kind = 'on_time'),
      'late', count(*) filter (where r.kind = 'late'),
      'not_paid', count(*) filter (where r.kind = 'not_paid'),
      'open_now', count(*) filter (where r.kind = 'open'),
      'overdue_now', count(*) filter (where r.kind = 'overdue'),
      'late_days', coalesce(jsonb_agg(r.days order by r.paid_at) filter (where r.kind = 'late'), '[]'::jsonb),
      'overdue_days', coalesce(jsonb_agg(r.days order by r.days desc) filter (where r.kind = 'overdue'), '[]'::jsonb),
      -- One stamp per repaid loan, oldest first, newest last.
      'stamps', coalesce(
         jsonb_agg(
            case when r.kind = 'late'
               then jsonb_build_object('kind', 'late', 'day', r.paid_day, 'days_late', r.days)
               else jsonb_build_object('kind', 'on_time', 'day', r.paid_day)
            end
            order by r.paid_at, r.paid_day
         ) filter (where r.kind in ('on_time', 'late')),
         '[]'::jsonb),
      -- "Building since": the month of the first funded loan (Manila).
      'building_since', to_char(min(r.funded_at) at time zone 'Asia/Manila', 'YYYY-MM')
   )
   from app_private.credit_record_loans(p_user, p_now) r;
$$;

-- ── 4. Who she is on the page ─────────────────────────────────────────────────────────────────────────────
-- The name from the passed ID check, and nothing else. No row = no checked name = the record cannot be shared.
create or replace function app_private.credit_record_person(p_user uuid)
returns table (first_name text, last_name text)
language sql
stable
set search_path to ''
as $$
   select case when f = upper(f) then initcap(lower(f)) else f end,
          case when l = upper(l) then initcap(lower(l)) else l end
     from (
        select regexp_replace(btrim(k.first_name), '\s+', ' ', 'g') as f,
               regexp_replace(btrim(k.last_name), '\s+', ' ', 'g') as l,
               k.session_created_at, k.fetched_at
          from public.kyc_identities k
          join public.users u on u.id = k.user_id
         where k.user_id = p_user
           and k.session_status = 'Approved'
           and u.is_didit::text = 'ACTIVE'
           and u.blocked_for_good_at is null
           and nullif(btrim(k.first_name), '') is not null
           and nullif(btrim(k.last_name), '') is not null
     ) x
    order by x.session_created_at desc nulls last, x.fetched_at desc nulls last
    limit 1;
$$;

create or replace function app_private.credit_record_job_label(p_job text)
returns text
language sql
immutable
set search_path to ''
as $$
   select case p_job
      when 'va' then 'Virtual assistant'
      when 'call_center' then 'Call center agent'
      when 'bpo' then 'BPO worker'
      when 'freelancer' then 'Freelancer'
      when 'employee' then 'Employee'
   end;
$$;

create or replace function app_private.credit_record_new_code()
returns text
language plpgsql
volatile
set search_path to ''
as $$
declare
   v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
   v_raw bytea;
   v_code text;
   v_i integer;
begin
   loop
      -- gen_random_uuid() is strong randomness. Bytes 6 and 8 carry the UUID's fixed bits, so they are skipped.
      v_raw := uuid_send(gen_random_uuid());
      v_code := '';
      foreach v_i in array array[0, 1, 2, 3, 4, 5, 10, 11] loop
         v_code := v_code || substr(v_alphabet, (get_byte(v_raw, v_i) & 31) + 1, 1);
      end loop;
      exit when not exists (select 1 from public.credit_record_shares s where s.code = v_code);
   end loop;
   return v_code;
end;
$$;

-- The share row as its owner sees it.
create or replace function app_private.credit_record_share_json(p_share public.credit_record_shares)
returns jsonb
language sql
stable
set search_path to ''
as $$
   select jsonb_build_object(
      'code', left(p_share.code, 4) || '-' || right(p_share.code, 4),
      'show_full_name', p_share.show_full_name,
      'show_job', p_share.show_job,
      'job', p_share.job,
      'created_on', (p_share.created_at at time zone 'Asia/Manila')::date
   );
$$;

-- ── 5. The shared page: the one function anyone can call ──────────────────────────────────────────────────
-- Takes the code. Returns only the fields of the page, or null. Null is the same for an unknown code, a
-- turned-off link, the switch being off and a person whose ID check no longer stands.
create or replace function public.credit_record_by_code(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
   v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
   v_mode text := app_private.credit_record_mode();
   v_share public.credit_record_shares;
   v_first text;
   v_last text;
begin
   if v_mode = 'off' or v_code !~ '^[2-9A-HJ-NP-Z]{8}$' then
      return null;
   end if;
   select s.* into v_share
     from public.credit_record_shares s
    where s.code = v_code and s.turned_off_at is null;
   if not found or not app_private.credit_record_open_for(v_share.user_id) then
      return null;
   end if;
   select p.first_name, p.last_name into v_first, v_last from app_private.credit_record_person(v_share.user_id) p;
   if v_first is null then
      return null;
   end if;
   return app_private.credit_record_numbers(v_share.user_id)
      || jsonb_build_object(
            'name', case when v_share.show_full_name then v_first || ' ' || v_last else v_first || ' ' || left(v_last, 1) || '.' end,
            'first_name', v_first,
            'id_verified', true,
            'payslip_checked', false,
            'job', case when v_share.show_job then app_private.credit_record_job_label(v_share.job) end,
            'shared_on', (v_share.created_at at time zone 'Asia/Manila')::date,
            'code', left(v_share.code, 4) || '-' || right(v_share.code, 4),
            'as_of', (now() at time zone 'Asia/Manila')::date
         );
end;
$$;

-- ── 6. "My record" in the app ─────────────────────────────────────────────────────────────────────────────
create or replace function public.my_credit_record()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
   v_user uuid := auth.uid();
   v_numbers jsonb;
   v_first text;
   v_last text;
   v_share public.credit_record_shares;
   v_why text;
begin
   if v_user is null or not app_private.credit_record_open_for(v_user) then
      return jsonb_build_object('on', false);
   end if;
   v_numbers := app_private.credit_record_numbers(v_user);
   select p.first_name, p.last_name into v_first, v_last from app_private.credit_record_person(v_user) p;
   select s.* into v_share from public.credit_record_shares s where s.user_id = v_user and s.turned_off_at is null;
   v_why := case
      when (v_numbers ->> 'loans_repaid')::int = 0 then 'no_repayment'
      when v_first is null then 'no_id'
   end;
   return jsonb_build_object(
      'on', true,
      'record', v_numbers,
      'first_name', v_first,
      'name_short', case when v_first is not null then v_first || ' ' || left(v_last, 1) || '.' end,
      'name_full', case when v_first is not null then v_first || ' ' || v_last end,
      'id_verified', v_first is not null,
      'payslip_checked', false,
      'can_share', v_why is null,
      'why_not', v_why,
      'consent_version', app_private.credit_record_consent_version(),
      'share', case when v_share.id is not null then app_private.credit_record_share_json(v_share) end
   );
end;
$$;

-- Turn sharing on. This is the consent: she does it herself, on the sharing screen, after reading what shows.
-- Already on = the switches are saved and the same link comes back.
create or replace function public.credit_record_share_on(p_show_full_name boolean, p_show_job boolean, p_job text, p_version text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
   v_user uuid := auth.uid();
   v_share public.credit_record_shares;
   v_show_job boolean := coalesce(p_show_job, false);
   v_job text := nullif(btrim(coalesce(p_job, '')), '');
begin
   if v_user is null then
      raise exception 'not signed in' using errcode = '42501';
   end if;
   if not app_private.credit_record_open_for(v_user) then
      return jsonb_build_object('ok', false, 'reason', 'off');
   end if;
   if p_version is distinct from app_private.credit_record_consent_version() then
      return jsonb_build_object('ok', false, 'reason', 'old_version', 'version', app_private.credit_record_consent_version());
   end if;
   if v_job is not null and app_private.credit_record_job_label(v_job) is null then
      return jsonb_build_object('ok', false, 'reason', 'job');
   end if;
   if v_show_job and v_job is null then
      return jsonb_build_object('ok', false, 'reason', 'job');
   end if;
   if not exists (select 1 from app_private.credit_record_person(v_user)) then
      return jsonb_build_object('ok', false, 'reason', 'no_id');
   end if;
   -- Sharing is off until the first repayment.
   if not exists (select 1 from app_private.credit_record_loans(v_user) r where r.kind in ('on_time', 'late')) then
      return jsonb_build_object('ok', false, 'reason', 'no_repayment');
   end if;

   -- One at a time per person, so two taps cannot make two links.
   perform pg_advisory_xact_lock(hashtextextended('credit_record_share:' || v_user::text, 0));
   select s.* into v_share from public.credit_record_shares s where s.user_id = v_user and s.turned_off_at is null;
   if found then
      update public.credit_record_shares s
         set show_full_name = coalesce(p_show_full_name, false), show_job = v_show_job, job = coalesce(v_job, s.job)
       where s.id = v_share.id
       returning s.* into v_share;
      return jsonb_build_object('ok', true, 'share', app_private.credit_record_share_json(v_share));
   end if;
   if (select count(*) from public.credit_record_shares s where s.user_id = v_user and s.created_at > now() - interval '24 hours') >= 10 then
      return jsonb_build_object('ok', false, 'reason', 'too_many');
   end if;
   insert into public.credit_record_shares (user_id, code, show_full_name, show_job, job, consent_version)
   values (v_user, app_private.credit_record_new_code(), coalesce(p_show_full_name, false), v_show_job, v_job, p_version)
   returning * into v_share;
   return jsonb_build_object('ok', true, 'share', app_private.credit_record_share_json(v_share));
end;
$$;

-- Change the two switches of the live link. Never makes a link.
create or replace function public.credit_record_share_set(p_show_full_name boolean, p_show_job boolean, p_job text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
   v_user uuid := auth.uid();
   v_share public.credit_record_shares;
   v_show_job boolean := coalesce(p_show_job, false);
   v_job text := nullif(btrim(coalesce(p_job, '')), '');
begin
   if v_user is null then
      raise exception 'not signed in' using errcode = '42501';
   end if;
   if not app_private.credit_record_open_for(v_user) then
      return jsonb_build_object('ok', false, 'reason', 'off');
   end if;
   if v_job is not null and app_private.credit_record_job_label(v_job) is null then
      return jsonb_build_object('ok', false, 'reason', 'job');
   end if;
   update public.credit_record_shares s
      set show_full_name = coalesce(p_show_full_name, false), show_job = v_show_job, job = coalesce(v_job, s.job)
    where s.user_id = v_user and s.turned_off_at is null
      and (not v_show_job or coalesce(v_job, s.job) is not null)
    returning s.* into v_share;
   if not found then
      if exists (select 1 from public.credit_record_shares s where s.user_id = v_user and s.turned_off_at is null) then
         return jsonb_build_object('ok', false, 'reason', 'job');
      end if;
      return jsonb_build_object('ok', false, 'reason', 'no_link');
   end if;
   return jsonb_build_object('ok', true, 'share', app_private.credit_record_share_json(v_share));
end;
$$;

-- Turn the link off. Works whatever the switch says: she can always take her page down.
create or replace function public.credit_record_share_off()
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
   v_user uuid := auth.uid();
begin
   if v_user is null then
      raise exception 'not signed in' using errcode = '42501';
   end if;
   update public.credit_record_shares s
      set turned_off_at = now()
    where s.user_id = v_user and s.turned_off_at is null;
   return jsonb_build_object('ok', true);
end;
$$;

-- ── 7. Who may call what ──────────────────────────────────────────────────────────────────────────────────
revoke all on function app_private.credit_record_mode() from public;
revoke all on function app_private.credit_record_open_for(uuid) from public;
revoke all on function app_private.credit_record_consent_version() from public;
revoke all on function app_private.credit_record_part_days(public.loans, text) from public;
revoke all on function app_private.credit_record_loans(uuid, timestamptz) from public;
revoke all on function app_private.credit_record_numbers(uuid, timestamptz) from public;
revoke all on function app_private.credit_record_person(uuid) from public;
revoke all on function app_private.credit_record_job_label(text) from public;
revoke all on function app_private.credit_record_new_code() from public;
revoke all on function app_private.credit_record_share_json(public.credit_record_shares) from public;

revoke all on function public.credit_record_by_code(text) from public;
revoke all on function public.my_credit_record() from public;
revoke all on function public.credit_record_share_on(boolean, boolean, text, text) from public;
revoke all on function public.credit_record_share_set(boolean, boolean, text) from public;
revoke all on function public.credit_record_share_off() from public;
do $$ begin
   if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke all on function public.my_credit_record() from anon';
      execute 'revoke all on function public.credit_record_share_on(boolean, boolean, text, text) from anon';
      execute 'revoke all on function public.credit_record_share_set(boolean, boolean, text) from anon';
      execute 'revoke all on function public.credit_record_share_off() from anon';
      execute 'grant execute on function public.credit_record_by_code(text) to anon';
   end if;
   if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute 'grant execute on function public.credit_record_by_code(text) to authenticated';
      execute 'grant execute on function public.my_credit_record() to authenticated';
      execute 'grant execute on function public.credit_record_share_on(boolean, boolean, text, text) to authenticated';
      execute 'grant execute on function public.credit_record_share_set(boolean, boolean, text) to authenticated';
      execute 'grant execute on function public.credit_record_share_off() to authenticated';
   end if;
end $$;
