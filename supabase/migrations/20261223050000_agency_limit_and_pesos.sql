-- Agency flow, two additions (George, 2026-12-22, "Add both"):
--
--   1. A company limit: the most that comes out of ONE person's pay on one pay day. Set by the company on its page or
--      by the team. What is over it stays with the person, on the same date, and their card says so. It never blocks a
--      loan and never changes what is owed.
--   2. Peso lists: a company that sends pesos sees whole pesos next to the dollars, and one peso total to send. The rate
--      is our own daily one (public.fx_daily_snapshots, 09:15 Manila) and is FIXED for a list the first time the list
--      is read, so the number does not change between copying the list and sending the money. Loans stay in dollars.
--
-- employer_paydays.sent_amount, expected_amount and landed_amount are in the list's own money: pesos when fx_rate is
-- set, dollars when it is not. employer_loans.sent_* keep what the list said for each loan when it was sent (or landed),
-- so a list does not change under a transfer that is already on its way.
--
-- Not for a company that pays in USDC: nothing is taken or sent there, the whole repayment comes out of the wallet.
-- The words people agree to now say what a limit means, so they have a new version. Safe to run again.
set lock_timeout = '5s';

do $$
begin
  if to_regprocedure('app_private.agency_payday_rows(uuid, text)') is null then
    raise exception 'Apply 20261223040000 first';
  end if;
  if to_regclass('public.fx_daily_snapshots') is null then
    raise exception 'Apply 20261013170000 first';
  end if;
  -- The older words did not mention a limit. Nobody may be moved under new rules by words they never read.
  if exists (select 1 from app_private.employer_pay_consents c where c.withdrawn_at is null and c.wording_version = '2026-12-22') then
    raise exception 'Someone already agreed to the words without a limit. Stop and look first.';
  end if;
end $$;

-- ── 1. Columns ──────────────────────────────────────────────────────────────────────────────────────────────────
alter table app_private.employers
  add column if not exists list_currency text not null default 'USD' check (list_currency in ('USD', 'PHP')),
  add column if not exists max_per_payday numeric check (max_per_payday is null or max_per_payday > 0);
alter table app_private.employers drop constraint if exists employers_usdc_plain;
alter table app_private.employers add constraint employers_usdc_plain
  check (pay_rail <> 'usdc' or (list_currency = 'USD' and max_per_payday is null));
comment on column app_private.employers.max_per_payday is
  'The most that comes out of one person''s pay on one pay day, in list_currency. Null = no limit.';

alter table app_private.employer_paydays
  add column if not exists fx_rate numeric check (fx_rate is null or fx_rate > 0),
  add column if not exists fx_on date;
comment on column app_private.employer_paydays.fx_rate is 'Pesos to 1 dollar, fixed for this list. Null = the list is in dollars.';

alter table app_private.employer_loans
  add column if not exists sent_take numeric,
  add column if not exists sent_take_usd numeric,
  add column if not exists sent_owed numeric;

-- ── 2. Helpers ──────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.agency_consent_version(p_usdc boolean)
returns text
language sql
immutable
set search_path to ''
as $$
  select case when p_usdc then '2026-12-22 usdc' else '2026-12-22 limit' end;
$$;

create or replace function app_private.agency_consent_wording(p_company text, p_usdc boolean)
returns text
language sql
immutable
set search_path to ''
as $$
  select case when p_usdc
         then 'I agree that each Moodeng repayment comes out of my Moodeng wallet by itself when ' || p_company || ' pays me on pay day. '
         else 'I agree that ' || p_company || ' takes each Moodeng repayment from my pay on pay day and sends it to Moodeng. '
           || 'If ' || p_company || ' limits how much comes out on one pay day, I pay the rest myself. ' end
      || p_company || ' sees my name, the amount and the date. It never sees why I borrow, my papers or my record. '
      || 'If my pay is late or not enough, I still pay Moodeng myself. I can turn this off at any time.';
$$;

