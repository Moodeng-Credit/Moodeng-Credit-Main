-- Paid services (George 2026-12-27): one page that says whether every service we depend on is up, what credit is left
-- in it and when it is paid next, so nothing runs out unseen. Page: Admin → Money → Paid services.
-- Checker: the service-watch function, every 15 minutes and whenever the page is open.
--
--   company_services        what we know and typed: the plan, its price, the next payment day, when to warn.
--   company_service_checks  what the checker last saw: up or not, credit left, and what needs us.
--   company_service_days    one reading a day, so the page can say how many days the credit lasts.
--
-- This repo is public: the plans, prices and amounts are rows in the database, never in this file.

create table if not exists public.company_services (
  key text primary key check (key ~ '^[a-z0-9-]{2,40}$'),
  name text not null,
  what_for text not null,
  if_it_stops text null,
  sort integer not null default 100,
  -- false = we have an account but do not use it now: no warnings.
  in_use boolean not null default true,
  -- plan = a fixed price every month or year; credit = money put in first; usage = billed after; free.
  pays text not null check (pays in ('plan', 'credit', 'usage', 'free')),
  price numeric null check (price >= 0),
  price_currency text not null default 'USD' check (price_currency in ('USD', 'PHP', 'THB')),
  pay_every text null check (pay_every in ('month', 'year')),
  -- A payment day we know. With pay_every it moves on by itself; the page always shows the coming one.
  next_on date null,
  next_is text not null default 'payment' check (next_is in ('payment', 'ends')),
  -- What the credit is counted in, and when it counts as low.
  unit text null check (unit in ('USD', 'PHP', 'THB', 'ETH', 'texts')),
  low_at numeric null check (low_at >= 0),
  pay_url text null check (pay_url is null or pay_url ~ '^https://'),
  note text null check (char_length(note) <= 500),
  -- For a service that cannot be read live: what one of us saw on its page, and when.
  seen_balance numeric null,
  seen_on date null,
  updated_at timestamptz not null default now(),
  updated_by uuid null references public.users(id) on delete set null
);

create table if not exists public.company_service_checks (
  key text primary key references public.company_services(key) on delete cascade,
  checked_at timestamptz not null default now(),
  status text not null default 'unknown' check (status in ('up', 'trouble', 'down', 'unknown')),
  status_words text null,
  status_since timestamptz null,
  balance numeric null,
  balance_at timestamptz null,
  used numeric null,
  used_limit numeric null,
  used_words text null,
  days_left integer null,
  next_on date null,
  -- Why the credit could not be read, and since when.
  unread text null,
  unread_since timestamptz null,
  needs jsonb not null default '[]'::jsonb,
  -- What the team chat was already told, so nothing is posted twice.
  told jsonb not null default '{}'::jsonb
);

create table if not exists public.company_service_days (
  key text not null references public.company_services(key) on delete cascade,
  day date not null,
  balance numeric not null,
  primary key (key, day)
);

alter table public.company_services enable row level security;
alter table public.company_service_checks enable row level security;
alter table public.company_service_days enable row level security;
-- Read through admin_company_services(), written by the checker (service role) and admin_save_company_service().
revoke all on public.company_services, public.company_service_checks, public.company_service_days from anon, authenticated;
grant select, insert, update, delete on public.company_services, public.company_service_checks, public.company_service_days to service_role;

create or replace function public.admin_company_services()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(
             (to_jsonb(s) - 'updated_by')
             || jsonb_build_object('check', case when c.key is null then null else to_jsonb(c) - 'key' - 'told' end)
             order by s.sort, s.name)
      from public.company_services s
      left join public.company_service_checks c on c.key = s.key), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_company_services() from public, anon;
grant execute on function public.admin_company_services() to authenticated;

-- What a person can change on the page. Only the fields that are sent are changed; null clears one.
create or replace function public.admin_save_company_service(p_key text, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  update public.company_services s set
    price = case when p_patch ? 'price' then (p_patch->>'price')::numeric else s.price end,
    pay_every = case when p_patch ? 'pay_every' then nullif(p_patch->>'pay_every', '') else s.pay_every end,
    next_on = case when p_patch ? 'next_on' then nullif(p_patch->>'next_on', '')::date else s.next_on end,
    low_at = case when p_patch ? 'low_at' then (p_patch->>'low_at')::numeric else s.low_at end,
    note = case when p_patch ? 'note' then nullif(btrim(p_patch->>'note'), '') else s.note end,
    in_use = case when p_patch ? 'in_use' then coalesce((p_patch->>'in_use')::boolean, s.in_use) else s.in_use end,
    seen_balance = case when p_patch ? 'seen_balance' then (p_patch->>'seen_balance')::numeric else s.seen_balance end,
    seen_on = case when p_patch ? 'seen_balance'
                   then case when p_patch->>'seen_balance' is null then null else (now() at time zone 'Asia/Bangkok')::date end
                   else s.seen_on end,
    updated_at = now(),
    updated_by = auth.uid()
  where s.key = p_key;
  if not found then
    raise exception 'no such service' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.admin_save_company_service(text, jsonb) from public, anon;
grant execute on function public.admin_save_company_service(text, jsonb) to authenticated;

-- What the checker needs from our own side in one read: the text-message key (it lives in the vault), how many texts
-- we send, what the AI cost this month by our own count, and the size of the database. Server only.
create or replace function public.service_watch_facts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with month as (select date_trunc('month', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles' as start),
  prices as (select coalesce((select value::jsonb from public.telegram_bot_settings where key = 'ai_prices'), '{}'::jsonb) as p),
  ai as (
    select (u.input_tokens * coalesce((pr.p -> u.model ->> 'in')::numeric, (pr.p -> 'default' ->> 'in')::numeric, 1)
          + u.output_tokens * coalesce((pr.p -> u.model ->> 'out')::numeric, (pr.p -> 'default' ->> 'out')::numeric, 4)) / 1000000 as usd
      from public.ai_usage u, prices pr, month m
     where u.at >= m.start and u.model like 'gemini%'
  )
  select jsonb_build_object(
    'unisms_key', (select decrypted_secret from vault.decrypted_secrets where name = 'UNISMS_SECRET_KEY' limit 1),
    'texts_7d', (select count(*) from private.sms_otp_sends where status = 'sent' and created_at > now() - interval '7 days')
              + (select count(*) from private.call_sms_sends where status = 'sent' and created_at > now() - interval '7 days'),
    'gemini_month_usd', (select round(coalesce(sum(usd), 0), 2) from ai),
    'gemini_last_at', (select max(at) from public.ai_usage where at > now() - interval '2 days' and model like 'gemini%'),
    'gemini_credit', (select value from public.telegram_bot_settings where key = 'gemini_credit_state'),
    'openfort_low_at', (select value from public.telegram_bot_settings where key = 'openfort_gas_alerted_at'),
    'gas_wallet', (select value from public.telegram_bot_settings where key = 'gas_wallet_address'),
    'db_bytes', pg_catalog.pg_database_size(pg_catalog.current_database())
  );
$$;
revoke all on function public.service_watch_facts() from public, anon, authenticated;
grant execute on function public.service_watch_facts() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.schedule('service-watch-15min', '13-59/15 * * * *', $job$
  select net.http_post(timeout_milliseconds := 60000,
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/service-watch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)),
    body := '{}'::jsonb);
$job$);
  end if;
end;
$$;
