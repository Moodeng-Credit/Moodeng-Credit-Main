-- First step toward fewer manual loan approvals for repeat borrowers (2026-11-29). Everything here
-- only RECORDS or SHOWS; nothing approves, funds or rejects. Funding stays a manual admin signature.
--
--   repay_next_loan_reads     the DeepSeek "ready / check / hold" read written when a loan is repaid
--                             (loan-repayment-received-notification → _shared/repayNextLoanRead.ts).
--   repeat_autofund_verdicts  per request: would a repeat request have been auto-approved, and why not
--                             (_shared/repeatAutoEligible.ts, computed in loan-request-telegram-notification).
--   loan_request_context      the borrower's "Why now?" answer on a re-request within 48h of repaying.
--                             Written only through save_loan_request_context (caller must own the loan);
--                             the owner can read their own rows, lenders and other users cannot.
--   repay_check_ins           the "Is everything okay?" Messenger check-in after a 2nd early repay in 30
--                             days, and the borrower's 1 / 2 / 3 answer.
--   loan_timing_flags         the ⚠️ "may be gaming the limit" flags the Messenger loan-timing bot already
--                             posts to the team, now also stored so the eligibility check can read them.
--   loan_request_cards        the team Telegram card's message id per request (kept only while
--                             why_now_card is on), so the "Why now?" answer can be posted as a reply.
--
-- "Why now?" reaches the team AFTER the card: the card goes out at once, as before. When the borrower's
-- answer is first saved (save_loan_request_context) and why_now_card is on, private.why_now_followup
-- calls loan-request-telegram-notification with {loanId, action: 'why_now'} (pg_net, same vault secrets
-- as private.announce_loan_request). That waits a few seconds for the card's id, posts "🕒 Why now: …" as a
-- reply under the card (a standalone line naming the request when the card id is still unknown) and saves
-- the verdict again with the answer. The card itself never carries the answer. A failure there never blocks
-- the save. Adding the photo later does not post again.
-- DEPLOY loan-request-telegram-notification BEFORE turning why_now_card on: an older copy ignores
-- `action` and would post the whole request card a second time.
--
-- Switches (telegram_bot_settings key/value; missing or anything unexpected = off):
--   repeat_autofund  off | observe | on   ('on' behaves as observe in this version)
--   why_now_card     off | on
--   repay_check_in   off | on
-- None are inserted here: they stay off until someone sets them.
--
-- No trigger on loans (a borrower-invoked trigger that touched app_private broke every request on
-- 2026-11-25). The borrower-facing functions are SECURITY DEFINER with search_path = ''.

