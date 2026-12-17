-- Papers rule + "does the pay land" (George approved Emma's list, 2026-12-15).
-- Emma needs four papers per borrower and new and returning borrowers are not being asked for them:
--   history    a GCash / Maya / bank history of 28+ days, sent in the last 90 days (app_private.raise_proof_parts'
--              own month-of-history rule)
--   payslips   for a job: payslips for the WHOLE month (both halves; a monthly one is whole) or an agreed COE;
--              for sellers / freelancers: the earnings papers raise_proof_parts already accepts
--   bill       only when the loan is FOR a bill, rent or school (the request's reason / the sign-up purpose)
--   gscore     only when they said they borrowed from a lending app AND no GScore number or screenshot is on file
--   pay_lands  "where your pay arrives", only when public.pay_landings says not_landed: a history covers the payday
--              and the payslip's pay is not in it (cash pay is normal here: it is a question, never "fake")
--
-- Switch telegram_bot_settings.papers_rule = 'off' | 'on'. Ships OFF; missing, odd or unreadable = off. Off = this
-- file changes nothing anyone sees: the loans trigger returns at once, the pre-screening check is never called and
-- get_proof_request answers exactly as before for every link (the extra keys are only on 'Papers rule' links).
--
--   app_private.papers_check(user, reason)   every paper that applies, each {id, label, hint, done}. Read-only.
--   app_private.missing_papers(user, reason) the ones not done, as proof-link items. Read-only.
--   app_private.papers_ask(user, reason, pre_screening)
--                                            ONE proof_requests row (created_by 'Papers rule') + the usual send
--                                            (kyc-cross-check {"proof_request_send": id}), unless nothing is missing,
--                                            an unanswered / unreviewed link is already out, or this pre-screening
--                                            was already asked. Never asks for something reviewed fine in 90 days.
--   zz_hold_request_papers                   BEFORE INSERT on loans, sorts after zz_hold_request_over_cap and before
--                                            zz_hold_request_proof: a new Philippine request with papers missing
--                                            gets the link, and the proof guard (20261215170000) then parks it in
--                                            the same insert, reminds and removes by its own rules. Only with
--                                            proof_guard on too. Any failure is caught: the request always goes in,
--                                            and the half-made ask (row + pg_net call) rolls back with the savepoint.
--   public.papers_for_prescreen(id)          service role: the same for a new user's pre-screening, before an auto
--                                            ✅ (preScreeningAsk.ts). Once per pre-screening (proof_requests.
--                                            pre_screening_id). The person decides; nobody is auto-rejected.
--   public.pay_landings                      one row per user, written only by kyc-cross-check (_shared/payLanding.ts)
--   app_private.pay_landing_for_team(user)   that row as jsonb for the team views (admin_user_dossier, builder A)
--
-- Who would be held before switching on: supabase/tests/papers_rule_who_would_be_held.sql (read-only).
-- Safe to run twice. Tests: supabase/tests/papers_rule.test.sql.
--
-- ROLLBACK:
--   drop trigger if exists zz_hold_request_papers on public.loans;
--   drop function if exists app_private.hold_request_papers(), public.papers_for_prescreen(uuid),
--     app_private.papers_ask(uuid, text, uuid), app_private.missing_papers(uuid, text), app_private.papers_check(uuid, text),
--     app_private.papers_reason_is_bill(text), app_private.papers_pass(uuid), app_private.papers_rule_on(),
--     app_private.pay_landing_for_team(uuid);
--   then re-run 20261106120000's public.get_proof_request; drop table public.pay_landings;
--   alter table public.proof_requests drop column papers, drop column pre_screening_id;
--   delete from public.telegram_bot_settings where key = 'papers_rule';
set lock_timeout = '5s';

-- 1) The switch -------------------------------------------------------------------------------------------------
insert into public.telegram_bot_settings (key, value) values ('papers_rule', 'off')
on conflict (key) do nothing;

create or replace function app_private.papers_rule_on()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return coalesce((select lower(btrim(s.value)) = 'on' from public.telegram_bot_settings s where s.key = 'papers_rule'), false);
exception when others then
  return false;
end;
$$;

-- 2) Does the pay land? ---------------------------------------------------------------------------------------------
-- Every payslip we hold against every history (income_documents + document_scans, pages of one statement merged).
-- Worked out in kyc-cross-check (_shared/payLanding.ts, which reuses incomeDocs.salaryCheck); nothing else writes it.
create table if not exists public.pay_landings (
  user_id uuid primary key references public.users (id) on delete cascade,
  -- landed: the pay is in a history; not_landed: a history covers the payday and the pay is not there (cash pay
  -- is normal: this only asks where it arrives); no_history / no_payslip; unclear: no history covers a payday
  status text not null check (status in ('landed', 'not_landed', 'no_history', 'no_payslip', 'unclear')),
  payslip_net numeric,
  payday date,
  landed_on date,
  landed_in text,
  payslips integer not null default 0,
  histories integer not null default 0,
  detail text,
  checked_at timestamptz not null default now()
);

