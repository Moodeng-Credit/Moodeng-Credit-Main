-- Data first (spec 6m, George 2026-11-30): every borrower gives a little structured data at each new
-- request and each early repayment, and each loan gets one row of behaviour signals so we can learn who
-- repays. Nothing here approves, funds, rejects or changes a limit. Builds on 20261129210000_repeat_loan_observe.
--
-- Switches (telegram_bot_settings key/value; missing or anything unexpected = off). None are inserted here.
--   why_now_card         off | on | recent | always
--                          on      = what 20261129210000 shipped: re-request within 48h of repaying, the
--                                    reason card only (no quick question). Kept so 'on' never changes meaning.
--                          recent  = same 48h rule, plus ONE rotating quick question on the card
--                          always  = every request after the borrower's first funded loan, plus the question
--   repay_source_card    off | on    "Where did the money come from?" after a repayment before the 2nd half
--   income_refresh_days  0 / missing = off; N = proof of income older than N days is asked again (owner: 60)
--
-- Pieces:
--   loan_request_context.quick_question / quick_answer   the rotating question and its one-tap answer
--   why_now_card_info()          {show, question, mode} for the loan form (why_now_card_state() kept, same rule)
--   save_loan_request_context    now 6 arguments (the 4-argument one is dropped: two overloads would make
--                                named calls ambiguous). The two new ones default to null, so an older app
--                                still saves its answer exactly as before.
--   repay_sources + save_repay_source + repay_source_card_state
--   income_refresh_state()       {days, stale, proof_at}
--   repay_payment_facts          what confirm-loan-payment already knew about each repayment (method, whose
--                                wallet sent it: instant_wallet / own_wallet / unknown). Never the address.
--   loan_behaviour (view)        one row per loan, ids only. Admins read it through admin_loan_behaviour().
--                                Reads the tier at request time from the ladder's team-only table
--                                public.loan_request_tiers (20261129100000) via loan_request_tier(), and, when
--                                it exists, base_lesson_attempts (20261130110000) via loan_lesson_signals(), and
--                                the fee discount tables (20261130090000) via loan_fee_discount_signals().
--   admin_user_auto_signals      + quick answers and repay sources (Admin → user page)
--
-- No trigger on loans (a borrower-invoked trigger that touched app_private broke every request on
-- 2026-11-25). Borrower-facing functions are SECURITY DEFINER with search_path = ''.
--
-- APPLY: after 20261129210000_repeat_loan_observe.sql (and the ladder / pace / lucky-try migrations, whose
-- tables the view reads). Safe to run twice.
-- ROLLBACK: drop view public.loan_behaviour; drop function app_private.loan_lesson_signals(uuid, timestamptz, timestamptz),
--   app_private.loan_request_tier(uuid),
--   app_private.loan_fee_discount_signals(uuid),
--   public.admin_loan_behaviour(date, date),
--   public.why_now_card_info(), public.save_repay_source(uuid, text), public.repay_source_card_state(),
--   public.income_refresh_state(); re-run the save_loan_request_context / why_now_card_state /
--   admin_user_auto_signals blocks of 20261129210000 (after dropping the 6-argument save). The new tables
--   and columns can stay (nothing reads them once the functions are gone).

set lock_timeout = '5s';

-- ── 1. The rotating answer on the request's context row ─────────────────────────────────────────────────
alter table public.loan_request_context add column if not exists quick_question text;
alter table public.loan_request_context add column if not exists quick_answer text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'loan_request_context_quick_check' and conrelid = 'public.loan_request_context'::regclass) then
    alter table public.loan_request_context add constraint loan_request_context_quick_check check (
      (quick_question is null and quick_answer is null)
      or (quick_question in ('repay_plan', 'what_changed', 'next_payday', 'new_debt', 'dependents')
          and quick_answer is not null and char_length(quick_answer) <= 40));
  end if;
end $$;

-- ── 2. Quick question pool (one place; mirrored in supabase/functions/_shared/quickQuestions.ts) ─────────
create schema if not exists private;

