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

-- public.my_pandesal() itself: see section 3b below (one definition: amounts, cutover moment, refund notice).

-- ════ 3. ONE WHEEL, ONE MEANING (owner, spec 6s, 2026-11-30): Moo-Spin retired for borrowers ═══════════════
-- Spinning always means the credit limit; borrowers only ever see the Limit Spin. The Moo-Spin code stays (like
-- vouchers) and keeps working for the TEAM (active admin_users) so it can be switched back; nobody else spins.
--   3a. app_private.spin_block_reason: renamed to spin_block_reason_base (body untouched) and wrapped: a person who
--       is not an active admin is 'off' whatever the wheel's mode says. get_spin_state, answer_spin_campaign,
--       spin_wheel, claim_spin_prize and earn_game_spin all ask it, so none of them gives a borrower a spin.
--   3b. Bakery: the "Moo-Spin for 15 Pandesal" item is gone from bakery_shelf() and its trade is refused
--       (pandesal_moo_spin_block: always 'not_now'); the lucky try item stays. A ticket already bought with Pandesal
--       and not spun yet is refunded ONCE (app_private.moo_spin_refunds, one row per ticket; the ticket is closed),
--       and my_pandesal() says so ("notice") for 30 days.
--   3c. Campaign links (/spin/CODE): "read or watch, answer one question" now gives ONE lucky try through the
--       existing app_private.game_lucky_try_at and all its rules (ladder gate, Indonesia never, tier 1 never,
--       counted repayment in the last 30 days, inside the tier's 30-day number with no overshoot, one try a Manila day
--       and 6 hours apart, 2 wins in 30 days). Setting campaign_lucky_try = off (default) | test | on
--       (+ campaign_lucky_try_test_user_ids). One try per person per campaign (public.campaign_lucky_tries).
-- ROLLBACK of 3a: drop function app_private.spin_block_reason(uuid);
--   alter function app_private.spin_block_reason_base(uuid) rename to spin_block_reason;

-- ── 3a. the wheel is the team's only ───────────────────────────────────────────────────────────────────
do $wrap$
begin
  if to_regprocedure('app_private.spin_block_reason(uuid)') is null then
    if to_regprocedure('app_private.spin_block_reason_base(uuid)') is null then
      raise notice 'moo-spin retirement: no app_private.spin_block_reason here, nothing wrapped';
      return;
    end if;
  elsif pg_get_functiondef('app_private.spin_block_reason(uuid)'::regprocedure) not like '%spin_block_reason_base%' then
    drop function if exists app_private.spin_block_reason_base(uuid);
    alter function app_private.spin_block_reason(uuid) rename to spin_block_reason_base;
  end if;
  execute $f$
    create or replace function app_private.spin_block_reason(p_user_id uuid)
    returns text language sql stable security definer set search_path to '' as $w$
      select case
        when b is null and not exists (select 1 from public.admin_users au where au.user_id = p_user_id and au.active) then 'off'
        else b end
      from (select app_private.spin_block_reason_base(p_user_id) as b) x;
    $w$
  $f$;
  execute 'revoke all on function app_private.spin_block_reason(uuid) from public, anon, authenticated';
  execute 'revoke all on function app_private.spin_block_reason_base(uuid) from public, anon, authenticated';
end
$wrap$;

-- ── 3b. the bakery sells no Moo-Spin; bought, unspun tickets are refunded once ─────────────────────────
create or replace function app_private.pandesal_moo_spin_block(p_user uuid)
returns text language sql stable security definer set search_path to '' as $function$
  select 'not_now'::text;   -- retired (spec 6s): never sold again
$function$;
revoke all on function app_private.pandesal_moo_spin_block(uuid) from public, anon, authenticated;

create or replace function public.bakery_shelf()
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v jsonb;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v := app_private.bakery_shelf_at(auth.uid(), now());
  if jsonb_typeof(v->'items') = 'array' then
    v := jsonb_set(v, '{items}', coalesce((select jsonb_agg(i) from jsonb_array_elements(v->'items') i where i->>'id' is distinct from 'spin'), '[]'::jsonb));
  end if;
  return v;
end;
$function$;
revoke all on function public.bakery_shelf() from public, anon;
grant execute on function public.bakery_shelf() to authenticated;

