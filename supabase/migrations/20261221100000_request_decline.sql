-- Decline THIS loan request (George, 2026-12-21: "just the request and tell us"). Not the account: loan_access_status is
-- never touched, nothing spreads to Facebook / linked / housemate rules, and they may ask again later.
--
-- Two reasons, both seen in their own papers in the last 90 days:
--   gambling          a betting line in any money history they sent: the statement step (bet_names), a proof-of-income
--                     paper (flag 'gambling', never 'gambling_not_checked'), or the pre-screening's line read. Today such a
--                     paper is refused and the request just asks for a history again, so they can send a clean one from
--                     another wallet; now the request itself is declined.
--   cash_not_landed   their history covers their payday and the pay is not in it (pay_landings 'not_landed'), and they
--                     answered "paid in cash" (paid_in_cash_says). Until now that waited for a person.
-- What is NOT here, on purpose: no history at all. The papers rule (on) already parks such a request, asks for the
-- history, and the proof guard (on) removes it after 24 h. "Couldn't check" (a read failed, Gemini down) never declines:
-- only a find counts.
--
-- Skipped: test accounts, Indonesia, anyone with a live "Let them send without papers" pass (the team's word wins), and a
-- request already on hold for another reason (first call, over cap): the person deciding that one sees the flag.
--
-- SWITCH telegram_bot_settings.request_decline (jsonb). Starts OFF.
--   {"mode": "off" | "observe" | "on", "gambling": true, "cash_not_landed": true, "days": 90}
--   observe: every request is checked and written to public.request_declines (mode 'observe'); nothing else happens.
--   on:      the request is parked (on_hold_reason 'not_sent', never shown to lenders); loan-request-telegram-notification
--            tells the borrower and the team and removes the request (_shared/requestDecline.ts).
--   A bad or missing setting reads as off. Any error inside the check = no decline.
-- Dry run, read-only:  select * from app_private.request_decline_dry_run();
-- ROLLBACK: drop trigger zz_hold_request_p0_decline on public.loans; then the functions below and the table.
set lock_timeout = '5s';

insert into public.telegram_bot_settings (key, value)
values ('request_decline', '{"mode": "off", "gambling": true, "cash_not_landed": true, "days": 90}')
on conflict (key) do nothing;

-- What was decided, one row per request checked with a reason (observe or on). Team only: no policy for anyone else.
create table if not exists public.request_declines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  loan_id uuid,
  tracking_id text,
  amount numeric,
  reasons text[] not null,
  facts jsonb not null default '{}'::jsonb,
  mode text not null check (mode in ('observe', 'on')),
  created_at timestamptz not null default now(),
  told_at timestamptz,
  told text[],
  removed_at timestamptz
);
create index if not exists request_declines_user_idx on public.request_declines (user_id, created_at desc);
create index if not exists request_declines_loan_idx on public.request_declines (loan_id);
alter table public.request_declines enable row level security;
revoke all on public.request_declines from anon, authenticated;
grant all on public.request_declines to service_role;
drop policy if exists "admins read request declines" on public.request_declines;
create policy "admins read request declines" on public.request_declines
  for select to authenticated using ((select app_private.is_moodeng_admin()));