create or replace function private.quick_options(p_question text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_question
    when 'repay_plan'   then array['salary', 'business', 'family', 'other_income', 'not_sure']
    when 'what_changed' then array['nothing', 'more_income', 'less_income', 'new_expense', 'new_job']
    when 'next_payday'  then array['this_week', 'next_week', 'two_weeks', 'later', 'no_payday']
    when 'new_debt'     then array['none', 'lending_app', 'friends_family', 'credit_card', 'other_debt']
    when 'dependents'   then array['just_me', 'kids', 'parents', 'partner', 'big_family']
  end;
$$;

create or replace function private.quick_pool()
returns text[]
language sql
immutable
set search_path = ''
as $$ select array['repay_plan', 'what_changed', 'next_payday', 'new_debt', 'dependents']; $$;

-- The question this borrower answered last (newest request with one), not counting p_except.
-- The picker and the "never twice in a row" check both use this one definition.
create or replace function private.last_quick_question(p_user uuid, p_except uuid default null)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select c.quick_question from public.loan_request_context c
  where c.user_id = p_user and c.quick_question is not null and c.loan_id is distinct from p_except
  order by c.created_at desc
  limit 1;
$$;

-- Next in the pool after the last one; the first ever is the first in the pool.
create or replace function private.next_quick_question(p_user uuid, p_except uuid default null)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select (private.quick_pool())[
    coalesce(array_position(private.quick_pool(), private.last_quick_question(p_user, p_except)), 0)
      % array_length(private.quick_pool(), 1) + 1];
$$;

-- why_now_card → off | legacy (the old 'on') | recent | always
create or replace function private.why_now_mode()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'why_now_card'), 'off')
    when 'on' then 'legacy' when 'recent' then 'recent' when 'always' then 'always' else 'off' end;
$$;

revoke all on function private.quick_options(text) from public, anon, authenticated;
revoke all on function private.quick_pool() from public, anon, authenticated;
revoke all on function private.last_quick_question(uuid, uuid) from public, anon, authenticated;
revoke all on function private.next_quick_question(uuid, uuid) from public, anon, authenticated;
revoke all on function private.why_now_mode() from public, anon, authenticated;

-- ── 3. Show the card? ──────────────────────────────────────────────────────────────────────────────────
-- {show, question, mode}. question is null for the legacy 'on' mode and whenever show is false.
create or replace function public.why_now_card_info()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  v_mode text := private.why_now_mode();
  v_show boolean := false;
begin
  if me is null or v_mode = 'off' then
    return jsonb_build_object('show', false, 'question', null, 'mode', v_mode);
  end if;
  if v_mode = 'always' then
    -- every request after their first funded loan (a cancelled / refunded one does not count)
    v_show := exists (select 1 from public.loans l
                      where l.borrower_user_id = me and l.funded_at is not null and l.refunded_at is null);
  else
    v_show := exists (select 1 from public.loans l
                      where l.borrower_user_id = me and l.repayment_status = 'Paid' and l.refunded_at is null
                        and coalesce(l.repaid_at, l.updated_at) > now() - interval '48 hours');
  end if;
  return jsonb_build_object(
    'show', v_show,
    'question', case when v_show and v_mode in ('recent', 'always') then private.next_quick_question(me) end,
    'mode', v_mode);
end;
$$;
revoke all on function public.why_now_card_info() from public, anon;
grant execute on function public.why_now_card_info() to authenticated;

-- Same signature as before; now follows the mode too (an older app keeps working).
create or replace function public.why_now_card_state()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((public.why_now_card_info() ->> 'show')::boolean, false); $$;
revoke all on function public.why_now_card_state() from public, anon;
grant execute on function public.why_now_card_state() to authenticated;