create table if not exists app_private.moo_spin_refunds (
  ticket_id uuid primary key,
  user_id uuid not null,
  trade_id uuid,
  amount bigint not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index if not exists moo_spin_refunds_user_idx on app_private.moo_spin_refunds (user_id, created_at desc);

-- Every ticket bought with Pandesal (a successful bakery 'spin' trade) that was never spun: its price back into
-- "to spend" (ledger kind 'adjust', ref 'moo_spin_refund'), the ticket closed (used_at), one refund row. Safe to run
-- again: a refunded ticket has its row. Returns how many were refunded.
create or replace function app_private.moo_spin_refund_all(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path to '' as $function$
declare
  r record;
  v_n integer := 0;
begin
  if to_regclass('public.spin_tickets') is null or to_regclass('public.pandesal_spin_tickets') is null then
    return 0;
  end if;
  for r in
    select pt.ticket_id, pt.user_id, pt.trade_id, bt.price
    from public.pandesal_spin_tickets pt
    join public.spin_tickets t on t.id = pt.ticket_id and t.used_at is null
    join public.bakery_trades bt on bt.id = pt.trade_id and bt.ok and bt.item = 'spin' and bt.price > 0
    where not exists (select 1 from app_private.moo_spin_refunds m where m.ticket_id = pt.ticket_id)
    order by pt.created_at
  loop
    perform 1 from public.users u where u.id = r.user_id for update;   -- the borrower's row lock first
    perform app_private.pandesal_sync(r.user_id, p_now);
    if exists (select 1 from app_private.moo_spin_refunds m where m.ticket_id = r.ticket_id) then
      continue;
    end if;
    insert into app_private.moo_spin_refunds (ticket_id, user_id, trade_id, amount, created_at)
    values (r.ticket_id, r.user_id, r.trade_id, r.price, p_now);
    update public.spin_tickets set used_at = p_now where id = r.ticket_id and used_at is null;
    perform app_private.pandesal_post(r.user_id, 'adjust', r.price, 'moo_spin_refund', r.ticket_id, 'moo_spin_retired', p_now);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$function$;
revoke all on function app_private.moo_spin_refund_all(timestamptz) from public, anon, authenticated;

do $refund$
begin
  if to_regprocedure('app_private.pandesal_sync(uuid, timestamptz)') is not null then
    perform app_private.moo_spin_refund_all(now());
  end if;
end
$refund$;

-- my_pandesal() (again: this replaces the wrapper above) also says, for 30 days, that a bought Moo-Spin came back.
create or replace function public.my_pandesal()
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v jsonb;
  v_back bigint;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v := app_private.my_pandesal_at(auth.uid(), now());
  begin
    select sum(m.amount) into v_back from app_private.moo_spin_refunds m
    where m.user_id = auth.uid() and m.created_at > now() - interval '30 days';
  exception when others then
    v_back := null;
  end;
  return v || jsonb_strip_nulls(jsonb_build_object('reward_amounts', app_private.voucher_mode_reward_amounts(),
    'voucher_cutover_at', app_private.voucher_mode_cutover_at(auth.uid()),
    'notice', case when coalesce(v_back, 0) > 0 then jsonb_build_object('kind', 'moo_spin_refund', 'amount', floor(v_back / 1000000.0)) end));
end;
$function$;
revoke all on function public.my_pandesal() from public, anon;
grant execute on function public.my_pandesal() to authenticated;

-- ── 3c. a campaign link gives one lucky try ───────────────────────────────────────────────────────────
insert into public.telegram_bot_settings (key, value) values ('campaign_lucky_try', 'off'), ('campaign_lucky_try_test_user_ids', '')
on conflict (key) do nothing;

create table if not exists public.campaign_lucky_tries (
  user_id uuid not null references public.users(id) on delete cascade,
  campaign_code text not null,
  try_id uuid,
  answer jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, campaign_code)
);
alter table public.campaign_lucky_tries enable row level security;
revoke all on public.campaign_lucky_tries from public, anon, authenticated;

-- Is the campaign lucky try on for this person? off / test (+ list) / on; never Indonesia.
create or replace function app_private.campaign_lucky_on(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'campaign_lucky_try'), '')));
begin
  if p_user is null or not exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID') then
    return false;
  end if;
  return case v
    when 'on' then true
    when 'test' then lower(p_user::text) = any (string_to_array(lower(regexp_replace(coalesce(
      (select s.value from public.telegram_bot_settings s where s.key = 'campaign_lucky_try_test_user_ids'), ''), '\s', '', 'g')), ','))
    else false end;
