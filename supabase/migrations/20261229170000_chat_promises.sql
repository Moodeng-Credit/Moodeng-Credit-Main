-- "I will pay on Friday" on Messenger shows on the lists of who owes money (George 2026-12-29: "some people reply to us
-- they are going to repay in messenger and the dashboard cant update"). The reading is in
-- supabase/functions/_shared/chatPromises.ts, run by messenger-stuck-alerts with { chat_promises: true }.
--
-- 1) public.chat_promises: one row per message that says they will pay, can't pay yet or have paid. Server only.
-- 2) public.chat_promise_reads: up to when each chat was read.
-- 3) chat_promises_due / chat_promises_save / chat_promises_failed: for the server only.
-- 4) app_private.chat_promises_now(): what counts now for each open loan.
--    public.admin_chat_promises(): the same for Admin (Home and Collect), admins only, with their words.
--    app_private.followup_promises(): for the follow-up helper: the day, never their words.
-- 5) my_followup_board() and admin_followup_board(): as in 20261223090000, plus "promises". Re-running an older follow-up
--    migration undoes that: run this one again after.
-- 6) A job every 5 minutes that calls the function only when somebody with a loan wrote and has been quiet for 3 minutes.
-- No loan is marked paid, no due day moves, nobody is written to, and nothing counts as a contact of the helper (her pay).
--
-- Switch: telegram_bot_settings.chat_promises_since = the time to start from. No row, or a value that is not a time = off.
--   On:  insert into public.telegram_bot_settings (key, value) values ('chat_promises_since', now()::text);
--   Off: delete from public.telegram_bot_settings where key = 'chat_promises_since';   (what was saved stays on the lists)
-- ROLLBACK: select cron.unschedule('chat-promises-5min'); re-run 20261223090000_followup_mahjid.sql; drop the functions named
--   *chat_promise* and *followup_promises*, then public.chat_promises and public.chat_promise_reads.

