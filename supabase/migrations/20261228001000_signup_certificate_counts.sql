-- A work certificate (COE) with the pay on it, sent in the sign-up interview, counts for the row "Payslips for the whole
-- month" (George, 2026-12-27: "i think so, is it a good idea, check with fable first"; Fable: yes, if the pay is also seen
-- arriving). The row's own hint has always said "A COE with your pay also works", and one sent later already counted. Only
-- the one from sign-up was forgotten, so people were asked for the same paper twice.
--
-- A letter is the easiest paper to make up and it does not show that the pay arrives. So a row that is done only because of
-- a letter (sent at sign-up or later) says so ("by": "letter"), and the team's checklist keeps the Pay line open until our
-- own check has seen that pay arrive. clean_for_loan needs that line done: a letter alone never means a loan without a call.
-- No earlier yes takes this away: a yes for a call is not a yes for a loan.

-- ── 1 ── the letter that shows their pay, and whether that pay was seen arriving

-- {"php": pay a month or null, "sent": "later" | "signup"}, or null: no letter that counts.
create or replace function app_private.pay_letter(p_user uuid)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_since timestamptz := now() - interval '90 days';
  v_out jsonb;
  v_php numeric;
  v_slip numeric;
  p record;
begin
  -- Sent later, alone or inside another send: the rule papers_check has had since the papers rule.
  select jsonb_build_object('php', x.php, 'sent', 'later') into v_out from (
    select d.created_at, app_private.prescreen_coe_monthly_php(pp || '{"readable": true}'::jsonb, d.created_at::date) as php
      from public.income_documents d
     cross join lateral jsonb_array_elements(case when jsonb_typeof(d.metrics->'pay_papers') = 'array' then d.metrics->'pay_papers' else '[]'::jsonb end) pp
     where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since
       and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
       and coalesce(d.extracted->>'readable', 'true') <> 'false'
       and not app_private.paper_held(d.doc_checks, d.decision, d.decided_by)
       and pp->'agreed' = 'true'::jsonb and pp->'name_matches' = 'true'::jsonb
       and jsonb_typeof(pp->'amount') = 'number' and (pp->>'amount')::numeric > 0
       and pp->>'kind' in ('coe', 'salary_notice', 'contract')) x
   order by x.php is null, x.created_at desc limit 1;
  if v_out is not null then return v_out; end if;

  -- Sent at sign-up: the credit limit's own strict rule (three reads agree, their name, pesos, a period, not older than a
  -- year, scored 9 or 10, a good interview nobody turned down, 90 days).
  v_php := app_private.safe_num(app_private.limit_coe_evidence(p_user)->>'monthly_php');
  if v_php is null or v_php <= 0 then return null; end if;
  select s.payslip_month as slips, s.coe_read->>'doc' as doc, s.graded_at, x.proof->>'path' as proof_file,
         coalesce(x.proof->>'doc_type' = 'payslip', false) as has_slip
    into p
    from public.pre_screenings s
   cross join lateral (select app_private.evidence_intake_read(coalesce(s.intake, s.draft_intake), s.intake_reads, 'proof') as proof) x
   where s.user_id = p_user and s.graded_at is not null and s.grade is not null
   order by s.graded_at desc limit 1;
  -- The certificate, or the proof of income next to it, failed our file check: a person looks first.
  if app_private.paper_file_held(p.doc) or app_private.paper_file_held(p.proof_file) then return null; end if;
  -- Payslips they sent on a link wait for the team, or the team asked for them again since: that comes first.
  if app_private.paper_link_state(p_user, 'papers_payslips') is not null
     or app_private.paper_asked_again(p_user, '{"id": "papers_payslips"}') > p.graded_at then
    return null;
  end if;
  -- Payslips win over a letter, also one the team said no to. Half a month of them that fits the letter is enough together
  -- with it; payslips that say something else, or that we cannot compare, are settled first.
  if exists (select 1 from public.income_documents d
              where d.user_id = p_user and d.doc_type = 'payslip' and d.status = 'done' and d.created_at >= v_since
                and d.verdict is distinct from 'resend') then
    return null;
  end if;
  if p.has_slip or jsonb_typeof(p.slips) = 'object' then
    if p.slips->>'agreed' = 'true' then
      v_slip := app_private.safe_num(p.slips->>'gross') / nullif(app_private.safe_num(p.slips->>'months'), 0);
    end if;
    if v_slip is null or v_slip not between v_php * 0.6 and v_php * 1.25 then return null; end if;
  end if;
  return jsonb_build_object('php', v_php, 'sent', 'signup');
end;
$function$;

-- 'seen' | 'not_fit' | 'not_seen' | null (no letter). The pay arriving is worked out by kyc-cross-check: pay_landings from
-- their payslips, pay_route_checks from how they said they are paid (it needs no payslip). A certificate often prints the
-- basic or the gross pay, so the month may be 40% under it or 25% over it.
create or replace function app_private.letter_pay_seen(p_user uuid)
returns text
language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_letter jsonb := app_private.pay_letter(p_user);
  v_php numeric := app_private.safe_num(v_letter->>'php');
  v_landing text;
  r public.pay_route_checks;
  v_fits boolean;
begin
  if v_letter is null then return null; end if;
  select l.status into v_landing from public.pay_landings l where l.user_id = p_user;
  if v_landing = 'landed' then return 'seen'; end if;
  select * into r from public.pay_route_checks c where c.user_id = p_user;
  v_fits := r.monthly between v_php * 0.6 and v_php * 1.25;
  if v_landing = 'not_landed' or r.status in ('mismatch', 'not_found') or (r.status = 'matched' and (not r.amount_ok or not v_fits)) then
    return 'not_fit';
  end if;
  if r.status = 'matched' and r.amount_ok and v_fits and r.seen_on >= current_date - 45 then return 'seen'; end if;
  return 'not_seen';