exception when others then
  return false;
end;
$function$;
revoke all on function app_private.campaign_lucky_on(uuid) from public, anon, authenticated;

-- The live campaign by code (null when over, inactive or unknown).
create or replace function app_private.campaign_live(p_code text, p_now timestamptz)
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object('code', c.code, 'title', c.title, 'body', c.body, 'videoUrl', c.video_url,
                            'question', c.question, 'options', c.options, 'answer_index', c.answer_index)
  from public.spin_campaigns c
  where c.code = upper(btrim(coalesce(p_code, ''))) and c.active and c.starts_at <= p_now and (c.ends_at is null or c.ends_at > p_now);
$function$;
revoke all on function app_private.campaign_live(text, timestamptz) from public, anon, authenticated;

-- What /spin and /spin/CODE show this person: the team gets the wheel as before; everyone else "This has moved",
-- plus the campaign's question when the campaign lucky try is on for them. Never the answer.
create or replace function public.spin_page_state(p_code text default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_uid uuid := auth.uid();
  v_team boolean;
  v_c jsonb;
  v_done jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  v_team := exists (select 1 from public.admin_users au where au.user_id = v_uid and au.active);
  if not v_team and p_code is not null and app_private.campaign_lucky_on(v_uid) then
    v_c := app_private.campaign_live(p_code, now());
    if v_c is not null then
      select t.answer into v_done from public.campaign_lucky_tries t where t.user_id = v_uid and t.campaign_code = v_c->>'code';
      v_c := (v_c - 'answer_index') || jsonb_build_object('done', v_done is not null) || case when v_done is not null then jsonb_build_object('lucky', v_done) else '{}'::jsonb end;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'team', v_team, 'campaign', v_c);
end;
$function$;
revoke all on function public.spin_page_state(text) from public, anon;
grant execute on function public.spin_page_state(text) to authenticated;

-- Answer the campaign's question: one lucky try for this campaign (the lucky try's own rules decide if it plays).
-- {ok:false, reason: off | campaign_over | wrong_answer | not_now} or {ok:true, already, lucky: lucky_try_view}.
-- not_now = the lucky try did not play (one a day, not approved, gate closed...): nothing is recorded, so they can
-- come back. A played try is recorded with its answer: a second call gives the same answer (already: true).
create or replace function app_private.campaign_lucky_try_at(p_user uuid, p_code text, p_answer integer, p_now timestamptz, p_roll numeric)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_c jsonb;
  v_prev jsonb;
  v_try jsonb;
  v_view jsonb;
begin
  if not app_private.campaign_lucky_on(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  v_c := app_private.campaign_live(p_code, p_now);
  if v_c is null then
    return jsonb_build_object('ok', false, 'reason', 'campaign_over');
  end if;
  perform 1 from public.users u where u.id = p_user for update;   -- the borrower's row lock (as the lucky try)
  select t.answer into v_prev from public.campaign_lucky_tries t where t.user_id = p_user and t.campaign_code = v_c->>'code';
  if v_prev is not null then
    return jsonb_build_object('ok', true, 'already', true, 'lucky', v_prev);
  end if;
  if v_c->>'question' is not null and p_answer is distinct from (v_c->>'answer_index')::integer then
    return jsonb_build_object('ok', false, 'reason', 'wrong_answer');
  end if;
  v_try := app_private.game_lucky_try_at(p_user, null, p_now, p_roll);
  if v_try is null then
    return jsonb_build_object('ok', false, 'reason', 'not_now');
  end if;
  v_view := app_private.lucky_try_view(v_try);
  insert into public.campaign_lucky_tries (user_id, campaign_code, try_id, answer, created_at)
  values (p_user, v_c->>'code', (v_try->>'id')::uuid, v_view, p_now);
  return jsonb_build_object('ok', true, 'already', false, 'lucky', v_view);
end;
$function$;
revoke all on function app_private.campaign_lucky_try_at(uuid, text, integer, timestamptz, numeric) from public, anon, authenticated;

create or replace function public.campaign_lucky_try(p_code text, p_answer integer default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  return app_private.campaign_lucky_try_at(auth.uid(), p_code, p_answer, now(), app_private.random_unit());
end;
$function$;
revoke all on function public.campaign_lucky_try(text, integer) from public, anon;
grant execute on function public.campaign_lucky_try(text, integer) to authenticated;
