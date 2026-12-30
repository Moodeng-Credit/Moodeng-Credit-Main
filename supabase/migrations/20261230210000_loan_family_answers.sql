-- The family answer as it was on the day of each loan (George, 2026-12-30).
--
-- "About you" (gender, age, kids, other people they support) keeps only the LATEST answer, on public.users. So nobody
-- can study fairly whether household size goes with paying late: most people answered after their first loan. From now
-- on the answer is copied the moment a loan is asked for. Nothing reads it yet; no screen changes. docs/LOAN_HOUSEHOLD.md
--
-- Private, so NOT on public.loans (open requests there are readable by every signed-in person): its own table with no
-- client access at all, like public.loan_sick_answers. Goes with the request when that is deleted.
--
-- The moment: the row's creation in public.loans. An unfinished form lives in public.loan_request_drafts, so a row in
-- loans is always a real request, also when it starts on hold.
--
-- NO BACKFILL, on purpose: for older loans we do not know what the answer was on that day. Never fill them from
-- public.users.
--
-- The trigger can never stop a request: any error is swallowed and the loan simply gets no row here.
--
-- Safe to run twice.
-- ROLLBACK: drop trigger zz_save_loan_family_answers on public.loans; drop function app_private.save_loan_family_answers();
--   drop table public.loan_family_answers;

set lock_timeout = '5s';

-- ── 1. The answers ──
-- No checks on the values: they are checked where they are saved (public.users), and a check here could only lose a row.
create table if not exists public.loan_family_answers (
  loan_id uuid primary key references public.loans (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  kids smallint,
  others smallint,
  gender text,
  age smallint,
  -- Two times, because there are two cards. "About you" saves gender, age and kids (and others, if asked);
  -- "Your family" saves kids and others only. So kids are as old as the later of the two.
  about_you_at timestamptz,
  about_others_at timestamptz,
  taken_at timestamptz not null default now()
);
create index if not exists loan_family_answers_user_idx on public.loan_family_answers (user_id);
alter table public.loan_family_answers enable row level security;
revoke all on public.loan_family_answers from public, anon, authenticated;
comment on table public.loan_family_answers is
  'The borrower''s About-you answer as it was when they asked for this loan. From 2026-12-30 on, never backfilled. Private: no client access.';

-- ── 2. Copy it when a loan is asked for ──
create or replace function app_private.save_loan_family_answers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    insert into public.loan_family_answers (loan_id, user_id, kids, others, gender, age, about_you_at, about_others_at)
    select new.id, u.id, u.about_kids, u.about_others, u.about_gender, u.about_age, u.about_you_at, u.about_others_at
      from public.users u
     where u.id = new.borrower_user_id
       and (u.about_you_at is not null or u.about_others_at is not null)
    on conflict (loan_id) do nothing;
  exception when others then
    null; -- A missing study row is fine; a stopped loan request is not.
  end;
  return new;
end;
$$;
revoke all on function app_private.save_loan_family_answers() from public, anon, authenticated;

-- Replaced in place, not dropped first: dropping would lock the whole loans table for a moment, also against reads.
create or replace trigger zz_save_loan_family_answers
  after insert on public.loans
  for each row execute function app_private.save_loan_family_answers();
