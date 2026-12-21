-- A raise needs THREE proofs (George, 2026-12-14: "make clear we need 3 types of proof, and make it 3 buttons").
-- On top of 20261214130000_raise_needs_proof (one readable income paper was enough).
--
--   income   a paper that SAYS the pay: payslip, platform / seller / freelance earnings, permit, SSS (or a usable
--            pay paper found inside a history send), read in the last 90 days.
--   history  money in and out: a GCash / Maya / bank history the AI read, or a submitted statement covering 14
--            days or more, in the last 90 days. This is where "deductions" are seen: what leaves after pay lands.
--   bill     one bill photo that was read (sign-up, or the dashboard / raise card's own send sheet).
-- The three rules are the ones the dashboard's "Help Moodeng say yes" cards use (public.evidence_dashboard_cards,
-- 20261214020000), with the 90-day window of the raise rule.
--
-- Switches (telegram_bot_settings):
--   raise_needs_proof = on | off         as before. Off = no proof rule at all.
--   raise_proof_need  = three | one      written 'three' when missing. 'one' = the rule of 20261214130000.
--
--   1. app_private.raise_proof_parts(user) -> {"income": bool, "history": bool, "bill": bool, "checking": bool,
--      "income_kind": "payslip" | "earnings"}. checking = something sent in the last day is still being read.
--      income_kind only words the income button (users.income_type freelance = an earnings screen).
--   2. app_private.raise_proof_state(user): 'three' -> ok only with all three parts.
--   3. app_private.claim_limit_increase_at and public.my_limit_claims: also carry "proof_parts" while proof is
--      missing, so the card draws three buttons and ticks. Their *_core functions are not touched.
--   4. public.evidence_card_begin: the BILL send also opens for a Philippine borrower while raise_needs_proof is
--      on (it was only open with evidence_dashboard on for them). Nothing else of that function changes; the
--      GScore send and the dashboard's cards stay behind evidence_dashboard.
set lock_timeout = '5s';

insert into public.telegram_bot_settings (key, value) values ('raise_proof_need', 'three') on conflict (key) do nothing;

create or replace function app_private.raise_proof_parts(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_since timestamptz := now() - interval '90 days';
  v_income boolean;
  v_history boolean;
  v_bill boolean;
  v_checking boolean;
  v_kind text;
begin
  v_income := exists (
    select 1 from public.income_documents d
     where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since
       and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
       and coalesce(d.extracted ->> 'readable', 'true') <> 'false'
       and (d.doc_type in ('payslip', 'gig_earnings', 'seller_payout', 'freelance_earnings', 'business_permit', 'sss_contributions')
            or exists (
              select 1 from jsonb_array_elements(case when jsonb_typeof(d.metrics -> 'pay_papers') = 'array'
                                                      then d.metrics -> 'pay_papers' else '[]'::jsonb end) pp
               where pp -> 'agreed' = 'true'::jsonb and pp -> 'name_matches' = 'true'::jsonb
                 and jsonb_typeof(pp -> 'amount') = 'number' and (pp ->> 'amount')::numeric > 0
                 and pp ->> 'kind' in ('coe', 'salary_notice', 'contract', 'payslip'))))
    or exists (
    select 1 from public.pre_screenings p
     where p.user_id = p_user and p.created_at >= v_since
       and app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'proof') ->> 'doc_type' = 'payslip');

  v_history := exists (
    select 1 from public.income_documents d
     where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since
       and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
       and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
       and coalesce(d.extracted ->> 'readable', 'true') <> 'false')
    or exists (
    select 1 from public.borrower_statements b
     where b.user_id = p_user and b.status in ('complete', 'partial')
       and coalesce(b.days_covered, 0) >= 14 and b.submitted_at >= v_since)
    or exists (
    select 1 from public.pre_screenings p
     where p.user_id = p_user and p.created_at >= v_since
       and app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'gcash') is not null);

  v_bill := exists (
    select 1 from public.pre_screenings p
     where p.user_id = p_user
       and app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'bill') is not null)
    or exists (
    select 1 from public.borrower_evidence e
     where e.user_id = p_user and e.key = 'bills:bill' and e.value -> 'readable' = 'true'::jsonb);

  v_checking := exists (
    select 1 from public.income_documents d
     where d.user_id = p_user and d.created_at >= now() - interval '1 day' and d.status in ('pending', 'processing'));

  select case when lower(coalesce(u.income_type, '')) in ('freelance', 'self-employed', 'self_employed', 'business', 'gig')
              then 'earnings' else 'payslip' end
    into v_kind from public.users u where u.id = p_user;

  return jsonb_build_object('income', v_income, 'history', v_history, 'bill', v_bill,
                            'checking', v_checking, 'income_kind', coalesce(v_kind, 'payslip'));
