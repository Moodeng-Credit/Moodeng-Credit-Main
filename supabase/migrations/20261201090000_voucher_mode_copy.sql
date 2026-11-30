-- Voucher-mode follow-up (2026-12-01, after release/tiers-data-games): the last voucher paths and numbers that did
-- not follow telegram_bot_settings 'voucher_rewards' (= app_private.voucher_mode_for, what my_pandesal().rewards_mode
-- tells the app). Owner's decisions, scratchpad/voucher-audit/REPORT.md:
--
-- 1. The affiliate swap "Take a ₱250 food voucher instead" (R7) is closed in pandesal mode. Referral pay stays what
--    the database pays today ($2 USDC per friend who repays on time, +$20 per 10 friends): no voucher, no Pandesal.
--    a. app_private.affiliate_voucher_available(user) answers false for someone in pandesal mode (the /affiliate
--       button and submit_voucher_claim both ask it). Its body is NOT copied: the live function is renamed to
--       app_private.affiliate_voucher_available_base and wrapped (the pattern of the Pandesal ledger's hook b), so
--       whatever the live body is on the day stays the rule in vouchers mode. Re-running finds the wrapper and only
--       re-creates it.
--    b. ONE more BEFORE INSERT trigger on public.voucher_claims (zz_voucher_mode_affiliate_gate): a new
--       'affiliate_payout' row for someone in pandesal mode is refused (SQLSTATE P0001, 'vouchers_closed'), whoever
--       writes it. submit_voucher_claim marks the owed $2 as 'voucher' only AFTER its insert, so a refusal leaves the
--       $2 pending (owed in USDC). Anything unexpected inside the check lets the insert through (today's behaviour),
--       as the release's zz_pandesal_voucher_gate does. Rows already written are not touched.
-- 2. public.my_pandesal() (the thin public wrapper; app_private.my_pandesal_at is not touched) also answers
--    "reward_amounts": the Pandesal each reward that replaced a voucher gives (pe_cfg rewards; defaults
--    {"first_on_time": 10, "streak_3": 15, "streak_5": 25, "grow": [{"at": 200, "amount": 50}, {"at": 400, "amount": 75}]}),
--    so the Milestones page shows the real number for the two growth rows (Pandesal earned 200 / 400); "spin": the
--    Moo-Spin prizes in Pandesal ({"grab100": 50, "food50": 25, "locked50": 25}). And "voucher_cutover_at": the
--    caller's own cutover moment (a Moo-Spin prize won before it is still a voucher). Config numbers and the caller's
--    own date only: no other person's data, no level name, same grants as before.
--
-- Vouchers mode: nothing changes (the wrapper returns the base answer, the trigger returns at once).
-- Safe to run more than once. Needs 20261130150500_pandesal_economy_ledger (voucher_mode_for, pe_cfg): without it
-- (a missing function) the wrapper and the trigger fall back to today's behaviour.
-- ROLLBACK: drop trigger zz_voucher_mode_affiliate_gate on public.voucher_claims;
--   drop function app_private.affiliate_voucher_available(uuid);
--   alter function app_private.affiliate_voucher_available_base(uuid) rename to affiliate_voucher_available;
--   and re-run 20261130150500's "create or replace function public.my_pandesal()" block.
-- Tests: supabase/tests/voucher_mode_copy.test.sql (+ the release's pandesal_economy.test.sql, section C).

-- ── 1a. affiliate_voucher_available: renamed (body untouched) and wrapped ───────────────────────────────
do $wrap$
begin
  if to_regprocedure('app_private.affiliate_voucher_available(uuid)') is null then
    if to_regprocedure('app_private.affiliate_voucher_available_base(uuid)') is null then
      raise notice 'voucher mode copy: no app_private.affiliate_voucher_available here, nothing wrapped';
      return;
    end if;
  elsif pg_get_functiondef('app_private.affiliate_voucher_available(uuid)'::regprocedure) not like '%affiliate_voucher_available_base%' then
    -- The live rule (first run, or a later migration replaced the wrapper): it becomes the base. Moved, not copied.
    drop function if exists app_private.affiliate_voucher_available_base(uuid);
    alter function app_private.affiliate_voucher_available(uuid) rename to affiliate_voucher_available_base;
  end if;
  execute $f$
    create or replace function app_private.affiliate_voucher_available(p_user uuid)
    returns boolean language plpgsql stable security definer set search_path to '' as $w$
    begin
      if not coalesce(app_private.affiliate_voucher_available_base(p_user), false) then
        return false;
      end if;
      begin
        if app_private.voucher_mode_for(p_user) = 'pandesal' then
          return false;
        end if;
      exception when others then
        null;   -- the mode cannot be read: today's answer
      end;
      return true;
    end;
    $w$
  $f$;
  execute 'revoke all on function app_private.affiliate_voucher_available(uuid) from public, anon, authenticated';
  execute 'revoke all on function app_private.affiliate_voucher_available_base(uuid) from public, anon, authenticated';
end
$wrap$;

-- ── 1b. the affiliate voucher gate ─────────────────────────────────────────────────────────────────────
create or replace function app_private.voucher_mode_affiliate_gate()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  v_closed boolean := false;
begin
  if new.reward is distinct from 'affiliate_payout' then
    return new;
  end if;
  begin
    v_closed := app_private.voucher_mode_for(new.user_id) = 'pandesal';
  exception when others then
    raise warning 'voucher_mode_affiliate_gate: %', sqlerrm;   -- unexpected: today's behaviour
    return new;
  end;
  if v_closed then
    raise exception 'vouchers_closed: affiliate pay is USDC' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
revoke all on function app_private.voucher_mode_affiliate_gate() from public, anon, authenticated;

drop trigger if exists zz_voucher_mode_affiliate_gate on public.voucher_claims;
create trigger zz_voucher_mode_affiliate_gate
  before insert on public.voucher_claims
  for each row execute function app_private.voucher_mode_affiliate_gate();

-- ── 2. my_pandesal() also gives the reward amounts ──────────────────────────────────────────────────────
-- The Pandesal each former voucher reward gives (whole numbers, clamped like every pe_cfg read). The two growth
-- rewards are keyed by the Pandesal earned they need (app_private.tier_voucher's thresholds, 200 and 400), never by a
-- name: no answer to a borrower carries a level or tier name (contract section 0). An unreadable config gives the
-- defaults (pe_cfg never fails); a missing threshold function leaves "grow" out; anything else leaves the key out.
create or replace function app_private.voucher_mode_reward_amounts()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v jsonb := app_private.pe_cfg()->'rewards';
  v_grow jsonb;
begin
  begin
    select jsonb_agg(jsonb_build_object('at', floor(t.min_pandesal)::integer, 'amount', app_private.pe_int(v->>x.k, 0, 0, 500)) order by t.min_pandesal)
      into v_grow
    from (values ('tier_prime'), ('tier_apex')) as x(k)
    cross join lateral app_private.tier_voucher(x.k) as t
    where t.min_pandesal is not null;
  exception when others then
    v_grow := null;
  end;
  return jsonb_strip_nulls(jsonb_build_object(
    'first_on_time', app_private.pe_int(v->>'first_on_time', 0, 0, 500),
    'streak_3', app_private.pe_int(v->>'streak_3', 0, 0, 500),
    'streak_5', app_private.pe_int(v->>'streak_5', 0, 0, 500),
    'grow', v_grow,
    'spin', jsonb_build_object(
      'grab100', app_private.pe_int(v->>'spin_grab100', 0, 0, 500),
      'food50', app_private.pe_int(v->>'spin_food50', 0, 0, 500),
      'locked50', app_private.pe_int(v->>'spin_locked50', 0, 0, 500))));
exception when others then
  return null;
end;
$function$;
revoke all on function app_private.voucher_mode_reward_amounts() from public, anon, authenticated;

-- The caller's own voucher cutover moment (public.voucher_cutovers): a Moo-Spin prize won before it is still a
-- voucher, one won after it is Pandesal (the Moo-Spin page names each prize by this). Null = none / unreadable.
create or replace function app_private.voucher_mode_cutover_at(p_user uuid)
returns timestamptz language plpgsql stable security definer set search_path to '' as $function$
declare
  v timestamptz;
begin
  select c.at into v from public.voucher_cutovers c where c.user_id = p_user;
  return v;
exception when others then
  return null;
end;
$function$;
revoke all on function app_private.voucher_mode_cutover_at(uuid) from public, anon, authenticated;

create or replace function public.my_pandesal()
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v := app_private.my_pandesal_at(auth.uid(), now());
  return v || jsonb_strip_nulls(jsonb_build_object('reward_amounts', app_private.voucher_mode_reward_amounts(),
    'voucher_cutover_at', app_private.voucher_mode_cutover_at(auth.uid())));
end;
$function$;
revoke all on function public.my_pandesal() from public, anon;
grant execute on function public.my_pandesal() to authenticated;