-- "$16.50" or "₱1,060".
create or replace function app_private.agency_money(p_amount numeric, p_currency text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case when p_currency = 'PHP' then '₱' || to_char(p_amount, case when p_amount = round(p_amount) then 'FM999,999,990' else 'FM999,999,990.00' end)
              else '$' || to_char(p_amount, 'FM999999990.00') end;
$$;

-- Today's pesos to 1 dollar: the middle of the prices our daily job saved, from the newest day of the last week on
-- which at least two sources agreed within 2%. No such day = no row, and a peso list waits. Never a made-up rate.
create or replace function app_private.agency_php_rate()
returns table (rate numeric, rate_on date)
language sql
stable
security definer
set search_path to ''
as $$
  select round((percentile_cont(0.5) within group (order by s.mid::double precision))::numeric, 2), s.snapshot_date
    from public.fx_daily_snapshots s
   where s.currency = 'PHP' and s.mid between 40 and 90
     and s.snapshot_date between (now() at time zone 'Asia/Manila')::date - 7 and (now() at time zone 'Asia/Manila')::date
   group by s.snapshot_date
  having count(*) >= 2 and max(s.mid) <= min(s.mid) * 1.02
   order by s.snapshot_date desc
   limit 1;
$$;

-- Fixes the rate of every open peso list that has none yet.
create or replace function app_private.agency_fix_rates(p_employer uuid)
returns void
language sql
volatile
security definer
set search_path to ''
as $$
  update app_private.employer_paydays p
     set fx_rate = r.rate, fx_on = r.rate_on
    from app_private.employers e, app_private.agency_php_rate() r
   where e.id = p.employer_id and e.list_currency = 'PHP' and (p_employer is null or e.id = p_employer)
     and p.fx_rate is null and p.sent_at is null and p.landed_on is null and p.no_pay_at is null;
$$;

-- A peso list with no rate yet: nothing to copy or send.
create or replace function app_private.agency_list_waits(p_payday app_private.employer_paydays, p_currency text)
returns boolean
language sql
immutable
set search_path to ''
as $$
  select p_currency = 'PHP' and p_payday.id is not null and p_payday.fx_rate is null
     and p_payday.sent_at is null and p_payday.landed_on is null and p_payday.no_pay_at is null;
$$;

-- What comes off pay for each open loan on a list. take = in the list's money (whole pesos, or dollars and cents);
-- take_usd = the same in dollars; rest_usd = what the person still pays themselves.
-- The limit is per person: their earliest due loan first, then the next one, until it is used up.
-- Once the list was sent (or landed) each loan keeps what the list said then.
create or replace function app_private.agency_takes(p_payday uuid)
returns table (loan_id uuid, take numeric, take_usd numeric, rest_usd numeric, owed numeric)
language sql
stable
security definer
set search_path to ''
as $$
  with x as (
    select el.loan_id, el.user_id, el.due_on, el.sent_take, el.sent_take_usd, el.sent_owed, p.fx_rate, o.owed,
           case when p.fx_rate is null then o.owed else greatest(round(o.owed * p.fx_rate), 1) end as whole,
           case when e.list_currency = (case when p.fx_rate is null then 'USD' else 'PHP' end) then e.max_per_payday end as cap
      from app_private.employer_loans el
      join public.loans l on l.id = el.loan_id
      join app_private.employer_paydays p on p.id = el.payday_id
      join app_private.employers e on e.id = el.employer_id
      cross join lateral (select app_private.agency_owed(l) as owed) o
     where el.payday_id = p_payday and el.state = 'listed' and app_private.agency_loan_open(l)
  ), y as (
    select x.*, coalesce(x.sent_take,
                  case when x.cap is null then x.whole
                       else greatest(least(x.whole, x.cap - coalesce(sum(x.whole) over w, 0)), 0) end) as take
      from x
    window w as (partition by x.user_id order by x.due_on, x.loan_id rows between unbounded preceding and 1 preceding)
  ), z as (
    select y.*, coalesce(y.sent_take_usd, case when y.take >= y.whole then y.owed
                                               when y.fx_rate is null then y.take
                                               else round(y.take / y.fx_rate, 2) end) as usd
      from y
  )
  select z.loan_id, z.take, z.usd,
         case when z.sent_take is null then greatest(z.owed - z.usd, 0)
              -- The company's part is already recorded on the loan: all that is left is theirs.
              when z.usd > 0 and z.sent_owed - z.owed >= z.usd - 0.005 then z.owed
              else greatest(z.owed - z.usd, 0) end,
         z.owed
    from z;
$$;

-- Keeps what the list said, per loan. Only once.
create or replace function app_private.agency_keep_takes(p_payday uuid)
returns void
language sql
volatile
security definer
set search_path to ''
as $$
  update app_private.employer_loans el
     set sent_take = t.take, sent_take_usd = t.take_usd, sent_owed = t.owed
    from app_private.agency_takes(p_payday) t
   where el.loan_id = t.loan_id and el.sent_take is null;
$$;

-- A limit as typed: none, or dollars and cents from 1 to 10,000, or whole pesos from 50 to 500,000.
create or replace function app_private.agency_clean_limit(p_limit numeric, p_currency text)
returns numeric
language plpgsql
immutable
set search_path to ''
as $$
begin
  if p_limit is null then return null; end if;
  if (p_currency = 'PHP' and (p_limit <> round(p_limit) or p_limit not between 50 and 500000))
     or (p_currency = 'USD' and (p_limit <> round(p_limit, 2) or p_limit not between 1 and 10000))
     or p_currency not in ('USD', 'PHP') or p_limit = 'NaN'::numeric then
    raise exception 'that limit does not work' using errcode = '22023';
  end if;
  return case when p_currency = 'PHP' then round(p_limit) else round(p_limit, 2) end;
end;
$$;

-- ── 3. What a company contact sees ──────────────────────────────────────────────────────────────────────────────
-- A loan with nothing to take (the person's limit was used up by another loan) is not on the company's list at all.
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
           'amount', case when x.status = 'take' then x.take end,
           'usd', case when x.status = 'take' and x.pesos then x.take_usd end,
           'reason', case when x.status = 'not_taken' then x.state_reason end)
           order by x.name, x.loan_id), '[]'::jsonb)
    from (select el.loan_id, el.state_reason, app_private.agency_person_name(el.user_id) as name, t.take, t.take_usd, p.fx_rate is not null as pesos,
                 case when el.state = 'self' then 'do_not_take'
                      when not app_private.agency_loan_open(l) then 'done'
                      when el.state = 'not_taken' then 'not_taken'
                      else 'take' end as status
            from app_private.employer_loans el
            join public.loans l on l.id = el.loan_id
            join app_private.employer_paydays p on p.id = el.payday_id
            left join app_private.agency_takes(p_payday) t on t.loan_id = el.loan_id
           where el.payday_id = p_payday) x
   where x.status <> 'take' or x.take > 0;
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
  perform app_private.agency_fix_rates(e.id);
  update app_private.employer_contacts set last_seen_at = now() where id = c.id;
  return jsonb_build_object(
    'ok', true,
    'today', v_today,
    'company', jsonb_build_object('name', e.name, 'pay_rail', e.pay_rail, 'staff_code', e.staff_code, 'payday_days', to_jsonb(e.payday_days),
                                  'pay_note', e.pay_note, 'currency', e.list_currency, 'limit', e.max_per_payday),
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
                           and not app_private.agency_list_waits(p, e.list_currency)
                           and exists (select 1 from jsonb_array_elements(pr.r) x where x ->> 'status' = 'take'),
               'waiting', app_private.agency_list_waits(p, e.list_currency),
               'currency', case when p.fx_rate is null then 'USD' else 'PHP' end,
               'rate', p.fx_rate,
               'sent_on', p.sent_on,
               'sent_ref', p.sent_ref,
               'landed_on', p.landed_on,
               -- A list that was sent keeps the total that was sent.
               'total', case when p.sent_at is not null then p.sent_amount
                             else (select coalesce(sum((x ->> 'amount')::numeric), 0) from jsonb_array_elements(pr.r) x where x ->> 'status' = 'take') end,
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
                         when 'sent' then jsonb_build_object('amount', x.detail -> 'amount', 'currency', x.detail -> 'currency', 'sent_on', x.detail -> 'sent_on')
                         when 'limit_set' then jsonb_build_object('amount', x.detail -> 'to', 'currency', x.detail -> 'currency')
                         when 'landed' then jsonb_build_object('landed_on', x.detail -> 'landed_on')
                         when 'row_not_taken' then jsonb_build_object('reason', x.detail -> 'reason')
                         else '{}'::jsonb end)
               order by x.created_at desc, x.id desc), '[]'::jsonb)
        from (select ev.* from app_private.employer_events ev
               where ev.employer_id = e.id
                 and ev.kind in ('asked', 'confirmed', 'declined', 'left', 'withdrawn', 'row_not_taken', 'row_take', 'pay_late', 'sent', 'landed', 'no_pay', 'limit_set')
               order by ev.created_at desc, ev.id desc
               limit 40) x));