-- ── 4. Saving the answer (+ the quick answer) ──────────────────────────────────────────────────────────
drop function if exists public.save_loan_request_context(uuid, text, text, text);
create or replace function public.save_loan_request_context(
  p_loan_id uuid, p_category text, p_note text default null, p_photo_path text default null,
  p_quick_question text default null, p_quick_answer text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  note text := nullif(btrim(coalesce(p_note, '')), '');
  photo text := nullif(btrim(coalesce(p_photo_path, '')), '');
  q text := nullif(btrim(coalesce(p_quick_question, '')), '');
  a text := nullif(btrim(coalesce(p_quick_answer, '')), '');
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
  -- The quick question: both or neither; a question from the pool; one of its answers or 'rather_not';
  -- never the same question as their previous request.
  if (q is null) <> (a is null) then
    raise exception 'Quick answer incomplete' using errcode = '22023';
  end if;
  if q is not null then
    if not (q = any (private.quick_pool())) then
      raise exception 'Unknown quick question' using errcode = '22023';
    end if;
    if not (a = 'rather_not' or a = any (private.quick_options(q))) then
      raise exception 'Unknown quick answer' using errcode = '22023';
    end if;
    if q is not distinct from private.last_quick_question(me, p_loan_id) then
      raise exception 'Same quick question twice in a row' using errcode = '22023';
    end if;
  end if;
  fresh := not exists (select 1 from public.loan_request_context c where c.loan_id = p_loan_id);
  insert into public.loan_request_context (loan_id, user_id, category, note, photo_path, quick_question, quick_answer)
  values (p_loan_id, me, p_category, note, photo, q, a)
  -- One answer per request. A second call can only add the photo (the app saves the answer first, then
  -- the photo once it has uploaded). The quick answer is never replaced either.
  on conflict (loan_id) do update
    set photo_path = coalesce(public.loan_request_context.photo_path, excluded.photo_path)
    where public.loan_request_context.user_id = me;
  -- The first answer goes to the team as a reply under the request's card (any mode but off).
  if fresh and private.why_now_mode() <> 'off' then
    begin
      perform private.why_now_followup(p_loan_id);
    exception when others then
      raise warning 'why-now follow-up not sent: %', sqlerrm;
    end;
  end if;
  return true;
end;
$$;
revoke all on function public.save_loan_request_context(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.save_loan_request_context(uuid, text, text, text, text, text) to authenticated;

-- ── 5. "Where did the money come from?" (early repayment) ──────────────────────────────────────────────
create table if not exists public.repay_sources (
  loan_id uuid primary key references public.loans (id) on delete cascade,
  user_id uuid not null,
  source text not null check (source in ('salary', 'sold_something', 'business', 'family', 'borrowed_elsewhere', 'other')),
  created_at timestamptz not null default now()
);
create index if not exists repay_sources_user_idx on public.repay_sources (user_id, created_at desc);
alter table public.repay_sources enable row level security;
revoke all on public.repay_sources from public, anon, authenticated;

create or replace function public.repay_source_card_state()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'repay_source_card'), 'off') = 'on';
$$;
revoke all on function public.repay_source_card_state() from public, anon;
grant execute on function public.repay_source_card_state() to authenticated;

-- true = saved; false = switch off or already answered (nothing changes). Errors: not theirs / not an
-- early repayment / unknown answer. "Early" = fully repaid before the loan's 2nd half, the database's own
-- app_private.loan_reward_from_at (the same moment the app's getRewardFromAt / secondHalfStartAt give).
-- Only within 7 days of the repayment (the card shows on the paid screen).
create or replace function public.save_repay_source(p_loan_id uuid, p_source text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  l public.loans;
  paid timestamptz;
  inserted integer;
begin
  if me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select * into l from public.loans x where x.id = p_loan_id;
  if not found or l.borrower_user_id is distinct from me then
    raise exception 'Not your loan' using errcode = '42501';
  end if;
  if p_source is null or p_source not in ('salary', 'sold_something', 'business', 'family', 'borrowed_elsewhere', 'other') then
    raise exception 'Unknown answer' using errcode = '22023';
  end if;
  if coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'repay_source_card'), 'off') <> 'on' then
    return false;
  end if;
  paid := coalesce(l.repaid_at, l.updated_at);
  if l.repayment_status::text <> 'Paid' or l.refunded_at is not null or l.funded_at is null or l.due_date is null
     or paid is null or paid < now() - interval '7 days'
     or paid >= app_private.loan_reward_from_at(l) then
    raise exception 'Not an early repayment' using errcode = '22023';
  end if;
  insert into public.repay_sources (loan_id, user_id, source) values (p_loan_id, me, p_source)
  on conflict (loan_id) do nothing;
  get diagnostics inserted = row_count;
  return inserted = 1;
end;
$$;
revoke all on function public.save_repay_source(uuid, text) from public, anon;
grant execute on function public.save_repay_source(uuid, text) to authenticated;

-- ── 6. Proof of income freshness ──────────────────────────────────────────────────────────────────────
-- {days, stale, proof_at}. stale = their newest approved or AI-read ("looks good", undecided) proof is older
-- than income_refresh_days, and nothing newer is waiting: any newer send nobody has decided that was not
-- sent back ("resend") clears it at once, even when the AI read failed or was skipped (the team reads it),
-- so the required step can never trap someone who just sent one. No proof at all = not stale.
create or replace function public.income_refresh_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  raw text := (select btrim(s.value) from public.telegram_bot_settings s where s.key = 'income_refresh_days');
  v_days integer := case when raw ~ '^[0-9]{1,4}$' then raw::integer else 0 end;
  v_proof timestamptz;
  v_newer boolean;
