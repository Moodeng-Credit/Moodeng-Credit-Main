-- Evidence record, phase 1 (team request, 2026-12-07): four runtime switches for the evidence cards, and a place to
-- keep the new answers that have no home yet (job start, where pay lands, GCredit use, sender answers, business
-- type, per-photo reads, the apps recording read). Nothing reads the switches yet and nothing writes the table yet:
-- later phases do. With every switch off a borrower sees no change and no rule, limit or decision moves.
--
-- Switches in telegram_bot_settings (default off), each off | test | on + <key>_test_user_ids (comma separated users.id):
--   evidence_signup           new sign-up questions and read-then-ask follow-ups (phase 2)
--   evidence_business         the wider business branch (phase 3)
--   evidence_apps_recording   the apps screen recording (phase 3)
--   evidence_dashboard        dashboard evidence cards + hippo meter (phase 4)
--
-- public.evidence_switches() → jsonb {evidence_signup, evidence_business, evidence_apps_recording, evidence_dashboard}
--   (booleans) for the signed-in person (auth.uid()). Anonymous / no user / anything unreadable = all false.
--
-- public.borrower_evidence: one row per (user, key), e.g. 'job_start_band', 'pay_lands', 'gcredit', 'sender:1',
--   'business_type', 'biz_photo:menu', 'apps_recording'. claim = which claim it backs (src/lib/evidence/claims.ts).
--   RLS on; admins may read; no borrower access and no grants to anon. Writes come later from security definer
--   functions / the service role only.
--
-- Read-only functions, SECURITY DEFINER, search_path ''. Safe to run twice. No edge function.
-- ROLLBACK: drop table public.borrower_evidence; drop function public.evidence_switches();
--           drop function app_private.evidence_switch_on(text, uuid);
--           delete from public.telegram_bot_settings
--            where key in ('evidence_signup', 'evidence_signup_test_user_ids', 'evidence_business',
--                          'evidence_business_test_user_ids', 'evidence_apps_recording',
--                          'evidence_apps_recording_test_user_ids', 'evidence_dashboard', 'evidence_dashboard_test_user_ids');
-- Tests: supabase/tests/evidence_switches.test.sql.

-- 1) Switches -------------------------------------------------------------------------------------
insert into public.telegram_bot_settings (key, value) values
  ('evidence_signup', 'off'), ('evidence_signup_test_user_ids', ''),
  ('evidence_business', 'off'), ('evidence_business_test_user_ids', ''),
  ('evidence_apps_recording', 'off'), ('evidence_apps_recording_test_user_ids', ''),
  ('evidence_dashboard', 'off'), ('evidence_dashboard_test_user_ids', '')
on conflict (key) do nothing;

-- Is this evidence switch on for this person? Only the four keys above; anything else (or unreadable) = no.
create or replace function app_private.evidence_switch_on(p_key text, p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text;
  v_ids text;
begin
  if p_user is null or p_key is null
     or p_key not in ('evidence_signup', 'evidence_business', 'evidence_apps_recording', 'evidence_dashboard') then
    return false;
  end if;
  v := lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = p_key), '')));
  if v = 'on' then
    return true;
  end if;
  if v = 'test' then
    v_ids := lower(regexp_replace(coalesce((select s.value from public.telegram_bot_settings s where s.key = p_key || '_test_user_ids'), ''), '\s', '', 'g'));
    return lower(p_user::text) = any (string_to_array(v_ids, ','));
  end if;
  return false;
exception when others then
  return false;
end;
$function$;

revoke all on function app_private.evidence_switch_on(text, uuid) from public, anon, authenticated;

create or replace function public.evidence_switches()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_me uuid := auth.uid();
begin
  return jsonb_build_object(
    'evidence_signup', app_private.evidence_switch_on('evidence_signup', v_me),
    'evidence_business', app_private.evidence_switch_on('evidence_business', v_me),
    'evidence_apps_recording', app_private.evidence_switch_on('evidence_apps_recording', v_me),
    'evidence_dashboard', app_private.evidence_switch_on('evidence_dashboard', v_me));
exception when others then
  return jsonb_build_object('evidence_signup', false, 'evidence_business', false,
                            'evidence_apps_recording', false, 'evidence_dashboard', false);
end;
$function$;

revoke all on function public.evidence_switches() from public, anon;
grant execute on function public.evidence_switches() to authenticated;

-- 2) The evidence record --------------------------------------------------------------------------
create table if not exists public.borrower_evidence (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  -- The pre-screening it came from, when there is one. Plain column (no FK) so it also works for approved borrowers.
  pre_screening_id uuid,
  claim text not null check (claim in ('identity', 'job', 'job_start', 'pay', 'pay_lands', 'payday', 'business',
                                       'side_income', 'bills', 'debts', 'betting', 'gaming', 'apps', 'need')),
  key text not null check (length(key) between 1 and 60 and key ~ '^[a-z0-9_:.-]+$'),
  value jsonb not null default '{}'::jsonb check (pg_column_size(value) < 8000),
  source text not null default 'signup' check (source in ('signup', 'dashboard', 'call', 'system')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, key)
);

create index if not exists borrower_evidence_user_claim_idx on public.borrower_evidence (user_id, claim);

alter table public.borrower_evidence enable row level security;

revoke all on public.borrower_evidence from anon, authenticated;
grant select on public.borrower_evidence to authenticated;

drop policy if exists "admins read borrower evidence" on public.borrower_evidence;
create policy "admins read borrower evidence" on public.borrower_evidence
  for select to authenticated
  using (app_private.is_moodeng_admin());