end;
$$;

-- The company's own limit. p_limit null = no limit. p_currency = the money the page showed: if the team changed it
-- since, nothing is saved ('changed'), so 3,000 pesos can never become 3,000 dollars.
-- It counts at once on every list that was not sent yet.
create or replace function public.agency_set_limit(p_token text, p_limit numeric, p_currency text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  c app_private.employer_contacts%rowtype;
  e app_private.employers%rowtype;
  v_limit numeric;
begin
  select * into c from app_private.agency_contact(p_token);
  if c.id is null then return jsonb_build_object('status', 'closed'); end if;
  select * into e from app_private.employers x where x.id = c.employer_id for no key update;
  if e.pay_rail = 'usdc' then return jsonb_build_object('status', 'auto'); end if;
  if p_currency is distinct from e.list_currency then return jsonb_build_object('status', 'changed'); end if;
  v_limit := app_private.agency_clean_limit(p_limit, e.list_currency);
  if v_limit is distinct from e.max_per_payday then
    update app_private.employers set max_per_payday = v_limit where id = e.id;
    perform app_private.agency_log('limit_set', e.id, c.id, null, null, null, null,
      jsonb_build_object('from', e.max_per_payday, 'to', v_limit, 'currency', e.list_currency));
    perform app_private.agency_team_line('🏢 ' || e.name || case when v_limit is null then ' took its limit off.'
      else ' set a limit: at most ' || app_private.agency_money(v_limit, e.list_currency) || ' from one person''s pay each pay day. They pay the rest themselves, same date.' end);
  end if;
  return jsonb_build_object('status', 'saved', 'limit', v_limit);
end;
$$;

-- "Sent", as before, now with the list's own total (limit and pesos counted). p_total = the total the page showed.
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
  v_usd numeric;
  v_part int;
  v_cur text;
  v_res jsonb;
begin
  select * into c from app_private.agency_contact(p_token);
  if c.id is null then return jsonb_build_object('status', 'closed'); end if;
  if p_key is null or p_sent_on is null or p_total is null or p_sent_on > v_today or p_sent_on < v_today - 10 then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  if v_days is null or v_cap is null then return jsonb_build_object('status', 'off'); end if;
  -- "share": a limit saved at the same moment waits, so the total cannot change under this one.
  select * into e from app_private.employers x where x.id = c.employer_id for share;
  if e.pay_rail = 'usdc' then return jsonb_build_object('status', 'auto'); end if;
  select x.* into p from app_private.employer_paydays x
   where x.employer_id = c.employer_id and app_private.agency_key(c.token_hash, 'p', x.id::text) = p_key
   for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if p.landed_on is not null or p.no_pay_at is not null then return jsonb_build_object('status', 'closed'); end if;
  if p.sent_at is not null then return jsonb_build_object('status', 'already', 'sent_on', p.sent_on); end if;
  if app_private.agency_list_waits(p, e.list_currency) then return jsonb_build_object('status', 'waiting'); end if;
  v_cur := case when p.fx_rate is null then 'USD' else 'PHP' end;
  select coalesce(sum(t.take), 0), coalesce(sum(t.take_usd), 0), count(*) filter (where t.rest_usd > 0)
    into v_total, v_usd, v_part from app_private.agency_takes(p.id) t;
  if v_total <= 0 then return jsonb_build_object('status', 'nothing'); end if;
  if abs(p_total - v_total) >= 0.005 then return jsonb_build_object('status', 'changed', 'total', v_total); end if;
  perform app_private.agency_keep_takes(p.id);
  v_res := app_private.agency_move_loans(p.id, null, v_days, 'in_transit', v_cap, c.id, null);
  update app_private.employer_paydays
     set sent_at = now(), sent_on = p_sent_on, sent_ref = v_ref, sent_amount = v_total, sent_by_contact = c.id
   where id = p.id;
  perform app_private.agency_log('sent', e.id, c.id, null, null, p.id, null,
    v_res || jsonb_build_object('amount', v_total, 'currency', v_cur, 'sent_on', p_sent_on, 'ref', v_ref));
  perform app_private.agency_team_line('🏢 ' || e.name || ' says it sent ' || app_private.agency_money(v_total, v_cur)
    || case when v_cur = 'PHP' then ' ($' || to_char(v_usd, 'FM999999990.00') || ' at ₱' || to_char(p.fx_rate, 'FM990.00') || ')' else '' end
    || ' on ' || to_char(p_sent_on, 'FMDD Mon')
    || coalesce(' (ref ' || v_ref || ')', '') || ' for pay day ' || to_char(coalesce(p.moved_to, p.pay_on), 'FMDD Mon') || '. '
    || (v_res ->> 'moved') || ' due date' || case when (v_res ->> 'moved')::int = 1 then '' else 's' end || ' +' || v_days || ' while it is on the way.'
    || case when v_part > 0 then E'\n' || v_part || ' loan' || case when v_part = 1 then ' is' else 's are' end || ' over the company limit: the person pays the rest.' else '' end
    || E'\nMark it landed in Admin → Agencies when the money is with us.');
  return jsonb_build_object('status', 'sent', 'amount', v_total) || v_res;
end;
$$;

-- ── 4. The person's side: what comes out of pay, and what they pay themselves ───────────────────────────────────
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
  select x.id, x.status, x.asked_at, x.payday_days, x.employer_id, e.name as company, e.pay_rail, e.list_currency into w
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
  perform app_private.agency_fix_rates(w.employer_id);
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
                       'landed', p.landed_on is not null,
                       'amount', app_private.agency_owed(l),
                       'due_on', app_private.agency_due_day(l),
                       'waiting', coalesce(app_private.agency_list_waits(p, w.list_currency), false),
                       'currency', case when p.fx_rate is null then 'USD' else 'PHP' end,
                       'take', t.take,
                       'take_usd', t.take_usd,
                       'rest', t.rest_usd)
                       order by l.due_date), '[]'::jsonb)
                from app_private.employer_loans el
                join public.loans l on l.id = el.loan_id
                left join app_private.employer_paydays p on p.id = el.payday_id
                left join lateral (select x.* from app_private.agency_takes(el.payday_id) x where x.loan_id = el.loan_id) t on true
               where el.user_id = v_uid and el.worker_id = w.id and app_private.agency_loan_open(l)));