begin
  if me is null or v_days <= 0 then
    return jsonb_build_object('days', greatest(v_days, 0), 'stale', false, 'proof_at', null);
  end if;
  select max(d.created_at) into v_proof from public.income_documents d
  where d.user_id = me
    and (d.decision = 'approved' or (d.decision is null and d.status = 'done' and d.verdict = 'looks_good'));
  v_newer := v_proof is not null and exists (
    select 1 from public.income_documents d
    where d.user_id = me and d.created_at > v_proof and d.decision is null
      and coalesce(d.verdict, '') <> 'resend');
  return jsonb_build_object(
    'days', v_days,
    'stale', v_proof is not null and v_proof < now() - make_interval(days => v_days) and not v_newer,
    'proof_at', v_proof);
end;
$$;
revoke all on function public.income_refresh_state() from public, anon;
grant execute on function public.income_refresh_state() to authenticated;

-- ── 7. What confirm-loan-payment knew about each repayment ──────────────────────────────────────────────
-- One row per recorded repayment (a part payment is a row too; the view reads the last one). Written by
-- the service role only (_shared/repayPaymentFacts.ts). sender: instant_wallet (their Moodeng app wallet) /
-- own_wallet (another wallet on file for them) / unknown (often an exchange). No addresses.
create table if not exists public.repay_payment_facts (
  id bigint generated always as identity primary key,
  loan_id uuid not null references public.loans (id) on delete cascade,
  method text not null check (method in ('wallet', 'base')),
  sender text not null check (sender in ('instant_wallet', 'own_wallet', 'unknown')),
  via_vault boolean not null default false,
  closed_loan boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists repay_payment_facts_loan_idx on public.repay_payment_facts (loan_id, created_at desc);
alter table public.repay_payment_facts enable row level security;
revoke all on public.repay_payment_facts from public, anon, authenticated;

-- ── 8. Indexes the view needs ─────────────────────────────────────────────────────────────────────────
-- Already covered by existing keys: loan_notifications_unique (loan_id, …), messenger_reminder_sends
-- unique (loan_id, …), game_lucky_tries unique (user_id, try_day), auth_device_log pk (user_id, …),
-- chomp_sessions_user_started_idx, pace_*_user_idx, loan_request_context_user_idx.
create index if not exists loans_borrower_created_idx on public.loans (borrower_user_id, created_at);
create index if not exists repay_check_ins_loan_idx on public.repay_check_ins (loan_id, sent_at desc);

-- ── 9. The dataset: one row per loan ──────────────────────────────────────────────────────────────────
-- Ids only: no names, phones, emails, wallet addresses, typed notes, photo paths or loan reasons.
-- Local times are Asia/Manila. Hours are rounded to 0.1. Read through admin_loan_behaviour() (admins).
-- tier_when_requested is the borrower's tier (1 to 5) when they asked: public.loan_request_tiers, saved by
-- the ladder's insert trigger (20261129100000; NULL on loans requested before it, and for accounts without
-- a tier). It is a team-only table, never a column on public.loans (borrowers read their own loans row).
-- Read through app_private.loan_request_tier(), which looks the table up by name at run time, so this file
-- also applies on a database where the ladder is not there yet (the column then reads NULL).
-- group_now is the borrower's CURRENT group (borrower_limit_ceilings.group_id), kept next to it.
-- limit_when_requested is the real limit at request time.
-- lessons_* / learning_* come from the Base lessons attempts table (20261130110000_base_lessons.sql) through
-- app_private.loan_lesson_signals(): that table is looked up by name at run time (to_regclass), so this file
-- applies before or after that migration, and the columns read NULL until the table exists.
--   lessons_attempts          attempts (lesson, games, tick box, reminder; replays for fun left out) started
--                             between the request and the repayment (or now)
--   lessons_first_try_passes  of those: lessons finished with the check opened once and no wrong answer
--   learning_wrong_picks      of those: wrong picks, all kinds together
create or replace function app_private.loan_lesson_signals(p_user uuid, p_from timestamptz, p_to timestamptz)
returns table (attempts integer, first_try_passes integer, wrong_picks integer)
language plpgsql
stable
set search_path = ''
as $function$
begin
  if p_user is null or p_from is null or to_regclass('public.base_lesson_attempts') is null then
    return query select null::integer, null::integer, null::integer;
    return;
  end if;
  return query execute
    'select count(*)::integer,
            (count(*) filter (where a.kind = ''lesson'' and a.status = ''finished'' and a.check_tries <= 1 and a.wrong_picks = 0))::integer,
            coalesce(sum(a.wrong_picks), 0)::integer
     from public.base_lesson_attempts a
     where a.user_id = $1 and not a.replay and a.started_at >= $2 and a.started_at <= coalesce($3, now())'
    using p_user, p_from, p_to;
