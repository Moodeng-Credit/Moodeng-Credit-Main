-- EXTEND, THEN SIGN (George, 2026-12-31: "you press a button, and you extend it, and then you have to sign a contract
-- within the app"; the same morning: "we shouldn't tell everyone who has a loan" about it).
--
-- 1. public.loan_extension_contracts: one row per paid extension made in the app: the name they typed, when, and the
--    exact words. The words live only in app_private.extension_contract_text (the app shows what the server sends).
-- 2. my_extension_contract(loan, kind): the words to read. sign_my_extension(...): keeps the signature AND moves the due
--    date in one transaction, so there is never an extension from the app without a signature. The rules and the write
--    stay where they were (extend_my_loan_paid, 20261221220000); this only goes in front of it.
--    20261231101000 then closes extend_my_loan_paid to the app, once the app that signs is live.
-- 3. public.loan_extension_offers: a LATE loan stays closed to the borrower, as before, unless the team opens it for
--    that one loan (admin_open_extension). It names the kind (a week or the month) and the due date it was opened for:
--    once the date moves, in any way, it no longer counts, so it can never be used twice. It also ends by itself on the
--    day the new due date would be. Everything else about the offer (the fee, the 30 days, weeks or the month) is as for
--    everyone. admin_close_extension takes it back.
--
-- Re-created here, copied from live (= 20261221220000) with only the lines marked "opened": app_private.paid_extension_check.
-- Readers of it: reminder_answer_state (the offer gets one more key, opened: true), followup_extend (lists only loans
-- due today or later, so an opened late loan never shows there), extend_my_loan_paid.
-- With no row in loan_extension_offers it returns exactly what it returned before.
--
-- Safe to run twice. ROLLBACK: re-run paid_extension_check from 20261221220000, grant execute on
-- public.extend_my_loan_paid(uuid, text, date, numeric, text) to authenticated, drop the functions below and
-- loan_extension_offers. Keep loan_extension_contracts: people signed them.
set lock_timeout = '3s';

create table if not exists public.loan_extension_contracts (
  extension_id uuid primary key references public.loan_extensions (id) on delete cascade,
  loan_id uuid not null references public.loans (id) on delete cascade,
  user_id uuid references public.users (id) on delete set null,
  kind text not null check (kind in ('week', 'month')),
  signed_name text not null check (length(btrim(signed_name)) between 3 and 120),
  -- The name on their ID that day.
  id_name text,
  lang text not null check (lang in ('en', 'fil')),
  owed_before numeric not null,
  fee numeric not null,
  owed_after numeric not null,
  old_due_on date not null,
  new_due_on date not null,
  -- The exact words they signed.
  body text not null,
  signed_at timestamptz not null default clock_timestamp()
);
create index if not exists loan_extension_contracts_loan on public.loan_extension_contracts (loan_id);
create index if not exists loan_extension_contracts_user on public.loan_extension_contracts (user_id);
comment on table public.loan_extension_contracts is 'The contract a borrower signs with their full name when they extend their due date in the app (sign_my_extension).';
alter table public.loan_extension_contracts enable row level security;
revoke all on table public.loan_extension_contracts from public, anon, authenticated;
grant select on table public.loan_extension_contracts to authenticated, service_role;
drop policy if exists loan_extension_contracts_admin_read on public.loan_extension_contracts;
create policy loan_extension_contracts_admin_read on public.loan_extension_contracts for select to authenticated using (private.current_user_is_admin());

create table if not exists public.loan_extension_offers (
  loan_id uuid primary key references public.loans (id) on delete cascade,
  kind text not null check (kind in ('week', 'month')),
  -- The loan's due date when the team opened it. Another due date = this no longer counts.
  due_date timestamptz not null,
  opened_by uuid references public.users (id) on delete set null,
  opened_at timestamptz not null default now()
);
comment on table public.loan_extension_offers is 'Late loans the team opened for a paid extension in the app, one loan at a time (admin_open_extension).';
alter table public.loan_extension_offers enable row level security;
revoke all on table public.loan_extension_offers from public, anon, authenticated;

-- 'week' | 'month' while the team has this loan open for its due date as it is now; else null.
create or replace function app_private.extension_opened(p_loan uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select o.kind from public.loan_extension_offers o join public.loans l on l.id = o.loan_id
   where o.loan_id = p_loan and o.due_date = l.due_date;
$$;
revoke all on function app_private.extension_opened(uuid) from public, anon, authenticated;

-- ── Can they buy one now (20261221220000, + "opened") ───────────────────────────────────────────────────────────────
create or replace function app_private.paid_extension_check(p_user uuid, p_loan uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l public.loans%rowtype;
  v_move jsonb := app_private.due_move_check(p_user, p_loan);
  v_rules jsonb := app_private.paid_extension_rules();
  v_tz text;
  v_due date;
  v_first date;
  v_weeks int;
  v_months int;
  v_owed numeric;
  v_out jsonb := '{}'::jsonb;
  k text;
  r jsonb;
  v_fee numeric;
  v_ok boolean;
  -- opened: a late loan the team opened for one kind.
  v_opened text;
begin
  if v_move is null then return null; end if;
  if v_rules is null then return jsonb_build_object('status', 'off'); end if;
  -- The move's closed / late / too_early (and 'off' when its own numbers are unusable). used_up is the free move's
  -- limits only: it is decided after the others, so here it means "allowed".
  if v_move ->> 'status' = 'late' then v_opened := app_private.extension_opened(p_loan); end if; -- opened
  if v_opened is null -- opened
     and v_move ->> 'status' not in ('ok', 'used_up') then return jsonb_build_object('status', v_move ->> 'status'); end if;
  select * into l from public.loans x where x.id = p_loan and x.borrower_user_id = p_user;
  if coalesce(l.loan_amount, 0) <= 0 then return jsonb_build_object('status', 'closed'); end if;
  v_tz := case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end;
  v_due := (l.due_date at time zone v_tz)::date;
  -- The first due day: before any extension of any kind (team, free move, paid).
  v_first := coalesce((select (min(e.previous_due_date) at time zone v_tz)::date from public.loan_extensions e where e.loan_id = l.id), v_due);
  select count(*) filter (where p.kind = 'week')::int, count(*) filter (where p.kind = 'month')::int
    into v_weeks, v_months
    from public.loan_paid_extensions p where p.loan_id = l.id;
  -- What the Repay screen asks now (an attached fee discount off), as the move's owed.
  v_owed := greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0)
                     - coalesce((select d.amount from public.loan_fee_discounts d where d.loan_id = l.id and d.state = 'attached'), 0), 0);
  foreach k in array array['week', 'month'] loop
    r := v_rules -> k;
    -- Weeks or the month, never both; and never past max_total days from the first due day.
    v_ok := case when k = 'week' then v_months = 0 and v_weeks < (r ->> 'max')::int
                 else v_weeks = 0 and v_months < (r ->> 'max')::int end
            and (v_due + (r ->> 'days')::int) - v_first <= (v_rules ->> 'max_total')::int
            -- opened: only the kind the team picked, and only while the new due day is still ahead.
            and (v_opened is null or (k = v_opened and v_due + (r ->> 'days')::int > (now() at time zone v_tz)::date));
    if v_ok then
      v_fee := app_private.paid_extension_fee(l.loan_amount, (r ->> 'fee_pct')::int, (r ->> 'min_fee')::int);
      v_out := v_out || jsonb_build_object(k, jsonb_build_object('days', (r ->> 'days')::int, 'fee', v_fee,
                 'new_due_on', v_due + (r ->> 'days')::int, 'owed_after', round(v_owed + v_fee, 2)));
    else
      v_out := v_out || jsonb_build_object(k, null);
    end if;
  end loop;
  if v_out -> 'week' = 'null'::jsonb and v_out -> 'month' = 'null'::jsonb then
    return jsonb_build_object('status', case when v_opened is null then 'used_up' else 'late' end); -- opened
  end if;
  return jsonb_build_object('status', 'ok', 'loan_id', l.id, 'due_on', v_due) || v_out
         || case when v_opened is null then '{}'::jsonb else jsonb_build_object('opened', true) end; -- opened
end;
$$;
revoke all on function app_private.paid_extension_check(uuid, uuid) from public, anon, authenticated;

-- ── The words ───────────────────────────────────────────────────────────────────────────────────────────────────────
-- 'January 6, 2027' / 'Enero 6, 2027'.
create or replace function app_private.contract_day(p_lang text, p_day date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_lang = 'fil'
              then (array['Enero', 'Pebrero', 'Marso', 'Abril', 'Mayo', 'Hunyo', 'Hulyo', 'Agosto', 'Setyembre', 'Oktubre', 'Nobyembre', 'Disyembre'])[extract(month from p_day)::int]
              else (array['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'])[extract(month from p_day)::int]
         end || ' ' || extract(day from p_day)::int || ', ' || extract(year from p_day)::int;
$$;
revoke all on function app_private.contract_day(text, date) from public, anon, authenticated;

-- The first line of a group is its heading; a blank line between groups (src/app/screen/deal/agreementText.ts draws it).
-- src/lib/extensionContractSample.ts has the same text for the preview, checked by a test. Never: how a limit grows.
create or replace function app_private.extension_contract_text(
  p_lang text, p_days int, p_owed numeric, p_fee numeric, p_owed_after numeric, p_old_due date, p_new_due date)
returns text
language sql
immutable
set search_path = ''
as $$
   -- FIL: native check
   select replace(replace(replace(replace(replace(replace(case when p_lang = 'fil' then
'Ang loan ko
{owed} pa ang babayaran ko sa loan ko. Ang due date nito ay {old}
Humihingi ako ng {days} araw pa para magbayad

Ang bagong usapan
Ang bagong due date ko ay {new}
Ang extension fee ay {fee}. Idinadagdag ito sa loan ko
{after} na ang kabuuang babayaran ko

Ang pangako ko
Babayaran ko nang buo ang {after} sa {new} o mas maaga
Sa Moodeng app lang ako magbabayad, hindi kailanman sa isang tao
Kung may problema, sasabihin ko sa Moodeng bago ang due date, hindi pagkatapos

Mabuting malaman
Late ang loan ko kapag hindi ako nakabayad sa {new}
Kapag hindi ko binayaran ang loan, puwedeng hindi na ako bigyan ng Moodeng ng bagong loan'
   else
'My loan
I still have {owed} to pay on my loan. Its due date is {old}
I ask for {days} more days to pay

The new deal
My new due date is {new}
The extension fee is {fee}. It is added to my loan
I now pay {after} in total

My promise
I pay the full {after} on {new} or earlier
I pay only in the Moodeng app, never to a person
If there is a problem, I tell Moodeng before the due date, not after

Good to know
My loan is late if I have not paid by {new}
If I do not pay back the loan, Moodeng can stop giving me new loans'
   end,
   '{owed}', '$' || regexp_replace(to_char(p_owed, 'FM999990.00'), '\.00$', '')),
   '{fee}', '$' || regexp_replace(to_char(p_fee, 'FM999990.00'), '\.00$', '')),
   '{after}', '$' || regexp_replace(to_char(p_owed_after, 'FM999990.00'), '\.00$', '')),
   '{days}', p_days::text),
   '{old}', app_private.contract_day(p_lang, p_old_due)),
   '{new}', app_private.contract_day(p_lang, p_new_due));
$$;
revoke all on function app_private.extension_contract_text(text, int, numeric, numeric, numeric, date, date) from public, anon, authenticated;

-- ── The borrower's ──────────────────────────────────────────────────────────────────────────────────────────────────
-- What they are about to sign: {status: 'ok', due_on, new_due_on, fee, owed (after), en, fil}, or {status} as in
-- paid_extension_check (+ 'used_up' when this kind is not offered now). Raises 42501 signed out or on someone else's loan.
create or replace function public.my_extension_contract(p_loan uuid, p_kind text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_check jsonb;
  c jsonb;
  v_after numeric;
  v_fee numeric;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('week', 'month') then raise exception 'bad kind' using errcode = '22023'; end if;
  v_check := app_private.paid_extension_check(v_uid, p_loan);
  if v_check is null then raise exception 'not your loan' using errcode = '42501'; end if;
  if not app_private.paid_extension_on(v_uid) then return jsonb_build_object('status', 'off'); end if;
  if v_check ->> 'status' is distinct from 'ok' then return jsonb_build_object('status', v_check ->> 'status'); end if;
  c := v_check -> p_kind;
  if c is null or c = 'null'::jsonb then return jsonb_build_object('status', 'used_up'); end if;
  v_fee := (c ->> 'fee')::numeric;
  v_after := (c ->> 'owed_after')::numeric;
  return jsonb_build_object('status', 'ok', 'due_on', v_check -> 'due_on', 'new_due_on', c -> 'new_due_on', 'fee', v_fee, 'owed', v_after,
    'en', app_private.extension_contract_text('en', (c ->> 'days')::int, v_after - v_fee, v_fee, v_after, (v_check ->> 'due_on')::date, (c ->> 'new_due_on')::date),
    'fil', app_private.extension_contract_text('fil', (c ->> 'days')::int, v_after - v_fee, v_fee, v_after, (v_check ->> 'due_on')::date, (c ->> 'new_due_on')::date));
end;
$$;
revoke all on function public.my_extension_contract(uuid, text) from public, anon;
grant execute on function public.my_extension_contract(uuid, text) to authenticated;

-- Signs and extends, in one transaction. p_seen_*: what the contract on their screen said; when any of it is no longer
-- true nothing happens ('changed'), so the words kept are the words they read. Answers as extend_my_loan_paid, plus
-- {status: 'name'}: not a first and last name, or not the name on their ID (two words must match, as in the other contracts).
create or replace function public.sign_my_extension(
  p_loan uuid, p_kind text, p_seen_due date, p_seen_fee numeric, p_seen_owed numeric, p_reason text, p_name text, p_lang text default 'en')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 120);
  v_lang text := case when p_lang = 'fil' then 'fil' else 'en' end;
  v_typed text[] := app_private.name_words(p_name);
  v_id_name text;
  v_id text[];
  v_paper jsonb;
  v_done jsonb;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_seen_owed is null then raise exception 'bad answer' using errcode = '22023'; end if;
  if cardinality(v_typed) < 2 then return jsonb_build_object('status', 'name'); end if;
  select k.full_name into v_id_name from public.kyc_identities k
   where k.user_id = v_uid and k.session_status ilike 'approved' and k.full_name is not null order by k.session_created_at desc limit 1;
  v_id := app_private.name_words(v_id_name);
  if cardinality(v_id) >= 2 and (select count(*) from unnest(v_typed) w where w = any (v_id)) < 2 then
    return jsonb_build_object('status', 'name');
  end if;
  -- The loan is held from here: the words and the write below read the same numbers.
  perform 1 from public.loans l where l.id = p_loan and l.borrower_user_id = v_uid for update;
  if not found then raise exception 'not your loan' using errcode = '42501'; end if;
  v_paper := public.my_extension_contract(p_loan, p_kind);
  if v_paper ->> 'status' = 'ok' and (v_paper ->> 'due_on')::date = p_seen_due
     and round((v_paper ->> 'owed')::numeric, 2) <> round(p_seen_owed, 2) then
    return jsonb_build_object('status', 'changed', 'due_on', v_paper -> 'due_on');
  end if;
  v_done := public.extend_my_loan_paid(p_loan, p_kind, p_seen_due, p_seen_fee, p_reason);
  if v_done ->> 'status' = 'extended' then
    insert into public.loan_extension_contracts (extension_id, loan_id, user_id, kind, signed_name, id_name, lang, owed_before, fee, owed_after, old_due_on, new_due_on, body)
    select e.id, p_loan, v_uid, p_kind, v_name, v_id_name, v_lang, (v_paper ->> 'owed')::numeric - (v_paper ->> 'fee')::numeric,
           (v_paper ->> 'fee')::numeric, (v_paper ->> 'owed')::numeric, (v_paper ->> 'due_on')::date, (v_paper ->> 'new_due_on')::date, v_paper ->> v_lang
      from public.loan_extensions e join public.loans l on l.id = e.loan_id
     where e.loan_id = p_loan and e.source = 'borrower_paid' and e.new_due_date = l.due_date;
    -- No row = the words were not kept: then nothing moves either.
    if not found then raise exception 'the signature was not saved'; end if;
  end if;
  return v_done;
end;
$$;
revoke all on function public.sign_my_extension(uuid, text, date, numeric, numeric, text, text, text) from public, anon;
grant execute on function public.sign_my_extension(uuid, text, date, numeric, numeric, text, text, text) to authenticated;

-- ── The team's ──────────────────────────────────────────────────────────────────────────────────────────────────────
-- {late, opened: kind | null, opened_at, offer: what the borrower sees now | null}. Admins only.
create or replace function public.admin_extension_in_app(p_loan uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l public.loans%rowtype;
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  select * into l from public.loans x where x.id = p_loan;
  if not found then raise exception 'loan not found' using errcode = '22023'; end if;
  return jsonb_build_object(
    'late', app_private.due_move_check(l.borrower_user_id, p_loan) ->> 'status' = 'late',
    'opened', app_private.extension_opened(p_loan),
    'opened_at', (select o.opened_at from public.loan_extension_offers o where o.loan_id = p_loan and o.due_date = l.due_date),
    'offer', case when app_private.paid_extension_on(l.borrower_user_id) then app_private.paid_extension_offer(l.borrower_user_id, p_loan) end);
end;
$$;
revoke all on function public.admin_extension_in_app(uuid) from public, anon;
grant execute on function public.admin_extension_in_app(uuid) to authenticated;

-- Opens the paid week or month in the app for ONE late loan. Refused (22023, nothing kept) when the borrower would still
-- see nothing: not late, closed, the limits are used up, the new day has passed, the switch is off. Nobody is told.
create or replace function public.admin_open_extension(p_loan uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.loans%rowtype;
  v_now text;
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('week', 'month') then raise exception 'kind must be week or month' using errcode = '22023'; end if;
  select * into l from public.loans x where x.id = p_loan for update;
  if not found then raise exception 'loan not found' using errcode = '22023'; end if;
  v_now := app_private.due_move_check(l.borrower_user_id, p_loan) ->> 'status';
  if v_now is distinct from 'late' then
    raise exception 'Only a late loan needs this (this one: %).', coalesce(v_now, 'no borrower') using errcode = '22023';
  end if;
  insert into public.loan_extension_offers (loan_id, kind, due_date, opened_by)
  values (p_loan, p_kind, l.due_date, auth.uid())
  on conflict (loan_id) do update set kind = excluded.kind, due_date = excluded.due_date, opened_by = excluded.opened_by, opened_at = now();
  if not app_private.paid_extension_on(l.borrower_user_id) then
    raise exception 'The paid extension is switched off for this person.' using errcode = '22023';
  end if;
  if app_private.paid_extension_offer(l.borrower_user_id, p_loan) is null then
    raise exception 'This loan can''t get a % in the app: too late for it, or its extensions are used up.', p_kind using errcode = '22023';
  end if;
  return public.admin_extension_in_app(p_loan);
end;
$$;
revoke all on function public.admin_open_extension(uuid, text) from public, anon;
grant execute on function public.admin_open_extension(uuid, text) to authenticated;

create or replace function public.admin_close_extension(p_loan uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  delete from public.loan_extension_offers where loan_id = p_loan;
  return public.admin_extension_in_app(p_loan);
end;
$$;
revoke all on function public.admin_close_extension(uuid) from public, anon;
grant execute on function public.admin_close_extension(uuid) to authenticated;

reset lock_timeout;