end;
$$;

-- ── 5. The team's side ──────────────────────────────────────────────────────────────────────────────────────────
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
  perform app_private.agency_fix_rates(null);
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
               'currency', e.list_currency, 'limit', e.max_per_payday,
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
               'currency', case when p.fx_rate is null then 'USD' else 'PHP' end, 'rate', p.fx_rate, 'rate_on', p.fx_on,
               'waiting', app_private.agency_list_waits(p, e.list_currency),
               'sent_at', p.sent_at, 'sent_on', p.sent_on, 'sent_ref', p.sent_ref, 'sent_amount', p.sent_amount,
               'landed_on', p.landed_on, 'landed_amount', p.landed_amount, 'expected_amount', p.expected_amount, 'landed_note', p.landed_note,
               'no_pay_at', p.no_pay_at, 'no_pay_note', p.no_pay_note,
               'to_take', s.to_take, 'to_take_usd', s.to_take_usd, 'open_count', s.open_count, 'paid_count', s.paid_count, 'last_paid_on', s.last_paid_on,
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
          select coalesce(sum(t.take), 0) as to_take,
                 coalesce(sum(t.take_usd), 0) as to_take_usd,
                 count(*) filter (where el.state <> 'self' and app_private.agency_loan_open(l)) as open_count,
                 count(*) filter (where el.state <> 'self' and l.repayment_status::text = 'Paid') as paid_count,
                 max((l.repaid_at at time zone 'Asia/Manila')::date) filter (where el.state <> 'self' and l.repayment_status::text = 'Paid') as last_paid_on,
                 coalesce(jsonb_agg(jsonb_build_object(
                   'loan_id', l.id, 'tracking_id', l.tracking_id, 'user_id', el.user_id, 'name', app_private.agency_person_name(el.user_id),
                   'state', el.state, 'reason', el.state_reason, 'amount', app_private.agency_owed(l),
                   'take', t.take, 'take_usd', t.take_usd, 'rest', t.rest_usd,
                   'paid', l.repayment_status::text = 'Paid', 'paid_on', (l.repaid_at at time zone 'Asia/Manila')::date,
                   'due_on', app_private.agency_due_day(l),
                   'late', app_private.agency_loan_open(l) and now() >= app_private.loan_past_due_at(l),
                   'vault', l.vault_address is not null)
                   order by app_private.agency_person_name(el.user_id), l.id), '[]'::jsonb) as loan_rows
            from app_private.employer_loans el
            join public.loans l on l.id = el.loan_id
            left join app_private.agency_takes(p.id) t on t.loan_id = el.loan_id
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