end;
$function$;
revoke all on function app_private.loan_lesson_signals(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- discount_* come from the fee discount tables (20261130090000_fee_discount.sql), looked up by name at run
-- time in the same way, so this file applies before or after that migration (NULL until the tables exist).
--   discount_amount  the discount attached to this request when it was made (fee_discount_uses.amount: what
--                    comes off the borrower's side). NULL = no discount on this loan. Not loans.fee_discount_amount,
--                    which changes meaning once the discount is used.
--   discount_state   what became of it: attached | top_up_pending | claimed | sent | absorbed | released | void
--   discount_earned  repaying THIS loan earned a discount (a fee_discount_credits row names it). false = no.
create or replace function app_private.loan_fee_discount_signals(p_loan uuid)
returns table (amount numeric, state text, earned boolean)
language plpgsql
stable
set search_path = ''
as $function$
declare
  v_amount numeric;
  v_state text;
  v_earned boolean;
begin
  if p_loan is null then
    return query select null::numeric, null::text, null::boolean;
    return;
  end if;
  if to_regclass('public.fee_discount_uses') is not null then
    execute 'select u.amount::numeric, u.state from public.fee_discount_uses u where u.loan_id = $1 limit 1'
      into v_amount, v_state using p_loan;
  end if;
  if to_regclass('public.fee_discount_credits') is not null then
    execute 'select exists (select 1 from public.fee_discount_credits c where c.earned_loan_id = $1)'
      into v_earned using p_loan;
  end if;
  return query select v_amount, v_state, v_earned;
end;
$function$;
revoke all on function app_private.loan_fee_discount_signals(uuid) from public, anon, authenticated;

-- The tier when the loan was asked for (1 to 5), or NULL. Team only: the view below is admin-only too.
create or replace function app_private.loan_request_tier(p_loan uuid)
returns integer
language plpgsql
stable
set search_path = ''
as $function$
declare
  v_tier integer;
begin
  if p_loan is null or to_regclass('public.loan_request_tiers') is null then
    return null;
  end if;
  execute 'select t.tier from public.loan_request_tiers t where t.loan_id = $1' into v_tier using p_loan;
  return v_tier;
end;
$function$;
revoke all on function app_private.loan_request_tier(uuid) from public, anon, authenticated;

drop view if exists public.loan_behaviour;
create view public.loan_behaviour
with (security_invoker = true)
as
select
  l.id as loan_id,
  l.borrower_user_id as user_id,
  coalesce(l.is_test, false) as is_test,
  l.created_at as requested_at,
  l.funded_at,
  l.repaid_at,
  l.due_date,
  l.loan_amount,
  l.total_repayment_amount,
  l.limit_when_requested,
  app_private.loan_request_tier(l.id) as tier_when_requested,
  blc.group_id as group_now,
  pace.level as pace_level_at_request,
  v.eligible as auto_approve_eligible,
  v.reasons as auto_approve_reasons,
  ctx.category as why_now_category,
  (ctx.note is not null) as why_now_has_note,
  (ctx.photo_path is not null) as why_now_has_photo,
  ctx.quick_question,
  ctx.quick_answer,
  rs.source as repay_source,
  ci.answer as check_in_answer,
  -- passive signals
  round((extract(epoch from (l.repaid_at - l.funded_at)) / 3600)::numeric, 1) as hours_fund_to_repay,
  round((extract(epoch from (nxt.created_at - l.repaid_at)) / 3600)::numeric, 1) as hours_repay_to_next_request,
  extract(hour from (l.created_at at time zone 'Asia/Manila'))::int as request_hour_local,
  extract(isodow from (l.created_at at time zone 'Asia/Manila'))::int as request_weekday_local,
  extract(hour from (l.repaid_at at time zone 'Asia/Manila'))::int as repay_hour_local,
  extract(isodow from (l.repaid_at at time zone 'Asia/Manila'))::int as repay_weekday_local,
  pf.sender as repay_sender,
  pf.method as repay_method,
  case when l.repaid_at is null then null else rem.n end as reminders_before_paid,
  case when l.funded_at is null then null else games.n end as game_days_in_loan,
  case when l.funded_at is null then null else act.n end as days_active_in_loan,
  chg.n as answer_changes_vs_previous,
  les.attempts as lessons_attempts,
  les.first_try_passes as lessons_first_try_passes,
  les.wrong_picks as learning_wrong_picks,
  fd.amount as discount_amount,
  fd.state as discount_state,
  fd.earned as discount_earned,
  -- outcome
  case
    when l.refunded_at is not null then 'refunded'
    when l.funded_at is null then 'not_funded'
    when l.repayment_status::text = 'Paid' and l.repaid_at <= due.day_end and l.repayment_schedule_late_at is null then 'on_time'
    when l.repayment_status::text = 'Paid' then 'late'
    when now() > due.day_end then 'unpaid'
    else 'open'
  end as outcome,
  case
    when l.refunded_at is not null or l.funded_at is null then null
    when l.repayment_status::text = 'Paid' then greatest(0, ceil(extract(epoch from (l.repaid_at - due.day_end)) / 86400))::int
    else greatest(0, ceil(extract(epoch from (now() - due.day_end)) / 86400))::int
  end as late_days
from public.loans l
left join public.borrower_limit_ceilings blc on blc.user_id = l.borrower_user_id
left join public.repeat_autofund_verdicts v on v.loan_id = l.id
left join public.loan_request_context ctx on ctx.loan_id = l.id
left join public.repay_sources rs on rs.loan_id = l.id
cross join lateral (
  select case when l.due_date is null then null
              else app_private.loan_day_end((l.due_date at time zone 'UTC')::date, l.due_timezone) end as day_end
) due
left join lateral (
  select h.to_level as level from public.pace_level_history h
  where h.user_id = l.borrower_user_id and h.created_at <= l.created_at
  order by h.created_at desc limit 1
) pace on true
left join lateral (
  select k.answer from public.repay_check_ins k where k.loan_id = l.id order by k.sent_at desc limit 1
) ci on true
left join lateral (
  select n.created_at from public.loans n
  where n.borrower_user_id = l.borrower_user_id and l.repaid_at is not null and n.created_at > l.repaid_at and n.id <> l.id
  order by n.created_at limit 1
) nxt on true
left join lateral (
  select f.sender, f.method from public.repay_payment_facts f where f.loan_id = l.id order by f.created_at desc limit 1
) pf on true
left join lateral (
  select (select count(*) from public.loan_notifications ln
          where ln.loan_id = l.id and ln.email_sent_at < l.repaid_at
            and ln.notification_type::text in ('close_to_default', 'outstanding', 'overdue', 'overdue_followup_3', 'overdue_followup_7'))
       + (select count(*) from public.messenger_reminder_sends m
          where m.loan_id = l.id and m.status = 'sent' and m.sent_at < l.repaid_at) as n
) rem on true
left join lateral (
  select count(distinct d) as n from (
    select t.try_day as d from public.game_lucky_tries t
    where t.user_id = l.borrower_user_id
      and t.try_day between (l.funded_at at time zone 'Asia/Manila')::date and (coalesce(l.repaid_at, now()) at time zone 'Asia/Manila')::date
    union all
    select (c.started_at at time zone 'Asia/Manila')::date from public.chomp_sessions c
    where c.user_id = l.borrower_user_id and c.started_at between l.funded_at and coalesce(l.repaid_at, now())
    union all
    select (q.created_at at time zone 'Asia/Manila')::date from public.pace_quest_completions q
    where q.user_id = l.borrower_user_id and q.created_at between l.funded_at and coalesce(l.repaid_at, now())
    union all
    select (z.created_at at time zone 'Asia/Manila')::date from public.pace_quiz_attempts z
    where z.user_id = l.borrower_user_id and z.created_at between l.funded_at and coalesce(l.repaid_at, now())
  ) g
) games on true
left join lateral (
  select count(distinct a.seen_on) as n from public.auth_device_log a
  where a.user_id = l.borrower_user_id
    and a.seen_on between (l.funded_at at time zone 'Asia/Manila')::date and (coalesce(l.repaid_at, now()) at time zone 'Asia/Manila')::date
) act on true
-- Answer changes: the reason differs from their previous request's (1), and the quick answer differs from
-- the last time they answered the same question (1). Null when this request has no answer or it is their
-- first answer. Mirrored by answerChanges() in src/lib/loanBehaviour.ts.
left join lateral (
  select case when ctx.loan_id is null or prev.category is null then null
              else (case when prev.category <> ctx.category then 1 else 0 end)
                 + (case when same_q.quick_answer is not null and same_q.quick_answer <> ctx.quick_answer then 1 else 0 end)
         end as n
  from (select p.category from public.loan_request_context p
        where p.user_id = l.borrower_user_id and p.created_at < ctx.created_at
        order by p.created_at desc limit 1) prev
  full join (select p.quick_answer from public.loan_request_context p
             where p.user_id = l.borrower_user_id and p.created_at < ctx.created_at
               and ctx.quick_question is not null and p.quick_question = ctx.quick_question
             order by p.created_at desc limit 1) same_q on true
) chg on true
left join lateral app_private.loan_lesson_signals(l.borrower_user_id, l.created_at, l.repaid_at) les on true
left join lateral app_private.loan_fee_discount_signals(l.id) fd on true;

comment on view public.loan_behaviour is
  'Data first (spec 6m): one row per loan, ids only. Admins read it via admin_loan_behaviour(from, to). lessons_*/learning_* are NULL until the Base lessons attempts table (20261130110000) exists.';
comment on column public.loan_behaviour.tier_when_requested is 'The borrower''s tier (1 to 5) when they asked (public.loan_request_tiers, team only, written by the ladder''s insert trigger). NULL before the ladder.';
comment on column public.loan_behaviour.group_now is 'The borrower''s group NOW, not at request time (see tier_when_requested).';
comment on column public.loan_behaviour.discount_amount is 'Fee discount attached to this request when it was made (USDC off the borrower''s side). NULL = none, or the fee discount tables do not exist.';
comment on column public.loan_behaviour.discount_state is 'What became of that discount: attached | top_up_pending | claimed | sent | absorbed | released | void.';
comment on column public.loan_behaviour.discount_earned is 'Repaying this loan earned a fee discount. NULL while the fee discount tables do not exist.';
comment on column public.loan_behaviour.lessons_attempts is 'Base lessons attempts (no replays) started between the request and the repayment. NULL while public.base_lesson_attempts does not exist.';
revoke all on public.loan_behaviour from public, anon, authenticated;

-- Admins: rows whose request date (Manila) is in [p_from, p_to], newest last. Returns {rows, count,
-- truncated} as one jsonb so the API's row cap can never cut the export silently (at most 20,000 rows).
create or replace function public.admin_loan_behaviour(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
  v_count integer;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Pick a date range' using errcode = '22023';
  end if;
  -- counted on loans itself (one row per loan, same filter): cheap, the view runs once below
  select count(*) into v_count from public.loans l
  where l.created_at >= (p_from::timestamp at time zone 'Asia/Manila')
    and l.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Manila');
  select coalesce(jsonb_agg(to_jsonb(x) order by x.requested_at), '[]'::jsonb) into v_rows from (
    select b.* from public.loan_behaviour b
    where b.requested_at >= (p_from::timestamp at time zone 'Asia/Manila')
      and b.requested_at < ((p_to + 1)::timestamp at time zone 'Asia/Manila')
    order by b.requested_at
    limit 20000
  ) x;
  return jsonb_build_object('rows', v_rows, 'count', v_count, 'truncated', v_count > 20000);
end;
$$;
revoke all on function public.admin_loan_behaviour(date, date) from public, anon;
grant execute on function public.admin_loan_behaviour(date, date) to authenticated;

-- ── 10. Admin → user page: + quick answers and repay sources ───────────────────────────────────────────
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
        select c.loan_id, c.category, c.note, c.photo_path, c.quick_question, c.quick_answer, c.created_at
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
      ) x), '[]'::jsonb),
    'repay_sources', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select r.loan_id, r.source, r.created_at
        from public.repay_sources r where r.user_id = p_user_id
        order by r.created_at desc limit 5
      ) x), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.admin_user_auto_signals(uuid) from public, anon;
grant execute on function public.admin_user_auto_signals(uuid) to authenticated;

reset lock_timeout;