end;
$function$;

revoke all on function app_private.pay_letter(uuid) from public, anon, authenticated;
revoke all on function app_private.letter_pay_seen(uuid) from public, anon, authenticated;

-- ── 2 ── the papers check: the row is done by such a letter too, and says that it is by a letter. Changed in place, on
-- what is live. The letter sent later moves out of the long condition into pay_letter, nothing about it changes.
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.papers_check(uuid,text)'::regprocedure);
  v_old text[] := array[
    $a$  v_pay boolean;
$a$,
    $a$
            or exists (
              select 1 from jsonb_array_elements(case when jsonb_typeof(d.metrics->'pay_papers') = 'array' then d.metrics->'pay_papers' else '[]'::jsonb end) pp
              where pp->'agreed' = 'true'::jsonb and pp->'name_matches' = 'true'::jsonb
                and jsonb_typeof(pp->'amount') = 'number' and (pp->>'amount')::numeric > 0
                and pp->>'kind' in ('coe', 'salary_notice', 'contract'))))$a$,
    $a$    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_payslips', 'label', 'Payslips for the whole month',$a$,
    $a$A COE with your pay also works', 'done', v_pay));$a$];
  v_new text[] := array[
    $a$  v_pay boolean;
  v_letter boolean;           -- done only by a certificate or contract with the pay on it (pay_letter)
$a$,
    $a$))$a$,
    $a$    v_letter := not coalesce(v_pay, false) and app_private.pay_letter(p_user) is not null;
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_payslips', 'label', 'Payslips for the whole month',$a$,
    $a$A COE with your pay also works', 'done', v_pay or v_letter)
      || case when v_letter then '{"by": "letter"}'::jsonb else '{}'::jsonb end);$a$];
begin
  if position('app_private.pay_letter(' in v_def) > 0 then return; end if;
  for i in 1 .. array_length(v_old, 1) loop
    if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
      raise exception 'papers_check changed: piece % is not there once', i;
    end if;
    v_def := replace(v_def, v_old[i], v_new[i]);
  end loop;
  execute v_def;
end;
$patch$;

do $patch$
declare
  v_def text := pg_get_functiondef('app_private.paper_states(uuid,text)'::regprocedure);
  v_old text := $a$      'from', x->>'from',
$a$;
  v_new text := $a$      'from', x->>'from',
      -- "letter": done by a certificate or contract, no payslip (papers_check)
      'by', case when v_state = 'done' then x->>'by' end,
$a$;
begin
  if position($a$'by', case when v_state$a$ in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'paper_states changed: the piece is not there once';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;

-- ── 3 ── the team's checklist: the Pay line of somebody with only a letter
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.person_checklist(uuid)'::regprocedure);
  v_old text[] := array[
    $a$  v_pay_read boolean;
$a$,
    $a$  v_pay_read := exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'id' = 'papers_payslips' and x ->> 'tone' = 'done')$a$,
    $a$        ('pay', 'two things about their pay do not match', g ->> 'income' = 'contradicted', '-infinity'),
$a$,
    $a$      elsif v_state = 'done' and f -> 'pay' ? 'landed' then$a$,
    $a$      if k = 'betting' or v_state in ('done', 'none', 'later') then v_parts := '{}'; end if;
$a$];
  v_new text[] := array[
    $a$  v_pay_read boolean;
  v_letter text;                -- their pay stands on a certificate only: was it seen arriving (letter_pay_seen)
$a$,
    $a$  if exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'id' = 'papers_payslips' and x ->> 'tone' = 'done' and x ->> 'by' = 'letter') then
    v_letter := coalesce(app_private.letter_pay_seen(p_user), 'not_seen');
  end if;
  -- A certificate does not settle a proof of income we could not read.
  v_pay_read := exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'id' = 'papers_payslips' and x ->> 'tone' = 'done' and x ->> 'by' is null)$a$,
    $a$        ('pay', 'two things about their pay do not match', g ->> 'income' = 'contradicted', '-infinity'),
        -- No earlier yes settles these: a yes for a call is not a yes for a loan.
        ('pay', 'only a work certificate shows their pay, it is not seen arriving yet', v_letter = 'not_seen', 'infinity'),
        ('pay', 'their money history does not fit the pay on their work certificate', v_letter = 'not_fit', 'infinity'),
$a$,
    $a$      elsif v_state = 'done' and v_letter is not null then
        v_parts := array['a work certificate with the pay on it, no payslip'];
        if v_letter = 'seen' then v_parts := v_parts || 'their pay is seen arriving in their account'::text; end if;
      elsif v_state = 'done' and f -> 'pay' ? 'landed' then$a$,
    $a$      if k = 'betting' or v_state in ('done', 'none', 'later') then
        -- Who presses the button always sees that there is no payslip.
        v_parts := case when k = 'pay' and v_letter = 'seen' then array['a work certificate with the pay on it, no payslip'] else '{}'::text[] end;
      end if;
$a$];
begin
  if position('letter_pay_seen(' in v_def) > 0 then return; end if;
  for i in 1 .. array_length(v_old, 1) loop
    if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
      raise exception 'person_checklist changed: piece % is not there once', i;
    end if;
    v_def := replace(v_def, v_old[i], v_new[i]);
  end loop;
  execute v_def;
end;
$patch$;