-- Add or change a company, now with the money it sends and its limit. p_currency null = leave both as they are (an app
-- from before this change). A company moved to dollars loses the fixed rate on lists that were not sent yet.
drop function if exists public.admin_agency_save_employer(uuid, text, text, int[], boolean, boolean, text, text);
create or replace function public.admin_agency_save_employer(
  p_id uuid, p_name text, p_pay_rail text, p_payday_days int[], p_is_test boolean, p_active boolean, p_note text, p_pay_note text default null,
  p_currency text default null, p_limit numeric default null)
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
  v_old app_private.employers%rowtype;
  v_cur text;
  v_limit numeric;
  v_id uuid;
  v_code text;
begin
  if char_length(v_name) not between 2 and 80 or p_pay_rail is null or p_pay_rail not in ('bank', 'wise', 'payoneer', 'usdc', 'other')
     or (p_currency is not null and p_currency not in ('USD', 'PHP')) then
    raise exception 'a company needs a name and how it pays' using errcode = '22023';
  end if;
  if p_id is not null then
    select * into v_old from app_private.employers e where e.id = p_id for no key update;
    if not found then raise exception 'company not found' using errcode = '22023'; end if;
  end if;
  v_cur := case when p_pay_rail = 'usdc' then 'USD' else coalesce(p_currency, v_old.list_currency, 'USD') end;
  v_limit := case when p_pay_rail = 'usdc' then null when p_currency is null then v_old.max_per_payday
                  else app_private.agency_clean_limit(p_limit, v_cur) end;
  if p_id is null then
    insert into app_private.employers (name, staff_code, pay_rail, payday_days, is_test, active, note, pay_note, list_currency, max_per_payday, created_by)
    values (v_name, app_private.agency_new_staff_code(), p_pay_rail, v_days, coalesce(p_is_test, false), coalesce(p_active, true), v_note, v_pay_note, v_cur, v_limit, v_admin)
    returning id, staff_code into v_id, v_code;
    perform app_private.agency_log('employer_added', v_id, null, v_admin, null, null, null, jsonb_build_object('name', v_name));
  else
    -- People agreed to the words for how this company pays. To or from USDC would make those words untrue.
    if (v_old.pay_rail = 'usdc') <> (p_pay_rail = 'usdc')
       and exists (select 1 from app_private.employer_workers x where x.employer_id = p_id and x.status in ('asked', 'confirmed')) then
      raise exception 'Staff already agreed to how this company pays. Add it again as a new company.' using errcode = '22023';
    end if;
    update app_private.employers
       set name = v_name, pay_rail = p_pay_rail, payday_days = v_days, is_test = coalesce(p_is_test, is_test),
           active = coalesce(p_active, active), note = v_note, pay_note = v_pay_note, list_currency = v_cur, max_per_payday = v_limit
     where id = p_id
    returning id, staff_code into v_id, v_code;
    if v_cur = 'USD' and v_old.list_currency = 'PHP' then
      update app_private.employer_paydays set fx_rate = null, fx_on = null
       where employer_id = p_id and sent_at is null and landed_on is null and no_pay_at is null;
    end if;
    perform app_private.agency_log('employer_changed', v_id, null, v_admin, null, null, null, null);
  end if;
  if v_limit is distinct from v_old.max_per_payday or (v_limit is not null and v_cur is distinct from v_old.list_currency) then
    perform app_private.agency_log('limit_set', v_id, null, v_admin, null, null, null,
      jsonb_build_object('from', v_old.max_per_payday, 'to', v_limit, 'currency', v_cur));
  end if;
  return jsonb_build_object('id', v_id, 'staff_code', v_code);