alter table public.pay_landings enable row level security;
revoke all on public.pay_landings from public, anon, authenticated;
grant select, insert, update, delete on public.pay_landings to service_role;

create or replace function app_private.pay_landing_for_team(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(p) - 'user_id' from public.pay_landings p where p.user_id = p_user;
$$;

-- 3) Proof links made by the rule ------------------------------------------------------------------------------------
alter table public.proof_requests
  add column if not exists papers jsonb,           -- every paper checked when asked: [{id, label, hint, done}]
  add column if not exists pre_screening_id uuid;  -- asked from this pre-screening (once each)
create index if not exists proof_requests_pre_screening_idx on public.proof_requests (pre_screening_id) where pre_screening_id is not null;

-- A one-person pass the team set (income_doc_passes, 20261215130000: [{user, max_usd, from, until}]) is respected:
-- while it runs (until `until`, or a loan funded after `from`) the rule asks nothing. Odd setting = no pass.
create or replace function app_private.papers_pass(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return exists (
    select 1
    from public.telegram_bot_settings s, jsonb_array_elements(s.value::jsonb) p
    where s.key = 'income_doc_passes'
      and p->>'user' = p_user::text
      and now() between (p->>'from')::timestamptz and (p->>'until')::timestamptz
      and not exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at > (p->>'from')::timestamptz));
exception when others then
  return false;
end;
$$;

