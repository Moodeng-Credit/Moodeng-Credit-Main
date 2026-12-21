-- "What happened?" on loan requests that only say "emergency" (George, 2026-12-15).
--
-- 13 funded loans gave only "emergency", "urgent" or "unexpected" as the reason, with nothing about what it was. The
-- request form now asks one question first when the reason is that vague (isVagueReason in src/lib/sickReason.ts):
-- sick or hurt, an accident, a death in the family, lost work or late pay, a bill that can't wait, just in case, or
-- something else. "Someone is sick or hurt" goes on to the four sick-person questions (20261215120000).
--
-- The answer is kept with the sick-person answers in public.loan_sick_answers (team only, no client access), so the
-- same save, the same team line under the Telegram card, the same Fund popup box and the same AI read carry it.
-- Nothing here approves, blocks or holds a request.
--
-- ORDER: run this BEFORE the app that sends p_what_happened. The new save function still takes the old call (no
-- p_what_happened), so the app on the phones today keeps working. Deploy loan-request-telegram-notification after
-- this (it reads the new column; an older copy just leaves the "what happened" line out).
-- TURN OFF: the same switch as the sick-person questions (telegram_bot_settings.sick_questions).
--
-- Safe to run twice.
-- ROLLBACK: delete from public.loan_sick_answers where who is null; then re-run parts 1, 3 and 4 of 20261215120000
--   (drop the 6-argument save_loan_sick_answers first), drop app_private.loan_what_happened and the column.

set lock_timeout = '5s';

-- ── 1. The answer ──
alter table public.loan_sick_answers add column if not exists what_happened text;
alter table public.loan_sick_answers drop constraint if exists loan_sick_answers_what_happened_check;
alter table public.loan_sick_answers add constraint loan_sick_answers_what_happened_check
  check (what_happened in ('sick', 'accident', 'death', 'income', 'bill', 'just_in_case', 'other'));
alter table public.loan_sick_answers alter column who drop not null;
-- Anything but "sick" ends it (no sick answers); "sick" or not asked = the sick-person rules as before.
alter table public.loan_sick_answers drop constraint if exists loan_sick_answers_complete;
alter table public.loan_sick_answers add constraint loan_sick_answers_complete check (
  (what_happened is not null and what_happened <> 'sick'
     and who is null and severity is null and more_costs is null and payer is null)
  or (coalesce(what_happened, 'sick') = 'sick' and who is not null and (
     (who = 'nobody' and severity is null and more_costs is null and payer is null)
     or (who <> 'nobody' and severity is not null and more_costs is not null and payer is not null))));

-- ── 2. Saved by the borrower, for their own open request, once (adds p_what_happened, last and optional) ──
drop function if exists public.save_loan_sick_answers(uuid, text, text, text, text);
create or replace function public.save_loan_sick_answers(
  p_loan_id uuid, p_who text default null, p_severity text default null, p_more_costs text default null,
  p_payer text default null, p_what_happened text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  saved int;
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
  -- The table's own checks refuse an unknown or a missing answer. The first answers stand.
  insert into public.loan_sick_answers (loan_id, user_id, what_happened, who, severity, more_costs, payer)
  values (p_loan_id, me, p_what_happened, p_who, p_severity, p_more_costs, p_payer)
  on conflict (loan_id) do nothing;
  get diagnostics saved = row_count;
  if saved = 1 then
    begin
      perform private.sick_answers_followup(p_loan_id);
    exception when others then
      raise warning 'sick-person follow-up not sent: %', sqlerrm;
    end;
  end if;
  return true;
end;
$$;
revoke all on function public.save_loan_sick_answers(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.save_loan_sick_answers(uuid, text, text, text, text, text) to authenticated;

-- ── 3. Read by the team (Fund popup) ──
create or replace function public.admin_loan_sick_answers(p_loan_id uuid)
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
  return (
    select jsonb_build_object(
      'reason', l.reason,
      'answers', (select jsonb_build_object('what_happened', s.what_happened, 'who', s.who, 'severity', s.severity,
                                            'more_costs', s.more_costs, 'payer', s.payer, 'at', s.created_at)
                    from public.loan_sick_answers s where s.loan_id = l.id))
    from public.loans l where l.id = p_loan_id);
end;
$$;
revoke all on function public.admin_loan_sick_answers(uuid) from public, anon;
grant execute on function public.admin_loan_sick_answers(uuid) to authenticated;

-- ── 4. The AI reads ──
-- sick_person only when someone answered the sick questions (a "what happened" row alone is not about illness).
create or replace function app_private.loan_sick_facts(p_loan uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.who = 'nobody' then jsonb_build_object('who', 'they say nobody is sick') else jsonb_build_object(
    'who', case s.who when 'me' then 'the borrower' when 'other' then 'another relative or friend' else 'their ' || s.who end,
    'how_serious', case s.severity when 'better' then 'getting better' when 'treated' then 'still being treated'
      when 'hospital' then 'in the hospital now' when 'long_term' then 'a long-term illness' else 'would rather not say' end,
    'more_costs_to_come', case s.more_costs when 'none' then 'none' when 'under_2k' then 'under 2,000 pesos'
      when '2k_10k' then '2,000 to 10,000 pesos' when 'over_10k' then 'over 10,000 pesos' else 'not sure' end,
    'who_else_pays', case s.payer when 'family' then 'family helps' when 'insurance' then 'insurance or PhilHealth'
      when 'charity' then 'government or charity' else 'no one else' end) end
  from public.loan_sick_answers s where s.loan_id = p_loan and s.who is not null;
$$;
revoke all on function app_private.loan_sick_facts(uuid) from public, anon, authenticated;

-- "What happened?" in plain words; null when not asked.
create or replace function app_private.loan_what_happened(p_loan uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case s.what_happened when 'sick' then 'someone is sick or hurt' when 'accident' then 'an accident, or something broke'
    when 'death' then 'a death in the family' when 'income' then 'lost work or pay is late'
    when 'bill' then 'a bill that can''t wait' when 'just_in_case' then 'nothing yet, it is just in case'
    else 'something else' end
  from public.loan_sick_answers s where s.loan_id = p_loan and s.what_happened is not null;
$$;
revoke all on function app_private.loan_what_happened(uuid) from public, anon, authenticated;

-- Their newest request still waiting for a yes; null when there is none. Never raises (the AI reads go on without it).
create or replace function app_private.open_loan_request_facts(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (
    select jsonb_strip_nulls(jsonb_build_object(
      'usd', l.loan_amount,
      'reason', left(l.reason, 240),
      'asked', l.created_at::date,
      'due', l.due_date::date,
      'what_happened', app_private.loan_what_happened(l.id),
      'sick_person', app_private.loan_sick_facts(l.id)))
    from public.loans l
    where l.borrower_user_id = p_user and l.loan_status::text = 'Requested'
    order by l.created_at desc
    limit 1);
exception when others then
  return null;
end;
$$;
revoke all on function app_private.open_loan_request_facts(uuid) from public, anon, authenticated;