-- ── Service-role-only tables ─────────────────────────────────────────────────────────────────────
create table if not exists public.repay_next_loan_reads (
  loan_id uuid primary key references public.loans (id) on delete cascade,
  user_id uuid not null,
  verdict text,
  timing text,
  afford text,
  reasons jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists repay_next_loan_reads_user_idx on public.repay_next_loan_reads (user_id, created_at desc);

create table if not exists public.repeat_autofund_verdicts (
  loan_id uuid primary key references public.loans (id) on delete cascade,
  user_id uuid not null,
  mode text not null,
  eligible boolean not null,
  reasons jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists repeat_autofund_verdicts_user_idx on public.repeat_autofund_verdicts (user_id, created_at desc);

create table if not exists public.repay_check_ins (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  loan_id uuid references public.loans (id) on delete set null,
  sent_at timestamptz not null default now(),
  answer smallint check (answer between 1 and 3),
  raw_text text,
  answered_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists repay_check_ins_user_idx on public.repay_check_ins (user_id, sent_at desc);

create table if not exists public.loan_timing_flags (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  kind text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists loan_timing_flags_user_idx on public.loan_timing_flags (user_id, created_at desc);

alter table public.repay_next_loan_reads enable row level security;
alter table public.repeat_autofund_verdicts enable row level security;
alter table public.repay_check_ins enable row level security;
alter table public.loan_timing_flags enable row level security;
revoke all on public.repay_next_loan_reads from public, anon, authenticated;
revoke all on public.repeat_autofund_verdicts from public, anon, authenticated;
revoke all on public.repay_check_ins from public, anon, authenticated;
revoke all on public.loan_timing_flags from public, anon, authenticated;

create table if not exists public.loan_request_cards (
  loan_id uuid primary key references public.loans (id) on delete cascade,
  chat_id text not null,
  message_id bigint not null,
  created_at timestamptz not null default now()
);
alter table public.loan_request_cards enable row level security;
revoke all on public.loan_request_cards from public, anon, authenticated;

-- ── "Why now?" answers: owner can read their own, nobody else (service role bypasses RLS) ──────
create table if not exists public.loan_request_context (
  loan_id uuid primary key references public.loans (id) on delete cascade,
  user_id uuid not null,
  category text not null check (category in ('salary_delayed', 'emergency', 'business_stock', 'bills_due', 'keep_building')),
  note text check (note is null or char_length(note) <= 200),
  photo_path text,
  created_at timestamptz not null default now()
);
create index if not exists loan_request_context_user_idx on public.loan_request_context (user_id, created_at desc);
alter table public.loan_request_context enable row level security;
revoke all on public.loan_request_context from public, anon, authenticated;
grant select on public.loan_request_context to authenticated;
drop policy if exists "loan request context: owner reads" on public.loan_request_context;
create policy "loan request context: owner reads" on public.loan_request_context
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ── private.why_now_followup: one call to loan-request-telegram-notification (action 'why_now') ────
create schema if not exists private;
create or replace function private.why_now_followup(p_loan_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'vault', 'net'
as $$
declare
  project_url text;
  service_key text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1;
  select decrypted_secret into service_key from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1;
  if project_url is null or service_key is null then
    raise warning 'Why-now follow-up skipped: Supabase project URL or secret key missing from vault.';
    return;
  end if;
  perform net.http_post(
    url := project_url || '/functions/v1/loan-request-telegram-notification',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || service_key),
    body := jsonb_build_object('loanId', p_loan_id, 'action', 'why_now'),
    -- the function waits up to ~6 s for the card's id before it posts
    timeout_milliseconds := 20000
  );
end;
$$;
revoke all on function private.why_now_followup(uuid) from public, anon, authenticated;

-- ── save_loan_request_context: the borrower saves their answer for their own open request ───────
create or replace function public.save_loan_request_context(p_loan_id uuid, p_category text, p_note text default null, p_photo_path text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  note text := nullif(btrim(coalesce(p_note, '')), '');
  photo text := nullif(btrim(coalesce(p_photo_path, '')), '');
  fresh boolean;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.loans l
    where l.id = p_loan_id and l.borrower_user_id = me and l.loan_status = 'Requested'
  ) then
    raise exception 'Not your request' using errcode = '42501';
  end if;
  if p_category is null or p_category not in ('salary_delayed', 'emergency', 'business_stock', 'bills_due', 'keep_building') then
    raise exception 'Unknown answer' using errcode = '22023';
  end if;
  if note is not null and char_length(note) > 200 then
    raise exception 'Keep it under 200 characters' using errcode = '22023';
  end if;
  -- Same bucket rules as proof of income: their own folder in income-docs (storage policy "upload own").
  if photo is not null and (position(me::text || '/why-now/' in photo) <> 1 or position('..' in photo) > 0) then
    raise exception 'Bad photo path' using errcode = '22023';
  end if;
  fresh := not exists (select 1 from public.loan_request_context c where c.loan_id = p_loan_id);
  insert into public.loan_request_context (loan_id, user_id, category, note, photo_path)
  values (p_loan_id, me, p_category, note, photo)
  -- One answer per request. A second call can only add the photo (the app saves the answer first, then
  -- the photo once it has uploaded).
  on conflict (loan_id) do update
    set photo_path = coalesce(public.loan_request_context.photo_path, excluded.photo_path)
    where public.loan_request_context.user_id = me;
  -- The first answer goes to the team as a reply under the request's card (switch why_now_card on).
  if fresh and coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'why_now_card'), 'off') = 'on' then
    begin
      perform private.why_now_followup(p_loan_id);
    exception when others then
      raise warning 'why-now follow-up not sent: %', sqlerrm;
    end;
  end if;
  return true;
end;
$$;
revoke all on function public.save_loan_request_context(uuid, text, text, text) from public, anon;
grant execute on function public.save_loan_request_context(uuid, text, text, text) to authenticated;

-- ── why_now_card_state: show the card? (switch on + they repaid a loan in the last 48h) ──────────
create or replace function public.why_now_card_state()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'why_now_card'), 'off') = 'on'
    and exists (
      select 1 from public.loans l
      where l.borrower_user_id = auth.uid()
        and l.repayment_status = 'Paid'
        and l.refunded_at is null
        and coalesce(l.repaid_at, l.updated_at) > now() - interval '48 hours'
    );
$$;
revoke all on function public.why_now_card_state() from public, anon;
grant execute on function public.why_now_card_state() to authenticated;

-- ── admin_user_auto_signals: Admin → user page (why-now answers, check-ins, last 5 verdicts) ─────
create or replace function public.admin_user_auto_signals(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'why_now', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select c.loan_id, c.category, c.note, c.photo_path, c.created_at
        from public.loan_request_context c where c.user_id = p_user_id
        order by c.created_at desc limit 5
      ) x), '[]'::jsonb),
    'check_ins', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.sent_at desc) from (
        select k.loan_id, k.sent_at, k.answer, k.raw_text, k.answered_at
        from public.repay_check_ins k where k.user_id = p_user_id
        order by k.sent_at desc limit 5
      ) x), '[]'::jsonb),
    'verdicts', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select v.loan_id, v.mode, v.eligible, v.reasons, v.created_at
        from public.repeat_autofund_verdicts v where v.user_id = p_user_id
        order by v.created_at desc limit 5
      ) x), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.admin_user_auto_signals(uuid) from public, anon;
grant execute on function public.admin_user_auto_signals(uuid) to authenticated;