-- Is the loan FOR a bill, rent or school? loans.reason is free text (English / Taglish), the sign-up purpose is
-- 'bills' / 'school' (+ the text of 'other'). Whole words only, so "parent" is not rent and "upang" is not upa.
create or replace function app_private.papers_reason_is_bill(p_reason text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(lower(p_reason) ~ ('\m(bills?|bayarin|billing|electric(ity)?|kuryente|meralco|water|tubig|internet|wifi|wi-fi|'
                                     || 'rent|rental|upa|renta|tuition|school|eskwela|paaralan|enroll?(ment)?|matrikula|miscellaneous fee)\M'), false);
$$;

-- Every paper that applies to this person and this request, ticked when we already have it.
create or replace function app_private.papers_check(p_user uuid, p_reason text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz := now() - interval '90 days';
  v_parts jsonb := app_private.raise_proof_parts(p_user);
  v_ok text[];                -- item ids of links the team reviewed as fine in the last 90 days
  v_intake jsonb;             -- newest sign-up answers (src/lib/intake/cards.ts IntakeAnswers)
  v_reads jsonb;
  v_work text;
  v_type text;
  v_kind text;
  v_pay boolean;
  v_used boolean;
  v_gscore boolean;
  v_checkin jsonb;           -- newest returning check-in (src/lib/loanCheckin.ts CheckinAnswers), when there is one
  v_landing text;
  out jsonb := '[]'::jsonb;
begin
  -- Sent on a proof link and reviewed fine: never asked again for 90 days (the uploads are not read into the tables
  -- below). A team link's "GCash or Maya history" counts as the history.
  select coalesce(array_agg(distinct i->>'id'), '{}') into v_ok
  from public.proof_requests p, jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
  where p.user_id = p_user and p.status = 'reviewed' and p.review = 'ok' and coalesce(p.reviewed_at, p.created_at) >= v_since;
  if 'wallet' = any(v_ok) then v_ok := v_ok || 'papers_history'::text; end if;

  select coalesce(p.intake, p.draft_intake), p.intake_reads into v_intake, v_reads
  from public.pre_screenings p where p.user_id = p_user order by p.created_at desc limit 1;
  -- The returning borrower's check-in (builder A's table; may not be there yet). Every row holds all its answers.
  if to_regclass('public.loan_checkins') is not null then
    execute 'select c.answers from public.loan_checkins c where c.user_id = $1 order by c.created_at desc limit 1'
      into v_checkin using p_user;
  end if;
  -- What they do: the check-in is newer than the sign-up, so it decides when it says (job | sell | family | none).
  -- Sign-up keeps it as a plain string (IntakeAnswers.work: job | sell | family | student | none).
  if v_checkin->>'work' in ('job', 'sell', 'family', 'none') then
    v_kind := case v_checkin->>'work' when 'job' then 'payslip' when 'sell' then 'earnings' else 'none' end;
  else
    v_work := v_intake->>'work';
    select lower(coalesce(u.income_type, '')) into v_type from public.users u where u.id = p_user;
    v_kind := case
      when v_work in ('family', 'student', 'none') or v_type = 'none' then 'none'
      when v_work = 'sell' or v_type in ('freelance', 'self-employed', 'self_employed', 'business', 'gig') then 'earnings'
      else 'payslip' end;
  end if;

  -- (a) a month of history
  out := out || jsonb_build_array(jsonb_build_object('id', 'papers_history', 'label', 'One month of GCash or bank history',
    'hint', 'Screenshots or a PDF of the last 30 days, with the dates showing',
    'done', coalesce((v_parts->>'history')::boolean, false) or 'papers_history' = any(v_ok)));

  -- (b) what they earn: the whole month of payslips (or an agreed COE) for a job, earnings papers otherwise
  if v_kind = 'payslip' then
    v_pay := 'papers_payslips' = any(v_ok)
      or exists (
        select 1 from public.income_documents d
        where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since
          and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
          and coalesce(d.extracted->>'readable', 'true') <> 'false'
          and (
            (d.doc_type = 'payslip' and (
               d.metrics->'pay_month'->>'status' = 'full'
               or d.decision = 'approved'
               -- read before the month was worked out: a payslip whose own period is a month
               or (d.metrics->'pay_month' is null
                   and app_private.evidence_try_date(d.extracted->>'period_end') - app_private.evidence_try_date(d.extracted->>'period_start') + 1 >= 27)))
            or exists (
              select 1 from jsonb_array_elements(case when jsonb_typeof(d.metrics->'pay_papers') = 'array' then d.metrics->'pay_papers' else '[]'::jsonb end) pp
              where pp->'agreed' = 'true'::jsonb and pp->'name_matches' = 'true'::jsonb
                and jsonb_typeof(pp->'amount') = 'number' and (pp->>'amount')::numeric > 0
                and pp->>'kind' in ('coe', 'salary_notice', 'contract'))))
      or exists (
        select 1 from public.pre_screenings p
        where p.user_id = p_user and p.created_at >= v_since
          and ((p.payslip_month->>'status' = 'full' and p.payslip_month->>'agreed' = 'true')
               or app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'proof')->'pay_halves'->>'full' = 'true'));
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_payslips', 'label', 'Payslips for the whole month',
      'hint', 'Paid twice a month? Send both payslips. A COE with your pay also works', 'done', v_pay));
  elsif v_kind = 'earnings' then
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_payslips', 'label', 'Proof of what you earn',
      'hint', 'Your earnings or payout screen, or your sales records for the month',
      'done', coalesce((v_parts->>'income')::boolean, false) or 'papers_payslips' = any(v_ok)));
  end if;

  -- (c) the bill, only when the loan is for one; sent in the last 90 days
  if app_private.papers_reason_is_bill(p_reason) then
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_bill', 'label', 'The bill', 'hint', 'A photo of the bill this loan will pay',
      'done', 'papers_bill' = any(v_ok)
        or exists (select 1 from public.pre_screenings p where p.user_id = p_user and p.created_at >= v_since
                     and app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'bill') is not null)
        or exists (select 1 from public.borrower_evidence e where e.user_id = p_user and e.key = 'bills:bill'
                     and e.value->'readable' = 'true'::jsonb and e.updated_at >= v_since)));
  end if;

  -- (d) GScore: they said they borrowed from a lending app (owe one now, or used one before) and we have no score
  -- Used an app: the newer check-in decides when it answered (app.used yes | no, or owes an app now); else sign-up
  -- (apphist.used, or debts.who has 'app').
  if v_checkin->'app'->>'used' in ('yes', 'no') then
    v_used := v_checkin->'app'->>'used' = 'yes'
      or coalesce(v_checkin->'debts'->>'has' = 'yes' and (v_checkin->'debts'->'who') ? 'app', false);
  else
    v_used := coalesce(v_intake->'apphist'->>'used' = 'yes', false)
      or coalesce(v_intake->'debts'->>'has' = 'yes' and (v_intake->'debts'->'who') ? 'app', false);
  end if;
  -- A score on file anywhere: typed (check-in app.gscore, sign-up apphist / appdebt.gscore), or a GScore screenshot
  -- read (intake_reads.gscore, borrower_evidence debts:gscore), or a proof link reviewed fine.
  v_gscore := jsonb_typeof(v_checkin->'app'->'gscore') = 'number'
    or jsonb_typeof(v_intake->'apphist'->'gscore') = 'number' or jsonb_typeof(v_intake->'appdebt'->'gscore') = 'number'
    or (v_reads->'gscore'->>'status' = 'read' and v_reads->'gscore'->'readable' = 'true'::jsonb)
    or exists (select 1 from public.borrower_evidence e where e.user_id = p_user and e.key = 'debts:gscore' and e.value->>'status' = 'read')
    or 'papers_gscore' = any(v_ok);
  if v_used then
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_gscore', 'label', 'Your GScore',
      'hint', 'A screenshot of the GScore screen in your GCash app', 'done', coalesce(v_gscore, false)));
  end if;

  -- (e) where the pay arrives, only when a history covers the payday and the pay is not in it
  select l.status into v_landing from public.pay_landings l where l.user_id = p_user;
  if v_landing = 'not_landed' then
    out := out || jsonb_build_array(jsonb_build_object('id', 'papers_pay_lands', 'label', 'Where your pay arrives',
      'hint', 'The history of the account your pay goes into, showing your last payday. Paid in cash? Tap “I don’t have this” and tell us',
      'done', 'papers_pay_lands' = any(v_ok)));
  end if;
  return out;
