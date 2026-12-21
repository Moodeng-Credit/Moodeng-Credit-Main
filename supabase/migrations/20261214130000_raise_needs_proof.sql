-- No raise without income proof (George, 2026-12-14: "make old borrowers send proof before any raise").
--
-- New sign-ups cannot finish registration without readable income proof (20261202070000_proof_required).
-- Borrowers approved before that rule kept earning raises on what they SAID they earn: on 2026-12-14, 113 of
-- 142 approved borrowers had no proof on file. From this migration an earned raise is never lost, but it only
-- lands on the limit once the borrower has shown their income.
--
-- Switch: telegram_bot_settings.raise_needs_proof = on | off (written 'on' when missing). Rollback = set it
-- to off: raises are granted and claimed exactly as before, and raises already waiting become claimable.
--
--   1. app_private.raise_proof_state(user) -> 'ok' | 'checking' | 'send'. The ONE rule:
--        ok       = the switch is off, or an exempt Indonesian borrower (app_private.is_id_exempt: other
--                   papers, other market), or app_private.has_income_proof (a team-approved document or
--                   AI-read evidence), or what registration accepts, in the last 90 days: an income document
--                   the AI read (status done, a known type, not a "resend" verdict, not declined by the
--                   team), or a submitted statement covering 14 days or more.
--        checking = a document sent in the last day is still being read.
--        send     = nothing of the above.
--      Anything going wrong inside the check answers 'ok' with a warning (fail open, like the registration
--      gate): a broken check must never undo a repayment or freeze everyone.
--   2. app_private.grant_raise_at (THE ONE WRITER of an earned raise; every spin, step, +$1, game and bank
--      raise goes through it): the function that was there is kept untouched as grant_raise_core_at. The
--      new one only adds: no proof -> the raise is written as a WAITING claim, also for borrowers whose
--      raises used to go straight onto the limit (legacy joiners). limit_claims off = as before.
--   3. app_private.claim_limit_increase_at: kept untouched as claim_limit_increase_core_at. The new one
--      refuses while proof is missing, nothing lost:
--        {"claimed": 0, "new_limit": 15, "remaining": 2, "waiting": true, "reason": "proof", "proof": "send" | "checking"}
--      (an app that does not know "proof" shows its neutral "It is waiting for you"). The bakery's +$1
--      trade claims through the same function, so it answers "not_now" and writes nothing.
--   4. public.my_limit_claims: kept untouched as app_private.my_limit_claims_core. The new one adds
--      "proof": "ok" | "checking" | "send" when something is waiting, so the card can say it before a tap.
-- NOT changed: the team's own actions (the team's number, admin +1 level, the start amount at approval).
-- NOTE for later migrations: change the *_core functions, not the three wrappers below.
set lock_timeout = '5s';

insert into public.telegram_bot_settings (key, value) values ('raise_needs_proof', 'on') on conflict (key) do nothing;

create or replace function app_private.raise_proof_state(p_user uuid)
returns text
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_since timestamptz := now() - interval '90 days';
begin
  if p_user is null then
    return 'ok';
  end if;
  if lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'raise_needs_proof'), 'off'))) <> 'on' then
    return 'ok';
  end if;
  if coalesce(app_private.is_id_exempt(p_user), false) then
    return 'ok';
  end if;
  if coalesce(app_private.has_income_proof(p_user), false) then
    return 'ok';
  end if;
  if exists (select 1 from public.income_documents d
              where d.user_id = p_user and d.created_at >= v_since and d.status = 'done'
                and coalesce(d.doc_type, 'other') <> 'other'
                and d.verdict is distinct from 'resend' and d.decision is distinct from 'declined') then
    return 'ok';
  end if;
  if exists (select 1 from public.borrower_statements b
              where b.user_id = p_user and b.status in ('complete', 'partial')
                and coalesce(b.days_covered, 0) >= 14 and b.submitted_at >= v_since) then
    return 'ok';
  end if;
  if exists (select 1 from public.income_documents d
              where d.user_id = p_user and d.created_at >= now() - interval '1 day'
                and d.status in ('pending', 'processing')) then
    return 'checking';
  end if;
  return 'send';
exception when others then
  raise warning 'raise_proof_state failed for %: %', p_user, sqlerrm;
  return 'ok';
end;
$function$;

revoke all on function app_private.raise_proof_state(uuid) from public, anon, authenticated;

-- ── 2. the one writer ───────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('app_private.grant_raise_core_at(uuid,numeric,text,uuid,timestamptz,boolean)') is null then
    alter function app_private.grant_raise_at(uuid, numeric, text, uuid, timestamptz, boolean) rename to grant_raise_core_at;
  end if;
end $$;

create or replace function app_private.grant_raise_at(p_user uuid, p_amount numeric, p_source text, p_ref uuid, p_now timestamptz, p_claimable boolean)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
begin
  -- No proof: the raise waits as a claim (when claims are on), whatever the caller asked for.
  return app_private.grant_raise_core_at(p_user, p_amount, p_source, p_ref, p_now,
    coalesce(p_claimable, false) or app_private.raise_proof_state(p_user) <> 'ok');
end;
$function$;

revoke all on function app_private.grant_raise_core_at(uuid, numeric, text, uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function app_private.grant_raise_at(uuid, numeric, text, uuid, timestamptz, boolean) from public, anon, authenticated;

-- ── 3. the claim ────────────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('app_private.claim_limit_increase_core_at(uuid,uuid,timestamptz)') is null then
    alter function app_private.claim_limit_increase_at(uuid, uuid, timestamptz) rename to claim_limit_increase_core_at;
  end if;
end $$;

create or replace function app_private.claim_limit_increase_at(p_user uuid, p_id uuid, p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_wait numeric;
  v_state text;
begin
  if p_user is not null and p_now is not null then
    v_wait := app_private.pending_claims(p_user);
    if v_wait > 0 then
      v_state := app_private.raise_proof_state(p_user);
      if v_state <> 'ok' then
        return jsonb_build_object('claimed', 0,
          'new_limit', (select app_private.effective_limit(u.cs) from public.users u where u.id = p_user),
          'remaining', v_wait, 'waiting', true, 'reason', 'proof', 'proof', v_state);
      end if;
    end if;
  end if;
  return app_private.claim_limit_increase_core_at(p_user, p_id, p_now);
end;
$function$;

revoke all on function app_private.claim_limit_increase_core_at(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.claim_limit_increase_at(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ── 4. what the card reads ──────────────────────────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('app_private.my_limit_claims_core()') is null then
    alter function public.my_limit_claims() rename to my_limit_claims_core;
    alter function public.my_limit_claims_core() set schema app_private;
  end if;
end $$;

revoke all on function app_private.my_limit_claims_core() from public, anon, authenticated;

create or replace function public.my_limit_claims()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when x.c is null then null
    when jsonb_typeof(x.c->'total') = 'number' and (x.c->>'total')::numeric > 0
      then x.c || jsonb_build_object('proof', app_private.raise_proof_state(auth.uid()))
    else x.c end
  from (select app_private.my_limit_claims_core() as c) x;
$function$;

revoke all on function public.my_limit_claims() from public, anon;
grant execute on function public.my_limit_claims() to authenticated;