create table if not exists public.chat_promises (
  -- Meta's id of their message: one message is saved once
  mid text primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  loan_id uuid not null references public.loans (id) on delete cascade,
  kind text not null check (kind in ('will_pay', 'cant_yet', 'says_paid')),
  -- the day they said they will pay; null = they did not say one
  day date,
  words text not null,
  said_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_promises_loan_time on public.chat_promises (loan_id, said_at desc);
create index if not exists chat_promises_user on public.chat_promises (user_id);
alter table public.chat_promises enable row level security;
revoke all on public.chat_promises from public, anon, authenticated;
grant select, insert, update, delete on public.chat_promises to service_role;

create table if not exists public.chat_promise_reads (
  contact_id text primary key,
  -- everything they wrote up to here was looked at
  read_to timestamptz not null,
  tries integer not null default 0,
  retry_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.chat_promise_reads enable row level security;
revoke all on public.chat_promise_reads from public, anon, authenticated;
grant select, insert, update, delete on public.chat_promise_reads to service_role;

create or replace function app_private.chat_promises_since()
returns timestamptz
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  return (select btrim(s.value::text, '" ')::timestamptz from public.telegram_bot_settings s where s.key = 'chat_promises_since');
exception when others then
  return null;
end;
$function$;

-- Open loans that count: the same as the lists (no test, refunded or settled loans, no test people).
create or replace function app_private.chat_promise_loans()
returns table (loan_id uuid, user_id uuid, due_on date, funded_at timestamptz)
language sql
stable security definer
set search_path to ''
as $function$
  select l.id, l.borrower_user_id, app_private.loan_next_due_on(l.id), coalesce(l.funded_at, l.created_at)
  from public.loans l
  join public.users u on u.id = l.borrower_user_id and not coalesce(u.is_test, false)
  where l.loan_status::text = 'Lent' and l.repayment_status::text in ('Unpaid', 'Partial')
    and not coalesce(l.is_test, false) and l.refunded_at is null and l.offplatform_settled_at is null;
$function$;

-- Whose chat to read now. p_contacts + p_since: a try that ignores the switch and what was read before.
create or replace function public.chat_promises_due(p_limit integer default 5, p_contacts text[] default null, p_since timestamptz default null)
returns table (contact_id text, user_id uuid, read_to timestamptz, last_seen_at timestamptz, due_on date)
language sql
stable security definer
set search_path to ''
as $function$
  select c.contact_id::text, c.user_id,
         -- Never older than the loan: a promise about the loan before it is not one about this one.
         greatest(case when p_contacts is null then r.read_to end, s.since, o.funded_at), c.last_seen_at, o.due_on
  from (select case when p_contacts is null then app_private.chat_promises_since() else p_since end as since) s
  join public.messenger_contacts c on s.since is not null and c.last_seen_at > s.since
  join lateral (select min(x.due_on) as due_on, min(x.funded_at) as funded_at
                from app_private.chat_promise_loans() x where x.user_id = c.user_id) o on o.due_on is not null
  left join public.chat_promise_reads r on r.contact_id = c.contact_id::text
  where c.last_seen_at > o.funded_at
    and case when p_contacts is not null then c.contact_id::text = any (p_contacts)
        else o.due_on <= (now() at time zone 'Asia/Manila')::date + 7
         and (r.read_to is null or c.last_seen_at > r.read_to)
         -- People write in several short messages: wait until they stop.
         and c.last_seen_at < now() - interval '3 minutes'
         and (r.retry_at is null or r.retry_at <= now()) end
  order by c.last_seen_at
  limit greatest(1, least(coalesce(p_limit, 5), 12));
$function$;

-- p_items: [{mid, kind, day, words, at}], may be empty (they wrote, but nothing about paying). Gives back how many are new.
create or replace function public.chat_promises_save(p_contact text, p_user uuid, p_read_to timestamptz, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_new integer;
begin
  insert into public.chat_promise_reads as r (contact_id, read_to) values (p_contact, p_read_to)
  on conflict (contact_id) do update set read_to = greatest(r.read_to, excluded.read_to), tries = 0, retry_at = null, updated_at = now();

  if jsonb_typeof(p_items) is distinct from 'array' then return 0; end if;
  -- The chat was moved to another account while it was read: these are not this person's words.
  if not exists (select 1 from public.messenger_contacts c where c.contact_id::text = p_contact and c.user_id = p_user) then return 0; end if;

  insert into public.chat_promises (mid, user_id, loan_id, kind, day, words, said_at)
  select i.mid, p_user, l.loan_id, i.kind, case when i.kind = 'will_pay' then i.day end, left(btrim(i.words), 400), i.at
  from jsonb_to_recordset(p_items) as i (mid text, kind text, day date, words text, at timestamptz)
  -- With two open loans: the one that is due first. Paid meanwhile = no loan, nothing to save.
  cross join lateral (select x.loan_id from app_private.chat_promise_loans() x
                      where x.user_id = p_user and x.funded_at < i.at order by x.due_on nulls last, x.loan_id limit 1) l
  where btrim(coalesce(i.mid, '')) <> '' and btrim(coalesce(i.words, '')) <> '' and i.at is not null
    and i.kind in ('will_pay', 'cant_yet', 'says_paid')
  on conflict (mid) do nothing;
  get diagnostics v_new = row_count;
  return v_new;
end;
$function$;

-- The chat or the AI could not be read: later again, 6 times, then this stretch is left alone.
create or replace function public.chat_promises_failed(p_contact text, p_from timestamptz, p_seen timestamptz)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_tries integer;
begin
  insert into public.chat_promise_reads as r (contact_id, read_to, tries, retry_at)
  values (p_contact, p_from, 1, now() + interval '10 minutes')
  on conflict (contact_id) do update set tries = r.tries + 1, retry_at = now() + (r.tries + 1) * interval '10 minutes', updated_at = now()
  returning r.tries into v_tries;
  if v_tries >= 6 then
    update public.chat_promise_reads r set read_to = greatest(r.read_to, p_seen), tries = 0, retry_at = null where r.contact_id = p_contact;
  end if;
  return v_tries;
end;
$function$;

-- What counts now for each open loan: the last thing they said. "Yes, I will pay" without a day keeps the day they said
-- before, unless they said in between that they can't, or that they paid.
create or replace function app_private.chat_promises_now()
returns table (loan_id uuid, user_id uuid, kind text, day date, words text, said_at timestamptz)
language sql
stable security definer
set search_path to ''
as $function$
  select l.loan_id, l.user_id, n.kind, coalesce(n.day, case when n.kind = 'will_pay' then e.day end), n.words, n.said_at
  from app_private.chat_promise_loans() l
  cross join lateral (select p.kind, p.day, p.words, p.said_at from public.chat_promises p
                      where p.loan_id = l.loan_id order by p.said_at desc, p.mid limit 1) n
  left join lateral (
    select p.day from public.chat_promises p
    where p.loan_id = l.loan_id and p.day is not null
      and not exists (select 1 from public.chat_promises q where q.loan_id = l.loan_id and q.kind <> 'will_pay' and q.said_at >= p.said_at)
    order by p.said_at desc, p.mid limit 1) e on true;
$function$;

create or replace function public.admin_chat_promises()
returns table (loan_id uuid, user_id uuid, kind text, day date, words text, said_at timestamptz)
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return query select * from app_private.chat_promises_now();
end;
$function$;

create or replace function app_private.followup_promises()
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  -- The same key as the cards (app_private.followup_board_for). With two loans: what they said last.
  select coalesce(jsonb_object_agg(x.key, x.said), '{}'::jsonb)
  from (select distinct on (n.user_id) md5(n.user_id::text || 'followup') as key,
               jsonb_build_object('kind', n.kind, 'day', n.day, 'said_at', n.said_at) as said
        from app_private.chat_promises_now() n order by n.user_id, n.said_at desc) x;
$function$;

revoke all on function app_private.chat_promises_since(), app_private.chat_promise_loans(), app_private.chat_promises_now(),
  app_private.followup_promises() from public, anon, authenticated;
revoke all on function public.chat_promises_due(integer, text[], timestamptz), public.chat_promises_save(text, uuid, timestamptz, jsonb),
  public.chat_promises_failed(text, timestamptz, timestamptz), public.admin_chat_promises() from public, anon, authenticated;
grant execute on function public.chat_promises_due(integer, text[], timestamptz), public.chat_promises_save(text, uuid, timestamptz, jsonb),
  public.chat_promises_failed(text, timestamptz, timestamptz) to service_role;
grant execute on function public.admin_chat_promises() to authenticated;

create or replace function public.my_followup_board()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_contract jsonb;
begin
  if v_me is null
     or not (exists (select 1 from app_private.followup_helpers h where h.user_id = v_me)
             or app_private.is_moodeng_admin()) then
    return jsonb_build_object('allowed', false);
  end if;
  v_contract := app_private.followup_contract_for(v_me);
  if (v_contract->>'enabled')::boolean and not (v_contract->>'signed')::boolean then
    return jsonb_build_object('allowed', true, 'contract_needed', true, 'contract', v_contract);
  end if;
  -- An admin with no helper row sees everyone's contacts on this page, so a missed call by anyone counts.
  return app_private.followup_board_for(v_me)
    || jsonb_build_object('allowed', true, 'contract', v_contract,
         'call_again', app_private.followup_call_again(
           case when exists (select 1 from app_private.followup_helpers h where h.user_id = v_me) then v_me end),
         'open_calls', app_private.followup_open_calls(v_me),
         'stuck', app_private.followup_stuck(),
         'extend', app_private.followup_extend(),
         'mahjid', app_private.followup_mahjid(),
         'promises', app_private.followup_promises());
end;
$$;
revoke all on function public.my_followup_board() from public, anon;
grant execute on function public.my_followup_board() to authenticated;

create or replace function public.admin_followup_board(p_who text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_who text := lower(trim(both from ltrim(trim(coalesce(p_who, '')), '@')));
  v_id uuid;
  v_username text;
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if v_who ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id, username into v_id, v_username from public.users where id = v_who::uuid;
  else
    select id, username into v_id, v_username from public.users where lower(username) = v_who order by created_at limit 1;
  end if;
  if v_id is null then
    raise exception 'No user found for %', p_who using errcode = 'P0002';
  end if;
  if not exists (select 1 from app_private.followup_helpers h where h.user_id = v_id) then
    raise exception '% is not a follow-up helper', p_who using errcode = 'P0002';
  end if;
  return app_private.followup_board_for(v_id)
    || jsonb_build_object('allowed', true, 'viewing', coalesce(nullif(trim(v_username), ''), v_who),
                          'contract', app_private.followup_contract_for(v_id),
                          'call_again', app_private.followup_call_again(v_id),
                          'stuck', app_private.followup_stuck(),
                          'extend', app_private.followup_extend(),
                          'mahjid', app_private.followup_mahjid(),
                          'promises', app_private.followup_promises());
end;
$$;
revoke all on function public.admin_followup_board(text) from public, anon;
grant execute on function public.admin_followup_board(text) to authenticated;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('chat-promises-5min', '3-59/5 * * * *', $job$
  select net.http_post(timeout_milliseconds := 10000,
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/messenger-stuck-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)
    ),
    body := '{"chat_promises": true, "start": true}'::jsonb
  )
  where exists (select 1 from public.chat_promises_due(1))
  $job$);
    -- It shares one connection with the other jobs (docs/SCHEDULED_JOBS.md).
    insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
    values ('chat-promises-5min', 5, 3, null, '3-59/5 * * * *', 60)
    on conflict (jobname) do nothing;
    perform private.cron_fold('chat-promises-5min');
  end if;
end;
$cron$;
