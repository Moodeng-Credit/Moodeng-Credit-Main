-- The credit ladder: FIVE TIERS by proven income, one growth rule, claimed raises (George, 2026-11-30;
-- docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md sections 0, 1d and its addenda, 6p; first built as "five
-- groups" on 2026-11-29 and reworked in place: nothing of it was ever applied). Server side:
-- _shared/creditAndPoints.ts (LADDER_GROUPS) and _shared/creditProgression.ts. Builds on
-- 20261128190100_limit_spin_hardening.sql: apply that one first (it is not live yet either), then this one,
-- then the edge functions.
--
-- DEPLOY_NOTES (fix rounds 2026-11-29 / 2026-11-30). Steps 0-4 in one sitting, at a quiet hour. Step 5 (the
-- gate) is a SEPARATE owner decision (final review 2026-11-30): the gate may stay closed for days. Ideally open
-- it well before 2026-12-08 00:00 Bangkok (app_private.ladder5_from); if it slips past that, the date rules
-- apply from the moment it opens. THE GATE (app_private.ladder_live: "functions deployed at" set,
-- step 5) decides everything: while it is closed the database answers staging's ceilings (no tier caps, no
-- "no proof = tier 2", no $10 start at approval) and the growth step answers not_deployed WITHOUT writing
-- anything; the new edge code then runs staging's own growth code (_shared/creditProgressionStaging.ts) and
-- the old edge code does what it always did. So until step 5 every repayment grows exactly as on staging,
-- nothing is held, and it does not matter in which order the edge functions go out.
--   0. BEFORE anything: save the live body of the loan-request gate (it was never in a migration):
--        select pg_get_functiondef('public.enforce_borrower_credit_limits'::regproc);
--      Keep the output with the rollback notes. Check it differs from section 10d below only in the limit
--      line (15 -> 10, 140 -> 135). If it differs anywhere else, STOP and fold the live body in first.
--      Also check that nobody is above the cap this file enforces everywhere:
--        select count(*) from public.users where cs > 135;      -- expected 0; if not, tell the owner first
--      and run the rolled-back borrower insert test of the loans triggers (spec section 5). It is
--      ESSENTIAL for this file: the limit-at-request trigger function now also reads the borrower's tier
--      (app_private.limit_ceiling, in its own block that swallows any error; SECURITY DEFINER).
--      Count the +$1s saved today (from 2026-12-08 they land on their own, one a run, inside the month's cap):
--        select count(*) from public.limit_spin_bonus_bank;
--   0b. CLAIMED RAISES START OFF. Until the website with the Claim button is live, a raise must not wait
--      for a tap nobody can make. This file writes the switch itself: telegram_bot_settings 'limit_claims' =
--      'off' when the row is missing (a row that is already there is left as it is), and a missing row reads
--      OFF too. Nothing to do by hand before step 3. Check after applying:
--        select value from public.telegram_bot_settings where key = 'limit_claims';     -- expected: off
--      After step 8 (the website is live):  update public.telegram_bot_settings set value = 'on' where key = 'limit_claims';
--   1. Deploy the edge function admin-messenger FIRST. The database calls it with the new 'spin_held' shape
--      ({items: [...]}) from the first unlock run after step 3; the new function still accepts the old shape.
--   2. Apply 20261128190100_limit_spin_hardening.sql (once: it refuses to run again after step 3).
--   3. Apply, in this order: this file (it notes "migrated_at" in public.ladder_deploy_state),
--      20261128200000_chomp_bonus_proof.sql, 20261129110000_game_lucky_try.sql,
--      20261129150000_pace_engine.sql (switched off).
--   4. Deploy EVERY edge function that grows a limit or imports _shared/creditProgression.ts /
--      _shared/repaymentFollowUps.ts: confirm-loan-payment, telegram-webhook, video-call-reminders,
--      admin-call-approvals (and any other the import search finds on the day). Check each one is live.
--   5. When the owner decides (not necessarily the same sitting; while closed: staging's ceilings, growth code,
--      unlock job, limit notice, approval amount, and no lucky try), by hand, once:
--        select app_private.ladder_mark_functions_deployed();
--      It stores "functions deployed at" and OPENS THE GATE: from then on the tiers apply and the growth step
--      works; every loan repaid BEFORE that moment was staging's code's and is refused ('before_deploy').
--   6. Right after step 5, markers for raises the staging code made since step 3 (p_to = now, the default):
--        select app_private.backfill_window_progressions();
--      Read its answer ({"looked_at", "marked"}); running it again must answer "marked": 0.
--   7. Nothing to release: no 'not_deployed' hold is recorded any more (fix round 2026-11-30). A loan
--      repaid before step 5 that should have grown and did not: select public.admin_allow_loan_growth(
--      '<loan id>', 'what was checked'); then Re-run growth on the user page.
--   8. Deploy the website.
--   9. Checks: select * from public.ladder_deploy_state;  (both times set)
--              select count(*) from public.loan_growth_holds where reason = 'not_deployed' and resolved_at is null;  (0)
--              select public.admin_held_spins();           (as an admin; the first unlock run sends ONE
--              Discord message listing every spin already stuck)
--              one test repayment by a team account: a row in public.loan_progressions.
--
-- WHAT THIS CHANGES
--   1. The tiers. app_private.ladder_groups(): the ONE table in SQL (same numbers as LADDER_GROUPS in
--      TypeScript; src/test/creditLeveling.test.ts checks they match). Ids g1..g5 = tiers 1..5:
--        1 NO LOAN  under P10,000         no growth BY ANY PATH, keeps the limit they have (only the team's
--                                         +1 level button moves it; a team number above it raises nothing)
--        2 STARTER  P10,000 to P14,000    cap $25, starts $10, at most $3 in any 30 days, step +$1, spin +$1
--        3 CORE     over 14,000 to 20,000 cap $35, starts $15, $5 a month, step up to +$5, spin +$1 / +$2
--        4 GROWTH   over 20,000 to 25,000 cap $60, starts $15, $10 a month, step up to +$10, spin +$3 / +$5
--        5 PRIME    over P25,000          cap $80, starts $15, $10 a month, step up to +$10, spin +$3 / +$5
--      Names are for the team only. ladder5_from() (the switch date, 2026-12-08 00:00 Bangkok) and
--      ladder_legacy_before() (2026-09-01 00:00 Bangkok) are unchanged.
--   2. app_private.limit_ceiling: the borrower's TIER by PROVEN income: a team-approved document (90 days)
--      -> its tier; AI-read evidence (a clean payslip, or what the income questions proved) -> the lower of
--      said and shown, at most tier 4, never below the no-proof tier; no proof -> what they said, at most
--      tier 2. A team row wins. Tier 1 is frozen at the limit they have; with a recorded pass
--      (public.tier1_passes, public.admin_set_tier1_pass) it is treated as tier 2. Borrowers who joined
--      before 2026-09-01 and Indonesia (users.market = 'ID') get exactly what the old function returned
--      (kept as limit_ceiling_legacy), plus "group": null: the tiers do not apply to them.
--      Nobody's limit is cut, and nobody above their tier's cap grows.
--   3. AI-read evidence (unchanged readers): safe_num, prescreen_payslip_monthly_php, limit_ai_evidence,
--      admin_ceiling_review_list; plus the hook limit_intake_evidence (20261129200000 fills it in).
--   4. public.my_limit_ceiling: what the borrower's app sees: ceiling, mode, budget, budget_left, step,
--      prizes, early_days, notches, notches_for, prior, source, answered, proof_until, and two new facts:
--      has_proof (yes / no only) and income_ask (the server switch telegram_bot_settings 'income_ask',
--      'on' | 'off', default off). Never the peso figure, the tier, its name, or the review.
--      NEW KEY FOR THE APP (2026-11-30, with the notch bar, mode 'budget' only):
--        "sure_needs_repay": true | false
--      true  = they have NO counted repayment in the last 30 days: a full notch bar stays full and gives
--              nothing, and a saved +$1 does not land, until they repay a loan that counts (at their full
--              limit, on time, 7 days or more after funding). The app should say so when the bar is full
--              (notches = notches_for), e.g. "Repay a loan on time to unlock your +$1".
--      false = they have one: the bar pays out as before.
--      (The lucky try's answer carries the same key, true, when a lost try left the bar full and waiting.)
--   5. borrower_limit_ceilings.group_id (nullable); ceiling check relaxed from >= 15 to >= 10;
--      admin_set_limit_ceiling takes whole dollars 10..80 and an optional tier; admin_limit_ceiling shows
--      the tier, the month (cap / used / left), notches, banked +$1s, claims, the tier 1 pass.
--   6. guard_ladder_inputs: a borrower can only move their own income answer DOWN, new answers included.
--   7. THE GROWTH RULE (section 7): one rule for tiers 2 to 5, decided by the database from the loan
--      itself: under 7 days after funding nothing; held into its second half and on time -> the tier's
--      step; earlier -> ONE spin drawn here from public.ladder_settings (most lose); late -> nothing. Every
--      raise is cut to the month's cap and the limit cap.
--      ON TIME IS REQUIRED TO GROW (owner, 2026-11-30), for every borrower who joined from 2026-09-01
--      EXCEPT INDONESIA, on every rule: the tier rule, the +$10 step and the first spin ladder, also for a
--      loan funded before the switch date. A loan paid after its due day earns no step and no spin ('none',
--      reason 'late').
--      Two groups keep the rule they had (lateness does not block their step):
--        * legacy joiners (before 2026-09-01), and
--        * INDONESIA (users.market = 'ID'), whenever they joined (owner, 2026-11-30: Indonesia is exempt from
--          the on-time requirement and from everything else new in this release; an Indonesian borrower
--          keeps the +$10 step in the loan's second half, late or not, exactly as before).
--      The bigger old-ladder step ($20 -> $40) is still for legacy joiners only (the join date), never for
--      an Indonesian borrower who joined later. The same two groups never see the "paid late" notice
--      (my_limit_notice), and evaluateCreditProgression in both TypeScript copies takes the market.
--      public.my_limit_notice tells the borrower so (new keys, see section 10b):
--        "late": true | false, "late_since": the repayment time or null public.apply_loan_progression keeps its 5
--      arguments (the 7-argument one from the hardening file is dropped).
--   7a. THE SURE PATH: notches from lost spins / lost lucky tries (5 = a guaranteed +$1), every 3rd COUNTED
--      repayment = a guaranteed +$1, banked when it cannot land (limit_spin_bonus_bank.amount) and landed
--      by the unlock job. A repayment COUNTS (app_private.loan_repay_counts) when the loan was asked for at
--      the borrower's FULL usable limit, paid on time, and not sooner than 7 days after funding. A smaller
--      loan counts for nothing (three $1 loans a week used to earn +$1 a week).
--      GAMES ALONE DO NOT CLIMB THE LADDER (spec 6q): the notch bar's +$1 is only EARNED when the borrower
--      has at least one counted repayment in the last 30 days (app_private.repaid_lately_at). Without one
--      the bar stays full (no notch is used up, nothing is granted, nothing is banked) and pays out at
--      their next counted repayment or their next lost spin / try after it. Saved +$1s land only under the
--      same condition.
--   6p. CLAIMED RAISES (spec 6p): every earned raise of a tiered borrower is a row in public.limit_claims
--      until they tap Claim (public.claim_limit_increase, public.my_limit_claims); caps are charged when it
--      is earned. Switch telegram_bot_settings 'limit_claims': only 'on' is on; 'off', anything else and a
--      missing row are OFF (this file inserts 'off' when the row is missing). A CLAIM RESPECTS THE BORROWER'S STATE TODAY: it is refused (nothing lost, it waits) while
--      they are overdue, paused, not approved, blocked or tier 1, and it never takes the stored limit above
--      their CURRENT ceiling or team-set number (the rest keeps waiting). claim_limit_increase answers
--        {"claimed": 2, "new_limit": 17, "remaining": 0}
--        {"claimed": 0, "new_limit": 15, "remaining": 2, "waiting": true, "reason": "overdue" | "hold"}
--        {"claimed": 5, "new_limit": 25, "remaining": 5, "waiting": true, "reason": "ceiling"}
--      "Your raise is waiting" goes out on ONE channel (Messenger inside its 24-hour window, else WhatsApp)
--      and ONCE per earned raise: admin-messenger reserves public.limit_claims.told_at before it sends.
--      ("hold" = not possible right now, with no reason given to the borrower; never a tier.) Switch telegram_bot_settings 'limit_claims' ('on' also when missing | 'off').
--   8. app_private.unlock_limit_spins_at: waiting spins are capped again when they open; stuck spins are
--      marked once and the team told once; banked +$1s land, one per borrower per run.
--   9. limit_boost_spins: nullable columns kind, held_since, held_reason, held_alert_tried_at,
--      held_alerted_at. The tier when a loan was asked for is saved in public.loan_request_tiers (one row
--      per loan, written by the insert trigger; TEAM ONLY). It is NOT a column on public.loans: borrowers
--      can read their own loans row, and a tier must never reach a borrower.
--  10. my_limit_notice also carries the new "paid late, so the limit did not grow this time" notice
--      ("late", "late_since"; the old keys "show", "limit", "since" are unchanged).
--      The $10 floor: effective_limit(), the limit-at-request trigger, my_limit_notice, notify_limit_up (a rise
--      from $10 is announced; nothing is sent for a claim), enforce_borrower_credit_limits,
--      record_loan_payment and apply_idr_peg_on_repayment (the limit they record), link_credit_facility_loan
--      (loans under $10, not $15, are skipped as tests). Those last five are the live bodies with only that
--      number changed.
--  11. app_private.apply_group_start: sets a never-funded tier 2 borrower's limit to $10 (called at approval
--      by 20261129200000, for everyone approved, placed by the income questions or not, and by
--      admin_set_tier1_pass).
--  12. Kept from the fix rounds of 2026-11-29: the month counts every raise in a closed 30-day window; the
--      deploy window (ladder_deploy_state, loan_growth_holds, backfill_window_progressions); one confirmed
--      alert for stuck spins; every limit reads as at most $135.
--      New tables: ladder_deploy_state, loan_growth_holds, limit_budget_extras, tier1_passes,
--      ladder_settings, limit_sure_state, limit_sure_events, limit_claims, loan_request_tiers.
--   Switches after this file: the GATE is closed until ladder_mark_functions_deployed() (DEPLOY_NOTES 5):
--   staging's ceilings and start, staging's growth (by its own code), nothing held;
--   limit_claims is OFF (raises are applied at once; set 'on' once the website with the Claim button is
--   live); income_ask reads OFF.
--
-- Safe to run more than once, also AFTER the later migrations (the pace engine, the income questions): the
-- three hooks they replace are only created when missing, and the limit-at-request trigger function is left
-- alone when the pace engine's version is in place. No existing row is rewritten: new nullable columns
-- (one with a default: the bank's amount = 1), one check constraint
-- swapped for a looser one, functions replaced, one trigger re-created (its WHEN clause changes).
-- DDL on users / loans / limit_boost_spins / limit_spin_bonus_bank / borrower_limit_ceilings gives up after 5 seconds if it cannot get
-- its lock (error 55P03, nothing changed): run the migration again.
--
-- ROLLBACK ORDER (if ever needed; nothing here is destructive)
--   a. Redeploy the previous edge functions (they call the 7-argument apply_loan_progression).
--   b. Re-run 20261128190100_limit_spin_hardening.sql. It REFUSES to run while public.ladder_deploy_state
--      exists (so that nobody undoes the ladder by accident). For a deliberate rollback, in the same session:
--        set moodeng.allow_hardening_rerun = 'yes';
--      then run the file: it restores apply_loan_progression (7 arguments),
--      unlock_limit_spins_at, my_limit_notice, my_next_limit_spin and the limit-at-request trigger function.
--      Then: drop function public.apply_loan_progression(uuid, text, numeric, numeric, numeric);
--   c. Restore from their last migrations: limit_ceiling + guard_ladder_inputs (20261128030000),
--      my_limit_ceiling (20261127010000), admin_limit_ceiling + admin_set_limit_ceiling (20261128010000; drop
--      the 4-argument admin_set_limit_ceiling first), notify_limit_up + its trigger (20261125180000),
--      record_loan_payment (20261107170000), apply_idr_peg_on_repayment (20261107200000),
--      link_credit_facility_loan (20261107140000), enforce_borrower_credit_limits (the number 10 back to 15).
--   d. Optional: drop the new functions, the columns on limit_boost_spins (kind, held_since, held_reason,
--      held_alert_tried_at, held_alerted_at), group_id, and the tables
--      ladder_deploy_state, loan_growth_holds, limit_budget_extras, tier1_passes, ladder_settings,
--      limit_sure_state, limit_sure_events, loan_request_tiers. limit_claims: first make sure nothing is waiting
--      (select count(*) from public.limit_claims where claimed_at is null), or set limit_claims 'off' and let
--      borrowers claim what they earned. limit_spin_bonus_bank.amount: leave it (the old functions ignore it). Leaving them is harmless. Put the ceiling check back to >= 15
--      only if no row is below 15. enforce_borrower_credit_limits: restore the body saved in DEPLOY_NOTES
--      step 0 (10 back to 15, 135 back to 140).
--   e. The game lucky try: re-run 20261128200000_chomp_bonus_proof.sql (restores chomp_level_reward).
--   f. Redeploy the previous admin-messenger LAST (the old one answers 200 to the new 'spin_held' shape
--      without posting; harmless, but stuck spins would then be marked alerted by nobody and retried hourly).
--   Limits already raised stay raised (a limit is never lowered).
--
-- Tests: supabase/tests/ladder5.test.sql, supabase/tests/game_lucky_try.test.sql (the long random run).

-- ── 1. the tiers, the dates, the floor ──────────────────────────────────────────────────────────────────
-- THE FIVE TIERS (George, 2026-11-30; spec section 1d and its addenda). Admin-only names; a borrower never
-- sees a tier and is never told that tiers differ. The ids g1..g5 are kept from the first build (columns,
-- checks and team rows already use them): g1 = tier 1 ... g5 = tier 5.
--   tier name      proven monthly income      limit cap  start  growth in any 30 days   full step  spin prizes
--   1    NO LOAN   under P10,000              no loans   -      none                    -          -
--   2    STARTER   P10,000 to P14,000         $25        $10    $3                      +$1        +$1
--   3    CORE      over P14,000 to P20,000    $35        $15    $5                      up to +$5  +$1, +$2
--   4    GROWTH    over P20,000 to P25,000    $60        $15    $10                     up to +$10 +$3, +$5
--   5    PRIME     over P25,000               $80        $15    $10                     up to +$10 +$3, +$5
-- min_php is the lower edge as written above (tier 2 starts AT P10,000; tiers 3 to 5 start just OVER their
-- edge: exactly P14,000 is tier 2, exactly P20,000 tier 3, exactly P25,000 tier 4). ladder_group_for_php is
-- the one function that reads an amount.
-- budget_usd: the most the stored limit may grow in any rolling 30 days, whatever the reason.
-- step_usd:   the most ONE repayment may add (a loan held into its second half, on time).
-- early_max:  the largest spin prize (the settings row can only choose prizes up to it).
-- Tier 1 has no growth and no top of its own: such a borrower keeps the limit they have (limit_ceiling).
-- Same numbers as LADDER_GROUPS in TypeScript (src/config/creditTiers.ts, _shared/creditAndPoints.ts).
drop function if exists app_private.ladder_groups();
create function app_private.ladder_groups()
returns table (id text, pos integer, name text, min_php numeric, start_usd numeric, top_usd numeric, mode text,
               budget_usd numeric, step_usd numeric, early_max numeric)
language sql
immutable
set search_path to ''
as $function$
  values
    ('g1'::text, 1, 'NO LOAN'::text, 0::numeric, null::numeric, null::numeric, 'none'::text, null::numeric, null::numeric, null::numeric),
    ('g2', 2, 'STARTER', 10000, 10, 25, 'budget', 3, 1, 1),
    ('g3', 3, 'CORE', 14000, 15, 35, 'budget', 5, 5, 2),
    ('g4', 4, 'GROWTH', 20000, 15, 60, 'budget', 10, 10, 5),
    ('g5', 5, 'PRIME', 25000, 15, 80, 'budget', 10, 10, 5);
$function$;

-- Loans funded from this moment use the five-group growth rules; earlier loans keep the rules they had.
create or replace function app_private.ladder5_from()
returns timestamptz
language sql
immutable
set search_path to ''
as $function$
  select timestamptz '2026-12-08 00:00:00+07';
$function$;

-- Borrowers who joined before this are left exactly as they were (George, 2026-11-28).
create or replace function app_private.ladder_legacy_before()
returns timestamptz
language sql
immutable
set search_path to ''
as $function$
  select timestamptz '2026-09-01 00:00:00+07';
$function$;

-- The tier a PROVEN monthly peso income belongs to (upper edges are inclusive: the stricter reading).
create or replace function app_private.ladder_group_for_php(p_php numeric)
returns text
language sql
immutable
set search_path to ''
as $function$
  select case
    when p_php is null or p_php < 10000 then 'g1'
    when p_php <= 14000 then 'g2'
    when p_php <= 20000 then 'g3'
    when p_php <= 25000 then 'g4'
    else 'g5' end;
$function$;

-- The group a team number stands for when the team did not name one: the lowest group whose top holds it.
create or replace function app_private.ladder_group_for_ceiling(p_ceiling numeric)
returns text
language sql
immutable
set search_path to ''
as $function$
  select coalesce(
    (select g.id from app_private.ladder_groups() g where g.top_usd >= floor(p_ceiling) order by g.top_usd limit 1),
    'g5');
  -- (tier 1 has no top, so a team number never stands for tier 1 on its own; the team names it explicitly.)
$function$;

-- A limit as every rule reads it: none saved (or zero) = $15, never under $10, never over $135.
-- Same as getEffectiveCreditLimit in TypeScript (verified borrower).
create or replace function app_private.effective_limit(p_cs numeric)
returns numeric
language sql
immutable
set search_path to ''
as $function$
  select case when p_cs is null or p_cs <= 0 then 15::numeric else least(greatest(p_cs, 10), 135) end;
$function$;

revoke all on function app_private.ladder_groups() from public, anon, authenticated;
revoke all on function app_private.ladder5_from() from public, anon, authenticated;
revoke all on function app_private.ladder_legacy_before() from public, anon, authenticated;
revoke all on function app_private.ladder_group_for_php(numeric) from public, anon, authenticated;
revoke all on function app_private.ladder_group_for_ceiling(numeric) from public, anon, authenticated;
revoke all on function app_private.effective_limit(numeric) from public, anon, authenticated;

-- ── 5 + 9. new columns (nothing existing changes) ───────────────────────────────────────────────────────
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
  v_name text;
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;

  -- The team may name the group; null = worked out from the number (ladder_group_for_ceiling).
  alter table public.borrower_limit_ceilings add column if not exists group_id text;
  if not exists (select 1 from pg_constraint c
                 where c.conrelid = 'public.borrower_limit_ceilings'::regclass and c.conname = 'borrower_limit_ceilings_group_id_check') then
    alter table public.borrower_limit_ceilings
      add constraint borrower_limit_ceilings_group_id_check check (group_id in ('g1', 'g2', 'g3', 'g4', 'g5'));
  end if;
  -- The floor is $10 now. Every existing row passed ">= 15", so it passes ">= 10": no row is touched.
  for v_name in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.borrower_limit_ceilings'::regclass and c.contype = 'c'
      and c.conname <> 'borrower_limit_ceilings_min_10'
      and pg_get_constraintdef(c.oid) ~ 'ceiling_usd >= \(?15'
  loop
    execute format('alter table public.borrower_limit_ceilings drop constraint %I', v_name);
  end loop;
  if not exists (select 1 from pg_constraint c
                 where c.conrelid = 'public.borrower_limit_ceilings'::regclass and c.conname = 'borrower_limit_ceilings_min_10') then
    alter table public.borrower_limit_ceilings add constraint borrower_limit_ceilings_min_10 check (ceiling_usd >= 10);
  end if;

  -- kind: null or 'spin' = the first spin rules (loans funded before ladder5_from); 'early' / 'full' = the
  -- monthly budget (an early repayment's small draw / a second-half repayment taking what is left).
  -- held_since / held_reason: set by the unlock job the first time it could not open this spin because
  -- growth is paused or the borrower is not approved; cleared when it opens.
  alter table public.limit_boost_spins
    add column if not exists kind text,
    add column if not exists held_since timestamptz,
    add column if not exists held_reason text;
  if not exists (select 1 from pg_constraint c
                 where c.conrelid = 'public.limit_boost_spins'::regclass and c.conname = 'limit_boost_spins_kind_check') then
    alter table public.limit_boost_spins
      add constraint limit_boost_spins_kind_check check (kind in ('spin', 'early', 'full'));
  end if;

  -- When the team was last sent an alert about this stuck spin (at most one try an hour), and when
  -- admin-messenger confirmed the alert really reached Discord (public.mark_spins_alerted).
  alter table public.limit_boost_spins
    add column if not exists held_alert_tried_at timestamptz,
    add column if not exists held_alerted_at timestamptz;

  -- One row: when this migration first ran, and when the new edge functions took over (set once, see
  -- DEPLOY_NOTES). A loan repaid before functions_deployed_at was handled by the OLD code, which raised
  -- limits without a marker: the growth step refuses it unless the team recorded a hold for it.
  create table if not exists public.ladder_deploy_state (
    id boolean primary key default true check (id),
    migrated_at timestamptz not null default now(),
    functions_deployed_at timestamptz,
    set_by text
  );
  insert into public.ladder_deploy_state (id) values (true) on conflict (id) do nothing;
  -- backfill_done_at: set by app_private.backfill_window_progressions; until then no loan repaid before
  -- "functions deployed at" is released (the deploy order, enforced). not_deployed_alerted_at: the one
  -- "repayments are being held" team alert was handed to a caller.
  alter table public.ladder_deploy_state
    add column if not exists backfill_done_at timestamptz,
    add column if not exists not_deployed_alerted_at timestamptz;

  -- Growth that was due on a loan but not applied (paused, not approved, an error), or a loan the team
  -- checked by hand and allowed to be re-run. One row per loan, kept after the loan grows (resolved_at).
  create table if not exists public.loan_growth_holds (
    loan_id uuid primary key references public.loans(id) on delete cascade,
    user_id uuid not null,
    reason text not null,
    detail text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    resolved_at timestamptz
  );

  -- Limit raises that count toward the monthly budget but are neither a spin nor a step: a game lucky-try
  -- win ('game'), a pace-engine quest bump ('quest'). app_private.spin_budget_used adds them up.
  -- result: what the re-run finally answered for this loan (set with resolved_at).
  alter table public.loan_growth_holds add column if not exists result text;

  create table if not exists public.limit_budget_extras (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.users(id) on delete cascade,
    kind text not null,
    amount numeric not null check (amount > 0),
    ref uuid,
    created_at timestamptz not null default now()
  );
  -- 'game' = a lucky-try win, 'quest' = a pace-engine bump, 'admin' = the team's +1 level button,
  -- 'sure' = a guaranteed +$1 of the sure path (app_private.sure_bump_at, or a banked one landing),
  -- 'claim' = an old waiting raise claimed after its own 30 days, under a tier that dropped since it was
  -- earned (app_private.claim_limit_increase_at: it is charged to the month it lands in).
  alter table public.limit_budget_extras drop constraint if exists limit_budget_extras_kind_check;
  alter table public.limit_budget_extras add constraint limit_budget_extras_kind_check check (kind in ('game', 'quest', 'admin', 'sure', 'claim'));

  -- The bank of saved +$1 raises (live since 20261128060000: one row per borrower = one saved +$1). It now
  -- holds a COUNT: every existing row reads as 1 (the default), nothing is rewritten.
  alter table public.limit_spin_bonus_bank add column if not exists amount integer not null default 1;
  if not exists (select 1 from pg_constraint c
                 where c.conrelid = 'public.limit_spin_bonus_bank'::regclass and c.conname = 'limit_spin_bonus_bank_amount_check') then
    alter table public.limit_spin_bonus_bank add constraint limit_spin_bonus_bank_amount_check check (amount between 1 and 20);
  end if;

  -- A person confirmed a tier 1 borrower (proven income under P10,000) after the harsh check: they are
  -- treated as tier 2 from then on. Written at approval for people the income questions placed in tier 1
  -- (20261129200000) and by public.admin_set_tier1_pass. Team-only; the borrower is never told.
  create table if not exists public.tier1_passes (
    user_id uuid primary key references public.users(id) on delete cascade,
    source text not null default 'admin',
    note text,
    passed_by uuid,
    passed_at timestamptz not null default now()
  );

  -- The tier the borrower was in when they ASKED for a loan (1 to 5). One row per loan, written once by
  -- the insert trigger on loans (app_private.save_loan_request_tier), never changed afterwards. No row =
  -- no tier (legacy joiners, Indonesia, a loan from before this file, or the tier could not be read).
  -- TEAM ONLY, for the loan behaviour dataset (spec 6m). It is its own table and NOT a column on
  -- public.loans on purpose: a borrower can read their own loans row (the app selects every column, and
  -- record_loan_payment hands the whole row back), so anything on that row reaches the borrower.
  -- No foreign key to loans, on purpose: the row is written from a BEFORE INSERT trigger, when the loan row
  -- is not there yet (a foreign key would fail right there; one checked later could fail the borrower's
  -- whole request). If a loan row is ever deleted its tier row stays behind and is simply never read.
  create table if not exists public.loan_request_tiers (
    loan_id uuid primary key,
    user_id uuid not null,
    tier integer not null check (tier between 1 and 5),
    created_at timestamptz not null default now()
  );
  create index if not exists loan_request_tiers_user_idx on public.loan_request_tiers (user_id);

  -- Spec 6p: a raise the borrower EARNED (a step, a won spin, a lucky-try win, a guaranteed +$1) and has
  -- not tapped "Claim" for yet. The monthly cap and the limit cap were checked and charged when the row was
  -- written; claiming (public.claim_limit_increase) only moves the amount onto users.cs. No expiry.
  -- source: 'step' | 'spin' | 'game' | 'sure' | 'bank'. ref: the loan, the lucky try, or nothing.
  create table if not exists public.limit_claims (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.users(id) on delete cascade,
    amount numeric not null check (amount > 0),
    source text not null check (source in ('step', 'spin', 'game', 'sure', 'bank')),
    ref uuid,
    earned_at timestamptz not null default now(),
    claimed_at timestamptz,
    from_limit numeric,
    to_limit numeric
  );
  -- claimed_amount: how much of this raise is on the limit already. Normally 0 (waiting) or the whole
  -- amount (claimed_at set). In between only when a claim was cut by the borrower's ceiling of that day: the
  -- rest (amount - claimed_amount) keeps waiting, on the same row.
  alter table public.limit_claims add column if not exists claimed_amount numeric not null default 0;
  if not exists (select 1 from pg_constraint c
                 where c.conrelid = 'public.limit_claims'::regclass and c.conname = 'limit_claims_claimed_amount_check') then
    alter table public.limit_claims add constraint limit_claims_claimed_amount_check check (claimed_amount >= 0 and claimed_amount <= amount);
  end if;
  -- told_at: when the borrower was told "your raise is waiting" (review 2026-11-30, S10). The edge function
  -- admin-messenger sets it in ONE statement before it sends (only where it is still null), so the message
  -- for one earned raise goes out once, whatever calls it twice; it clears it again when no channel could
  -- deliver. Null = not told (also for every row from before this column).
  alter table public.limit_claims add column if not exists told_at timestamptz;
  -- budget_at_earn: the tier's 30-day number when the raise was earned (fix round 2026-11-30, review). A
  -- claim after the tier DROPPED is held to the current tier's number too (claim_limit_increase_at).
  alter table public.limit_claims add column if not exists budget_at_earn numeric;
  create index if not exists limit_claims_user_idx on public.limit_claims (user_id, earned_at desc);
  create index if not exists limit_claims_waiting_idx on public.limit_claims (user_id) where claimed_at is null;

  -- One row of tunable numbers (spin chances, the sure path, the 7-day rule). app_private.ladder_rules()
  -- reads it over built-in defaults and clamps every number to the hard limits written there, so a wrong
  -- row can make growth slower but never faster than the tier table allows.
  create table if not exists public.ladder_settings (
    id boolean primary key default true check (id),
    rules jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
  );
  insert into public.ladder_settings (id, rules) values (true, '{}'::jsonb) on conflict (id) do nothing;

  -- The sure path: notches from lost spins and lost lucky tries, and the count of on-time repayments.
  create table if not exists public.limit_sure_state (
    user_id uuid primary key references public.users(id) on delete cascade,
    notches integer not null default 0 check (notches >= 0),
    repaid_count integer not null default 0 check (repaid_count >= 0),
    updated_at timestamptz not null default now()
  );
  -- One row per thing that happened on the sure path (the audit trail, and what makes each loan / spin /
  -- lucky try count exactly once: a unique index on (kind, ref)).
  --   notch_spin (ref = loan)  notch_game (ref = lucky try)  repaid (ref = loan)
  --   bump (a guaranteed +$1 raised the limit)  banked (it was saved instead)  landed (a saved one raised it)
  --   bank_full (it could not be given now and the bank already holds 20: it was NOT earned, amount 0)
  create table if not exists public.limit_sure_events (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.users(id) on delete cascade,
    kind text not null,
    ref uuid,
    reason text,
    amount numeric not null default 0,
    created_at timestamptz not null default now()
  );
  alter table public.limit_sure_events drop constraint if exists limit_sure_events_kind_check;
  alter table public.limit_sure_events add constraint limit_sure_events_kind_check
    check (kind in ('notch_spin', 'notch_game', 'repaid', 'bump', 'banked', 'landed', 'bank_full'));
  create unique index if not exists limit_sure_events_once on public.limit_sure_events (kind, ref)
    where kind in ('notch_spin', 'notch_game', 'repaid') and ref is not null;
  create index if not exists limit_sure_events_user_idx on public.limit_sure_events (user_id, created_at desc);
  create index if not exists limit_budget_extras_user_idx on public.limit_budget_extras (user_id, created_at desc);
  create index if not exists loan_progressions_user_idx on public.loan_progressions (user_id, created_at desc);

  comment on column public.borrower_limit_ceilings.group_id is
    'The ladder group the team chose for this borrower (g1..g5). Null: worked out from ceiling_usd (app_private.ladder_group_for_ceiling).';
  comment on column public.limit_boost_spins.kind is
    'null/spin = first spin rules (loan funded before the switch, app_private.ladder5_from); early = monthly-budget spin for an early repayment; full = second-half repayment taking the rest of the month''s budget.';
  comment on column public.limit_boost_spins.held_since is
    'When the unlock job first could not open this spin because growth is paused or the borrower is not approved. Cleared when it opens.';
  comment on column public.limit_boost_spins.held_alerted_at is
    'When the team alert about this stuck spin was confirmed sent (admin-messenger spin_held). Null = not yet: the unlock job tries again, at most once an hour (held_alert_tried_at).';

  perform set_config('lock_timeout', v_before, true);
end
$ddl$;
alter table public.ladder_deploy_state enable row level security;
alter table public.loan_growth_holds enable row level security;
alter table public.limit_budget_extras enable row level security;
alter table public.tier1_passes enable row level security;
alter table public.ladder_settings enable row level security;
alter table public.limit_sure_state enable row level security;
alter table public.limit_sure_events enable row level security;
alter table public.limit_claims enable row level security;
alter table public.loan_request_tiers enable row level security;
revoke all on public.limit_claims from anon, authenticated;
-- No policy and no grant: only the service role and the security-definer functions here can read it.
revoke all on public.loan_request_tiers from public, anon, authenticated;
comment on table public.loan_request_tiers is
  'TEAM ONLY. The borrower''s tier (1 to 5) when they asked for each loan. Written once by the loans insert trigger (app_private.save_loan_request_tier). Never shown to a borrower; never put on public.loans.';
revoke all on public.ladder_deploy_state, public.loan_growth_holds, public.limit_budget_extras from anon, authenticated;
revoke all on public.tier1_passes, public.ladder_settings, public.limit_sure_state, public.limit_sure_events from anon, authenticated;

-- ── 3. AI-read evidence (from the branch income-evidence-rule, unchanged readers) ───────────────────────
-- A number out of text, or null. Never raises. "NaN", "Infinity" and "-Infinity" are NOT numbers here
-- (Postgres would read them as numeric values that compare above everything, so a "NaN" chance or prize
-- in a settings row would have read as "always wins the largest prize"): they come back as null.
create or replace function app_private.safe_num(p_text text)
returns numeric
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v numeric;
begin
  if p_text is null or btrim(p_text) = '' then
    return null;
  end if;
  v := btrim(p_text)::numeric;
  if v::text in ('NaN', 'Infinity', '-Infinity') then
    return null;
  end if;
  return v;
exception when others then
  return null;
end;
$function$;

-- One whole number out of a settings row: unreadable (not a number, NaN, Infinity, the wrong type) or
-- absurdly large (above p_max) = the built-in default; below p_min = p_min. Never raises, and always
-- gives back a plain integer the rules can use.
create or replace function app_private.rule_int(p_text text, p_default integer, p_min integer, p_max integer)
returns integer
language sql
immutable
set search_path to ''
as $function$
  select case
    when x.v is null or x.v > p_max then p_default
    when x.v < p_min then p_min
    else floor(x.v)::integer end
  from (select app_private.safe_num(p_text) as v) x;
$function$;

revoke all on function app_private.rule_int(text, integer, integer, integer) from public, anon, authenticated;

-- Monthly pesos from the pre-screening income read (pre_screenings.grade->'income'->'read'), or null when it
-- does not qualify. Qualifies: a readable peso payslip with no problem and no warnings and a net pay.
-- Pay period (period_start..period_end, inclusive):
--   13-16 days  -> a half-month payslip: net pay x 2
--   over 35 days -> several months on one slip: scaled down to 30 days
--   anything else, or no dates -> net pay as it is (a lower bound; never doubled on a guess)
create or replace function app_private.prescreen_payslip_monthly_php(p_read jsonb)
returns numeric
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_read jsonb := p_read;
  v_net numeric;
  v_start date;
  v_end date;
  v_days integer;
begin
  if v_read is null then
    return null;
  end if;
  -- Older rows could hold the read as a JSON string.
  if jsonb_typeof(v_read) = 'string' then
    v_read := (v_read #>> '{}')::jsonb;
  end if;
  if jsonb_typeof(v_read) <> 'object' then
    return null;
  end if;
  if coalesce(v_read->>'doc_type', '') <> 'payslip'
     or upper(coalesce(v_read->>'currency', '')) <> 'PHP'
     or coalesce(v_read->>'readable', '') <> 'true'
     or btrim(coalesce(v_read->>'problem', '')) <> ''
  then
    return null;
  end if;
  if v_read ? 'warnings' and jsonb_typeof(v_read->'warnings') <> 'null' then
    if jsonb_typeof(v_read->'warnings') <> 'array' or jsonb_array_length(v_read->'warnings') > 0 then
      return null;
    end if;
  end if;
  v_net := app_private.safe_num(v_read->>'net_pay');
  if v_net is null or v_net <= 0 then
    return null;
  end if;
  v_start := app_private.safe_date(v_read->>'period_start');
  v_end := app_private.safe_date(v_read->>'period_end');
  if v_start is not null and v_end is not null then
    v_days := v_end - v_start + 1;
    if v_days between 13 and 16 then
      return round(v_net * 2);
    elsif v_days > 35 then
      return round(v_net * 30 / v_days);
    end if;
  end if;
  return round(v_net);
exception when others then
  return null;
end;
$function$;

-- The AI-read evidence that counts for one borrower, or null:
--   {"monthly_php": 15000, "evidence": "pre_screening" | "document", "dated": "2026-11-15"}
-- (a) their LATEST graded pre-screening, when it is good (verdict 'good', not rejected by the team) and the
--     income score is 9 or 10 out of 10;
-- (b) uploaded payslips nobody decided yet whose AI check is clean: finished, green, "looks good",
--     score 85+, no flags.
-- Only items dated in the last 90 days (same clock as approved proof). The lowest figure wins.
create or replace function app_private.limit_ai_evidence(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with ps as (
    select p.grade->'income' as inc, p.graded_at, p.verdict, p.team_decision, p.team_rejected_at
    from public.pre_screenings p
    where p.user_id = p_user and p.graded_at is not null and p.grade is not null
    order by p.graded_at desc
    limit 1
  ),
  items as (
    select app_private.prescreen_payslip_monthly_php(ps.inc->'read') as php,
      least(coalesce(app_private.safe_date(
        case when jsonb_typeof(ps.inc->'read') = 'object' then ps.inc->'read'->>'period_end' end), ps.graded_at::date),
        ps.graded_at::date) as dated,
      'pre_screening'::text as evidence
    from ps
    where ps.verdict = 'good'
      and ps.team_rejected_at is null
      and coalesce(ps.team_decision, '') <> 'not_fit'
      and app_private.safe_num(ps.inc->>'score') >= 9
    union all
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type),
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date),
      'document'
    from public.income_documents d
    where d.user_id = p_user
      and d.decision is null
      and d.status = 'done'
      and d.doc_type = 'payslip'
      and d.risk = 'green'
      and d.verdict = 'looks_good'
      and d.score >= 85
      and upper(coalesce(d.extracted->>'currency', '')) = 'PHP'
      and (d.flags is null or jsonb_typeof(d.flags) = 'null'
           or (jsonb_typeof(d.flags) = 'array' and jsonb_array_length(d.flags) = 0))
  )
  select jsonb_build_object('monthly_php', i.php, 'evidence', i.evidence, 'dated', i.dated)
  from items i
  where i.php > 0 and i.dated >= current_date - 90
  order by i.php asc, i.dated desc
  limit 1;
$function$;

revoke all on function app_private.safe_num(text) from public, anon, authenticated;
revoke all on function app_private.prescreen_payslip_monthly_php(jsonb) from public, anon, authenticated;
revoke all on function app_private.limit_ai_evidence(uuid) from public, anon, authenticated;

-- ── 1c. the tunable numbers ─────────────────────────────────────────────────────────────────────────────
-- Defaults (owner, 2026-11-30) with public.ladder_settings.rules laid over them, key by key:
--   early_min_days   7    a loan repaid sooner than this after funding earns nothing (never read below 7)
--   spin             per tier, in order: [{"usd": prize, "pct": chance}]; the rest of 100 loses
--                    tier 2: +$1 20%   tier 3: +$1 20%, +$2 10%   tier 4: +$3 25%, +$5 10%   tier 5: +$3 28%, +$5 12%
--   sure             notches_for_bump 5 (never read below 3), repay_every 3 (never below 2),
--                    notch_spin 1 / notch_lucky_try 1 (notches a lost spin / a lost lucky try adds; 0 or 1)
--   tier1_ai_bar     85   the AI pass bar of the harsh check (read by the edge functions; never below 85)
-- To tune:  update public.ladder_settings set rules = rules || '{"spin": {"g2": [{"usd": 1, "pct": 15}]}}', updated_at = now();
-- (a "spin" object replaces the whole default spin table: give all four tiers.)
-- JUNK IN THE ROW NEVER BREAKS A REPAYMENT (app_private.rule_int, app_private.safe_num): a value that is not
-- a number (text, a list, NaN, Infinity) or is absurdly large reads as the default above; a value below the
-- floor reads as the floor. Sanity tops: early_min_days 60, notches_for_bump 100, repay_every 100,
-- tier1_ai_bar 100. A "spin" that is not an object reads as the default table; inside a spin object an
-- entry that cannot be read simply never wins.
create or replace function app_private.ladder_rules()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with d as (
    select jsonb_build_object(
      'early_min_days', 7,
      'spin', jsonb_build_object(
        'g2', jsonb_build_array(jsonb_build_object('usd', 1, 'pct', 20)),
        'g3', jsonb_build_array(jsonb_build_object('usd', 1, 'pct', 20), jsonb_build_object('usd', 2, 'pct', 10)),
        'g4', jsonb_build_array(jsonb_build_object('usd', 3, 'pct', 25), jsonb_build_object('usd', 5, 'pct', 10)),
        'g5', jsonb_build_array(jsonb_build_object('usd', 3, 'pct', 28), jsonb_build_object('usd', 5, 'pct', 12))),
      'sure', jsonb_build_object('notches_for_bump', 5, 'repay_every', 3, 'notch_spin', 1, 'notch_lucky_try', 1),
      'tier1_ai_bar', 85) as rules
  ),
  s as (
    select coalesce((select case when jsonb_typeof(x.rules) = 'object' then x.rules end from public.ladder_settings x), '{}'::jsonb) as rules
  ),
  m as (
    select d.rules || (s.rules - 'sure')
      || jsonb_build_object('sure', (d.rules->'sure') || case when jsonb_typeof(s.rules->'sure') = 'object' then s.rules->'sure' else '{}'::jsonb end) as r
    from d, s
  )
  select m.r || jsonb_build_object(
    'early_min_days', app_private.rule_int(m.r->>'early_min_days', 7, 7, 60),
    'tier1_ai_bar', app_private.rule_int(m.r->>'tier1_ai_bar', 85, 85, 100),
    'spin', case when jsonb_typeof(m.r->'spin') = 'object' then m.r->'spin' else d.rules->'spin' end,
    'sure', jsonb_build_object(
      'notches_for_bump', app_private.rule_int(m.r->'sure'->>'notches_for_bump', 5, 3, 100),
      'repay_every', app_private.rule_int(m.r->'sure'->>'repay_every', 3, 2, 100),
      'notch_spin', app_private.rule_int(m.r->'sure'->>'notch_spin', 1, 0, 1),
      'notch_lucky_try', app_private.rule_int(m.r->'sure'->>'notch_lucky_try', 1, 0, 1)))
  from m, d;
$function$;

-- 0 <= x < 1 from the last 48 random bits of a version-4 UUID (core Postgres, no extension).
create or replace function app_private.random_unit()
returns numeric
language sql
volatile
set search_path to ''
as $function$
  select ('x' || right(replace(gen_random_uuid()::text, '-', ''), 12))::bit(48)::bigint / 281474976710656.0;
$function$;

-- What a spin lands on for a tier, from a roll (0 <= roll < 1): the prize in whole dollars, or 0 = "Try
-- again next time". Chances come from the settings row; prizes above the tier's largest (early_max) are cut
-- to it, a chance is never read as more than what is left of 100, and anything unreadable loses.
create or replace function app_private.spin_prize(p_group text, p_roll numeric)
returns numeric
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_odds jsonb := app_private.ladder_rules()->'spin'->p_group;
  v_max numeric;
  v_at numeric := 0;
  v_pct numeric;
  v_usd numeric;
  o jsonb;
begin
  select g.early_max into v_max from app_private.ladder_groups() g where g.id = p_group;
  if v_max is null or v_max <= 0 or p_roll is null or p_roll < 0 or p_roll >= 1
     or v_odds is null or jsonb_typeof(v_odds) <> 'array' then
    return 0;
  end if;
  for o in select * from jsonb_array_elements(v_odds) loop
    v_pct := least(greatest(coalesce(app_private.safe_num(o->>'pct'), 0), 0), 100 - v_at);
    v_usd := floor(coalesce(app_private.safe_num(o->>'usd'), 0));
    if v_usd >= 1 and p_roll * 100 >= v_at and p_roll * 100 < v_at + v_pct then
      return least(v_usd, v_max);
    end if;
    v_at := v_at + v_pct;
  end loop;
  return 0;
end;
$function$;

-- The prizes a tier's wheel can show (cut to the tier's largest), smallest first. For the borrower's own
-- wheel only; never the chances.
create or replace function app_private.spin_prizes(p_group text)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((
    select jsonb_agg(distinct least(floor(app_private.safe_num(o->>'usd')), g.early_max))
    from app_private.ladder_groups() g,
         jsonb_array_elements(case when jsonb_typeof(app_private.ladder_rules()->'spin'->p_group) = 'array'
                                   then app_private.ladder_rules()->'spin'->p_group else '[]'::jsonb end) o
    where g.id = p_group and g.early_max > 0
      and floor(app_private.safe_num(o->>'usd')) >= 1 and app_private.safe_num(o->>'pct') > 0), '[]'::jsonb);
$function$;

revoke all on function app_private.ladder_rules() from public, anon, authenticated;
revoke all on function app_private.random_unit() from public, anon, authenticated;
revoke all on function app_private.spin_prize(text, numeric) from public, anon, authenticated;
revoke all on function app_private.spin_prizes(text) from public, anon, authenticated;

-- ── 1d. claimed raises: the switch and what is waiting (the rules are in section 6p below) ─────────────
create or replace function app_private.limit_claims_on()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  -- Only 'on' is on. A missing row, 'off' and anything unreadable are OFF: a raise must never wait for a
  -- "Claim" button that may not be live.
  select lower(btrim(coalesce((select t.value from public.telegram_bot_settings t where t.key = 'limit_claims'), 'off'))) = 'on';
$function$;

-- The switch starts OFF: written here when the row is missing. A row that is already there (also 'on',
-- when this file is run again later) is never changed.
insert into public.telegram_bot_settings (key, value) values ('limit_claims', 'off')
on conflict (key) do nothing;

-- What is waiting to be claimed, in dollars (the part of each earned raise that is not on the limit yet).
create or replace function app_private.pending_claims(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((select sum(c.amount - c.claimed_amount) from public.limit_claims c where c.user_id = p_user and c.claimed_at is null), 0);
$function$;

revoke all on function app_private.limit_claims_on() from public, anon, authenticated;
revoke all on function app_private.pending_claims(uuid) from public, anon, authenticated;

-- ── 1b. hooks for later migrations ──────────────────────────────────────────────────────────────────────
-- growth_rule_override(user): 'budget' = this borrower is treated with TIER 2's step, spin sizes and
--   monthly cap for now (spec 6j: pace level 2+, until back to level 0; or a team pin), whatever their tier;
--   null = their own tier's numbers. Here: always null. 20261129150000_pace_engine.sql replaces it.
-- pace_growth_hook(user, loan, now): not null = the pace engine dealt with this loan's growth itself (the
--   stored limit is not raised); null = grow as usual. Here: always null. The pace engine replaces it.
-- limit_intake_evidence(user): the income the income questions PROVED for this borrower
--   ({"monthly_php", "dated"}), or null. Here: always null. 20261129200000_income_intake.sql replaces it.
-- Created ONLY when missing, so re-running this file never puts the do-nothing versions back.
do $hooks$
begin
  if to_regprocedure('app_private.growth_rule_override(uuid)') is null then
    execute $f$create function app_private.growth_rule_override(p_user uuid) returns text
      language sql stable security definer set search_path to '' as 'select null::text'$f$;
    execute 'revoke all on function app_private.growth_rule_override(uuid) from public, anon, authenticated';
  end if;
  if to_regprocedure('app_private.pace_growth_hook(uuid, uuid, timestamptz)') is null then
    execute $f$create function app_private.pace_growth_hook(p_user uuid, p_loan uuid, p_now timestamptz) returns jsonb
      language sql security definer set search_path to '' as 'select null::jsonb'$f$;
    execute 'revoke all on function app_private.pace_growth_hook(uuid, uuid, timestamptz) from public, anon, authenticated';
  end if;
  if to_regprocedure('app_private.limit_intake_evidence(uuid)') is null then
    execute $f$create function app_private.limit_intake_evidence(p_user uuid) returns jsonb
      language sql stable security definer set search_path to '' as 'select null::jsonb'$f$;
    execute 'revoke all on function app_private.limit_intake_evidence(uuid) from public, anon, authenticated';
  end if;
end
$hooks$;

-- The growth numbers that apply to a borrower, from limit_ceiling's answer: their tier's monthly cap, full
-- step and largest spin prize, and the tier whose spin chances they draw from. While the answer carries
-- "rule_override": "budget" (spec 6j) every number is the LOWER of their own and tier 2's, and the spin is
-- tier 2's: the override can make growth slower, never faster. The ONE place every rule asks.
--   tiers 2 to 5 -> one row with their numbers
--   TIER 1       -> one row of ZEROS: an explicit "the month's cap is $0, a step is $0, a prize is $0".
--                   Tier 1 never grows by any path (a spin, a lucky try, the sure path, a saved +$1, a
--                   claim), with or without a team-set number. Only the team's +1 level button
--                   (public.admin_shift_limit) moves a tier 1 limit.
--   no row       -> the tiers do not apply at all: legacy joiners and Indonesia. Their old rules, unchanged:
--                   the +$10 step in the loan's second half, late or not.
-- "Does this borrower grow on the tier rules?" is app_private.grows_on_tier (a cap above zero), NOT "is
-- there a row".
drop function if exists app_private.growth_budget(jsonb);
create function app_private.growth_budget(p_info jsonb)
returns table (budget_usd numeric, early_max numeric, step_usd numeric, odds_group text)
language sql
immutable
set search_path to ''
as $function$
  select case when o.id is null then g.budget_usd else least(g.budget_usd, o.budget_usd) end,
         case when o.id is null then g.early_max else least(g.early_max, o.early_max) end,
         case when o.id is null then g.step_usd else least(g.step_usd, o.step_usd) end,
         case when o.id is null then g.id else o.id end
  from app_private.ladder_groups() g
  left join app_private.ladder_groups() o on o.id = 'g2' and p_info->>'rule_override' = 'budget'
  where g.id = p_info->>'group' and g.mode = 'budget'
  union all
  select 0::numeric, 0::numeric, 0::numeric, 'g1'::text
  where p_info->>'group' = 'g1';
$function$;

-- Does this borrower grow on the tier rules (tiers 2 to 5)? False for tier 1 (cap zero) and for everyone
-- the tiers do not apply to (legacy joiners, Indonesia).
create or replace function app_private.grows_on_tier(p_info jsonb)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select exists (select 1 from app_private.growth_budget(p_info) b where b.budget_usd > 0);
$function$;

revoke all on function app_private.growth_budget(jsonb) from public, anon, authenticated;
revoke all on function app_private.grows_on_tier(jsonb) from public, anon, authenticated;

-- ── 1e. who keeps the old rules: the gate, and Indonesia (fix round 2026-11-30, review) ────────────────
-- THE LADDER GATE. Until a person runs app_private.ladder_mark_functions_deployed() (DEPLOY_NOTES step 5)
-- NOTHING of the tiers is in force: limit_ceiling answers exactly what staging answers (limit_ceiling_legacy,
-- "group": null), so approval keeps staging's start limit (apply_group_start does nothing), no tier cap or
-- "no proof = tier 2" ceiling applies, and the growth step answers not_deployed without writing anything
-- (the edge functions then run staging's growth code). "Every switch off = staging" holds while it is closed.
create or replace function app_private.ladder_live()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (select 1 from public.ladder_deploy_state d where d.functions_deployed_at is not null);
$function$;

-- INDONESIA'S EXEMPTION, in one place. True only for a borrower on the Indonesia track (users.market = 'ID')
-- who has NEVER had a loan requested while not on that track (every loan row carries the market it was asked
-- under: loans.market, copied by trg_set_loan_market) and whose market was not set after their first loan.
-- Everywhere the release gives Indonesia a looser rule (the ceiling, the on-time rule for growth, the "paid
-- late" notice, the pace engine, the statement step) asks this, never users.market alone. Where Indonesia is
-- DENIED something new (the lucky try, fee discount, Base lessons, Pandesal) the plain market test stays:
-- the stricter answer. users.market itself cannot be changed from the app (guard_ladder_inputs below);
-- only join_id_track (one way, refused for anyone with a loan) and the service role write it.
create or replace function app_private.is_id_exempt(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((
    select u.market = 'ID'
      and not exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.market is distinct from 'ID')
      and (u.market_set_at is null
           or not exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.created_at < u.market_set_at))
    from public.users u where u.id = p_user), false);
$function$;

revoke all on function app_private.ladder_live() from public, anon, authenticated;
revoke all on function app_private.is_id_exempt(uuid) from public, anon, authenticated;

-- ── 2. the ceiling ──────────────────────────────────────────────────────────────────────────────────────
-- The function as it was before this migration (20261128030000_ladder_input_guard.sql), word for word.
-- Kept for borrowers who joined before 2026-09-01: limit_ceiling answers them with exactly this.
create or replace function app_private.limit_ceiling_legacy(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with team as (
    select c.ceiling_usd from public.borrower_limit_ceilings c where c.user_id = p_user
  ),
  docs as (
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
      d.created_at
    from public.income_documents d
    where d.user_id = p_user and d.decision = 'approved'
  ),
  doc as (
    select php, dated from docs
    where php > 0 and dated >= current_date - 90
    order by dated desc, created_at desc
    limit 1
  ),
  me as (
    select u.monthly_income, u.income_type from public.users u where u.id = p_user
  )
  select case
    when (select ceiling_usd from team) is not null
      then jsonb_build_object('ceiling', (select ceiling_usd from team), 'source', 'team')
    when (select php from doc) is not null
      then jsonb_build_object(
        'ceiling', case when (select php from doc) >= 23000 then 140 when (select php from doc) >= 12000 then 60 else 35 end,
        'source', 'income_proof',
        'monthly_php', (select php from doc),
        'proof_until', ((select dated from doc) + 90))
    else jsonb_build_object(
      'ceiling', case when (select income_type from me) = 'none' or (select monthly_income from me) = 'under_200' then 35 else 60 end,
      'source', 'sign_up',
      'answered', (select monthly_income from me) is not null)
  end;
$function$;

revoke all on function app_private.limit_ceiling_legacy(uuid) from public, anon, authenticated;

-- The ceiling the rules BEFORE the five groups give a borrower who is not a legacy joiner: 35, 60 or 140
-- (or the team's number). Used for two things only: the growth rule of loans funded before ladder5_from
-- ("old_rule"), and the floor under the ceiling of borrowers who already had a funded loan then.
-- It is a floor, so nothing that happens after the switch may push it UP:
--   * a document created on or after ladder5_from can lower it but not raise it (the lower of "with every
--     document" and "with the documents from before the switch" is taken);
--   * the new low answers (under_10k, 10_15k) read like the old low answer (under_200): $35, not $60.
create or replace function app_private.limit_ceiling_prior(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path to ''
as $function$
  with team as (
    select c.ceiling_usd from public.borrower_limit_ceilings c where c.user_id = p_user
  ),
  docs as (
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
      d.created_at
    from public.income_documents d
    where d.user_id = p_user and d.decision = 'approved'
  ),
  ok as (
    select php, dated, created_at from docs where php > 0 and dated >= current_date - 90
  ),
  doc_all as (
    select php from ok order by dated desc, created_at desc limit 1
  ),
  doc_before as (
    select php from ok where created_at < app_private.ladder5_from() order by dated desc, created_at desc limit 1
  ),
  me as (
    select u.monthly_income, u.income_type from public.users u where u.id = p_user
  ),
  said as (
    select case when (select income_type from me) = 'none'
                  or (select monthly_income from me) in ('under_200', 'under_10k', '10_15k', '10_14k') then 35 else 60 end as ceiling
  ),
  tier as (
    select
      coalesce((select case when php >= 23000 then 140 when php >= 12000 then 60 else 35 end from doc_all), (select ceiling from said)) as with_all,
      coalesce((select case when php >= 23000 then 140 when php >= 12000 then 60 else 35 end from doc_before), (select ceiling from said)) as with_before
  )
  -- The team's number is NOT used here (fix round 2026-11-29): this function only picks the rule of loans
  -- funded before the switch, and a team cap must not change which rule that was.
  select (select least(with_all, with_before)::numeric from tier);
$function$;

revoke all on function app_private.limit_ceiling_prior(uuid) from public, anon, authenticated;

-- Has this borrower shown their income? An approved document or AI-read evidence (a clean payslip, or what
-- the income questions proved), not older than 90 days. True / false only: the one fact the borrower's app
-- may know about their evidence (it decides whether "Show your income" is asked again).
create or replace function app_private.has_income_proof(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
      select 1 from public.income_documents d
      where d.user_id = p_user and d.decision = 'approved'
        and app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) > 0
        and least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) >= current_date - 90)
    or app_private.limit_ai_evidence(p_user) is not null
    or app_private.limit_intake_evidence(p_user) is not null;
$function$;

revoke all on function app_private.has_income_proof(uuid) from public, anon, authenticated;

-- The borrower's tier, start and ceiling.
--   {"ceiling": 35, "group": "g3", "tier": 3, "name": "CORE", "start": 15, "source": "ai_evidence", "old_rule": "step"}
-- The tier goes by PROVEN income (spec 1d): the lower of what they said and what was shown.
--   1. a team-approved income document (90 days)      -> the tier of its amount, whatever they said (a
--                                                        person looked at it); under P10,000 = tier 1
--   2. AI-read evidence (a clean payslip, or what the income questions proved; the lowest figure when
--      there are several) -> the lower of what they said and what it shows, at most tier 4. It never puts
--      anyone BELOW what they would have with no proof at all (a half-month payslip read as a whole month
--      must not push a borrower down: spec 0, "never lowers anyone").
--   3. no proof -> what they said, at most tier 2. Saying "under P10,000" is tier 1.
--   The team's number (borrower_limit_ceilings) replaces the ceiling; a group the team named replaces the tier.
-- Tier 1 (NO LOAN): no growth. The ceiling is the limit they have ("frozen": true). With a recorded pass
--   (public.tier1_passes: a person confirmed them after the harsh check) they are tier 2, "tier1_pass": true.
-- source: 'team' | 'income_proof' | 'ai_evidence' | 'sign_up'.
-- old_rule: 'spin' | 'step', the growth rule for a loan funded BEFORE ladder5_from (the first spin ladder:
--   prior ceiling $35 and joined from October 2026). Loans funded later go by the tier.
-- grandfathered (+ group_top): the ceiling is the limit they have because it is above the tier's cap.
-- Legacy joiners (before 2026-09-01), EXEMPT Indonesian borrowers (app_private.is_id_exempt) and EVERYONE
--   while the ladder gate is closed (app_private.ladder_live): limit_ceiling_legacy's answer (staging's
--   function, word for word) plus "group": null. Nothing else: the tiers do not apply to them.
create or replace function app_private.limit_ceiling(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
  v_joined timestamptz;
  v_income text;
  v_type text;
  v_market text;
  v_team_ceiling numeric;
  v_team_group text;
  v_has_team boolean := false;
  v_doc_php numeric;
  v_doc_dated date;
  v_ai jsonb;
  v_intake jsonb;
  v_ev jsonb;
  v_ai_php numeric;
  v_ai_group text;
  v_said text;
  v_base text;
  v_group text;
  v_pass boolean := false;
  v_top numeric;
  v_start numeric;
  v_pos integer;
  v_name text;
  v_ceiling numeric;
  v_prior numeric;
  v_floor numeric;
  v_out jsonb;
begin
  select u.cs, u.created_at, u.monthly_income, u.income_type, u.market into v_cs, v_joined, v_income, v_type, v_market
  from public.users u where u.id = p_user;

  -- The gate closed (staging's ceilings for everyone), a legacy joiner, or an exempt Indonesian borrower
  -- (app_private.is_id_exempt, not users.market alone).
  if not app_private.ladder_live()
     or (v_joined is not null and v_joined < app_private.ladder_legacy_before())
     or (v_market = 'ID' and app_private.is_id_exempt(p_user)) then
    return app_private.limit_ceiling_legacy(p_user) || jsonb_build_object('group', null);
  end if;

  -- What they said (sign-up, the bio screen, or the income questions' placement). The old answers keep the
  -- tier their words fit: under_200 or 10_15k = tier 2, 15_20k = tier 3, anything else (or no answer) = tier
  -- 4. "No income" never sits above tier 2, whatever amount was picked.
  v_said := case v_income
    when 'under_10k' then 'g1'
    when '10_14k' then 'g2'
    when '10_15k' then 'g2'
    when 'under_200' then 'g2'
    when '14_20k' then 'g3'
    when '15_20k' then 'g3'
    else 'g4'
  end;
  if v_type = 'none' and v_said > 'g2' then
    v_said := 'g2';
  end if;
  -- With no proof nobody is above tier 2.
  v_base := least(v_said, 'g2');

  select c.ceiling_usd, c.group_id, true into v_team_ceiling, v_team_group, v_has_team
  from public.borrower_limit_ceilings c where c.user_id = p_user;
  v_has_team := coalesce(v_has_team, false);

  -- 1. A team-approved income document from the last 90 days (the latest one).
  select x.php, x.dated into v_doc_php, v_doc_dated
  from (
    select app_private.income_doc_monthly_php(d.metrics, d.extracted->>'currency', d.doc_type) as php,
      least(coalesce(app_private.safe_date(d.extracted->>'period_end'), d.created_at::date), d.created_at::date) as dated,
      d.created_at
    from public.income_documents d
    where d.user_id = p_user and d.decision = 'approved'
  ) x
  where x.php > 0 and x.dated >= current_date - 90
  order by x.dated desc, x.created_at desc
  limit 1;

  if v_doc_php is not null then
    v_group := app_private.ladder_group_for_php(v_doc_php);
    v_out := jsonb_build_object('source', 'income_proof', 'monthly_php', v_doc_php, 'proof_until', v_doc_dated + 90);
  else
    -- 2. AI-read evidence: the lowest figure of the two readers.
    v_ai := app_private.limit_ai_evidence(p_user);
    v_intake := app_private.limit_intake_evidence(p_user);
    if app_private.safe_num(v_intake->>'monthly_php') > 0
       and (app_private.safe_num(v_ai->>'monthly_php') is null or app_private.safe_num(v_ai->>'monthly_php') <= 0
            or app_private.safe_num(v_intake->>'monthly_php') < app_private.safe_num(v_ai->>'monthly_php')) then
      v_ev := v_intake || jsonb_build_object('evidence', 'intake');
    else
      v_ev := v_ai;
    end if;
    v_ai_php := app_private.safe_num(v_ev->>'monthly_php');
    if v_ai_php is not null and v_ai_php > 0 then
      -- At most tier 4 on an AI read, and never above what they said.
      v_ai_group := least(app_private.ladder_group_for_php(v_ai_php), 'g4', v_said);
    end if;
    if v_ai_group is not null and v_ai_group >= v_base then
      v_group := v_ai_group;
      v_out := jsonb_build_object(
        'source', 'ai_evidence',
        'monthly_php', v_ai_php,
        'evidence', v_ev->>'evidence',
        'proof_until', app_private.safe_date(v_ev->>'dated') + 90,
        'base_ceiling', (select g.top_usd from app_private.ladder_groups() g where g.id = v_base))
        || case when app_private.ladder_group_for_php(v_ai_php) = 'g5' then jsonb_build_object('review_for', 'g5') else '{}'::jsonb end;
    else
      -- 3. No proof (or a read below the no-proof tier, which never lowers anyone).
      v_group := v_base;
      v_out := jsonb_build_object('source', 'sign_up', 'answered', v_income is not null);
    end if;
  end if;

  -- The team named a tier: it replaces the one worked out above.
  if v_has_team and v_team_group is not null then
    v_group := v_team_group;
  elsif v_group = 'g1' and exists (select 1 from public.tier1_passes t where t.user_id = p_user) then
    -- A person confirmed this tier 1 borrower: treated as tier 2.
    v_group := 'g2';
    v_pass := true;
  end if;

  select g.top_usd, g.start_usd, g.pos, g.name into v_top, v_start, v_pos, v_name
  from app_private.ladder_groups() g where g.id = v_group;

  if v_group = 'g1' then
    -- Tier 1: no growth. They keep the limit they have.
    v_ceiling := floor(app_private.effective_limit(v_cs));
    v_out := v_out || jsonb_build_object('frozen', true);
  else
    v_ceiling := v_top;
  end if;
  v_out := v_out || jsonb_build_object('ceiling', v_ceiling);

  -- The team's number wins over all of that. It replaces the CEILING; the tier stays (and so do its rules).
  if v_has_team then
    v_ceiling := floor(v_team_ceiling);
    v_out := jsonb_build_object('ceiling', v_ceiling, 'source', 'team')
      || case when v_group = 'g1' then jsonb_build_object('frozen', true) else '{}'::jsonb end;
  end if;

  v_prior := app_private.limit_ceiling_prior(p_user);
  v_out := v_out || jsonb_build_object(
    'group', v_group,
    'tier', v_pos,
    'name', v_name,
    'start', v_start,
    'old_rule', case when v_prior <= 35 and v_joined >= timestamptz '2026-10-01 00:00:00+07' then 'spin' else 'step' end);
  if v_pass then
    v_out := v_out || jsonb_build_object('tier1_pass', true);
  end if;

  -- Nobody's limit is cut, and nobody above their tier's cap grows (spec 1d: "keep their limit and stop
  -- growing"). A borrower who had a real funded loan before the switch (not refunded, not a test) and whose
  -- limit is already above the cap gets a ceiling equal to the limit they have: no further raise until
  -- their tier moves up. The team's number is taken as it is.
  if not v_has_team and v_group <> 'g1' and v_cs is not null and exists (
    select 1 from public.loans l
    where l.borrower_user_id = p_user and l.funded_at is not null and l.funded_at < app_private.ladder5_from()
      and l.refunded_at is null and not coalesce(l.is_test, false)
  ) then
    v_floor := floor(app_private.effective_limit(v_cs));
    if v_floor > v_ceiling then
      v_out := v_out || jsonb_build_object('ceiling', v_floor, 'grandfathered', true, 'group_top', v_top);
    end if;
  end if;

  -- Spec 6j: treated with tier 2's numbers for a while (pace level 2+ until back to 0, or a team pin):
  -- tier, cap and limit stay as they are; only how the limit grows changes (app_private.growth_budget).
  if v_group <> 'g1' and app_private.growth_rule_override(p_user) = 'budget' then
    v_out := v_out || jsonb_build_object('rule_override', 'budget');
  end if;

  return v_out;
end;
$function$;

-- (limit_ceiling keeps the grants it had; app_private is not reachable by anon or authenticated.)

-- Raises the OLD code made (it wrote users.cs with no marker), inferred from what exists: take the earliest
-- loan repaid inside the window that the old code handled (repaid before "functions deployed at", limit at
-- repayment saved, no marker and no Limit Spin row of its own). Everything the limit has grown since that
-- repayment, minus every raise that IS recorded since then (spins opened, +$10 step markers, game wins and
-- admin steps), is counted as used. It may count too much (a raise the team typed in by hand in that time
-- counts as a raise too); it never counts too little while such a loan is inside the window.
-- (Referral codes are not such a raise: they stopped raising limits on 2026-11-13, 20261113160000.)
create or replace function app_private.unmarked_raises(p_user uuid, p_now timestamptz)
returns numeric
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((
    select greatest(
      app_private.effective_limit(u.cs) + app_private.pending_claims(u.id) - f.at_repay
      - coalesce((select sum(s.to_limit - s.from_limit) from public.limit_boost_spins s
                  where s.user_id = p_user and s.applied_at >= f.repaid_at and s.to_limit > s.from_limit), 0)
      - coalesce((select sum(p.to_limit - p.from_limit) from public.loan_progressions p
                  where p.user_id = p_user and p.kind = 'step' and p.created_at >= f.repaid_at and p.to_limit > p.from_limit), 0)
      - coalesce((select sum(e.amount) from public.limit_budget_extras e
                  where e.user_id = p_user and e.kind in ('game', 'admin') and e.created_at >= f.repaid_at), 0),
      0)
    from public.users u
    cross join lateral (
      select l.repaid_at, l.credit_limit_at_repayment as at_repay
      from public.loans l
      where l.borrower_user_id = p_user and l.repayment_status::text = 'Paid' and l.refunded_at is null
        and l.credit_limit_at_repayment is not null
        and l.repaid_at >= p_now - interval '30 days' and l.repaid_at <= p_now
        and l.repaid_at < coalesce((select d.functions_deployed_at from public.ladder_deploy_state d), 'infinity'::timestamptz)
        and not exists (select 1 from public.loan_progressions p where p.loan_id = l.id)
        and not exists (select 1 from public.limit_boost_spins s where s.loan_id = l.id)
      order by l.repaid_at
      limit 1
    ) f
    where u.id = p_user), 0);
$function$;

revoke all on function app_private.unmarked_raises(uuid, timestamptz) from public, anon, authenticated;

-- "Used this month": what the monthly budget has already given this borrower. EVERY raise counts, whatever
-- rule or group it was earned under (a step taken in a +$10 group still counts if the borrower is in a
-- budget group inside the same 30 days):
--   Limit Spin rows opened in the window        -> the raise each really gave;
--   Limit Spin rows still waiting (p_with_waiting) -> what each may give (drawn + bonus);
--   +$10 steps (loan_progressions kind 'step')  -> the raise, by when it was written;
--   game wins, quest bumps and admin steps (limit_budget_extras) -> their amount;
--   raises the old code made with no marker (app_private.unmarked_raises) -> inferred, never under-counted.
-- The window is the last 30 days, CLOSED on both ends: a raise exactly 30 days old still counts.
-- p_except: a spin row to leave out (the one being opened).
-- This is the ONLY definition; later migrations add rows to limit_budget_extras, never a second function.
create or replace function app_private.spin_budget_used(p_user uuid, p_now timestamptz, p_except uuid, p_with_waiting boolean)
returns numeric
language sql
stable
security definer
set search_path to ''
as $function$
  select
    coalesce((
      select sum(case
          when s.applied_at is null then s.drawn + coalesce(s.bonus, 0)
          else greatest(s.to_limit - s.from_limit, 0)
        end)
      from public.limit_boost_spins s
      where s.user_id = p_user
        and s.id is distinct from p_except
        and ((s.applied_at is null and p_with_waiting) or s.applied_at >= p_now - interval '30 days')), 0)
    + coalesce((
      select sum(greatest(p.to_limit - p.from_limit, 0))
      from public.loan_progressions p
      where p.user_id = p_user and p.kind = 'step' and p.created_at >= p_now - interval '30 days'), 0)
    + coalesce((
      select sum(e.amount)
      from public.limit_budget_extras e
      where e.user_id = p_user and e.created_at >= p_now - interval '30 days'), 0)
    + app_private.unmarked_raises(p_user, p_now);
$function$;

-- When the month's budget next has room again: 30 days after the oldest raise still inside the window.
-- Null when nothing is inside it. (For the countdown card only; the rules use spin_budget_used.)
create or replace function app_private.budget_frees_at(p_user uuid, p_now timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path to ''
as $function$
  select min(x.at) + interval '30 days' + interval '1 second'
  from (
    select s.applied_at as at from public.limit_boost_spins s
    where s.user_id = p_user and s.applied_at >= p_now - interval '30 days' and s.to_limit > s.from_limit
    union all
    select p.created_at from public.loan_progressions p
    where p.user_id = p_user and p.kind = 'step' and p.created_at >= p_now - interval '30 days' and p.to_limit > p.from_limit
    union all
    select e.created_at from public.limit_budget_extras e
    where e.user_id = p_user and e.created_at >= p_now - interval '30 days'
  ) x;
$function$;

revoke all on function app_private.budget_frees_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.spin_budget_used(uuid, timestamptz, uuid, boolean) from public, anon, authenticated;

-- ── 4. what the borrower's app sees ─────────────────────────────────────────────────────────────────────
-- Their own rule and nothing else: no peso figure, no tier, no name, no review, nothing that hints other
-- rules exist.
--   mode: 'budget' = the tier rule (a loan held into its second half and paid on time adds up to `step`; a
--           loan paid earlier but at least `early_days` after funding gets one spin for one of `prizes`;
--           sooner than that, nothing; never more than `budget` in any 30 days, `budget_left` of it now)
--         'step'   = everything else (legacy joiners, Indonesia: 2nd half, +$10, late or not; tier 1:
--                    nothing grows)
--   prior: 'spin' | 'step', for a loan funded before ladder5_from only
--   source: 'team' | 'income_proof' | 'sign_up' (an AI-read payslip shows as 'sign_up', answered)
--   has_proof: true when they have shown their income (an approved document or AI-read evidence, not
--         expired). Only the yes / no: never an amount, never which document.
--   income_ask: the server switch for the "Show your income" prompts (telegram_bot_settings income_ask,
--         'on' | 'off', default off). The website asks nobody unless this is true.
--   notches / notches_for: the sure path's bar ("3 more and you get +$1 for sure").
--   sure_needs_repay: true = they have no counted repayment in the last 30 days, so a full bar stays full
--         and gives nothing until they repay a loan that counts (full limit, on time, 7+ days). A plain
--         yes / no about their own repayments; nothing about tiers.
create or replace function app_private.borrower_ceiling_view(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v jsonb := app_private.limit_ceiling(p_user);
  v_source text := v->>'source';
  g record;
  v_out jsonb;
begin
  if v is null or app_private.safe_num(v->>'ceiling') is null then
    return null;
  end if;
  select b.budget_usd, b.step_usd, b.odds_group into g from app_private.growth_budget(v) b;
  v_out := jsonb_build_object(
    'ceiling', floor(app_private.safe_num(v->>'ceiling')),
    'mode', case when g.budget_usd > 0 then 'budget' else 'step' end,
    'prior', coalesce(v->>'old_rule', 'step'),
    'source', case when v_source in ('team', 'income_proof') then v_source else 'sign_up' end,
    'answered', case when v_source = 'sign_up' then coalesce((v->>'answered')::boolean, false) else true end,
    'has_proof', app_private.has_income_proof(p_user),
    'income_ask', coalesce((select t.value from public.telegram_bot_settings t where t.key = 'income_ask'), 'off') = 'on');
  if v_source = 'income_proof'
     or (v_source = 'ai_evidence' and app_private.safe_num(v->>'base_ceiling') < app_private.safe_num(v->>'ceiling')) then
    v_out := v_out || jsonb_build_object('proof_until', v->'proof_until');
  end if;
  -- (tier 1 has a cap of zero: it reads like everyone without the tier rule, mode 'step', no budget keys)
  if g.budget_usd > 0 then
    v_out := v_out || jsonb_build_object(
      'budget', g.budget_usd,
      'budget_left', greatest(g.budget_usd - app_private.spin_budget_used(p_user, now(), null, true), 0),
      'step', g.step_usd,
      'prizes', app_private.spin_prizes(g.odds_group),
      'early_days', (app_private.ladder_rules()->>'early_min_days')::numeric,
      'notches', coalesce((select s.notches from public.limit_sure_state s where s.user_id = p_user), 0),
      'notches_for', (app_private.ladder_rules()->'sure'->>'notches_for_bump')::numeric,
      -- true = no counted repayment in the last 30 days: a full bar gives nothing until they repay one
      'sure_needs_repay', not app_private.repaid_lately_at(p_user, now()));
  end if;
  return v_out;
end;
$function$;

revoke all on function app_private.borrower_ceiling_view(uuid) from public, anon, authenticated;

create or replace function public.my_limit_ceiling()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case when auth.uid() is null then null else app_private.borrower_ceiling_view(auth.uid()) end;
$function$;

revoke all on function public.my_limit_ceiling() from public, anon;
grant execute on function public.my_limit_ceiling() to authenticated;

-- ── 5. admin: see and set a borrower's ladder ───────────────────────────────────────────────────────────
-- Everything limit_ceiling says (tier number and admin name included), the team's row, and where the month
-- and the sure path stand: month_cap / month_used / month_left (rolling 30 days, waiting spins counted;
-- tier 1 shows month_cap 0, month_left 0: it never grows; null = the tiers do not apply),
-- notches / notches_for, repaid_count / repay_every, banked (saved +$1 raises waiting for room), has_proof,
-- tier1_pass_row (who confirmed a tier 1 borrower, when, and the note).
create or replace function public.admin_limit_ceiling(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_team public.borrower_limit_ceilings%rowtype;
  v jsonb;
  v_budget numeric;
  v_used numeric;
  v_rules jsonb := app_private.ladder_rules();
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select * into v_team from public.borrower_limit_ceilings where user_id = p_user;
  v := app_private.limit_ceiling(p_user);
  select b.budget_usd into v_budget from app_private.growth_budget(v) b;
  v_used := app_private.spin_budget_used(p_user, now(), null, true);
  return v
    || jsonb_build_object('team_ceiling', v_team.ceiling_usd, 'team_note', v_team.note, 'team_set_at', v_team.set_at,
         'team_group', v_team.group_id,
         'month_cap', v_budget, 'month_used', v_used, 'month_left', case when v_budget is null then null else greatest(v_budget - v_used, 0) end,
         'notches', coalesce((select s.notches from public.limit_sure_state s where s.user_id = p_user), 0),
         'notches_for', (v_rules->'sure'->>'notches_for_bump')::numeric,
         'repaid_count', coalesce((select s.repaid_count from public.limit_sure_state s where s.user_id = p_user), 0),
         'repay_every', (v_rules->'sure'->>'repay_every')::numeric,
         'banked', coalesce((select b.amount from public.limit_spin_bonus_bank b where b.user_id = p_user), 0),
         'has_proof', app_private.has_income_proof(p_user),
         'claims_on', app_private.limit_claims_on(),
         'claims_waiting', app_private.pending_claims(p_user),
         'claims', (select coalesce(jsonb_agg(jsonb_build_object('amount', c.amount, 'claimed_amount', c.claimed_amount, 'source', c.source, 'earned_at', c.earned_at,
                      'claimed_at', c.claimed_at, 'hours_to_claim', round(extract(epoch from (c.claimed_at - c.earned_at)) / 3600.0, 1))
                      order by c.earned_at desc), '[]'::jsonb)
                    from (select * from public.limit_claims x where x.user_id = p_user order by x.earned_at desc limit 40) c),
         'tier1_pass_row', (select jsonb_build_object('source', t.source, 'note', t.note, 'passed_at', t.passed_at, 'passed_by', t.passed_by)
                            from public.tier1_passes t where t.user_id = p_user));
end;
$function$;

-- Admin: record (p_pass true) or take back (false) the "tier 1 pass": a person looked at a borrower whose
-- proven income is under P10,000 (every proof there, no flag) and confirms them. From then on they are
-- treated as tier 2. A note is required; written to the audit log. A never-funded borrower still on the
-- default limit gets tier 2's start ($10) at once (app_private.apply_group_start).
create or replace function public.admin_set_tier1_pass(p_user uuid, p_pass boolean, p_note text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_pass is null or nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'A note saying what was checked is required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.users u where u.id = p_user) then
    raise exception 'No such borrower' using errcode = 'P0002';
  end if;
  if p_pass then
    insert into public.tier1_passes (user_id, source, note, passed_by) values (p_user, 'admin', left(btrim(p_note), 500), auth.uid())
    on conflict (user_id) do update set source = excluded.source, note = excluded.note, passed_by = excluded.passed_by, passed_at = now();
    perform app_private.apply_group_start(p_user);
  else
    delete from public.tier1_passes where user_id = p_user;
  end if;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
  values (auth.uid(), 'tier1_pass_set', 'tier1_passes', p_user, jsonb_build_object('pass', p_pass, 'note', btrim(p_note)));
  return public.admin_limit_ceiling(p_user);
end;
$function$;

revoke all on function public.admin_set_tier1_pass(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_tier1_pass(uuid, boolean, text) to authenticated;

-- p_ceiling null = clear the team's number (back to proof / sign-up). Whole dollars, $10 to $80.
-- p_group: the group the team wants (g1..g5); null = worked out from the number.
-- The 3-argument version is dropped first, or a call with 3 arguments would match two functions.
drop function if exists public.admin_set_limit_ceiling(uuid, numeric, text);
create or replace function public.admin_set_limit_ceiling(p_user uuid, p_ceiling numeric, p_note text default null, p_group text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_ceiling is null then
    delete from public.borrower_limit_ceilings where user_id = p_user;
  else
    if p_ceiling <> floor(p_ceiling) or p_ceiling < 10 or p_ceiling > 80 then
      raise exception 'Ceiling must be a whole number of dollars from 10 to 80' using errcode = '22023';
    end if;
    if p_group is not null and p_group not in ('g1', 'g2', 'g3', 'g4', 'g5') then
      raise exception 'Group must be g1, g2, g3, g4 or g5' using errcode = '22023';
    end if;
    insert into public.borrower_limit_ceilings (user_id, ceiling_usd, group_id, note, set_by, set_at)
    values (p_user, p_ceiling, p_group, nullif(trim(p_note), ''), auth.uid(), now())
    on conflict (user_id) do update
      set ceiling_usd = excluded.ceiling_usd, group_id = excluded.group_id, note = excluded.note,
          set_by = excluded.set_by, set_at = excluded.set_at;
  end if;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
  values (auth.uid(), 'limit_ceiling_set', 'borrower_limit_ceilings', p_user,
    jsonb_build_object('ceiling', p_ceiling, 'group', p_group, 'note', nullif(trim(p_note), '')));
  return public.admin_limit_ceiling(p_user);
end;
$function$;

revoke all on function public.admin_limit_ceiling(uuid) from public, anon;
revoke all on function public.admin_set_limit_ceiling(uuid, numeric, text, text) from public, anon;
grant execute on function public.admin_limit_ceiling(uuid) to authenticated;
grant execute on function public.admin_set_limit_ceiling(uuid, numeric, text, text) to authenticated;

-- Admin: borrowers whose AI-read payslip points to a higher group than they have, for a "confirm with one
-- tap" list. One row each, ready ones first, then highest income first:
--   user_id, limit, ceiling, group, source, monthly_php, evidence, evidence_date, suggested_group,
--   suggested_ceiling, repaid_loans, ready, needs_human_look
-- suggested_group is the group the payslip's amount belongs to (g5 at P25,000+). A row appears when that
-- group's top is above their current ceiling: an AI-read g4 waiting for g5, or a team number / approved
-- document below what the payslip shows.
-- ready: a g5 review is only ready once they have fully repaid at least one loan (a refunded loan does not
--   count). Until then the row is still returned, with ready = false, so the admin can show it as "not yet".
-- needs_human_look: the payslip shows more than P100,000 a month, far outside what we normally see.
-- Members who joined before 2026-09-01 are left alone (George, 2026-11-28) and never listed.
create or replace function public.admin_ceiling_review_list()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_rows jsonb;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  with cand as (
    select p.user_id from public.pre_screenings p
    where p.user_id is not null and p.graded_at >= now() - interval '95 days'
    union
    select d.user_id from public.income_documents d
    where d.decision is null and d.created_at >= now() - interval '95 days'
  ),
  seen as (
    select u.id, u.cs, app_private.limit_ai_evidence(u.id) as e, app_private.limit_ceiling(u.id) as c
    from cand
    join public.users u on u.id = cand.user_id
    where u.created_at >= app_private.ladder_legacy_before()
  ),
  picked as (
    select s.id, s.cs, s.c, s.e,
      (s.e->>'monthly_php')::numeric as php,
      app_private.ladder_group_for_php((s.e->>'monthly_php')::numeric) as suggested,
      (select count(*) from public.loans l
        where l.borrower_user_id = s.id and l.funded_at is not null and l.refunded_at is null
          and (l.repayment_status = 'Paid'
               or (coalesce(l.total_repayment_amount, 0) > 0 and coalesce(l.repaid_amount, 0) >= l.total_repayment_amount))) as repaid
    from seen s
    where s.e is not null and (s.e->>'monthly_php')::numeric > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', p.id,
      'limit', p.cs,
      'ceiling', (p.c->>'ceiling')::numeric,
      'group', p.c->>'group',
      'source', p.c->>'source',
      'monthly_php', p.php,
      'evidence', p.e->>'evidence',
      'evidence_date', p.e->>'dated',
      'suggested_group', p.suggested,
      'suggested_ceiling', g.top_usd,
      'repaid_loans', p.repaid,
      'ready', (p.suggested <> 'g5' or p.repaid >= 1),
      'needs_human_look', p.php > 100000)
      order by (p.suggested <> 'g5' or p.repaid >= 1) desc, p.php desc, p.id), '[]'::jsonb)
  into v_rows
  from picked p
  join app_private.ladder_groups() g on g.id = p.suggested
  where g.top_usd > (p.c->>'ceiling')::numeric;
  return v_rows;
end;
$function$;

revoke all on function public.admin_ceiling_review_list() from public, anon;
grant execute on function public.admin_ceiling_review_list() to authenticated;

-- ── 6. the income answer can only move down from the app ────────────────────────────────────────────────
-- Runs inside the borrower's own update, as the borrower: it must not call anything in app_private (they
-- cannot, and every profile save would fail). So the order of the answers is written out here, by the
-- tier each one leads to (same as limit_ceiling): 1 under_10k · 2 under_200, 10_15k, 10_14k · 3 15_20k,
-- 14_20k · 4 everything else, including no answer. Answering for the first time is free; after that the answer may
-- stay in its group or move to a lower one. A blocked change is quietly kept as it was, so the bio form
-- still saves everything else. income_type 'none' still cannot be undone from the app.
create or replace function app_private.guard_ladder_inputs()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  v_old integer;
  v_new integer;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    return new;
  end if;
  new.created_at := old.created_at;
  -- The market (Indonesia track) is the server's: only join_id_track (SECURITY DEFINER, so current_user is
  -- its owner here, not 'authenticated') and the service role change it. A borrower's own update keeps it
  -- as it was, quietly, like created_at (review 2026-11-30: a PH borrower relabelled themselves 'ID' to
  -- escape the tier rules).
  new.market := old.market;
  new.market_set_at := old.market_set_at;
  if old.monthly_income is not null and new.monthly_income is distinct from old.monthly_income then
    v_old := case old.monthly_income when 'under_10k' then 1 when 'under_200' then 2 when '10_15k' then 2 when '10_14k' then 2 when '15_20k' then 3 when '14_20k' then 3 else 4 end;
    v_new := case new.monthly_income when 'under_10k' then 1 when 'under_200' then 2 when '10_15k' then 2 when '10_14k' then 2 when '15_20k' then 3 when '14_20k' then 3 else 4 end;
    if v_new > v_old then
      new.monthly_income := old.monthly_income;
    end if;
  end if;
  if old.income_type = 'none' and new.income_type is distinct from 'none' then
    new.income_type := old.income_type;
  end if;
  return new;
end;
$function$;

-- ── 11. the $10 start ───────────────────────────────────────────────────────────────────────────────────
-- Sets the limit to $10 for a borrower in tier 2 (a recorded tier 1 pass included) who has never had a
-- funded loan and still has the default limit (none, or $15). Tiers 3 to 5 start at the default $15, so
-- nothing is written for them; anyone else is left alone. True when it changed something. Called whenever
-- someone is approved (20261129200000: everyone, placed by the income questions or not) and by
-- public.admin_set_tier1_pass.
create or replace function app_private.apply_group_start(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
begin
  select u.cs into v_cs from public.users u where u.id = p_user for update;
  if not found or (v_cs is not null and v_cs <> 15) then
    return false;
  end if;
  if (app_private.limit_ceiling(p_user)->>'group') is distinct from 'g2' then
    return false;
  end if;
  if exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at is not null) then
    return false;
  end if;
  update public.users set cs = 10 where id = p_user;
  return true;
end;
$function$;

revoke all on function app_private.apply_group_start(uuid) from public, anon, authenticated;

-- ── 10a. the limit when the loan was requested: the floor is $10; and the tier at that moment ───────────
-- Saves the borrower's tier (1 to 5) for one new loan in public.loan_request_tiers (team only; see the
-- table). Nothing is saved when they have no tier. It never raises: whatever goes wrong, the tier is left
-- out and the loan request goes through.
create or replace function app_private.save_loan_request_tier(p_loan uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_tier integer;
begin
  if p_loan is null or p_user is null then
    return;
  end if;
  v_tier := (app_private.limit_ceiling(p_user)->>'tier')::integer;
  if v_tier is null then
    return;
  end if;
  insert into public.loan_request_tiers (loan_id, user_id, tier) values (p_loan, p_user, v_tier)
  on conflict (loan_id) do nothing;
exception when others then
  null;
end;
$function$;

revoke all on function app_private.save_loan_request_tier(uuid, uuid) from public, anon, authenticated;

-- Same trigger as in the hardening file; only the function body changes: none saved = $15, never under $10.
-- It also saves the borrower's tier for this loan, in the team-only table (never on the loans row).
-- SECURITY DEFINER, so reading app_private works inside the borrower's own insert; and the call sits in
-- its own block: whatever goes wrong there, the tier is left out and the request goes through.
-- RUNNING THIS FILE AGAIN AFTER THE PACE ENGINE (20261129150000) must not undo it: the pace engine replaces
-- this function with its own version (the PACED limit is saved on the loan, and in loan_pace_requests). When
-- that version is in place (its body names loan_pace_requests) the function is LEFT ALONE here; putting
-- the plain version back would silently switch pacing off for every new loan.
do $at_request$
begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app_private' and p.proname = 'set_loan_limit_when_requested' and p.prosrc like '%loan_pace_requests%'
  ) then
    raise notice 'app_private.set_loan_limit_when_requested: the pace engine''s version is in place, left as it is';
  else
    execute $create$
create or replace function app_private.set_loan_limit_when_requested()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cs numeric;
begin
  if tg_op = 'INSERT' then
    select u.cs into v_cs from public.users u where u.id = new.borrower_user_id;
    new.limit_when_requested := case when v_cs is null or v_cs <= 0 then 15 else greatest(v_cs, 10) end;
    begin
      perform app_private.save_loan_request_tier(new.id, new.borrower_user_id);
    exception when others then
      null;
    end;
  else
    new.limit_when_requested := old.limit_when_requested;
  end if;
  return new;
end;
$function$
    $create$;
  end if;
end
$at_request$;

revoke all on function app_private.set_loan_limit_when_requested() from public, anon, authenticated;

-- ── 6p. limit increases are CLAIMED ─────────────────────────────────────────────────────────────────────
-- Spec 6p (owner, 2026-11-30). A raise earned by what the borrower did (the step after a held loan, a won
-- spin, a lucky-try win, a guaranteed +$1 of the sure path, a banked +$1 landing) is written as a row in
-- public.limit_claims and users.cs does NOT move until they tap "Claim" (public.claim_limit_increase).
--   * The month's cap and the limit cap are checked and charged when the raise is EARNED: every rule reads
--     "the limit they have earned" = users.cs + what is waiting to be claimed (app_private.pending_claims),
--     and spin_budget_used counts the raise from the moment it is written. Waiting never beats a cap, and a
--     claim never fails on the MONTH'S cap (it was charged when the raise was earned).
--   * A claim respects the borrower's state at the moment they tap (owner, 2026-11-30):
--       - refused, nothing lost, everything keeps waiting, while a loan of theirs is overdue ("overdue"), or
--         growth is paused, they are not approved (rejected, none), blocked or ghosted, or tier 1 ("hold");
--       - never above their CURRENT ceiling or team-set number (app_private.limit_ceiling today, which may be
--         lower than on the day the raise was earned: their proof ran out, the team lowered the number). What
--         fits is claimed; the rest keeps waiting on the same row (limit_claims.claimed_amount) and can be
--         claimed when the ceiling has room again ("ceiling").
--   * One loan still earns at most once (public.loan_progressions, unchanged).
--   * What they may BORROW is users.cs only: a waiting claim is not usable until claimed (the request gate,
--     the pace engine's paced limit and catch-up all read users.cs as before).
--   * Applied directly, never as a claim: the team's number, the admin +1 level, the tier's start amount at
--     approval, and every raise of borrowers the tiers do not apply to (legacy joiners, Indonesia).
--   * Switch: telegram_bot_settings 'limit_claims' = 'on' | 'off' (off also when the row is missing or holds
--     anything else; this file inserts 'off' when it is missing). Off = every raise is applied at once, as
--     before; rows already waiting stay claimable.
--   * Message: "Your +$X is waiting. Tap to claim." goes out when the row is written (admin-messenger
--     'limit_up' with "claim": true; the same switch and channels as "your limit went up"); nothing is sent
--     when they claim.
-- Tells the borrower a raise is waiting (pg_net; never raises: a missed message must not undo the raise).
-- Only for approved borrowers, like "your limit went up".
create or replace function app_private.tell_limit_earned(p_user uuid, p_amount numeric, p_claim uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
begin
  select app_private.effective_limit(u.cs) into v_cs from public.users u where u.id = p_user and u.loan_access_status::text = 'approved';
  if not found then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/admin-messenger',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
    body := jsonb_build_object('action', 'limit_up', 'claim', true, 'claimId', p_claim, 'userId', p_user,
                               'amount', p_amount, 'from', v_cs, 'to', v_cs + p_amount),
    timeout_milliseconds := 30000);
exception when others then
  raise warning 'tell_limit_earned failed: %', sqlerrm;
end;
$function$;

-- THE ONE WRITER of an earned raise. The caller holds the borrower's row lock and has already cut p_amount
-- to the month's cap and the limit cap. p_claimable: the borrower is on the tier rules.
--   claimable and the switch on -> a waiting row in limit_claims (its id is returned), a message, cs untouched
--   otherwise                   -> users.cs goes up now (null is returned), never past 135
create or replace function app_private.grant_raise_at(p_user uuid, p_amount numeric, p_source text, p_ref uuid, p_now timestamptz, p_claimable boolean)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_id uuid;
begin
  if p_user is null or p_amount is null or p_amount <= 0 then
    return null;
  end if;
  -- The last line of defence: tier 1 never grows by any path. Every caller checks this itself before it
  -- records anything; if one ever does not, nothing is granted here and the warning says so.
  if (app_private.limit_ceiling(p_user)->>'group') = 'g1' then
    raise warning 'grant_raise_at: nothing granted to % (tier 1 never grows); source %', p_user, p_source;
    return null;
  end if;
  if coalesce(p_claimable, false) and app_private.limit_claims_on() then
    insert into public.limit_claims (user_id, amount, source, ref, earned_at, budget_at_earn)
    values (p_user, p_amount, p_source, p_ref, p_now,
            (select b.budget_usd from app_private.growth_budget(app_private.limit_ceiling(p_user)) b limit 1))
    returning id into v_id;
    perform app_private.tell_limit_earned(p_user, p_amount, v_id);
    return v_id;
  end if;
  update public.users set cs = least(app_private.effective_limit(cs) + p_amount, 135) where id = p_user;
  return null;
end;
$function$;

-- The borrower taps "Claim": one waiting raise (p_id) or all of them (null) move onto their limit, in one
-- transaction, under their row lock (the clock passed in, so it can be tested). Safe to tap twice: a raise
-- is claimed once; with nothing waiting it answers claimed 0.
--   {"claimed": 2, "new_limit": 17, "remaining": 0}                                     everything asked for is on the limit
--   {"claimed": 0, "new_limit": 15, "remaining": 2, "waiting": true, "reason": "..."}   refused for now, nothing lost:
--        "overdue"  a loan of theirs is past its due day (pay it, then claim)
--        "hold"     growth is paused, they are not approved, blocked or ghosted, or tier 1 (no reason is
--                   given to the borrower; the app shows a neutral "not right now")
--   {"claimed": 5, "new_limit": 25, "remaining": 5, "waiting": true, "reason": "ceiling"}   only part fits under
--        their ceiling today; the rest keeps waiting (claimed may be 0 when nothing fits)
-- The limit never reads above 135 and never above today's ceiling or team-set number.
create or replace function app_private.claim_limit_increase_at(p_user uuid, p_id uuid, p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_u jsonb;
  v_cs numeric;
  v_info jsonb;
  v_ceiling numeric;
  v_reason text;
  v_sum numeric := 0;
  v_at numeric;
  v_room numeric;
  v_part numeric;
  v_capped boolean := false;
  v_budget numeric;
  v_month numeric;
  v_month_capped boolean := false;
  r record;
begin
  if p_user is null or p_now is null then
    return jsonb_build_object('claimed', 0, 'new_limit', null, 'remaining', 0);
  end if;
  -- (the whole row as JSON: the blocked / ghosted / account columns are read by name, so this function does
  -- not depend on every one of them being there)
  select to_jsonb(u) into v_u from public.users u where u.id = p_user for update;
  if v_u is null then
    return jsonb_build_object('claimed', 0, 'new_limit', null, 'remaining', 0);
  end if;
  v_cs := app_private.effective_limit(app_private.safe_num(v_u->>'cs'));
  v_info := app_private.limit_ceiling(p_user);
  v_reason := case
    when coalesce(v_u->>'credit_progression_paused', 'false') = 'true' then 'hold'
    when (v_u->>'loan_access_status') is distinct from 'approved' then 'hold'
    when v_u->>'blocked_for_good_at' is not null or v_u->>'ghosted_at' is not null then 'hold'
    when coalesce(v_u->>'account_status', 'active') <> 'active' then 'hold'
    when v_info->>'group' = 'g1' then 'hold'
    when app_private.overdue_at(p_user, p_now) then 'overdue'
  end;
  if v_reason is not null then
    return jsonb_build_object('claimed', 0, 'new_limit', v_cs, 'remaining', app_private.pending_claims(p_user),
      'waiting', true, 'reason', v_reason);
  end if;
  -- Their ceiling TODAY (the team's number when there is one), never above 135.
  v_ceiling := least(coalesce(floor(app_private.safe_num(v_info->>'ceiling')), 0), 135);
  -- Their tier's 30-day number TODAY (fix round 2026-11-30, review). A raise was charged to the month of the
  -- tier it was earned in; when the tier has DROPPED since (budget_at_earn above today's number) the claim
  -- must also fit today's number: what has been charged in the last 30 days, without the waiting raises
  -- themselves (they are in it already), plus this claim, stays within it. The rest keeps waiting (reason
  -- "ceiling", the same neutral answer). An old raise (earned over 30 days ago) claimed this way is charged
  -- to the month it lands in (limit_budget_extras 'claim'). No drop: exactly as before (a claim never fails
  -- on the month).
  select b.budget_usd into v_budget from app_private.growth_budget(v_info) b limit 1;
  if v_budget is not null then
    v_month := floor(v_budget - (app_private.spin_budget_used(p_user, p_now, null, true)
      - coalesce((select sum(c.amount - c.claimed_amount) from public.limit_claims c
                  where c.user_id = p_user and c.claimed_at is null and c.earned_at >= p_now - interval '30 days'), 0)));
  end if;
  v_at := v_cs;
  for r in
    select c.id, c.amount - c.claimed_amount as waiting, c.earned_at, c.budget_at_earn from public.limit_claims c
    where c.user_id = p_user and c.claimed_at is null and (p_id is null or c.id = p_id)
    order by c.earned_at, c.id
    for update
  loop
    v_room := floor(v_ceiling - v_at);
    if v_budget is not null and r.budget_at_earn is not null and v_budget < r.budget_at_earn then
      v_room := least(v_room, greatest(coalesce(v_month, 0), 0));
      v_month_capped := true;
    end if;
    if v_room <= 0 then
      v_capped := true;
      exit;
    end if;
    v_part := least(r.waiting, v_room);
    -- What this part adds to today's month: a raise earned in the last 30 days is in the month already (it
    -- stops being "waiting"); an older one only when it is held to today's number (then it is recorded).
    if v_month is not null and r.earned_at >= p_now - interval '30 days' then
      v_month := v_month - v_part;
    elsif v_month_capped then
      v_month := v_month - v_part;
      insert into public.limit_budget_extras (user_id, kind, amount, ref, created_at) values (p_user, 'claim', v_part, r.id, p_now);
    end if;
    v_month_capped := false;
    if v_part >= r.waiting then
      update public.limit_claims
      set claimed_amount = amount, claimed_at = p_now, from_limit = coalesce(from_limit, v_at), to_limit = v_at + v_part
      where id = r.id;
    else
      -- Only part of it fits under today's ceiling: that part is claimed, the rest keeps waiting on this row.
      update public.limit_claims
      set claimed_amount = claimed_amount + v_part, from_limit = coalesce(from_limit, v_at), to_limit = v_at + v_part
      where id = r.id;
      v_capped := true;
    end if;
    v_at := v_at + v_part;
    v_sum := v_sum + v_part;
    exit when v_capped;
  end loop;
  if v_sum > 0 then
    -- No "your limit went up" message for a claim: they are looking at it (private.notify_limit_up reads this).
    perform set_config('moodeng.limit_claiming', '1', true);
    update public.users set cs = v_at where id = p_user;
    perform set_config('moodeng.limit_claiming', '', true);
  end if;
  return jsonb_build_object('claimed', v_sum, 'new_limit', v_at, 'remaining', app_private.pending_claims(p_user))
    || case when v_capped then jsonb_build_object('waiting', true, 'reason', 'ceiling') else '{}'::jsonb end;
end;
$function$;

revoke all on function app_private.claim_limit_increase_at(uuid, uuid, timestamptz) from public, anon, authenticated;

-- What the borrower's app calls (see the answers above).
create or replace function public.claim_limit_increase(p_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.claim_limit_increase_at(auth.uid(), p_id, now());
end;
$function$;

-- What is waiting for the signed-in borrower: {"total": 2, "items": [{"id", "amount", "what", "earned_at"}]}.
-- "what" is a neutral word for the screen: 'repaid' (a loan paid back), 'spin', 'game', 'bonus'. Nothing
-- about tiers, caps or chances.
create or replace function public.my_limit_claims()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  -- 'banked': the caller's own saved +$1s (limit_spin_bonus_bank.amount), a whole number 0 to 20, for the
  -- dashboard's "Boosts" bar. Nothing else about the bank is sent.
  select case when auth.uid() is null then null else jsonb_build_object(
    'total', app_private.pending_claims(auth.uid()),
    'banked', least(greatest(coalesce((select b.amount from public.limit_spin_bonus_bank b where b.user_id = auth.uid()), 0), 0), 20)::integer,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'amount', c.amount - c.claimed_amount,
                'what', case c.source when 'step' then 'repaid' when 'spin' then 'spin' when 'game' then 'game' else 'bonus' end,
                'earned_at', c.earned_at) order by c.earned_at, c.id), '[]'::jsonb)
              from public.limit_claims c where c.user_id = auth.uid() and c.claimed_at is null)) end;
$function$;

revoke all on function app_private.tell_limit_earned(uuid, numeric, uuid) from public, anon, authenticated;
revoke all on function app_private.grant_raise_at(uuid, numeric, text, uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.claim_limit_increase(uuid) from public, anon;
revoke all on function public.my_limit_claims() from public, anon;
grant execute on function public.claim_limit_increase(uuid) to authenticated;
grant execute on function public.my_limit_claims() to authenticated;

-- ── 7a. the sure path ───────────────────────────────────────────────────────────────────────────────────
-- So that a reliable borrower always sees progress (owner, 2026-11-30; numbers in app_private.ladder_rules):
--   * every LOST spin and every LOST lucky try adds one notch; 5 notches = a guaranteed +$1 (notches reset);
--   * every 3rd COUNTED repayment = a guaranteed +$1. Counted (app_private.loan_repay_counts) = a real loan
--     asked for at the borrower's full usable limit, fully paid on time, at least 7 days after funding.
--   * GAMES ALONE DO NOT CLIMB (spec 6q). The bar's +$1 is earned only by a borrower with a counted
--     repayment in the last 30 days (app_private.repaid_lately_at). For anyone else the bar fills and STAYS
--     FULL: the notches are kept, nothing is granted and nothing is banked. It pays out the moment they make
--     a counted repayment (app_private.sure_repaid_at) or at their next lost spin / try after one. A saved
--     +$1 (the bank) lands only under the same condition.
-- A guaranteed +$1 is an ordinary raise: it counts inside the month's cap (limit_budget_extras, kind 'sure')
-- and never passes the limit cap. When it cannot be given right now (the month is used up, the cap is
-- reached, growth is paused, not approved, something is overdue, or the same repayment already raised the
-- limit: never two raises from one event) it is BANKED (limit_spin_bonus_bank.amount) and lands later, one
-- dollar at a time, when the unlock job finds room (app_private.land_banked_at). Only for borrowers on the
-- tier rules (tiers 2 to 5); nobody else collects notches. Pandesal is only read elsewhere, never spent.
-- The whole sure path starts at the switch (ladder5_from): before it no notch is counted, no repayment is
-- counted (only loans funded from the switch are), and no saved +$1 lands.

-- A COUNTED repayment (owner, 2026-11-30): the one definition, used by the every-3rd counter and by "has
-- this borrower repaid lately". The loan is a real one (not a test, not refunded), fully paid ON TIME
-- (app_private.is_loan_repaid_on_time, the rule Pandesal uses), not sooner than early_min_days (7) after
-- funding, and it was asked for at the borrower's FULL usable limit: at least the limit saved on the loan
-- when they asked (loans.limit_when_requested: the paced limit when the pace engine held them lower), or
-- their limit today when that is lower. Loans from before that column was saved go by the limit recorded
-- at repayment. p_cs: the borrower's stored limit now (users.cs).
-- NOT counted either (fix round 2026-11-30, review): a loan funded by the borrower themselves or by an
-- account linked to them (public.linked_accounts: same device, home internet, WhatsApp, Facebook, wallet,
-- ID; the same check the team and the fee discount use). When the links cannot be read the loan does not
-- count (no free raise on a check that failed).
create or replace function app_private.linked_user_ids(p_user uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v uuid[];
begin
  if p_user is null then
    return '{}'::uuid[];
  end if;
  if to_regprocedure('public.linked_accounts(uuid)') is null then
    return '{}'::uuid[];      -- (test databases without the linked-accounts migration)
  end if;
  execute 'select coalesce(array_agg(distinct (j ->> ''user_id'')::uuid), ''{}''::uuid[])
             from jsonb_array_elements(coalesce(public.linked_accounts($1), ''[]''::jsonb)) j
            where j ->> ''user_id'' is not null'
    into v using p_user;
  return coalesce(v, '{}'::uuid[]);
exception when others then
  raise warning 'linked_user_ids(%): %', p_user, sqlerrm;
  return null;
end;
$function$;

revoke all on function app_private.linked_user_ids(uuid) from public, anon, authenticated;

create or replace function app_private.loan_repay_counts(l public.loans, p_cs numeric)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce(
    l.borrower_user_id is not null and l.refunded_at is null and not coalesce(l.is_test, false)
    and l.repayment_status::text = 'Paid' and l.repaid_at is not null and l.funded_at is not null
    and l.repaid_at >= l.funded_at + make_interval(days => (app_private.ladder_rules()->>'early_min_days')::integer)
    and coalesce(app_private.is_loan_repaid_on_time(l), false)
    and coalesce(l.loan_amount, 0) >= least(
          app_private.effective_limit(p_cs),
          app_private.effective_limit(coalesce(nullif(l.limit_when_requested, 0), l.credit_limit_at_repayment, p_cs)))
    and l.lender_user_id is distinct from l.borrower_user_id
    and (l.lender_user_id is null
         or not coalesce(l.lender_user_id = any(app_private.linked_user_ids(l.borrower_user_id)), true)),
    false);
$function$;

revoke all on function app_private.loan_repay_counts(public.loans, numeric) from public, anon, authenticated;

-- Has this borrower made a COUNTED repayment in the 30 days up to p_now? (Spec 6q: what the notch bar and
-- the bank need before they give anything. Any counted loan will do, also one funded before the switch.)
create or replace function app_private.repaid_lately_at(p_user uuid, p_now timestamptz)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1 from public.loans l
    join public.users u on u.id = l.borrower_user_id
    where l.borrower_user_id = p_user
      and l.repaid_at > p_now - interval '30 days' and l.repaid_at <= p_now
      and app_private.loan_repay_counts(l, u.cs));
$function$;

revoke all on function app_private.repaid_lately_at(uuid, timestamptz) from public, anon, authenticated;

-- Is a loan of theirs overdue at this moment? The shared definition (app_private.loan_past_due_at).
create or replace function app_private.overdue_at(p_user uuid, p_now timestamptz)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1 from public.loans l
    where l.borrower_user_id = p_user and l.loan_status::text = 'Lent' and l.funded_at is not null
      and l.refunded_at is null and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid'
      and p_now >= app_private.loan_past_due_at(l));
$function$;

-- Takes one saved +$1 out of the bank (the row goes when it is the last one). True when there was one.
create or replace function app_private.bank_take_one(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_amount integer;
begin
  select b.amount into v_amount from public.limit_spin_bonus_bank b where b.user_id = p_user for update;
  if not found then
    return false;
  end if;
  if coalesce(v_amount, 1) <= 1 then
    delete from public.limit_spin_bonus_bank where user_id = p_user;
  else
    update public.limit_spin_bonus_bank set amount = amount - 1 where user_id = p_user;
  end if;
  return true;
end;
$function$;

-- Puts one +$1 into the bank (at most 20 saved). True when it was saved; FALSE when the bank is full (20):
-- nothing is saved then, and the caller records it as "bank_full" (it used to look saved when it was not).
-- (Dropped first: it returned nothing before, and a function's return type cannot be changed in place.)
drop function if exists app_private.bank_put_one(uuid);
create function app_private.bank_put_one(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_rows integer;
begin
  insert into public.limit_spin_bonus_bank (user_id, amount) values (p_user, 1)
  on conflict (user_id) do update set amount = public.limit_spin_bonus_bank.amount + 1
  where public.limit_spin_bonus_bank.amount < 20;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$function$;

-- May one more dollar be added to this borrower's stored limit right now? (The caller holds the row lock.)
-- Approved, growth not paused, nothing overdue, on the tier rules, under the limit cap, and the month's cap
-- has a whole dollar left (waiting spins count as used; raises waiting to be claimed count as limit).
create or replace function app_private.sure_room_at(p_user uuid, p_now timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
  v_paused boolean;
  v_status text;
  v_info jsonb;
  v_budget numeric;
begin
  select app_private.effective_limit(u.cs) + app_private.pending_claims(u.id), coalesce(u.credit_progression_paused, false), u.loan_access_status::text
  into v_cs, v_paused, v_status
  from public.users u where u.id = p_user;
  if not found or v_paused or v_status is distinct from 'approved' then
    return false;
  end if;
  v_info := app_private.limit_ceiling(p_user);
  select b.budget_usd into v_budget from app_private.growth_budget(v_info) b;
  -- (no tier rules, or tier 1: a cap of zero)
  if v_budget is null or v_budget <= 0 then
    return false;
  end if;
  return v_cs + 1 <= least(coalesce(floor(app_private.safe_num(v_info->>'ceiling')), 0), 135)
    and app_private.spin_budget_used(p_user, p_now, null, true) + 1 <= v_budget
    and not app_private.overdue_at(p_user, p_now);
end;
$function$;

-- One guaranteed +$1. p_bank true = do not raise now, save it (the same event already raised the limit).
--   {"status": "applied", "from": 15, "to": 16} | {"status": "banked"} | null (not on the tier rules)
--   | {"status": "bank_full"}: it could not be given now and the bank already holds 20 saved +$1s: this
--     one is NOT earned (logged in limit_sure_events as 'bank_full', amount 0)
create or replace function app_private.sure_bump_at(p_user uuid, p_reason text, p_ref uuid, p_now timestamptz, p_bank boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
begin
  select app_private.effective_limit(u.cs) + app_private.pending_claims(u.id) into v_cs from public.users u where u.id = p_user for update;
  if not found or not app_private.grows_on_tier(app_private.limit_ceiling(p_user)) then
    return null;
  end if;
  if not coalesce(p_bank, false) and p_now >= app_private.ladder5_from() and app_private.sure_room_at(p_user, p_now) then
    insert into public.limit_budget_extras (user_id, kind, amount, ref, created_at) values (p_user, 'sure', 1, p_ref, p_now);
    insert into public.limit_sure_events (user_id, kind, ref, reason, amount, created_at) values (p_user, 'bump', p_ref, p_reason, 1, p_now);
    return jsonb_build_object('status', 'applied', 'from', v_cs, 'to', v_cs + 1,
      'claim', app_private.grant_raise_at(p_user, 1, 'sure', p_ref, p_now, true) is not null);
  end if;
  if not app_private.bank_put_one(p_user) then
    insert into public.limit_sure_events (user_id, kind, ref, reason, amount, created_at) values (p_user, 'bank_full', p_ref, p_reason, 0, p_now);
    return jsonb_build_object('status', 'bank_full');
  end if;
  insert into public.limit_sure_events (user_id, kind, ref, reason, amount, created_at) values (p_user, 'banked', p_ref, p_reason, 1, p_now);
  return jsonb_build_object('status', 'banked');
end;
$function$;

-- One notch for a lost spin (p_source 'spin', p_ref = the loan) or a lost lucky try ('game', p_ref = the
-- try). Each loan / try counts once. At notches_for_bump the notches reset and a guaranteed +$1 is given,
-- BUT only to a borrower with a counted repayment in the last 30 days (spec 6q: games alone do not climb).
-- Without one the bar stays full: the notches are kept, nothing is granted, nothing is banked.
--   {"notches": 3, "need": 5} | {"notches": 0, "need": 5, "bump": {...}}
--   | {"notches": 5, "need": 5, "needs_repay": true} (full, waiting for a counted repayment)
--   | null (nothing counted)
create or replace function app_private.sure_notch_at(p_user uuid, p_source text, p_ref uuid, p_now timestamptz, p_bank boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_rules jsonb := app_private.ladder_rules()->'sure';
  v_add integer := case p_source when 'spin' then (v_rules->>'notch_spin')::integer when 'game' then (v_rules->>'notch_lucky_try')::integer else 0 end;
  v_need integer := (v_rules->>'notches_for_bump')::integer;
  v_rows integer;
  v_n integer;
begin
  -- The sure path starts with the tier rules: nothing is collected before the switch (ladder5_from).
  if p_user is null or p_ref is null or coalesce(v_add, 0) <= 0 or p_now is null or p_now < app_private.ladder5_from() then
    return null;
  end if;
  perform 1 from public.users u where u.id = p_user for update;
  if not found or not app_private.grows_on_tier(app_private.limit_ceiling(p_user)) then
    return null;
  end if;
  insert into public.limit_sure_events (user_id, kind, ref, amount, created_at)
  values (p_user, 'notch_' || p_source, p_ref, v_add, p_now)
  on conflict (kind, ref) where kind in ('notch_spin', 'notch_game', 'repaid') and ref is not null do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return null;
  end if;
  insert into public.limit_sure_state (user_id, notches, updated_at) values (p_user, v_add, p_now)
  on conflict (user_id) do update set notches = public.limit_sure_state.notches + excluded.notches, updated_at = excluded.updated_at
  returning notches into v_n;
  if v_n >= v_need then
    if not app_private.repaid_lately_at(p_user, p_now) then
      -- The bar is full and stays full (never more than full): no counted repayment in the last 30 days.
      update public.limit_sure_state set notches = v_need, updated_at = p_now where user_id = p_user and notches <> v_need;
      return jsonb_build_object('notches', v_need, 'need', v_need, 'needs_repay', true);
    end if;
    update public.limit_sure_state set notches = 0, updated_at = p_now where user_id = p_user;
    return jsonb_build_object('notches', 0, 'need', v_need, 'bump', app_private.sure_bump_at(p_user, 'notches', p_ref, p_now, p_bank));
  end if;
  return jsonb_build_object('notches', v_n, 'need', v_need);
end;
$function$;

-- A repaid loan, counted once for the sure path. It counts when it was funded from ladder5_from and is a
-- COUNTED repayment (app_private.loan_repay_counts): a real loan at the borrower's FULL usable limit, fully
-- paid on time, not sooner than early_min_days after funding. A smaller loan is never counted. Every
-- repay_every-th one gives a guaranteed +$1.
-- A counted repayment also pays out a notch bar that was FULL and waiting for one (spec 6q): the notches
-- reset and the +$1 is given ("bar"), banked when this same repayment already raised the limit.
--   {"count": 3, "every": 3, "bump": {...}} | {"count": 1, "every": 3} | {"count": 1, "every": 3, "bar": {...}}
--   | null (not counted)
create or replace function app_private.sure_repaid_at(p_loan uuid, p_now timestamptz, p_bank boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  l public.loans%rowtype;
  v_rules jsonb := app_private.ladder_rules();
  v_every integer := (v_rules->'sure'->>'repay_every')::integer;
  v_rows integer;
  v_n integer;
  v_cs numeric;
  v_need integer := (v_rules->'sure'->>'notches_for_bump')::integer;
  v_notches integer;
  v_bump jsonb;
  v_out jsonb;
begin
  select * into l from public.loans x where x.id = p_loan;
  if not found or l.borrower_user_id is null or l.funded_at is null or l.funded_at < app_private.ladder5_from() then
    return null;
  end if;
  select u.cs into v_cs from public.users u where u.id = l.borrower_user_id for update;
  if not found or not app_private.grows_on_tier(app_private.limit_ceiling(l.borrower_user_id)) then
    return null;
  end if;
  -- Only a counted repayment: full usable limit, on time, 7 days or more after funding, not a test, not refunded.
  if not app_private.loan_repay_counts(l, v_cs) then
    return null;
  end if;
  insert into public.limit_sure_events (user_id, kind, ref, amount, created_at)
  values (l.borrower_user_id, 'repaid', p_loan, 1, p_now)
  on conflict (kind, ref) where kind in ('notch_spin', 'notch_game', 'repaid') and ref is not null do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return null;
  end if;
  insert into public.limit_sure_state (user_id, repaid_count, updated_at) values (l.borrower_user_id, 1, p_now)
  on conflict (user_id) do update set repaid_count = public.limit_sure_state.repaid_count + 1, updated_at = excluded.updated_at
  returning repaid_count, notches into v_n, v_notches;
  v_out := jsonb_build_object('count', v_n, 'every', v_every);
  if v_n % v_every = 0 then
    v_bump := app_private.sure_bump_at(l.borrower_user_id, 'repaid', p_loan, p_now, p_bank);
    v_out := v_out || jsonb_build_object('bump', v_bump);
  end if;
  -- A notch bar that was full and waiting for a counted repayment (spec 6q) pays out now. Never two raises
  -- from one repayment: it is banked when this repayment already raised the limit.
  if coalesce(v_notches, 0) >= v_need and app_private.repaid_lately_at(l.borrower_user_id, p_now) then
    update public.limit_sure_state set notches = 0, updated_at = p_now where user_id = l.borrower_user_id;
    v_out := v_out || jsonb_build_object('bar', app_private.sure_bump_at(l.borrower_user_id, 'notches', p_loan, p_now,
      coalesce(p_bank, false) or coalesce(v_bump->>'status', '') = 'applied'));
  end if;
  return v_out;
end;
$function$;

-- A saved +$1 lands: one dollar, only when there is room for it (app_private.sure_room_at) AND the borrower
-- has a counted repayment in the last 30 days (spec 6q: nothing lands for someone who is not borrowing and
-- repaying; it simply stays saved). True when it was given (as a waiting claim, or onto the limit when
-- claims are off). Called by the unlock job, at most once per borrower per run.
create or replace function app_private.land_banked_at(p_user uuid, p_now timestamptz)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cs numeric;
begin
  -- Nothing lands before the switch (ladder5_from): until then a saved +$1 is used as it always was (on a
  -- first-rules spin), and the +$1s already saved on the day of the deploy stay where they are.
  if p_now is null or p_now < app_private.ladder5_from() then
    return false;
  end if;
  perform 1 from public.users u where u.id = p_user for update;
  -- (sure_room_at is false for tier 1 and for everyone the tiers do not apply to: nothing lands for them)
  if not found or not exists (select 1 from public.limit_spin_bonus_bank b where b.user_id = p_user)
     or not app_private.sure_room_at(p_user, p_now) or not app_private.repaid_lately_at(p_user, p_now) then
    return false;
  end if;
  if not app_private.bank_take_one(p_user) then
    return false;
  end if;
  insert into public.limit_budget_extras (user_id, kind, amount, created_at) values (p_user, 'sure', 1, p_now);
  insert into public.limit_sure_events (user_id, kind, reason, amount, created_at) values (p_user, 'landed', 'bank', 1, p_now);
  perform app_private.grant_raise_at(p_user, 1, 'bank', null, p_now, true);
  return true;
end;
$function$;

revoke all on function app_private.overdue_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.bank_take_one(uuid) from public, anon, authenticated;
revoke all on function app_private.bank_put_one(uuid) from public, anon, authenticated;
revoke all on function app_private.sure_room_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.sure_bump_at(uuid, text, uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function app_private.sure_notch_at(uuid, text, uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function app_private.sure_repaid_at(uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function app_private.land_banked_at(uuid, timestamptz) from public, anon, authenticated;

-- ── 7. the growth step, atomically ──────────────────────────────────────────────────────────────────────
-- The edge function (service role) proposes that a repaid loan earns growth; this function checks it
-- against the database's own picture, under the borrower's row lock, and writes everything in one
-- transaction, at most once per loan (public.loan_progressions).
--
-- THE TIER RULE (a loan funded from ladder5_from, borrower in tier 2 to 5). The caller's p_kind ('early' or
-- 'full') only says "the tier rule"; WHICH case applies is decided here, from the loan itself:
--   repaid sooner than 7 days after funding                 -> nothing ('none', reason 'too_early')
--   repaid in its second half (app_private.loan_reward_from_at) and on time
--                                                           -> the tier's step, applied now (kind 'full'):
--                                                              tier 2 +$1, tier 3 up to +$5, tiers 4-5 up to +$10
--   repaid late (after its due day), whenever               -> nothing ('none', reason 'late'): on time is
--                                                              required for the step AND for the spin
--   repaid earlier (but 7 days or more after funding)       -> ONE spin (kind 'early'), drawn HERE from the
--                                                              settings row (app_private.spin_prize). Most
--                                                              spins lose: a spin row with nothing on it
--                                                              ("Try again next time") and one notch.
--   Every raise is cut to what is left of the month's cap and of the limit cap. Nothing left -> 'none'.
--   p_roll (0 <= roll < 1) is the spin's roll; the public function passes a random one.
-- EVERYTHING ELSE:
--   p_kind  'step'  raise to p_step_to (the next step), never past the ceiling. A step is at most +$10;
--                   only borrowers who joined before 2026-09-01 (legacy) may take an old-ladder step (+$20).
--                   For: loans funded before ladder5_from on the step rule, legacy joiners, Indonesia.
--           'spin'  the first spin rules, only for a loan funded before ladder5_from: p_drawn (+$1 from the
--                   bank on top), never past the ceiling.
--   From ladder5_from on, a step or first-rules spin written to a borrower in tier 2 to 5 is cut to what is
--   left of their month AND to their tier's step (tier 2: +$1 per event).
--   ON TIME IS REQUIRED here too (owner, 2026-11-30) for everyone who joined from 2026-09-01, Indonesia
--   excepted: a 'step' or a first-rules 'spin' for a loan paid after its due day answers 'none', reason
--   'late' (recorded on the loan), whenever the loan was funded. Legacy joiners (before 2026-09-01) and
--   Indonesian borrowers (users.market = 'ID', whenever they joined) keep today's rule: a late repayment in
--   the second half still takes its step.
--   p_expected_cs  the limit the decision was made on. If it moved, nothing is written ('changed').
-- The database checks for itself that the loan is Paid, not refunded, was a full-limit loan (against
-- loans.limit_when_requested) and was repaid after the new edge functions took over
-- (public.ladder_deploy_state) or has a recorded hold (public.loan_growth_holds).
-- Answers {status}:
--   applied | waiting   written (the limit raised now / a won spin saved to open later)
--   already             this loan grew before: the saved numbers, nothing written
--   none                nothing to add (too early, late, a lost spin, at the cap, the month is used up,
--                       tier 1); recorded on the loan (except a 'step' sent too early, which can be re-run)
--   changed             the limit moved, or (reason 'rule') the kind does not fit the database's rule
--   paused              growth is paused for this borrower; a hold is recorded
--   not_approved        the borrower is not approved; a hold is recorded (a first-rules spin is saved waiting)
--   skip                nothing written. reason: loan (no such loan, refunded, no borrower) | borrower |
--                       not_paid | before_deploy | no_funding_time | not_full_limit | no_ceiling
drop function if exists app_private.apply_loan_progression_core_at(uuid, text, numeric, numeric, numeric, timestamptz);
create or replace function app_private.apply_loan_progression_core_at(
  p_loan uuid,
  p_kind text,
  p_expected_cs numeric,
  p_step_to numeric,
  p_drawn numeric,
  p_now timestamptz,
  p_roll numeric
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_backfilled timestamptz;
  v_hook jsonb;
  l public.loans%rowtype;
  v_user uuid;
  v_funded timestamptz;
  v_raw numeric;
  v_cs numeric;
  v_at numeric;
  v_claim uuid;
  v_paused boolean;
  v_status text;
  v_joined timestamptz;
  v_legacy boolean;
  v_late_grows boolean;
  v_verified boolean;
  v_counts_from timestamptz;
  v_done record;
  v_spin record;
  v_deployed timestamptz;
  v_at_request numeric;
  v_since numeric;
  v_info jsonb;
  v_ceiling numeric;
  v_group text;
  v_rule text;
  v_case text;
  v_min_days integer;
  v_kind text := p_kind;
  v_budget numeric;
  v_early_max numeric;
  v_step_max numeric;
  v_odds_group text;
  v_left numeric;
  v_room numeric;
  v_cap numeric;
  v_drawn numeric;
  v_bonus numeric := 0;
  v_to numeric;
  v_open timestamptz;
  v_wait boolean := false;
  v_notch jsonb;
begin
  if p_kind is null or p_kind not in ('step', 'spin', 'early', 'full') then
    raise exception 'p_kind must be step, spin, early or full' using errcode = '22023';
  end if;
  if p_kind = 'step' and p_step_to is null then
    raise exception 'p_step_to is required for a step' using errcode = '22023';
  end if;
  if p_kind = 'spin' and (p_drawn is null or floor(p_drawn) < 1) then
    raise exception 'p_drawn is required for a spin' using errcode = '22023';
  end if;
  if p_now is null then
    raise exception 'p_now is required' using errcode = '22023';
  end if;
  if p_roll is null or p_roll < 0 or p_roll >= 1 then
    raise exception 'a roll in [0, 1) is required' using errcode = '22023';
  end if;

  select * into l from public.loans x where x.id = p_loan;
  if not found or l.borrower_user_id is null or l.refunded_at is not null then
    return jsonb_build_object('status', 'skip', 'reason', 'loan');
  end if;
  v_user := l.borrower_user_id;
  v_funded := l.funded_at;

  select u.cs, coalesce(u.credit_progression_paused, false), u.loan_access_status::text, u.created_at,
         (u.is_world_id::text = 'ACTIVE' or u.is_didit::text = 'ACTIVE'),
         u.market = 'ID' and app_private.is_id_exempt(u.id)
  into v_raw, v_paused, v_status, v_joined, v_verified, v_late_grows
  from public.users u where u.id = v_user for update;
  if not found then
    return jsonb_build_object('status', 'skip', 'reason', 'borrower');
  end if;
  -- The limit as stored (none = 15) is what the caller's expectation is compared with; every sum below
  -- starts from the limit as the rules read it (never under 10).
  v_raw := coalesce(v_raw, 15);
  v_cs := app_private.effective_limit(v_raw);
  -- The limit they have EARNED: the stored limit plus what is waiting to be claimed (spec 6p). Every cap
  -- below is measured from it; the caller's expectation and the full-limit check stay on the stored limit.
  v_at := v_cs + app_private.pending_claims(v_user);
  v_legacy := v_joined is not null and v_joined < app_private.ladder_legacy_before();
  -- Who keeps the rule "a late repayment still grows": legacy joiners (the join date) and every EXEMPT
  -- Indonesian borrower (app_private.is_id_exempt: on the track, no loan ever asked off it; owner,
  -- 2026-11-30). v_legacy alone still decides the bigger old step.
  v_late_grows := v_legacy or coalesce(v_late_grows, false);

  -- Already grew on this loan (or a spin saved before loan_progressions existed): the saved numbers. For a
  -- spin, its row's numbers win (the unlock job rewrites them when it opens or closes the spin).
  select s.from_limit, s.to_limit, s.unlocks_at, s.applied_at into v_spin
  from public.limit_boost_spins s where s.loan_id = p_loan;
  select p.kind, p.from_limit, p.to_limit into v_done
  from public.loan_progressions p where p.loan_id = p_loan;
  if v_done.kind is not null or v_spin.to_limit is not null then
    return jsonb_build_object(
      'status', 'already',
      'kind', coalesce(v_done.kind, 'spin'),
      'from_limit', coalesce(v_spin.from_limit, v_done.from_limit),
      'to_limit', coalesce(v_spin.to_limit, v_done.to_limit),
      'unlocks_at', v_spin.unlocks_at,
      'applied_at', v_spin.applied_at,
      'spin', coalesce(v_done.kind, 'spin') = 'spin');
  end if;

  -- The loan itself, as the database has it: fully paid, with a repayment time.
  if l.repayment_status::text is distinct from 'Paid' or l.repaid_at is null then
    return jsonb_build_object('status', 'skip', 'reason', 'not_paid');
  end if;

  -- The deploy window. A loan repaid before the new edge functions took over was handled by the old code,
  -- which raised limits with no marker: growing it again here would raise the limit twice. Refused, unless
  -- the team recorded a hold for this loan (public.admin_allow_loan_growth, after checking it by hand).
  select d.functions_deployed_at, d.backfill_done_at into v_deployed, v_backfilled from public.ladder_deploy_state d;
  -- "Functions deployed at" is set ONLY by a person (app_private.ladder_mark_functions_deployed, DEPLOY_NOTES).
  -- Until then old and new edge functions may both be running, so NOTHING is raised here.
  -- Fix round 2026-11-30 (review): while the gate is closed NOTHING is written here (no hold row, for
  -- anyone: tiered, legacy or Indonesia) and the caller falls back to staging's growth code
  -- (_shared/creditProgressionStaging.ts), so a closed gate is exactly staging. The backfill (DEPLOY_NOTES
  -- step 6) then marks what that code raised, and every loan repaid before the gate opened stays the old
  -- code's ('before_deploy').
  if v_deployed is null then
    return jsonb_build_object('status', 'skip', 'reason', 'not_deployed');
  end if;
  -- The deploy order, enforced: no loan repaid before "functions deployed at" is released (hold or not)
  -- until the backfill has marked what the old code already raised (DEPLOY_NOTES step 6).
  if l.repaid_at < v_deployed and v_backfilled is null then
    return jsonb_build_object('status', 'skip', 'reason', 'backfill_pending');
  end if;
  if l.repaid_at < v_deployed
     and not exists (select 1 from public.loan_growth_holds h where h.loan_id = p_loan) then
    return jsonb_build_object('status', 'skip', 'reason', 'before_deploy', 'deployed_at', v_deployed);
  end if;

  -- Verified, as the edge function requires it (World ID or Didit): nobody else grows a limit.
  if not coalesce(v_verified, false) then
    return jsonb_build_object('status', 'none', 'reason', 'not_verified');
  end if;

  if v_funded is null then
    return jsonb_build_object('status', 'skip', 'reason', 'no_funding_time');
  end if;

  -- A full-limit loan: asked for at least the limit they had when they asked (saved on the loan by trigger).
  -- Older loans have none saved: today's limit minus every Limit Spin raise opened since funding (the same
  -- sum as limitWhenFunded in creditProgression.ts). The spin needs a full-limit loan too.
  v_at_request := l.limit_when_requested;
  if v_at_request is null or v_at_request <= 0 then
    select coalesce(sum(s.to_limit - s.from_limit), 0) into v_since
    from public.limit_boost_spins s
    where s.user_id = v_user and s.applied_at > v_funded and s.to_limit > s.from_limit;
    v_at_request := greatest(v_cs - v_since, 10);
  end if;
  if coalesce(l.loan_amount, 0) < least(v_cs, app_private.effective_limit(v_at_request)) then
    return jsonb_build_object('status', 'skip', 'reason', 'not_full_limit');
  end if;

  -- Growth paused (the refund flow sets it): nothing is written on the loan, so it can still grow once the
  -- team unpauses and re-runs it. The hold is recorded.
  if v_paused then
    insert into public.loan_growth_holds (loan_id, user_id, reason, created_at, updated_at)
    values (p_loan, v_user, 'paused', p_now, p_now)
    on conflict (loan_id) do update set reason = excluded.reason, updated_at = excluded.updated_at, resolved_at = null;
    return jsonb_build_object('status', 'paused', 'cs', v_cs);
  end if;

  -- The database's own ceiling and tier, read now.
  v_info := app_private.limit_ceiling(v_user);
  v_ceiling := floor(app_private.safe_num(v_info->>'ceiling'));
  if v_ceiling is null or v_ceiling <= 0 then
    return jsonb_build_object('status', 'skip', 'reason', 'no_ceiling');
  end if;
  v_group := v_info->>'group';
  select g.budget_usd, g.early_max, g.step_usd, g.odds_group into v_budget, v_early_max, v_step_max, v_odds_group
  from app_private.growth_budget(v_info) g;

  -- Tier 1 (NO LOAN): no growth, whatever the loan and whatever number the team set. Recorded on the loan.
  if v_group = 'g1' then
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'none', v_at, v_at, p_now);
    return jsonb_build_object('status', 'none', 'reason', 'tier1');
  end if;

  -- The rule this loan goes by: before the switch, the rule it was funded under; after, the tier rule for
  -- tiers 2 to 5 and the plain step for everyone the tiers do not apply to (legacy joiners, Indonesia).
  if v_funded < app_private.ladder5_from() then
    v_rule := case when coalesce(v_info->>'old_rule', 'step') = 'spin' and v_funded >= timestamptz '2026-11-28 00:00:00+07'
                   then 'spin' else 'step' end;
  elsif v_budget is not null then
    v_rule := 'tier';
  else
    v_rule := 'step';
  end if;

  -- The tier rule: which case this repayment is. The 7-day floor is checked first (a short loan repaid in
  -- its second half but under 7 days after funding still earns nothing).
  if v_rule = 'tier' then
    v_min_days := (app_private.ladder_rules()->>'early_min_days')::integer;
    -- On time is required for the step AND for the spin (a late part of a two-payment loan counts as late).
    v_case := case
      when l.repaid_at < v_funded + make_interval(days => v_min_days) then 'too_early'
      when not coalesce(app_private.is_loan_repaid_on_time(l), false) then 'late'
      when l.repaid_at >= coalesce(app_private.loan_reward_from_at(l), v_funded + interval '48 hours') then 'full'
      else 'early' end;
  end if;

  -- Not an approved borrower right now: a step or a tier-rule spin is not applied (the hold is recorded and
  -- the team re-runs it). A first-rules spin is saved waiting (below); the unlock job opens it only once
  -- they are approved again.
  if v_status is distinct from 'approved' and (v_rule = 'step' or (v_rule = 'tier' and v_case in ('full', 'early'))) then
    insert into public.loan_growth_holds (loan_id, user_id, reason, detail, created_at, updated_at)
    values (p_loan, v_user, 'not_approved', v_status, p_now, p_now)
    on conflict (loan_id) do update set reason = excluded.reason, detail = excluded.detail, updated_at = excluded.updated_at, resolved_at = null;
    return jsonb_build_object('status', 'not_approved', 'access', v_status, 'cs', v_cs);
  end if;

  if v_raw is distinct from p_expected_cs then
    return jsonb_build_object('status', 'changed', 'cs', v_raw);
  end if;

  -- A kind that does not fit the database's own rule: refused before anything is decided or written.
  if (case when p_kind in ('early', 'full') then 'tier' else p_kind end) <> v_rule then
    return jsonb_build_object('status', 'changed', 'reason', 'rule', 'rule', v_rule, 'cs', v_raw);
  end if;

  -- The rule's own "nothing" cases come BEFORE the pace engine (fix round 2026-11-30, review; spec 6f): a
  -- paced loan repaid under 7 days after funding, or after its due day, gets no catch-up either. Same
  -- answers, and the same recording on the loan, as the rule's own branches further down.
  if v_rule = 'tier' and v_case in ('too_early', 'late') then
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'none', v_at, v_at, p_now);
    return jsonb_build_object('status', 'none', 'reason', v_case)
      || case when v_case = 'too_early' then jsonb_build_object('counts_from', v_funded + make_interval(days => v_min_days)) else '{}'::jsonb end;
  end if;
  if v_rule = 'step' then
    v_counts_from := case
      when v_funded >= timestamptz '2026-11-27 00:00:00+07' then coalesce(app_private.loan_reward_from_at(l), v_funded + interval '48 hours')
      else v_funded + interval '48 hours' end;
    if l.repaid_at < v_counts_from then
      return jsonb_build_object('status', 'none', 'reason', 'too_early', 'counts_from', v_counts_from);
    end if;
  end if;
  if v_rule in ('step', 'spin') and not v_late_grows and not coalesce(app_private.is_loan_repaid_on_time(l), false) then
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'none', v_at, v_at, p_now);
    update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
    return jsonb_build_object('status', 'none', 'reason', 'late');
  end if;

  -- The pace engine (20261129150000): a loan asked for at a paced limit below the stored limit does
  -- not raise the STORED limit; the engine gives its own catch-up instead and says what it did.
  v_hook := app_private.pace_growth_hook(v_user, p_loan, p_now);
  if v_hook is not null then
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'none', v_at, v_at, p_now);
    return jsonb_build_object('status', 'none', 'reason', 'pace') || v_hook;
  end if;

  -- From the switch, the month's cap covers every raise written to a borrower in tier 2 to 5, whatever rule
  -- the loan was funded under. What is left of it (waiting spins count as used):
  if v_budget is not null and (v_rule = 'tier' or p_now >= app_private.ladder5_from()) then
    v_left := floor(v_budget - app_private.spin_budget_used(v_user, p_now, null, true));
  end if;
  v_room := least(v_ceiling, 135) - v_at;

  if v_rule = 'tier' then
    if v_case in ('too_early', 'late') then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      return jsonb_build_object('status', 'none', 'reason', v_case)
        || case when v_case = 'too_early' then jsonb_build_object('counts_from', v_funded + make_interval(days => v_min_days)) else '{}'::jsonb end;
    end if;
    v_kind := v_case;
    v_cap := floor(least(v_left, v_room));
    if v_cap is null or v_cap <= 0 then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      return jsonb_build_object('status', 'none', 'reason', case when v_left <= 0 then 'budget' else 'ceiling' end, 'kind', v_kind);
    end if;
    if v_case = 'full' then
      -- Held into its second half and paid on time: the tier's step, now.
      v_to := v_at + least(v_step_max, v_cap);
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'step', v_at, v_to, p_now);
      v_claim := app_private.grant_raise_at(v_user, v_to - v_at, 'step', p_loan, p_now, true);
      return jsonb_build_object('status', 'applied', 'spin', false, 'kind', 'full', 'from_limit', v_at, 'to_limit', v_to, 'claim', v_claim is not null);
    end if;
    -- Paid early (7 days or more after funding): one spin, drawn here.
    v_drawn := least(app_private.spin_prize(v_odds_group, p_roll), v_early_max, v_cap);
    if v_drawn is null or v_drawn <= 0 then
      -- "Try again next time": a spin row with nothing on it (the wheel still turns), and one notch.
      insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
      values (v_user, p_loan, 0, 0, v_at, v_at, p_now, p_now, false, 'early');
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'spin', v_at, v_at, p_now);
      v_notch := app_private.sure_notch_at(v_user, 'spin', p_loan, p_now, false);
      return jsonb_build_object('status', 'none', 'reason', 'spin_lost', 'spin', true, 'kind', 'early', 'from_limit', v_at, 'to_limit', v_at)
        || case when v_notch is null then '{}'::jsonb else jsonb_build_object('notch', v_notch) end;
    end if;
    v_to := v_at + v_drawn;
  elsif p_kind = 'step' then
    -- The database decides the timing of a step too (the same rule as countsFromAt in creditAndPoints.ts and
    -- my_limit_notice): a loan funded before 2026-11-27 counts from 48 hours after funding; later ones from
    -- the start of their second half. A caller that sends 'step' for an earlier repayment gets 'none':
    -- nothing is raised and nothing is written.
    v_counts_from := case
      when v_funded >= timestamptz '2026-11-27 00:00:00+07' then coalesce(app_private.loan_reward_from_at(l), v_funded + interval '48 hours')
      else v_funded + interval '48 hours' end;
    if l.repaid_at < v_counts_from then
      return jsonb_build_object('status', 'none', 'reason', 'too_early', 'counts_from', v_counts_from);
    end if;
    -- On time is required (owner, 2026-11-30) for everyone who joined from 2026-09-01, also for a loan
    -- funded before the switch. Legacy joiners and Indonesia keep today's rule: lateness does not block
    -- their step.
    if not v_late_grows and not coalesce(app_private.is_loan_repaid_on_time(l), false) then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
      return jsonb_build_object('status', 'none', 'reason', 'late');
    end if;
    -- A step is +$10 at most. Only a legacy borrower (joined before 2026-09-01) keeps the old ladder's
    -- bigger step ($20 -> $40); an Indonesian borrower who joined later does not. Anything larger is a
    -- caller's mistake, not a rule: refused loudly.
    if p_step_to > v_cs + (case when v_legacy then 20 else 10 end) then
      raise exception 'step from % to % is larger than this borrower''s ladder allows', v_cs, p_step_to using errcode = '22023';
    end if;
    -- (the caller names the step from the stored limit; it is added to the limit they have earned)
    v_to := greatest(v_at, least(v_at + floor(p_step_to) - v_cs, v_ceiling, 135));
    if v_left is not null then
      -- A loan funded before the switch, written after it: what is left of the month, one tier step at most.
      v_to := least(v_to, v_at + greatest(least(v_left, v_step_max), 0));
    end if;
    if v_to <= v_at then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
      return jsonb_build_object('status', 'none', 'reason', case when v_room > 0 and v_left is not null and v_left <= 0 then 'budget' else 'ceiling' end);
    end if;
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'step', v_at, v_to, p_now);
    update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
    v_claim := app_private.grant_raise_at(v_user, v_to - v_at, 'step', p_loan, p_now, v_budget is not null);
    return jsonb_build_object('status', 'applied', 'spin', false, 'from_limit', v_at, 'to_limit', v_to, 'claim', v_claim is not null);
  else
    -- The first spin rules (a loan funded before the switch): +$2 to +$5, one saved +$1 from the bank on top.
    -- On time is required here too (owner, 2026-11-30; nobody on this rule is a legacy joiner or Indonesian,
    -- but the same test is kept): a loan paid after its due day gets no spin.
    if not v_late_grows and not coalesce(app_private.is_loan_repaid_on_time(l), false) then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
      return jsonb_build_object('status', 'none', 'reason', 'late');
    end if;
    v_kind := 'spin';
    v_drawn := least(floor(p_drawn), 5);
    if exists (select 1 from public.limit_spin_bonus_bank b where b.user_id = v_user) then
      v_bonus := 1;
    end if;
    if v_room <= 0 then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (p_loan, v_user, 'none', v_at, v_at, p_now);
      update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
      return jsonb_build_object('status', 'none', 'reason', 'ceiling');
    end if;
    v_cap := least(v_drawn + v_bonus, v_room);
    if v_left is not null then
      if v_left <= 0 then
        -- The month is used up: the spin is kept, waiting for the month to have room (the unlock job opens
        -- it then, cut to what is left).
        v_wait := true;
      else
        -- Written after the switch: what is left of the month, one tier step at most.
        v_cap := least(v_cap, v_left, v_step_max);
      end if;
    end if;
    v_to := v_at + v_cap;
  end if;

  -- A spin row that carries a raise (a first-rules spin, or a won tier spin). It opens 72 hours after
  -- funding and 72 hours after their last spin (next_spin_open_at); a borrower who is not approved right
  -- now always waits.
  v_open := coalesce(app_private.next_spin_open_at(v_user, v_funded, p_loan), p_now);
  update public.loan_growth_holds set resolved_at = p_now where loan_id = p_loan and resolved_at is null;
  if v_wait or v_status is distinct from 'approved' or v_open > p_now then
    insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
    values (v_user, p_loan, v_drawn, v_bonus, v_at, v_to, v_open, null, true, v_kind);
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
    values (p_loan, v_user, 'spin', v_at, v_to, p_now);
    if v_bonus = 1 then
      perform app_private.bank_take_one(v_user);
    end if;
    -- A spin waiting for the month's cap: the answer names when the month next has room, not a time
    -- that has already passed (the repay screen and the team message show it).
    return jsonb_build_object('status', 'waiting', 'spin', true, 'kind', v_kind, 'from_limit', v_at, 'to_limit', v_to,
      'unlocks_at', case when v_wait then greatest(v_open, coalesce(app_private.budget_frees_at(v_user, p_now), v_open)) else v_open end);
  end if;

  -- Opens now. The spin row first: the limit-up message (pg_net, after commit) looks for it.
  insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited, kind)
  values (v_user, p_loan, v_drawn, v_bonus, v_at, v_to, p_now, p_now, false, v_kind);
  insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
  values (p_loan, v_user, 'spin', v_at, v_to, p_now);
  if v_bonus = 1 then
    perform app_private.bank_take_one(v_user);
  end if;
  v_claim := app_private.grant_raise_at(v_user, v_to - v_at, 'spin', p_loan, p_now, v_budget is not null);
  return jsonb_build_object('status', 'applied', 'spin', true, 'kind', v_kind, 'from_limit', v_at, 'to_limit', v_to, 'claim', v_claim is not null);
end;
$function$;

revoke all on function app_private.apply_loan_progression_core_at(uuid, text, numeric, numeric, numeric, timestamptz, numeric) from public, anon, authenticated;

-- The step above with the spin's roll passed in (the tests use this), and then:
--   * the loan's recorded hold (if any) is CLOSED whenever the answer is final (applied, waiting, already,
--     none, or a skip that will never change: refunded, not paid, not a full-limit loan, no funding time, no
--     ceiling), with the answer saved on it (result). It stays open for: changed (the caller retries),
--     paused / not_approved (the team acts, then re-runs), not_deployed, backfill_pending and before_deploy;
--   * the sure path counts the repayment (once per loan, and only a loan at the borrower's full usable
--     limit): app_private.sure_repaid_at. Every 3rd counted one gives a guaranteed +$1; it is BANKED when
--     this same repayment already raised the limit (a step, a won spin, or the 5th notch), so one repayment
--     never raises twice. Counted only once the loan passed the deploy window, the verified check, the
--     full-limit check and the pause (never for 'changed').
create or replace function app_private.apply_loan_progression_roll_at(
  p_loan uuid,
  p_kind text,
  p_expected_cs numeric,
  p_step_to numeric,
  p_drawn numeric,
  p_now timestamptz,
  p_roll numeric
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r jsonb := app_private.apply_loan_progression_core_at(p_loan, p_kind, p_expected_cs, p_step_to, p_drawn, p_now, p_roll);
  v_raised boolean;
  v_sure jsonb;
begin
  if r->>'status' in ('applied', 'waiting', 'already', 'none')
     or (r->>'status' = 'skip' and coalesce(r->>'reason', '') not in ('not_deployed', 'backfill_pending', 'before_deploy')) then
    update public.loan_growth_holds
    set resolved_at = coalesce(resolved_at, p_now), result = concat_ws(' / ', r->>'status', r->>'reason'), updated_at = p_now
    where loan_id = p_loan and (resolved_at is null or result is null);
  end if;
  if (r->>'status' in ('applied', 'waiting', 'already') or (r->>'status' = 'none' and coalesce(r->>'reason', '') <> 'not_verified')) then
    v_raised := coalesce(app_private.safe_num(r->>'to_limit') > app_private.safe_num(r->>'from_limit'), false)
      or coalesce(r->'notch'->'bump'->>'status', '') = 'applied';
    -- ("sure" may carry "bump" (every 3rd) and "bar" (a full notch bar paying out at this counted repayment))
    v_sure := app_private.sure_repaid_at(p_loan, p_now, v_raised);
    if v_sure is not null then
      r := r || jsonb_build_object('sure', v_sure);
    end if;
  end if;
  return r;
end;
$function$;

revoke all on function app_private.apply_loan_progression_roll_at(uuid, text, numeric, numeric, numeric, timestamptz, numeric) from public, anon, authenticated;

-- What everything calls (the clock passed in): the same with a random roll.
create or replace function app_private.apply_loan_progression_at(
  p_loan uuid,
  p_kind text,
  p_expected_cs numeric,
  p_step_to numeric,
  p_drawn numeric,
  p_now timestamptz
)
returns jsonb
language sql
security definer
set search_path to ''
as $function$
  select app_private.apply_loan_progression_roll_at(p_loan, p_kind, p_expected_cs, p_step_to, p_drawn, p_now, app_private.random_unit());
$function$;

revoke all on function app_private.apply_loan_progression_at(uuid, text, numeric, numeric, numeric, timestamptz) from public, anon, authenticated;

-- What the edge function calls. The 7-argument version from the hardening file trusted the caller's
-- ceiling and had no budget: it is dropped so that nothing can still call it.
-- It never sets "functions deployed at" itself (fix round 2: a first call stamping it while old functions
-- were still running let a loan grow twice). Until a person sets it, every call answers not_deployed,
-- writes nothing and raises nothing (the edge code then runs staging's growth code).
drop function if exists public.apply_loan_progression(uuid, text, numeric, numeric, numeric, numeric, boolean);
create or replace function public.apply_loan_progression(
  p_loan uuid,
  p_kind text,
  p_expected_cs numeric,
  p_step_to numeric,
  p_drawn numeric
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  return app_private.apply_loan_progression_at(p_loan, p_kind, p_expected_cs, p_step_to, p_drawn, now());
end;
$function$;

revoke all on function public.apply_loan_progression(uuid, text, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.apply_loan_progression(uuid, text, numeric, numeric, numeric) to service_role;

-- ── 7b. the deploy window and recorded holds ────────────────────────────────────────────────────────────
-- DEPLOY_NOTES step 5: run once, by hand, when EVERY growth-calling edge function is the new one. Sets
-- "functions deployed at" (only if it is not set yet) and returns it. Nothing else ever sets it.
create or replace function app_private.ladder_mark_functions_deployed(p_at timestamptz default now())
returns timestamptz
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_at timestamptz;
begin
  update public.ladder_deploy_state
  set functions_deployed_at = coalesce(p_at, now()), set_by = 'ladder_mark_functions_deployed'
  where functions_deployed_at is null;
  select d.functions_deployed_at into v_at from public.ladder_deploy_state d;
  return v_at;
end;
$function$;

revoke all on function app_private.ladder_mark_functions_deployed(timestamptz) from public, anon, authenticated;

-- The edge function records growth that was due but not applied (an error, a limit that kept changing, a
-- ceiling that could not be read). Refused (false) for a loan repaid before the new functions took over:
-- such a loan may already have grown under the old code, and only a person may allow it
-- (admin_allow_loan_growth).
create or replace function public.record_loan_growth_hold(p_loan uuid, p_reason text, p_detail text default null)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid;
  v_repaid timestamptz;
  v_deployed timestamptz;
begin
  if p_loan is null or nullif(btrim(coalesce(p_reason, '')), '') is null or p_reason in ('before_deploy', 'team_checked') then
    return false;
  end if;
  select l.borrower_user_id, l.repaid_at into v_user, v_repaid from public.loans l where l.id = p_loan;
  select d.functions_deployed_at into v_deployed from public.ladder_deploy_state d;
  if v_user is null or v_repaid is null or v_deployed is null or v_repaid < v_deployed then
    return false;
  end if;
  if exists (select 1 from public.loan_progressions p where p.loan_id = p_loan) then
    return false;
  end if;
  insert into public.loan_growth_holds (loan_id, user_id, reason, detail)
  values (p_loan, v_user, left(btrim(p_reason), 40), left(p_detail, 500))
  on conflict (loan_id) do update set reason = excluded.reason, detail = excluded.detail, updated_at = now(), resolved_at = null;
  return true;
end;
$function$;

revoke all on function public.record_loan_growth_hold(uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_loan_growth_hold(uuid, text, text) to service_role;

-- Admin: allow ONE loan repaid before the new functions took over to be re-run, after checking by hand
-- that the old code did not already raise the limit for it. A note is required; written to the audit log.
create or replace function public.admin_allow_loan_growth(p_loan uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'A note saying what was checked is required' using errcode = '22023';
  end if;
  select l.borrower_user_id into v_user from public.loans l where l.id = p_loan;
  if v_user is null then
    raise exception 'No such loan' using errcode = 'P0002';
  end if;
  insert into public.loan_growth_holds (loan_id, user_id, reason, detail)
  values (p_loan, v_user, 'team_checked', left(btrim(p_note), 500))
  on conflict (loan_id) do update set reason = excluded.reason, detail = excluded.detail, updated_at = now(), resolved_at = null;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
  values (auth.uid(), 'loan_growth_allowed', 'loans', v_user, jsonb_build_object('loan_id', p_loan, 'note', btrim(p_note)));
  return jsonb_build_object('loan_id', p_loan, 'allowed', true);
end;
$function$;

revoke all on function public.admin_allow_loan_growth(uuid, text) from public, anon;
grant execute on function public.admin_allow_loan_growth(uuid, text) to authenticated;

-- The team's "+1 level / -1 level" button (admin-call-approvals 'credit_level'). The edge function names the
-- new limit; this writes it: never past the borrower's ceiling when going up, only if the limit is still
-- the one the admin saw, with an audit row, and (going up) a limit_budget_extras row of kind 'admin' so the
-- raise counts toward the monthly budget like any other.
--   {"status": "applied", "from": 25, "to": 35} | "changed" (the limit moved) | "ceiling" | "none"
create or replace function public.admin_shift_limit(p_user uuid, p_expected_cs numeric, p_to numeric, p_actor uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_raw numeric;
  v_cs numeric;
  v_ceiling numeric;
  v_to numeric := floor(p_to);
begin
  if p_user is null or v_to is null or v_to < 10 or v_to > 135 then
    raise exception 'a whole limit from 10 to 135 is required' using errcode = '22023';
  end if;
  select u.cs into v_raw from public.users u where u.id = p_user for update;
  if not found then
    return jsonb_build_object('status', 'none', 'reason', 'borrower');
  end if;
  if v_raw is distinct from p_expected_cs then
    return jsonb_build_object('status', 'changed', 'cs', v_raw);
  end if;
  v_cs := app_private.effective_limit(v_raw);
  if v_to > v_cs then
    v_ceiling := floor(app_private.safe_num(app_private.limit_ceiling(p_user)->>'ceiling'));
    if v_ceiling is null or v_ceiling <= 0 then
      return jsonb_build_object('status', 'none', 'reason', 'no_ceiling');
    end if;
    -- (raises waiting to be claimed already hold their place under the ceiling)
    v_to := least(v_to, v_ceiling - app_private.pending_claims(p_user));
    if v_to <= v_cs then
      return jsonb_build_object('status', 'ceiling', 'ceiling', v_ceiling, 'cs', v_cs);
    end if;
    insert into public.limit_budget_extras (user_id, kind, amount, ref) values (p_user, 'admin', v_to - v_cs, p_actor);
  elsif v_to = v_cs then
    return jsonb_build_object('status', 'none', 'reason', 'same');
  end if;
  update public.users set cs = v_to where id = p_user;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
  values (p_actor, 'credit_level_shift', 'users', p_user, jsonb_build_object('from', v_cs, 'to', v_to, 'note', nullif(btrim(coalesce(p_note, '')), '')));
  return jsonb_build_object('status', 'applied', 'from', v_cs, 'to', v_to);
end;
$function$;

revoke all on function public.admin_shift_limit(uuid, numeric, numeric, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_shift_limit(uuid, numeric, numeric, uuid, text) to service_role;

-- May the growth step be re-run for this loan? For the admin tool, to say why not before it tries.
--   {"allowed": true|false, "deployed_at": ..., "repaid_at": ..., "hold": "paused" | null}
create or replace function public.loan_growth_gate(p_loan uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'allowed', d.functions_deployed_at is not null
      and (l.repaid_at >= d.functions_deployed_at or (h.loan_id is not null and d.backfill_done_at is not null)),
    'reason', case
      when d.functions_deployed_at is null then 'not_deployed'
      when l.repaid_at >= d.functions_deployed_at then null
      when d.backfill_done_at is null then 'backfill_pending'
      when h.loan_id is null then 'before_deploy' end,
    'deployed_at', d.functions_deployed_at,
    'repaid_at', l.repaid_at,
    'hold', h.reason)
  from public.loans l
  left join public.loan_growth_holds h on h.loan_id = l.id
  left join public.ladder_deploy_state d on true
  where l.id = p_loan;
$function$;

revoke all on function public.loan_growth_gate(uuid) from public, anon, authenticated;
grant execute on function public.loan_growth_gate(uuid) to service_role;

-- Admin: the recorded holds that are still open, oldest first (the order to re-run them in), and where the
-- deploy stands. {"deployed_at", "backfill_done_at", "holds": [{loan_id, user_id, reason, detail, created_at}]}
create or replace function public.admin_growth_holds()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'deployed_at', (select d.functions_deployed_at from public.ladder_deploy_state d),
    'backfill_done_at', (select d.backfill_done_at from public.ladder_deploy_state d),
    'holds', (select coalesce(jsonb_agg(jsonb_build_object('loan_id', h.loan_id, 'user_id', h.user_id, 'reason', h.reason,
                                'detail', h.detail, 'created_at', h.created_at) order by h.created_at, h.loan_id), '[]'::jsonb)
              from public.loan_growth_holds h where h.resolved_at is null));
end;
$function$;

revoke all on function public.admin_growth_holds() from public, anon;
grant execute on function public.admin_growth_holds() to authenticated;

-- DEPLOY_NOTES step 5, one-off and safe to run again: markers for raises the OLD edge code made between the
-- migration and the moment the new functions took over (it wrote users.cs directly, with no marker).
-- (p_from defaults to when this migration first ran, p_to to now.)
-- For every loan that is Paid, not refunded, repaid in [p_from, p_to), was a full-limit loan by the limit
-- recorded at repayment (loans.credit_limit_at_repayment) and has neither a marker nor a Limit Spin row:
--   "limit afterwards" = the limit saved on the borrower's next loan request after that repayment
--                        (loans.limit_when_requested, saved by trigger since the hardening migration),
--                        or, when there is none, the limit they have now;
--   raise = limit afterwards - limit at repayment - Limit Spin raises opened in between.
--   raise > 0 -> a marker (kind 'step', from, to, created_at = repaid_at) so the loan answers 'already' and
--   the raise counts toward the monthly budget. raise <= 0 -> nothing is written (the loan stays refused by
--   the deploy-window rule).
-- It CAN detect: a +$10 / +$20 step the old code applied on that repayment.
-- It CANNOT tell a step from any other raise in the same gap (an admin +1 level, a limit typed in by hand;
--   not a referral code: those stopped raising limits on 2026-11-13): those
--   are marked as this loan's step too (the safe side: the loan cannot grow again). It cannot see a raise
--   when credit_limit_at_repayment is empty (unverified borrower at the time), and it never looks at loans
--   repaid before p_from (default: when this migration first ran).
-- Returns {"from", "to", "looked_at", "marked"}.
create or replace function app_private.backfill_window_progressions(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_from timestamptz;
  v_to timestamptz;
  r record;
  v_after numeric;
  v_bound timestamptz;
  v_spins numeric;
  v_raise numeric;
  v_seen integer := 0;
  v_marked integer := 0;
begin
  -- p_to defaults to NOW, not to "functions deployed at": an old function still running a few minutes after
  -- the time was set would otherwise be missed. Loans the new code handled have a marker and are skipped.
  select coalesce(p_from, d.migrated_at), case when d.functions_deployed_at is null then null else coalesce(p_to, now()) end
  into v_from, v_to
  from public.ladder_deploy_state d;
  if v_from is null or v_to is null then
    raise exception 'set "functions deployed at" first (app_private.ladder_mark_functions_deployed)' using errcode = '22023';
  end if;
  for r in
    select l.id, l.borrower_user_id as user_id, l.repaid_at, l.credit_limit_at_repayment as at_repay
    from public.loans l
    where l.repayment_status::text = 'Paid' and l.refunded_at is null and l.borrower_user_id is not null
      and l.repaid_at >= v_from and l.repaid_at < v_to
      and l.credit_limit_at_repayment is not null and l.loan_amount >= l.credit_limit_at_repayment
      and not exists (select 1 from public.loan_progressions p where p.loan_id = l.id)
      and not exists (select 1 from public.limit_boost_spins s where s.loan_id = l.id)
    order by l.borrower_user_id, l.repaid_at
  loop
    v_seen := v_seen + 1;
    perform 1 from public.users u where u.id = r.user_id for update;
    select n.limit_when_requested, n.created_at into v_after, v_bound
    from public.loans n
    where n.borrower_user_id = r.user_id and n.id <> r.id and n.created_at > r.repaid_at and n.limit_when_requested is not null
    order by n.created_at
    limit 1;
    if v_after is null then
      select app_private.effective_limit(u.cs) + app_private.pending_claims(u.id), now() into v_after, v_bound from public.users u where u.id = r.user_id;
    end if;
    select coalesce(sum(s.to_limit - s.from_limit), 0) into v_spins
    from public.limit_boost_spins s
    where s.user_id = r.user_id and s.applied_at > r.repaid_at and s.applied_at <= v_bound and s.to_limit > s.from_limit;
    v_raise := floor(v_after - r.at_repay - v_spins);
    if v_raise > 0 then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit, created_at)
      values (r.id, r.user_id, 'step', r.at_repay, r.at_repay + v_raise, r.repaid_at)
      on conflict (loan_id) do nothing;
      v_marked := v_marked + 1;
    end if;
  end loop;
  update public.ladder_deploy_state set backfill_done_at = now() where backfill_done_at is null;
  return jsonb_build_object('from', v_from, 'to', v_to, 'looked_at', v_seen, 'marked', v_marked,
    'backfill_done_at', (select d.backfill_done_at from public.ladder_deploy_state d));
end;
$function$;

revoke all on function app_private.backfill_window_progressions(timestamptz, timestamptz) from public, anon, authenticated;

-- Has this loan already had its growth step? For the edge function to ask FIRST, so that running a
-- repayment's follow-up again never raises an alert about a loan that already grew. Null = not yet.
create or replace function public.loan_progression_done(p_loan uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case when p.loan_id is null and s.loan_id is null then null else jsonb_build_object(
    'status', 'already',
    'kind', coalesce(p.kind, 'spin'),
    'from_limit', coalesce(s.from_limit, p.from_limit),
    'to_limit', coalesce(s.to_limit, p.to_limit),
    'unlocks_at', s.unlocks_at,
    'applied_at', s.applied_at,
    'spin', coalesce(p.kind, 'spin') = 'spin') end
  from (select p_loan as id) one
  left join public.loan_progressions p on p.loan_id = one.id
  left join public.limit_boost_spins s on s.loan_id = one.id;
$function$;

revoke all on function public.loan_progression_done(uuid) from public, anon, authenticated;
grant execute on function public.loan_progression_done(uuid) to service_role;

-- ── 8. opening waiting spins ────────────────────────────────────────────────────────────────────────────
-- Tells the team that spins are stuck, ONE call for all of them (admin-messenger 'spin_held' posts one
-- Discord message and then confirms each spin with public.mark_spins_alerted). pg_net only queues the
-- call, so the database cannot know here whether the alert arrived: held_alerted_at is set by
-- admin-messenger after Discord accepted it. Never raises: a missed message must not stop the job.
-- p_items: [{"spinId", "userId", "loanId", "reason"}]
drop function if exists app_private.tell_team_spin_held(uuid, uuid, text);
create or replace function app_private.tell_team_spins_held(p_items jsonb)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/admin-messenger',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
    body := jsonb_build_object('action', 'spin_held', 'items', p_items),
    timeout_milliseconds := 30000);
exception when others then
  raise warning 'tell_team_spins_held failed: %', sqlerrm;
end;
$function$;

revoke all on function app_private.tell_team_spins_held(jsonb) from public, anon, authenticated;

-- admin-messenger calls this once Discord accepted the alert: these stuck spins are not alerted again.
create or replace function public.mark_spins_alerted(p_spins uuid[])
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_n integer;
begin
  update public.limit_boost_spins
  set held_alerted_at = now()
  where id = any(coalesce(p_spins, '{}'::uuid[])) and applied_at is null and held_since is not null and held_alerted_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

revoke all on function public.mark_spins_alerted(uuid[]) from public, anon, authenticated;
grant execute on function public.mark_spins_alerted(uuid[]) to service_role;

-- Gate CLOSED = staging's unlock job exactly (final review 2026-11-30, SHOULD-FIX a): staging's body from
-- 20261128050000_chomp_level_rewards.sql (app_private.unlock_limit_spins), with now() taken as p_now so it
-- can be tested. No holds, no team post; a not-approved borrower's spin raises as on staging.
create or replace function app_private.unlock_limit_spins_staging_at(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
   r record;
   v_cs numeric;
   v_paused boolean;
   v_ceiling numeric;
   v_to numeric;
   v_done integer := 0;
begin
   if (p_now at time zone 'Asia/Manila')::time not between time '08:00' and time '21:00' then
      return 0;
   end if;
   for r in
      select s.id, s.user_id, s.drawn, s.bonus
      from public.limit_boost_spins s
      where s.applied_at is null and s.unlocks_at <= p_now
      order by s.unlocks_at
      for update skip locked
   loop
      select coalesce(u.cs, 15), coalesce(u.credit_progression_paused, false) into v_cs, v_paused
      from public.users u where u.id = r.user_id
      for update;
      if not found or v_paused then
         continue;
      end if;
      v_ceiling := (app_private.limit_ceiling(r.user_id)->>'ceiling')::numeric;
      if v_ceiling is null or v_ceiling <= 0 then
         continue;
      end if;
      v_to := greatest(v_cs, least(v_cs + r.drawn + coalesce(r.bonus, 0), v_ceiling, 135));
      if v_to > v_cs then
         -- The spin row first: the limit-up message (pg_net, sent after commit) looks for it.
         update public.limit_boost_spins set applied_at = p_now, from_limit = v_cs, to_limit = v_to where id = r.id;
         update public.users set cs = v_to where id = r.user_id;
      else
         update public.limit_boost_spins set applied_at = p_now, from_limit = v_cs, to_limit = v_cs, seen_at = p_now where id = r.id;
      end if;
      v_done := v_done + 1;
   end loop;
   return v_done;
end;
$function$;

revoke all on function app_private.unlock_limit_spins_staging_at(timestamptz) from public, anon, authenticated;

-- The work of unlock_limit_spins, with the clock passed in so it can be tested. As in the hardening file
-- (window, refunded loans, one spin per borrower per run, 72 hours since the last raise), plus:
--   * the monthly budget, as it stands at this moment (raises of the last 30 days; this row left out), caps
--     every spin opened for a borrower in a budget group: 'early' / 'full' rows always, and from ladder5_from
--     the first-rules rows (kind null / 'spin') too.
--       an 'early' / 'full' row with nothing left of the month -> closed with no raise (as before);
--       a first-rules row with nothing left of the month       -> stays waiting, untouched, and opens (cut
--                                                                 to what is left) once the month has room;
--   * a spin that cannot open because growth is paused or the borrower is not approved is marked the first
--     time (held_since, held_reason). The team is told in ONE message per run about every stuck spin whose
--     alert is not confirmed yet (held_alerted_at is null), trying again at most once an hour per spin. The
--     first run after this migration therefore sends one summary of everything already stuck.
--   * TIER 1 never grows: a waiting spin of a tier 1 borrower (whatever rule it was saved under, whatever
--     number the team set) is closed with no raise and no wheel, exactly as it already was for a tier 1
--     borrower without a team number.
create or replace function app_private.unlock_limit_spins_at(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
   r record;
   v_cs numeric;
   v_paused boolean;
   v_status text;
   v_refunded boolean;
   v_recent boolean;
   v_info jsonb;
   v_ceiling numeric;
   v_budget numeric;
   v_step_max numeric;
   v_early_max numeric;
   v_left numeric;
   v_first boolean;
   v_add numeric;
   b record;
   v_to numeric;
   v_reason text;
   v_alerts jsonb := '[]'::jsonb;
   v_done integer := 0;
   v_opened uuid[] := '{}';
begin
   -- Gate closed: staging's job, nothing new (see unlock_limit_spins_staging_at).
   if not app_private.ladder_live() then
      return app_private.unlock_limit_spins_staging_at(p_now);
   end if;
   if not app_private.limit_spin_window_open(p_now) then
      return 0;
   end if;
   for r in
      select s.id, s.user_id, s.loan_id, s.drawn, s.bonus, s.kind, s.held_since, s.held_alert_tried_at, s.held_alerted_at
      from public.limit_boost_spins s
      where s.applied_at is null and s.unlocks_at <= p_now
      order by s.unlocks_at
      for update skip locked
   loop
      -- At most one spin per borrower per run.
      if r.user_id = any(v_opened) then
         continue;
      end if;
      -- v_cs: the limit they have earned (stored + waiting to be claimed, spec 6p).
      select app_private.effective_limit(u.cs) + app_private.pending_claims(u.id), coalesce(u.credit_progression_paused, false), u.loan_access_status::text
      into v_cs, v_paused, v_status
      from public.users u where u.id = r.user_id
      for update of u;
      if not found then
         continue;
      end if;
      -- The loan this spin came from was refunded: it never should have counted. Close it, no raise, no wheel.
      select exists (select 1 from public.loans l where l.id = r.loan_id and l.refunded_at is not null) into v_refunded;
      if v_refunded then
         update public.limit_boost_spins
         set applied_at = p_now, from_limit = v_cs, to_limit = v_cs, seen_at = p_now,
             held_since = null, held_reason = null, held_alert_tried_at = null, held_alerted_at = null
         where id = r.id;
         v_done := v_done + 1;
         continue;
      end if;
      -- Growth paused, or not an approved borrower right now: the spin keeps waiting. Mark it the first
      -- time; put it on this run's alert unless its alert is confirmed or was tried in the last hour.
      if v_paused or v_status is distinct from 'approved' then
         v_reason := case when v_paused then 'paused' else 'not_approved' end;
         if r.held_since is null then
            update public.limit_boost_spins set held_since = p_now, held_reason = v_reason where id = r.id;
         end if;
         if r.held_alerted_at is null and (r.held_alert_tried_at is null or r.held_alert_tried_at <= p_now - interval '1 hour') then
            update public.limit_boost_spins set held_alert_tried_at = p_now where id = r.id;
            v_alerts := v_alerts || jsonb_build_object('spinId', r.id, 'userId', r.user_id, 'loanId', r.loan_id, 'reason', v_reason);
         end if;
         continue;
      end if;
      -- Rule 2 (next_spin_open_at): another spin really raised their limit less than 72 hours ago. Its own
      -- unlocks_at already counted the spins waiting before it. This one waits its turn.
      select exists (
         select 1 from public.limit_boost_spins o
         where o.user_id = r.user_id and o.id <> r.id and o.applied_at is not null
           and o.to_limit > o.from_limit and o.applied_at > p_now - interval '72 hours'
      ) into v_recent;
      if v_recent then
         continue;
      end if;
      v_info := app_private.limit_ceiling(r.user_id);
      v_ceiling := floor(app_private.safe_num(v_info->>'ceiling'));
      if v_ceiling is null or v_ceiling <= 0 then
         continue;
      end if;
      -- Tier 1 never grows, with or without a team number: the spin is closed with no raise and no wheel.
      if v_info->>'group' = 'g1' then
         update public.limit_boost_spins
         set applied_at = p_now, from_limit = v_cs, to_limit = v_cs, seen_at = p_now,
             held_since = null, held_reason = null, held_alert_tried_at = null, held_alerted_at = null
         where id = r.id;
         v_opened := v_opened || r.user_id;
         v_done := v_done + 1;
         continue;
      end if;
      v_add := r.drawn + coalesce(r.bonus, 0);
      v_first := r.kind is null or r.kind = 'spin';
      v_budget := null;
      v_step_max := null;
      v_early_max := null;
      select g.budget_usd, g.step_usd, g.early_max into v_budget, v_step_max, v_early_max from app_private.growth_budget(v_info) g;
      -- The month's cap again, as it stands now, and the tier's size for one event as it is NOW (a won
      -- tier spin: the largest prize; a first-rules spin: one step). A borrower the tiers no longer apply
      -- to has no monthly cap; the spin still adds no more than it was saved with, under their ceiling.
      if v_budget is not null and (not v_first or p_now >= app_private.ladder5_from()) then
         v_left := floor(v_budget - app_private.spin_budget_used(r.user_id, p_now, r.id, false));
         if v_first and v_left <= 0 and least(v_ceiling, 135) > v_cs then
            -- A first-rules spin and the month is used up: it waits for the month to have room.
            continue;
         end if;
         v_add := least(v_add, v_left, case when v_first then v_step_max else v_early_max end);
      end if;
      v_to := greatest(v_cs, least(v_cs + greatest(floor(v_add), 0), v_ceiling, 135));
      if v_to > v_cs then
         -- The spin row first: the limit-up message (pg_net, sent after commit) looks for it.
         update public.limit_boost_spins
         set applied_at = p_now, from_limit = v_cs, to_limit = v_to,
             held_since = null, held_reason = null, held_alert_tried_at = null, held_alerted_at = null
         where id = r.id;
         perform app_private.grant_raise_at(r.user_id, v_to - v_cs, 'spin', r.loan_id, p_now, v_budget is not null);
      else
         update public.limit_boost_spins
         set applied_at = p_now, from_limit = v_cs, to_limit = v_cs, seen_at = p_now,
             held_since = null, held_reason = null, held_alert_tried_at = null, held_alerted_at = null
         where id = r.id;
      end if;
      v_opened := v_opened || r.user_id;
      v_done := v_done + 1;
   end loop;
   -- Saved +$1 raises (the sure path, a banked lucky-try win) land when there is room: one dollar per
   -- borrower per run, and never in the run that opened a spin for them. Not counted in the answer.
   for b in
      select k.user_id from public.limit_spin_bonus_bank k
      where not (k.user_id = any(v_opened))
      order by k.banked_at, k.user_id
      for update skip locked
   loop
      perform app_private.land_banked_at(b.user_id, p_now);
   end loop;
   -- One message for everything stuck and not yet confirmed.
   perform app_private.tell_team_spins_held(v_alerts);
   return v_done;
end;
$function$;

revoke all on function app_private.unlock_limit_spins_at(timestamptz) from public, anon, authenticated;

-- Admin: spins that are due but stuck because growth is paused or the borrower is not approved (marked by
-- the unlock job), oldest first. [{spin_id, user_id, loan_id, reason, held_since, alerted_at, unlocks_at, from_limit, to_limit}]
create or replace function public.admin_held_spins()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
        'spin_id', s.id, 'user_id', s.user_id, 'loan_id', s.loan_id, 'reason', s.held_reason,
        'held_since', s.held_since, 'alerted_at', s.held_alerted_at, 'unlocks_at', s.unlocks_at,
        'from_limit', s.from_limit, 'to_limit', s.to_limit)
      order by s.held_since, s.id), '[]'::jsonb)
    from public.limit_boost_spins s
    where s.applied_at is null and s.held_since is not null);
end;
$function$;

revoke all on function public.admin_held_spins() from public, anon;
grant execute on function public.admin_held_spins() to authenticated;

-- The countdown card (replaces the hardening file's version): the same answer, except that a first-rules
-- spin waiting for the month's budget shows when the month next has room instead of a time already passed.
create or replace function app_private.next_limit_spin_at(p_user uuid, p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with me as (
    select u.id from public.users u
    where u.id = p_user
      and not coalesce(u.credit_progression_paused, false)
      and u.loan_access_status::text = 'approved'
      -- tier 1 never grows: a waiting spin of theirs closes with no raise, so no countdown is shown for it
      and (app_private.limit_ceiling(u.id)->>'group') is distinct from 'g1'
  ),
  pending as (
    select s.unlocks_at as at, s.id, s.kind
    from public.limit_boost_spins s, me
    where s.user_id = me.id and s.applied_at is null
      and not exists (select 1 from public.loans l where l.id = s.loan_id and l.refunded_at is not null)
    order by s.unlocks_at
    limit 1
  ),
  last_raise as (
    select max(s.applied_at) as at
    from public.limit_boost_spins s, me
    where s.user_id = me.id and s.applied_at is not null and s.to_limit > s.from_limit
  ),
  room as (
    select case
      when (p.kind is null or p.kind = 'spin') and p_now >= app_private.ladder5_from() and g.budget_usd is not null
           and g.budget_usd - app_private.spin_budget_used(me.id, p_now, p.id, false) < 1
        then app_private.budget_frees_at(me.id, p_now)
    end as at
    from pending p, me
    left join lateral app_private.growth_budget(app_private.limit_ceiling(me.id)) g on true
  )
  select case when (select at from pending) is null then null
    else jsonb_build_object('unlocks_at',
      greatest((select at from pending),
               coalesce((select at from last_raise) + interval '72 hours', (select at from pending)),
               coalesce((select at from room), (select at from pending))))
  end;
$function$;

revoke all on function app_private.next_limit_spin_at(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.my_next_limit_spin()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case when auth.uid() is null then null else app_private.next_limit_spin_at(auth.uid(), now()) end;
$function$;

revoke all on function public.my_next_limit_spin() from public, anon;
grant execute on function public.my_next_limit_spin() to authenticated;

-- ── 10b. "your limit stays" ─────────────────────────────────────────────────────────────────────────────
-- A full-limit loan repaid too early to grow the limit. Same as before, except:
--   * "too early" is decided per loan: on the tier rule (a loan funded from ladder5_from by a borrower in
--     tier 2 to 5) it means repaid sooner than 7 days after funding (later ones got a spin or the step);
--     a loan funded on the first spin ladder (2026-11-28 up to ladder5_from) by a borrower whose old rule
--     was the spin paid any time; everyone else: before the second half (48 hours for loans funded before
--     2026-11-27);
--   * a missing limit is $15 and no limit reads under $10, as everywhere else;
--   * "below the ceiling" is judged on the whole-dollar ceiling.
-- NEW (owner, 2026-11-30): "paid late, so the limit did not grow this time". The answer is now
--   {"show": true|false, "limit": 25, "since": time|null, "late": true|false, "late_since": time|null}
--   show / limit / since   unchanged: the "repaid too early / reset" notice ("your limit stays at $X")
--   late                   true = in the last 30 days they fully repaid a full-limit loan AFTER its due day,
--                          and their limit has not grown since and is still below their ceiling. The app
--                          shows: "You paid late, so your limit did not grow this time. Pay on or before
--                          the due day and it grows." (the wording is the app's).
--   late_since             when that loan was repaid (the latest one), else null
--   Never for legacy joiners (before 2026-09-01) or Indonesian borrowers (users.market = 'ID', whenever they
--   joined): lateness does not block their step, so there is nothing to tell. And never for tier 1
--   (nothing grows for them anyway; the notice would hint at a rule they do not have). An older app ignores
--   the two new keys; "show" is NOT set by a late repayment, so the existing card never shows the wrong text.
create or replace function app_private.my_limit_notice_ladder()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with me as (
    select u.id, app_private.effective_limit(u.cs) as cs, app_private.limit_ceiling(u.id) as info,
      -- "legacy" here = a late repayment still grows their limit: joined before 2026-09-01, or Indonesia
      ((u.created_at is not null and u.created_at < app_private.ladder_legacy_before())
        or coalesce(u.market = 'ID' and app_private.is_id_exempt(u.id), false)) as legacy
    from public.users u where u.id = auth.uid()
  ),
  rule as (
    select me.id, me.cs, me.legacy,
      coalesce(floor(app_private.safe_num(me.info->>'ceiling')), 1000) as ceiling,
      app_private.grows_on_tier(me.info) as budget,
      coalesce(me.info->>'old_rule', 'step') = 'spin' as old_spin,
      coalesce(me.info->>'group', '') = 'g1' as tier1
    from me
  ),
  reset as (
    select max(a.created_at) as at from public.admin_audit_logs a, rule
    where a.target_user_id = rule.id and a.action = 'credit_limit_reset_fast_repay' and a.created_at > now() - interval '30 days'
      and rule.cs <= 15
  ),
  fast as (
    select max(l.repaid_at) as at from public.loans l, rule
    where l.borrower_user_id = rule.id and l.repayment_status = 'Paid' and l.refunded_at is null
      and not (rule.old_spin and l.funded_at >= timestamptz '2026-11-28 00:00:00+07' and l.funded_at < app_private.ladder5_from())
      and l.credit_limit_at_repayment is not null and l.loan_amount >= l.credit_limit_at_repayment
      and l.credit_limit_at_repayment >= rule.cs
      and rule.cs < rule.ceiling
      and l.funded_at is not null
      and l.repaid_at < case
        when rule.budget and l.funded_at >= app_private.ladder5_from()
          then l.funded_at + make_interval(days => (app_private.ladder_rules()->>'early_min_days')::integer)
        when l.funded_at >= timestamptz '2026-11-27 00:00:00+07' then app_private.loan_reward_from_at(l)
        else l.funded_at + interval '48 hours'
      end
      and l.repaid_at > now() - interval '30 days'
  ),
  -- "paid late, so the limit did not grow this time": a full-limit loan fully repaid after its due day in
  -- the last 30 days, the limit has not grown since and is below the ceiling. Not for legacy joiners or
  -- Indonesia (late does not block them) and not for tier 1.
  late as (
    select max(l.repaid_at) as at from public.loans l, rule
    where l.borrower_user_id = rule.id and l.repayment_status = 'Paid' and l.refunded_at is null and not coalesce(l.is_test, false)
      and not rule.legacy and not rule.tier1
      and l.credit_limit_at_repayment is not null and l.loan_amount >= l.credit_limit_at_repayment
      and l.credit_limit_at_repayment >= rule.cs
      and rule.cs < rule.ceiling
      and l.funded_at is not null
      and not coalesce(app_private.is_loan_repaid_on_time(l), false)
      and l.repaid_at > now() - interval '30 days'
  )
  select case when rule.id is null then jsonb_build_object('show', false, 'late', false)
    else jsonb_build_object(
      'show', (select at from reset) is not null or (select at from fast) is not null,
      'limit', rule.cs,
      'since', greatest((select at from reset), (select at from fast)),
      'late', (select at from late) is not null,
      'late_since', (select at from late))
  end
  from (select 1) one left join rule on true;
$function$;

-- Gate CLOSED = staging's answer exactly (final review 2026-11-30, MUST-FIX 3: staging's "not low_income"
-- exclusion lives only in its own body; the ladder body's old_rule test needs the gate-open ceiling answer).
-- app_private.my_limit_notice_staging() is staging's body verbatim (20261128020000_limit_spin.sql); the
-- ladder body above is the gate-open answer. Both run as the caller (auth.uid()).
create or replace function app_private.my_limit_notice_staging()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with me as (
    select u.id, coalesce(u.cs, 15) as cs,
      (coalesce((app_private.limit_ceiling(u.id)->>'ceiling')::numeric, 1000) <= 35
        and u.created_at >= timestamptz '2026-10-01 00:00:00+07') as low_income
    from public.users u where u.id = auth.uid()
  ),
  reset as (
    select max(a.created_at) as at from public.admin_audit_logs a, me
    where a.target_user_id = me.id and a.action = 'credit_limit_reset_fast_repay' and a.created_at > now() - interval '30 days'
      and me.cs <= 15
  ),
  fast as (
    select max(l.repaid_at) as at from public.loans l, me
    where l.borrower_user_id = me.id and l.repayment_status = 'Paid' and l.refunded_at is null
      and not me.low_income
      and l.credit_limit_at_repayment is not null and l.loan_amount >= l.credit_limit_at_repayment
      and l.credit_limit_at_repayment >= me.cs
      and me.cs < coalesce((app_private.limit_ceiling(me.id)->>'ceiling')::numeric, 1000)
      and l.funded_at is not null
      and l.repaid_at < case
        when l.funded_at >= timestamptz '2026-11-27 00:00:00+07' then app_private.loan_reward_from_at(l)
        else l.funded_at + interval '48 hours'
      end
      and l.repaid_at > now() - interval '30 days'
  )
  select case when me.id is null then jsonb_build_object('show', false)
    else jsonb_build_object(
      'show', (select at from reset) is not null or (select at from fast) is not null,
      'limit', me.cs,
      'since', greatest((select at from reset), (select at from fast)))
  end
  from (select 1) one left join me on true;
$function$;

revoke all on function app_private.my_limit_notice_ladder() from public, anon, authenticated;
revoke all on function app_private.my_limit_notice_staging() from public, anon, authenticated;

create or replace function public.my_limit_notice()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case when app_private.ladder_live() then app_private.my_limit_notice_ladder() else app_private.my_limit_notice_staging() end;
$function$;

revoke all on function public.my_limit_notice() from public, anon;
grant execute on function public.my_limit_notice() to authenticated;

-- ── 10c. "your limit went up": a rise from $10 is announced ────────────────────────────────────────────
-- The live function with one number changed: the message's "from" was never under 15; now never under 10.
create or replace function private.notify_limit_up()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
   -- A claim (public.claim_limit_increase): the borrower was told when the raise was earned and is looking
   -- at it now. Nothing more is sent.
   if current_setting('moodeng.limit_claiming', true) = '1' then
      return new;
   end if;
   perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/admin-messenger',
      headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
      body := jsonb_build_object(
         'action', 'limit_up',
         'userId', new.id,
         'from', greatest(coalesce(old.cs, 15), 10),
         'to', new.cs),
      timeout_milliseconds := 30000);
   return new;
exception when others then
   raise warning 'notify_limit_up failed: %', sqlerrm;
   return new;
end;
$$;

revoke all on function private.notify_limit_up() from public, anon, authenticated;

-- The trigger's WHEN clause holds the same number, and a WHEN clause can only be changed by re-creating
-- the trigger: a brief lock on users, given up after 5 seconds if it cannot be had (run the migration again).
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;
  drop trigger if exists zz_notify_limit_up on public.users;
  create trigger zz_notify_limit_up
     after update of cs on public.users
     for each row
     when (new.cs > greatest(coalesce(old.cs, 15), 10) and new.loan_access_status = 'approved')
     execute function private.notify_limit_up();
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;

-- ── 10d. the loan-request gate: a $10 limit means $10 ───────────────────────────────────────────────────
-- public.enforce_borrower_credit_limits (trigger trg_enforce_borrower_credit_limits, before insert on
-- loans) was never in a migration. This is the live body with one line changed: it read every limit as at
-- least $15, so a borrower with a $10 limit could have asked for $15. Now: none saved = $15, never under $10.
-- (Its comment lines about the numbers and about referral codes are updated to match: a code has not
-- raised a limit since 2026-11-13.) Settings as live: security definer, search_path = public.
create or replace function public.enforce_borrower_credit_limits()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_role text;
  v_cs integer;
  v_mal integer;
  v_verified boolean;
  v_effective_limit numeric;
  v_outstanding numeric;
  v_active_count integer;
begin
  -- Server-side writers (edge functions, admin) are trusted; only gate clients.
  -- NOTE: this function is SECURITY DEFINER (it must read/lock users past RLS),
  -- which makes current_user report the function owner — so the caller must be
  -- identified from the request JWT role claim, a session GUC set by PostgREST
  -- that clients cannot override. Edge functions carry 'service_role'; direct
  -- admin connections carry no claims at all.
  v_role := coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    current_user::text
  );
  if v_role not in ('authenticated', 'anon') then
    return new;
  end if;

  -- (1) Clients may only create pristine loan requests. Defaults already produce
  -- exactly this shape (loanSlice.ts createLoan sends none of these columns), so
  -- legit inserts are unaffected; only forged payloads trip it.
  if new.loan_status is distinct from 'Requested'::loan_status
     or new.repayment_status is distinct from 'Unpaid'::repayment_status
     or coalesce(new.repaid_amount, 0) <> 0
     or new.funded_at is not null
     or new.repaid_at is not null
     or new.lender_user_id is not null
     or new.lender_wallet is not null
     or coalesce(new.hash, '{}'::text[]) <> '{}'::text[]
     or new.onchain_loan_id is not null
     or new.onchain_request_id is not null
     or new.is_sellable
     or new.listing_price is not null
     or new.listing_tx_hash is not null
     or new.loan_note_owner_wallet is not null
     or new.interest_returned_at is not null
     or new.interest_return_hash is not null
  then
    raise exception 'loans: new loans must be created as a plain Requested row; funding and repayment are set server-side';
  end if;

  if new.borrower_user_id is null then
    raise exception 'loans: borrower_user_id is required';
  end if;

  if new.loan_amount is null or new.loan_amount <= 0 then
    raise exception 'loans: loan_amount must be positive';
  end if;

  -- Lock the borrower row so two concurrent requests serialize instead of both
  -- reading the same outstanding total and both squeezing under the limit.
  select u.cs, u.mal, (u.is_world_id::text = 'ACTIVE' or u.is_didit = 'ACTIVE')
    into v_cs, v_mal, v_verified
  from public.users u
  where u.id = new.borrower_user_id
  for update;

  if not found then
    raise exception 'loans: borrower not found';
  end if;

  if not coalesce(v_verified, false) then
    raise exception 'loans: borrower must be verified before requesting a loan';
  end if;

  -- Mirrors getEffectiveCreditLimit (creditLeveling.ts): clamp cs into
  -- [MIN_CREDIT_LIMIT=10, MAX_CREDIT_LIMIT=135], none saved = STARTING_CREDIT_LIMIT=15. (Referral codes no
  -- longer raise a limit, since 2026-11-13; a boost given before that is simply part of cs.)
  v_effective_limit := least(greatest(coalesce(nullif(greatest(v_cs, 0), 0), 15), 10), 135);

  -- Mirrors isLoanUsingBorrowerCredit (borrowerCreditUsage.ts): live requests
  -- (< REQUEST_EXPIRATION_DAYS = 7 days old) plus funded-but-not-fully-repaid.
  select coalesce(sum(l.loan_amount), 0), count(*)
    into v_outstanding, v_active_count
  from public.loans l
  where l.borrower_user_id = new.borrower_user_id
    and (
      (l.loan_status = 'Requested'::loan_status
         and l.created_at > now() - interval '7 days')
      or (l.loan_status = 'Lent'::loan_status
         and l.repayment_status is distinct from 'Paid'::repayment_status)
    );

  if coalesce(v_mal, 0) > 0 and v_active_count >= v_mal then
    raise exception 'loans: active loan limit reached (% of % loans in use)', v_active_count, v_mal;
  end if;

  if v_outstanding + new.loan_amount > v_effective_limit then
    raise exception 'loans: request exceeds available credit ($% requested, $% already in use, $% limit)',
      new.loan_amount, v_outstanding, v_effective_limit;
  end if;

  return new;
end;
$function$;

-- ── 10e. public.record_loan_payment: the limit it records at repayment ────────────────────────────────
-- The live function (20261107170000) with one line changed: none saved = $15, never under $10 (it was
-- never under $15). Nothing else in the payment path changes.
create or replace function public.record_loan_payment(
  p_loan_id uuid,
  p_action text,
  p_caller uuid,
  p_spend_hashes text[],
  p_record_hash text,
  p_amount_micros bigint,
  p_from text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan public.loans;
  v_record text := lower(p_record_hash);
  v_hash text;
  v_paid numeric := p_amount_micros / 1000000.0;
  v_remaining numeric;
  v_new_repaid numeric;
  v_full boolean;
  v_overpaid_micros bigint := 0;
  v_limit integer;
begin
  if p_spend_hashes is null or cardinality(p_spend_hashes) = 0 then
    return jsonb_build_object('error', 'no_hash');
  end if;

  select * into v_loan from public.loans where id = p_loan_id for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  if p_action = 'fund' then
    if v_loan.loan_status::text <> 'Requested' or v_loan.lender_user_id is not null then
      return jsonb_build_object('error', 'not_open');
    end if;
    -- Indonesia loans are paid to the borrower's Walt from admin (payout wallet / Binance TH), never
    -- funded on Base: that would pay the loan twice.
    if v_loan.market = 'ID' then
      return jsonb_build_object('error', 'id_loan_paid_by_moodeng', 'message', 'Indonesia loans are paid to Walt from admin');
    end if;
  elsif p_action = 'repay' then
    if v_loan.loan_status::text <> 'Lent' or coalesce(v_loan.repayment_status::text, '') = 'Paid' then
      return jsonb_build_object('error', 'not_awaiting_repayment');
    end if;
  elsif p_action = 'return-interest' then
    if coalesce(v_loan.repayment_status::text, '') <> 'Paid' or v_loan.interest_returned_at is not null then
      return jsonb_build_object('error', 'interest_not_returnable');
    end if;
  else
    return jsonb_build_object('error', 'bad_action');
  end if;

  begin
    foreach v_hash in array (select array_agg(distinct lower(h)) from unnest(p_spend_hashes) as h) loop
      insert into public.used_payment_hashes (hash, loan_id) values (v_hash, p_loan_id);
    end loop;
  exception when unique_violation then
    return jsonb_build_object('error', 'hash_used');
  end;

  if p_action = 'fund' then
    update public.loans
       set hash = coalesce(hash, '{}'::text[]) || v_record,
           lender_user_id = p_caller,
           lender_wallet = lower(p_from),
           loan_status = 'Lent'::public.loan_status,
           funded_at = now(),
           on_hold_since = null,
           on_hold_reason = null
     where id = p_loan_id
     returning * into v_loan;
  elsif p_action = 'repay' then
    v_remaining := greatest(v_loan.total_repayment_amount - coalesce(v_loan.repaid_amount, 0), 0);
    if v_paid > v_remaining then
      v_overpaid_micros := round((v_paid - v_remaining) * 1000000);
    end if;
    v_new_repaid := least(coalesce(v_loan.repaid_amount, 0) + v_paid, v_loan.total_repayment_amount);
    v_full := v_new_repaid >= v_loan.total_repayment_amount - 0.005;
    if v_full and v_loan.credit_limit_at_repayment is null then
      select case when u.is_world_id::text = 'ACTIVE' or u.is_didit::text = 'ACTIVE'
                  then least(greatest(coalesce(nullif(greatest(u.cs, 0), 0), 15), 10), 135) end
        into v_limit
        from public.users as u
       where u.id = v_loan.borrower_user_id;
    end if;
    update public.loans
       set hash = coalesce(hash, '{}'::text[]) || v_record,
           repaid_amount = case when v_full then total_repayment_amount else v_new_repaid end,
           repayment_status = (case when v_full then 'Paid' else 'Partial' end)::public.repayment_status,
           repaid_at = case when v_full then now() else repaid_at end,
           credit_limit_at_repayment = coalesce(credit_limit_at_repayment, v_limit)
     where id = p_loan_id
     returning * into v_loan;
  else
    update public.loans
       set interest_returned_at = now(),
           interest_return_hash = v_record
     where id = p_loan_id
     returning * into v_loan;
  end if;

  return jsonb_build_object('loan', to_jsonb(v_loan), 'overpaid_micros', v_overpaid_micros);
end;
$$;

revoke all on function public.record_loan_payment(uuid, text, uuid, text[], text, bigint, text) from public, anon, authenticated;
grant execute on function public.record_loan_payment(uuid, text, uuid, text[], text, bigint, text) to service_role;

-- ── 10f. app_private.apply_idr_peg_on_repayment: the same line ──────────────────────────────────────────
-- The live function (20261107200000) with the same one line changed. Indonesia's rules are untouched:
-- every Indonesian borrower's limit is $15 today, so this records exactly what it recorded before.
create or replace function app_private.apply_idr_peg_on_repayment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_rate numeric;
  v_left numeric;
  v_limit integer;
  v_credit numeric := nullif(current_setting('moodeng.id_repay_credit_idr', true), '')::numeric;
begin
  if new.repay_idr is null then
    return new;
  end if;
  if coalesce(new.repaid_amount, 0) <= coalesce(old.repaid_amount, 0) then
    return new;
  end if;
  if coalesce(old.repayment_status::text, '') = 'Paid' then
    return new;
  end if;

  v_rate := coalesce(public.current_usd_idr(), public.latest_usd_idr_any_age(), new.fx_rate_at_request);

  if new.repaid_idr is not distinct from old.repaid_idr then
    if v_credit is not null and v_credit > 0 then
      new.repaid_idr := round(coalesce(old.repaid_idr, 0)
        + least(v_credit, greatest(0, new.repay_idr - coalesce(old.repaid_idr, 0))), 2);
    elsif v_rate is not null and v_rate > 0 then
      new.repaid_idr := round(coalesce(old.repaid_idr, 0) + (new.repaid_amount - coalesce(old.repaid_amount, 0)) * v_rate, 2);
    else
      return new;
    end if;
  end if;

  if coalesce(new.repayment_status::text, '') = 'Paid' then
    return new;
  end if;

  v_left := greatest(0, new.repay_idr - new.repaid_idr);
  if v_left < 1000 then
    new.total_repayment_amount := new.repaid_amount;
    new.repayment_status := 'Paid'::public.repayment_status;
    new.repaid_at := coalesce(new.repaid_at, now());
    if new.credit_limit_at_repayment is null then
      select case when u.is_world_id::text = 'ACTIVE' or u.is_didit::text = 'ACTIVE'
                  then least(greatest(coalesce(nullif(greatest(u.cs, 0), 0), 15), 10), 135) end
        into v_limit
        from public.users as u
       where u.id = new.borrower_user_id;
      new.credit_limit_at_repayment := v_limit;
    end if;
  elsif v_rate is not null and v_rate > 0 then
    new.total_repayment_amount := round(new.repaid_amount + v_left / v_rate, 2);
  end if;
  return new;
end;
$$;

revoke all on function app_private.apply_idr_peg_on_repayment() from public, anon, authenticated;

-- ── 10g. lender reporting: a $10 loan is a real loan ────────────────────────────────────────────────────
-- The live function (20261107140000) with one number changed. Loans under $15 outside Indonesia were
-- skipped as tests when linking a funded loan to the lender's credit facility; the lowest real loan is now
-- $10, so the cut-off is under $10. THIS CHANGES LENDER REPORTING: $10 to $14.99 loans now link.
create or replace function app_private.link_credit_facility_loan()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
BEGIN
   IF NEW.loan_status IS DISTINCT FROM 'Lent' OR NEW.funded_at IS NULL OR NEW.lender_user_id IS NULL OR coalesce(NEW.is_test, false)
      OR (coalesce(NEW.loan_amount, 0) < 10 AND NEW.market IS DISTINCT FROM 'ID') THEN
      RETURN NULL;
   END IF;
   IF TG_OP = 'UPDATE' AND OLD.loan_status = 'Lent' AND OLD.funded_at IS NOT NULL AND OLD.lender_user_id IS NOT DISTINCT FROM NEW.lender_user_id THEN
      RETURN NULL;
   END IF;
   BEGIN
      INSERT INTO public.credit_facility_loans (facility_id, loan_id, rationale)
      SELECT f.id, NEW.id, app_private.draft_facility_rationale(NEW.id)
        FROM public.credit_facilities f
       WHERE f.lender_user_id = NEW.lender_user_id
         AND (NEW.funded_at AT TIME ZONE 'Asia/Manila')::date >= f.start_date
       ORDER BY f.start_date DESC
       LIMIT 1
      ON CONFLICT DO NOTHING;
   EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'link_credit_facility_loan failed for %: %', NEW.id, SQLERRM;
   END;
   RETURN NULL;
END;
$function$;