-- The switch. Bad or missing = off, with the normal reasons.
create or replace function app_private.request_decline_settings()
returns table (mode text, gambling boolean, cash_not_landed boolean, days int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s jsonb;
begin
  begin
    select t.value::jsonb into s from public.telegram_bot_settings t where t.key = 'request_decline';
    mode := lower(trim(coalesce(s->>'mode', 'off')));
    if mode not in ('observe', 'on') then mode := 'off'; end if;
    gambling := coalesce((s->>'gambling')::boolean, true);
    cash_not_landed := coalesce((s->>'cash_not_landed')::boolean, true);
    days := greatest(1, least(365, coalesce((s->>'days')::int, 90)));
  exception when others then
    mode := 'off'; gambling := true; cash_not_landed := true; days := 90;
  end;
  return next;
end;
$$;
revoke all on function app_private.request_decline_settings() from public, anon, authenticated;

-- Why this person's request would be declined now: {"reasons": [...], "facts": {...}} or {"skip": "..."}.
-- Reads only. Never throws: an error returns no reason.
create or replace function app_private.request_decline_reasons(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cfg record;
  v_since timestamptz;
  v_reasons text[] := '{}';
  v_names text[];
  v_docs int;
  v_pre int;
  v_landing record;
begin
  select * into cfg from app_private.request_decline_settings();
  v_since := now() - make_interval(days => cfg.days);
  if p_user is null then return jsonb_build_object('skip', 'no user'); end if;
  if exists (select 1 from public.users u where u.id = p_user and (coalesce(u.is_test, false) or u.market = 'ID')) then
    return jsonb_build_object('skip', 'test or Indonesia');
  end if;
  if exists (select 1 from public.paper_passes pp where pp.user_id = p_user and pp.cancelled_at is null and pp.ends_at > now()) then
    return jsonb_build_object('skip', 'team pass');
  end if;

  if cfg.gambling then
    select coalesce(array_agg(distinct n), '{}') into v_names
    from public.borrower_statements b cross join lateral unnest(coalesce(b.bet_names, '{}'::text[])) n
    where b.user_id = p_user and b.created_at >= v_since;
    select count(*) into v_docs
    from public.income_documents d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
    where d.user_id = p_user and d.created_at >= v_since and f->>'code' = 'gambling';
    select count(*) into v_pre
    from public.pre_screenings p
    where p.user_id = p_user and p.created_at >= v_since
      and case when jsonb_typeof(p.grade->'gambling'->'count') = 'number' then (p.grade->'gambling'->>'count')::numeric > 0 else false end;
    if cardinality(v_names) > 0 or v_docs > 0 or v_pre > 0 then
      v_reasons := array_append(v_reasons, 'gambling');
    end if;
  end if;

  if cfg.cash_not_landed then
    select l.status, l.checked_at, l.payday into v_landing from public.pay_landings l where l.user_id = p_user;
    if found and v_landing.status = 'not_landed' and v_landing.checked_at >= v_since
       and exists (select 1 from public.paid_in_cash_says c where c.user_id = p_user and c.said_at >= v_since) then
      v_reasons := array_append(v_reasons, 'cash_not_landed');
    end if;
  end if;

  return jsonb_build_object(
    'reasons', to_jsonb(v_reasons),
    'facts', jsonb_strip_nulls(jsonb_build_object(
      'bet_names', case when cardinality(coalesce(v_names, '{}')) > 0 then to_jsonb(v_names[1:8]) end,
      'gambling_papers', nullif(coalesce(v_docs, 0), 0),
      'gambling_prescreens', nullif(coalesce(v_pre, 0), 0),
      'payday', case when 'cash_not_landed' = any(v_reasons) then v_landing.payday end)));
exception when others then
  raise warning 'request_decline_reasons(%): %', p_user, sqlerrm;
  return jsonb_build_object('skip', 'error', 'error', sqlerrm);
end;
$$;
revoke all on function app_private.request_decline_reasons(uuid) from public, anon, authenticated;

-- On a new request. Runs after zz_hold_request_over_cap and before zz_hold_request_papers / zz_hold_request_proof
-- (triggers of one kind fire in name order), so a declined request is never asked for papers and never parked twice.
create or replace function app_private.hold_request_decline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cfg record;
  r jsonb;
begin
  begin
    if new.loan_status <> 'Requested' or new.borrower_user_id is null or new.lender_user_id is not null
       or new.on_hold_since is not null or coalesce(new.is_test, false) then
      return new;
    end if;
    select * into cfg from app_private.request_decline_settings();
    if cfg.mode = 'off' then return new; end if;
    r := app_private.request_decline_reasons(new.borrower_user_id);
    if jsonb_array_length(coalesce(r->'reasons', '[]'::jsonb)) = 0 then return new; end if;
    insert into public.request_declines (user_id, loan_id, tracking_id, amount, reasons, facts, mode)
    values (new.borrower_user_id, new.id, new.tracking_id, new.loan_amount,
            array(select jsonb_array_elements_text(r->'reasons')), coalesce(r->'facts', '{}'::jsonb), cfg.mode);
    if cfg.mode = 'on' then
      new.on_hold_since := now();
      new.on_hold_reason := 'not_sent';
    end if;
  exception when others then
    -- Never stop someone from asking for a loan because this check broke.
    raise warning 'hold_request_decline(%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function app_private.hold_request_decline() from public, anon, authenticated;

drop trigger if exists zz_hold_request_p0_decline on public.loans;
create trigger zz_hold_request_p0_decline
  before insert on public.loans
  for each row execute function app_private.hold_request_decline();

-- Who would be declined if they asked today (approved borrowers only). Read-only, for the team.
create or replace function app_private.request_decline_dry_run()
returns table (user_id uuid, reasons text[], facts jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, array(select jsonb_array_elements_text(r.x->'reasons')), r.x->'facts'
  from public.users u
  cross join lateral (select app_private.request_decline_reasons(u.id) as x) r
  where u.loan_access_status = 'approved' and jsonb_array_length(coalesce(r.x->'reasons', '[]'::jsonb)) > 0;
$$;
revoke all on function app_private.request_decline_dry_run() from public, anon, authenticated;

-- The borrower's own newest declined request (14 days), for the app. Never says gambling: 'closed' only.
create or replace function public.my_request_decline()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'amount', d.amount,
           'at', d.created_at,
           'kind', case when 'gambling' = any(d.reasons) then 'closed' else 'cash_not_landed' end)
  from public.request_declines d
  where d.user_id = (select auth.uid()) and d.mode = 'on' and d.created_at > now() - interval '14 days'
  order by d.created_at desc
  limit 1;
$$;
revoke all on function public.my_request_decline() from public, anon;
grant execute on function public.my_request_decline() to authenticated;