end;
$$;

-- What is still missing, as proof-link items (kind 'proof': a file, or "I don't have this" + why).
create or replace function app_private.missing_papers(p_user uuid, p_reason text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x->>'id', 'kind', 'proof', 'label', x->>'label', 'hint', x->>'hint')
                            order by o), '[]'::jsonb)
  from jsonb_array_elements(app_private.papers_check(p_user, p_reason)) with ordinality t(x, o)
  where x->>'done' = 'false';
$$;

-- ONE ask, sent the existing way. Returns the new link's id, or null when nothing was asked. Errors are the caller's
-- to catch (the loans trigger catches them all, so the request still goes in).
create or replace function app_private.papers_ask(p_user uuid, p_reason text, p_pre_screening uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_papers jsonb;
  v_items jsonb;
  v_id uuid;
begin
  -- Two requests at the same moment must not make two asks.
  perform pg_advisory_xact_lock(hashtextextended('papers_rule:' || p_user::text, 0));
  -- A link they have not answered, or answered and nobody reviewed yet: that one stands (the proof guard parks on it).
  if exists (select 1 from public.proof_requests p where p.user_id = p_user
             and (p.status = 'submitted' or (p.status = 'open' and p.expires_at > now()))) then
    return null;
  end if;
  if p_pre_screening is not null and exists (select 1 from public.proof_requests p where p.pre_screening_id = p_pre_screening) then
    return null;
  end if;
  -- The team funded them without the papers ("Fund anyway") in the last 90 days: they decided, so not asked again.
  if exists (select 1 from public.proof_requests p where p.user_id = p_user and p.funded_anyway_loan is not null
             and p.funded_anyway_at > now() - interval '90 days') then
    return null;
  end if;
  v_papers := app_private.papers_check(p_user, p_reason);
  select coalesce(jsonb_agg(jsonb_build_object('id', x->>'id', 'kind', 'proof', 'label', x->>'label', 'hint', x->>'hint') order by o), '[]'::jsonb)
    into v_items
  from jsonb_array_elements(v_papers) with ordinality t(x, o) where x->>'done' = 'false';
  if jsonb_array_length(v_items) = 0 then return null; end if;
  insert into public.proof_requests (user_id, items, created_by, papers, pre_screening_id)
  values (p_user, v_items, 'Papers rule', v_papers, p_pre_screening)
  returning id into v_id;
  perform app_private.proof_request_call('proof_request_send', v_id);
  return v_id;
end;
$$;

-- 4) Any new loan request ------------------------------------------------------------------------------------------
-- Philippines, not a test, nobody funding it, not held for another reason (call, cap…): a request held for something
-- else keeps that hold and is not asked. Off (either switch) = returns before reading anything else.
create or replace function app_private.hold_request_papers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if not app_private.papers_rule_on() then return new; end if;
    if (select s.is_on from app_private.proof_guard_settings() s)
       and new.loan_status = 'Requested' and new.lender_user_id is null and new.funded_at is null
       and new.borrower_user_id is not null and not coalesce(new.is_test, false) and new.market is distinct from 'ID'
       and new.on_hold_since is null
       and exists (select 1 from public.users u where u.id = new.borrower_user_id
                   and not coalesce(u.is_test, false) and u.market is distinct from 'ID')
       and not app_private.papers_pass(new.borrower_user_id) then
      perform app_private.papers_ask(new.borrower_user_id, new.reason, null);
    end if;
  exception when others then
    -- Never stop someone from asking for a loan because of this. The savepoint drops a half-made ask with it.
    raise warning 'papers rule failed: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists zz_hold_request_papers on public.loans;