end;
$function$;

revoke all on function app_private.raise_proof_parts(uuid) from public, anon, authenticated;

create or replace function app_private.raise_proof_state(p_user uuid)
returns text
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_since timestamptz := now() - interval '90 days';
  v_parts jsonb;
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
  if lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'raise_proof_need'), 'one'))) = 'three' then
    v_parts := app_private.raise_proof_parts(p_user);
    if (v_parts ->> 'income')::boolean and (v_parts ->> 'history')::boolean and (v_parts ->> 'bill')::boolean then
      return 'ok';
    end if;
    return case when (v_parts ->> 'checking')::boolean then 'checking' else 'send' end;
  end if;
  -- 'one': the rule of 20261214130000, unchanged.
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

-- The three parts for the card, or null when the three-proof rule does not apply (never raises).
create or replace function app_private.raise_proof_parts_for_card(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'raise_proof_need'), 'one'))) <> 'three' then
    return null;
  end if;
  return app_private.raise_proof_parts(p_user);
exception when others then
  return null;
end;
$function$;

revoke all on function app_private.raise_proof_parts_for_card(uuid) from public, anon, authenticated;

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
        return jsonb_strip_nulls(jsonb_build_object('claimed', 0,
          'new_limit', (select app_private.effective_limit(u.cs) from public.users u where u.id = p_user),
          'remaining', v_wait, 'waiting', true, 'reason', 'proof', 'proof', v_state,
          'proof_parts', app_private.raise_proof_parts_for_card(p_user)));
      end if;
    end if;
  end if;
  return app_private.claim_limit_increase_core_at(p_user, p_id, p_now);
end;
$function$;

revoke all on function app_private.claim_limit_increase_at(uuid, uuid, timestamptz) from public, anon, authenticated;

create or replace function public.my_limit_claims()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when x.c is null then null
    when jsonb_typeof(x.c->'total') = 'number' and (x.c->>'total')::numeric > 0 then
      x.c || (select jsonb_strip_nulls(jsonb_build_object('proof', s.state,
                'proof_parts', case when s.state <> 'ok' then app_private.raise_proof_parts_for_card(auth.uid()) end))
              from (select app_private.raise_proof_state(auth.uid()) as state) s)
    else x.c end
  from (select app_private.my_limit_claims_core() as c) x;
$function$;

revoke all on function public.my_limit_claims() from public, anon;
grant execute on function public.my_limit_claims() to authenticated;

-- ── 4. the bill send opens for the raise card ───────────────────────────────────────────────────────────
-- As 20261207183000, with ONE change: the 'off' gate lets a bill through while raise_needs_proof is on.
create or replace function public.evidence_card_begin(p_user uuid, p_card text, p_path text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Manila') at time zone 'Asia/Manila';
  v_count int;
  v_id bigint;
begin
  if p_user is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out');
  end if;
  if p_card is null or p_card not in ('bill', 'gscore') then
    return jsonb_build_object('ok', false, 'reason', 'bad_card');
  end if;
  if p_path is null or p_path !~ ('^' || p_user::text || '/evidence/' || p_card || '-[A-Za-z0-9-]{1,64}\.(jpg|png|webp|heic|heif|pdf)$') then
    return jsonb_build_object('ok', false, 'reason', 'bad_path');
  end if;
  if not (app_private.evidence_switch_on('evidence_dashboard', p_user)
          or (p_card = 'bill'
              and lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'raise_needs_proof'), 'off'))) = 'on'))
     or exists (select 1 from public.users u where u.id = p_user and u.market = 'ID') then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('evidence_card_begin:' || p_user::text || ':' || p_card, 0));
  select count(*) into v_count from public.evidence_card_attempts a
   where a.user_id = p_user and a.card = p_card and a.created_at >= v_day;
  if v_count >= 6 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  insert into public.evidence_card_attempts (user_id, card, path) values (p_user, p_card, p_path) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$function$;