end;
$$;

-- "Transfer landed", as before, in the list's own money. A list nobody marked as sent keeps its amounts from here.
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
  v_cur text;
begin
  if p_landed_on is null or p_landed_on > v_today or (p_amount is not null and (p_amount < 0 or p_amount <> round(p_amount, 2))) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  select x.* into p from app_private.employer_paydays x where x.id = p_payday for update;
  if not found then raise exception 'not found' using errcode = '22023'; end if;
  v_cur := case when p.fx_rate is null then 'USD' else 'PHP' end;
  -- The pay came after all: the people the "pay did not come" mark took off the list are on it again
  -- (not the ones the company itself said it could not take).
  if p.no_pay_at is not null then
    update app_private.employer_loans
       set state = 'listed', state_reason = null, state_at = now(), state_by_admin = v_admin
     where payday_id = p.id and state = 'not_taken' and state_reason = 'no_pay'
       and state_by_admin is not null and state_by_contact is null;
  end if;
  -- Expected = what the company said it sent, else what the list asks for now.
  select coalesce(p.sent_amount, coalesce(sum(t.take), 0)) into v_expected from app_private.agency_takes(p.id) t;
  perform app_private.agency_keep_takes(p.id);
  update app_private.employer_paydays
     set landed_on = p_landed_on, landed_amount = p_amount, expected_amount = v_expected,
         landed_note = nullif(left(btrim(coalesce(p_note, '')), 300), ''), landed_at = now(), landed_by = v_admin,
         no_pay_at = null, no_pay_by = null, no_pay_note = null
   where id = p.id;
  perform app_private.agency_log('landed', p.employer_id, null, v_admin, null, p.id, null,
    jsonb_build_object('landed_on', p_landed_on, 'received', p_amount, 'expected', v_expected, 'currency', v_cur, 'days_late', greatest(p_landed_on - p.pay_on, 0)));
  return jsonb_build_object('status', 'landed', 'expected', v_expected, 'received', p_amount, 'currency', v_cur,
    'diff', case when p_amount is not null then round(p_amount - v_expected, 2) end,
    'match', case when p_amount is null then 'none' when abs(p_amount - v_expected) < 0.005 then 'matched'
                  when p_amount < v_expected then 'short' else 'over' end,
    'days_late', greatest(p_landed_on - p.pay_on, 0));