create trigger zz_hold_request_papers before insert on public.loans
  for each row execute function app_private.hold_request_papers();

-- 5) A new user's pre-screening, before an auto ✅ ------------------------------------------------------------------
-- {on: false} with the switch off. Otherwise {on, missing: [labels], asked, proof_id, asked_before}: missing papers
-- stop the auto ✅ (the caller's job) and they get the one link; asked_before = this pre-screening already had it.
-- No account yet: {on, no_account: true, missing: []}: no link can be sent; their first loan request is asked.
create or replace function public.papers_for_prescreen(p_pre_screening uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_intake jsonb;
  v_reason text;
  v_missing jsonb;
  v_id uuid;
begin
  if not app_private.papers_rule_on() then return jsonb_build_object('on', false); end if;
  select p.user_id, coalesce(p.intake, p.draft_intake) into v_user, v_intake from public.pre_screenings p where p.id = p_pre_screening;
  if v_user is null then return jsonb_build_object('on', true, 'no_account', true, 'missing', '[]'::jsonb); end if;
  if exists (select 1 from public.users u where u.id = v_user and (coalesce(u.is_test, false) or u.market is not distinct from 'ID'))
     or app_private.papers_pass(v_user) then
    return jsonb_build_object('on', true, 'missing', '[]'::jsonb);
  end if;
  v_reason := concat_ws(' ', v_intake->'purpose'->>'v', v_intake->'purpose'->>'other');
  v_missing := app_private.missing_papers(v_user, v_reason);
  if jsonb_array_length(v_missing) = 0 then return jsonb_build_object('on', true, 'missing', '[]'::jsonb); end if;
  v_id := app_private.papers_ask(v_user, v_reason, p_pre_screening);
  return jsonb_build_object(
    'on', true,
    'missing', (select jsonb_agg(m->'label') from jsonb_array_elements(v_missing) m),
    'asked', v_id is not null,
    'proof_id', v_id,
    'asked_before', v_id is null and exists (select 1 from public.proof_requests p where p.pre_screening_id = p_pre_screening));
end;
$$;

-- 6) The proof page ------------------------------------------------------------------------------------------------
-- As 20261106120000, plus, ONLY on a 'Papers rule' link, papers_rule: true and on_file (the papers we already have,
-- ticked on the page). Every other link answers exactly as before.
create or replace function public.get_proof_request(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.proof_requests;
  first_name text;
begin
  if p_token is null or length(p_token) < 20 then return null; end if;
  select * into r from public.proof_requests where token = p_token;
  if not found then return null; end if;
  if r.opened_at is null then
    update public.proof_requests set opened_at = now() where id = r.id;
  end if;
  select split_part(trim(coalesce(u.display_name, '')), ' ', 1) into first_name
  from public.users u where u.id = r.user_id;
  -- An initial ("G.") reads oddly in "Hi G.!" — leave the name out then.
  if length(regexp_replace(coalesce(first_name, ''), '[^[:alpha:]]', '', 'g')) < 2 then first_name := null; end if;

  return jsonb_build_object(
    'first_name', nullif(first_name, ''),
    'message', r.message,
    'items', r.items,
    'stage', case
      when r.status = 'open' and r.expires_at <= now() then 'expired'
      when r.status = 'open' then 'open'
      when r.status = 'submitted' then 'submitted'
      else 'done' end,
    'ask_again', case when r.status = 'open' and r.review = 'ask_again' then r.review_note end,
    'answers', r.answers,
    'file_counts', (
      select coalesce(jsonb_object_agg(item, n), '{}'::jsonb)
      from (select f->>'item' as item, count(*) as n from jsonb_array_elements(r.files) f group by 1) c
    ),
    'submitted_at', r.submitted_at
  ) || case when r.created_by = 'Papers rule' then jsonb_build_object(
    'papers_rule', true,
    'on_file', (select coalesce(jsonb_agg(x->'label' order by o), '[]'::jsonb)
                from jsonb_array_elements(case when jsonb_typeof(r.papers) = 'array' then r.papers else '[]'::jsonb end) with ordinality t(x, o)
                where x->>'done' = 'true'))
  else '{}'::jsonb end;
end;
$$;

revoke all on function public.get_proof_request(text) from public;
grant execute on function public.get_proof_request(text) to anon, authenticated;

revoke all on function app_private.papers_rule_on() from public, anon, authenticated;
revoke all on function app_private.pay_landing_for_team(uuid) from public, anon, authenticated;
revoke all on function app_private.papers_pass(uuid) from public, anon, authenticated;
revoke all on function app_private.papers_reason_is_bill(text) from public, anon, authenticated;
revoke all on function app_private.papers_check(uuid, text) from public, anon, authenticated;
revoke all on function app_private.missing_papers(uuid, text) from public, anon, authenticated;
revoke all on function app_private.papers_ask(uuid, text, uuid) from public, anon, authenticated;
revoke all on function app_private.hold_request_papers() from public, anon, authenticated;
revoke all on function public.papers_for_prescreen(uuid) from public, anon, authenticated;
grant execute on function public.papers_for_prescreen(uuid) to service_role;
