-- The risk check's STOP, wired to funding (supabase/functions/_shared/riskStop.ts).
--
-- Switch: telegram_bot_settings.risk_stop_gate = 'on' | 'off'. NO row is written here, and no row = off:
-- applying this migration changes nothing until someone sets the switch to 'on'.
--
-- With the switch on, a request whose pre-funding risk check says STOP is held off the lender board
-- (loans.on_hold_reason = 'risk_stop'), and funding it needs a written reason, saved here. One row per loan;
-- red_keys are the red checks the reason was written for (a later check with a new red line needs a new reason).
-- Team only: requested loans are publicly readable, so the reason can't live on the loan row.

create table if not exists public.risk_stop_overrides (
   loan_id uuid primary key references public.loans(id) on delete cascade,
   reason text not null check (length(btrim(reason)) >= 10),
   red_keys jsonb not null default '[]'::jsonb,
   red_titles jsonb not null default '[]'::jsonb,
   verdict_at timestamptz,
   overridden_by uuid,
   overridden_at timestamptz not null default now()
);

alter table public.risk_stop_overrides enable row level security;
revoke all on public.risk_stop_overrides from anon;
revoke insert, update, delete on public.risk_stop_overrides from authenticated;
drop policy if exists risk_stop_overrides_admin_read on public.risk_stop_overrides;
create policy risk_stop_overrides_admin_read on public.risk_stop_overrides for select to authenticated
   using (app_private.is_moodeng_admin());
