-- Stand-ins for move_due_date.test.sql, on top of reminder_answers.test.sql's. The loan columns and the functions below
-- are the LIVE definitions (pg_get_functiondef on the live project, 2026-12-20): the day-end rule, the on-time rule, the
-- number rule, paydays and the trigger that clears old reminders when a due date moves. Made-up data only.
alter table public.loans
  add column market text, add column refunded_at timestamptz, add column offplatform_settled_at timestamptz,
  add column repayment_plan_note text, add column repaid_at timestamptz, add column updated_at timestamptz,
  add column repayment_schedule_late_at timestamptz, add column vault_address text, add column tracking_id text,
  add column lender_user_id uuid, add column funded_at timestamptz, add column created_at timestamptz not null default now();
alter table public.users add column payday_days smallint[];
create table public.pre_screenings (user_id uuid, intake jsonb, created_at timestamptz default now());
create table public.loan_notifications (loan_id uuid, notification_type text);

CREATE OR REPLACE FUNCTION app_private.is_usable_timezone(p_zone text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  if p_zone is null
     or p_zone ~* '^(utc|gmt|etc/|zulu|universal|uct|posix|right/|factory|localtime|systemv/)'
     or p_zone !~ '^[A-Za-z]+/[A-Za-z0-9_+\-/]+$' then
    return false;
  end if;
  perform now() at time zone p_zone;
  return true;
exception when others then
  return false;
end;
$function$;

CREATE OR REPLACE FUNCTION app_private.loan_day_end(p_day date, p_zone text)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select (p_day + 1)::timestamp
    at time zone (case when app_private.is_usable_timezone(p_zone) then p_zone else 'Asia/Manila' end);
$function$;

CREATE OR REPLACE FUNCTION app_private.loan_next_part_due_at(p_loan loans, p_repaid numeric)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  part jsonb;
  cumulative numeric := 0;
BEGIN
  IF p_loan.repayment_schedule IS NULL OR jsonb_typeof(p_loan.repayment_schedule) <> 'array' THEN
    RETURN NULL;
  END IF;
  FOR part IN SELECT value FROM jsonb_array_elements(p_loan.repayment_schedule) LOOP
    cumulative := cumulative + coalesce((part ->> 'amount')::numeric, 0);
    IF coalesce(p_repaid, 0) + 0.005 < cumulative THEN
      RETURN app_private.loan_day_end((part ->> 'due')::date, p_loan.due_timezone);
    END IF;
  END LOOP;
  RETURN NULL;
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION app_private.loan_past_due_at(p_loan loans)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(
    app_private.loan_next_part_due_at(p_loan, p_loan.repaid_amount),
    app_private.loan_day_end((p_loan.due_date at time zone 'UTC')::date, p_loan.due_timezone)
  );
$function$;

CREATE OR REPLACE FUNCTION app_private.is_loan_fully_repaid(p_loan loans)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select p_loan.repayment_status::text = 'Paid'
    and p_loan.refunded_at is null
    and not coalesce(p_loan.is_test, false)
    and case
          when coalesce(p_loan.total_repayment_amount, 0) > 0 then coalesce(p_loan.repaid_amount, 0) >= p_loan.total_repayment_amount
          else coalesce(p_loan.repaid_amount, 0) > 0
        end;
$function$;

CREATE OR REPLACE FUNCTION app_private.is_loan_repaid_on_time(p_loan loans)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select app_private.is_loan_fully_repaid(p_loan)
    and p_loan.repayment_schedule_late_at is null
    and coalesce(p_loan.repaid_at, p_loan.updated_at) < app_private.loan_past_due_at(p_loan);
$function$;

CREATE OR REPLACE FUNCTION app_private.safe_num(p_text text)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v numeric;
begin
  if p_text is null or btrim(p_text) = '' then
    return null;
  end if;
  v := btrim(p_text)::numeric;
  if v::text in ('NaN', 'Infinity', '-Infinity') then
    return null;
  end if;
  return v;
exception when others then
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION app_private.rule_int(p_text text, p_default integer, p_min integer, p_max integer)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when x.v is null or x.v > p_max then p_default
    when x.v < p_min then p_min
    else floor(x.v)::integer end
  from (select app_private.safe_num(p_text) as v) x;
$function$;

CREATE OR REPLACE FUNCTION app_private.payday_days(p_user uuid)
 RETURNS integer[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_exact smallint[];
  v_intake text;
begin
  select u.payday_days into v_exact from public.users u where u.id = p_user;
  if v_exact is not null then
    return v_exact::int[];
  end if;
  select s.intake->>'payday' into v_intake from public.pre_screenings s
  where s.user_id = p_user and s.intake ? 'payday' order by s.created_at desc limit 1;
  if v_intake = 'd1530' then
    return array[15, 31];
  elsif v_intake = 'end' then
    return array[31];
  end if;
  return '{}'::int[];
end;
$function$;

CREATE OR REPLACE FUNCTION app_private.reset_due_reminders_on_extension()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.loan_notifications
   where loan_id = new.id
     and notification_type in (
       'urgent_reminder', 'final_reminder', 'due_today', 'team_due_today',
       'overdue', 'overdue_followup_3', 'overdue_followup_7', 'team_overdue'
     );
  return new;
end;
$function$;
create trigger trg_reset_due_reminders_on_extension
  after update of due_date on public.loans
  for each row
  when (new.due_date > old.due_date and new.loan_status = 'Lent' and new.repayment_status is distinct from 'Paid')
  execute function app_private.reset_due_reminders_on_extension();

CREATE OR REPLACE FUNCTION app_private.keep_loan_due_timezone()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user in ('authenticated', 'anon') then
    new.due_timezone := old.due_timezone;
  end if;
  return new;
end;
$function$;
create trigger trg_keep_loan_due_timezone before update on public.loans for each row execute function app_private.keep_loan_due_timezone();

-- loan_extensions as live (20260720000000 + borrower_warning from 20261130190000), and the live my_extension_warning.
create table public.loan_extensions (
  id uuid primary key default gen_random_uuid(), loan_id uuid not null references public.loans (id) on delete cascade,
  extended_by uuid, previous_due_date timestamptz not null, new_due_date timestamptz not null, days_extended integer not null,
  reason text, created_at timestamptz not null default now(), borrower_warning boolean not null default false);

CREATE OR REPLACE FUNCTION public.my_extension_warning()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    (
      select jsonb_build_object(
        'show', true,
        'days', e.days_extended,
        'due_date', to_char(l.due_date at time zone 'UTC', 'YYYY-MM-DD')
      )
      from public.loan_extensions e
      join public.loans l on l.id = e.loan_id
      where l.borrower_user_id = auth.uid()
        and e.borrower_warning
        and l.loan_status = 'Lent'
        and l.repayment_status is distinct from 'Paid'
        and l.repaid_at is null
        and l.refunded_at is null
        and l.offplatform_settled_at is null
      order by e.created_at desc
      limit 1
    ),
    jsonb_build_object('show', false)
  );
$function$;

-- The reward windows, as live (pg_get_functiondef, 2026-12-20). loan_counts_for_rewards is a stand-in: always true.
create or replace function app_private.loan_counts_for_rewards(p_loan public.loans) returns boolean language sql stable as $$ select true $$;

CREATE OR REPLACE FUNCTION app_private.loan_reward_from_at(p_loan loans)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with z as (
    select case when app_private.is_usable_timezone(p_loan.due_timezone) then p_loan.due_timezone else 'Asia/Manila' end as zone,
      coalesce(p_loan.funded_at, p_loan.created_at) as funded,
      app_private.loan_day_end((p_loan.due_date at time zone 'UTC')::date, p_loan.due_timezone) as final_due
  ),
  h as (
    select z.*, z.funded + (z.final_due - z.funded) / 2 as halfway from z
  )
  select greatest(((h.halfway at time zone h.zone)::date)::timestamp at time zone h.zone, h.funded + interval '48 hours') from h;
$function$;

CREATE OR REPLACE FUNCTION app_private.loan_counts_for_affiliate(p_loan loans)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select app_private.loan_counts_for_rewards(p_loan)
    and (
      p_loan.due_date is null
      or coalesce(p_loan.repaid_at, p_loan.updated_at)
         >= app_private.loan_day_end((p_loan.due_date at time zone 'UTC')::date, p_loan.due_timezone) - interval '15 days'
    );
$function$;