end;
$$;

-- ── 6. Who may call what (functions that already existed keep their rights) ─────────────────────────────────────
do $$
declare
  f text;
  v_private text[] := array[
    'app_private.agency_money(numeric, text)', 'app_private.agency_php_rate()', 'app_private.agency_fix_rates(uuid)',
    'app_private.agency_list_waits(app_private.employer_paydays, text)', 'app_private.agency_takes(uuid)',
    'app_private.agency_keep_takes(uuid)', 'app_private.agency_clean_limit(numeric, text)'];
  v_link text := 'public.agency_set_limit(text, numeric, text)';
  v_team text := 'public.admin_agency_save_employer(uuid, text, text, integer[], boolean, boolean, text, text, text, numeric)';
  v_anon boolean := exists (select 1 from pg_roles where rolname = 'anon');
  v_auth boolean := exists (select 1 from pg_roles where rolname = 'authenticated');
begin
  foreach f in array v_private || v_link || v_team loop
    execute format('revoke all on function %s from public', f);
    if v_anon then execute format('revoke all on function %s from anon', f); end if;
    if v_auth then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  if v_anon then execute format('grant execute on function %s to anon', v_link); end if;
  if v_auth then
    execute format('grant execute on function %s to authenticated', v_link);
    execute format('grant execute on function %s to authenticated', v_team);
  end if;
end $$;

reset lock_timeout;
