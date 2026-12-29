-- "Keep my limit" or "go for a new one" (George, 2026-12-29): a good repeat borrower may borrow the same amount again
-- without new papers. Papers are for going higher, and there "something else" may stand in for a paper they can't get.
--
-- Who (app_private.keep_limit_level): a limit of $40 or more, 3 loans paid back on time that each ran 21 days or more, never
-- one paid late. The numbers are in the setting keep_limit, which starts OFF.
-- Keep (app_private.limit_keep_offer): also nothing owed now, no betting found, and no link a person of the team made still open.
--   It is one loan, like the team's pass, and up to the limit of today. Kept before = the same amount again, not a higher one,
--   until a paper of theirs was approved: keeping is never a way to climb without papers.
-- It lives in its own table on purpose. The betting and decline checks read paper_passes (the team's word) and still run here.
-- Something else (public.say_other_proof): the paper then waits for a person. It never becomes done by itself.

create table if not exists public.limit_keeps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  usd numeric not null check (usd > 0),
  chosen_at timestamptz not null default now(),
  ends_at timestamptz not null,
  cancelled_at timestamptz
);
create index if not exists limit_keeps_user_idx on public.limit_keeps (user_id, chosen_at desc);
alter table public.limit_keeps enable row level security;
revoke all on public.limit_keeps from public, anon, authenticated;

create table if not exists public.other_proofs (
  user_id uuid not null references public.users(id) on delete cascade,
  paper text not null,
  doc_id uuid not null references public.income_documents(id) on delete cascade,
  what text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, paper)
);
alter table public.other_proofs enable row level security;
revoke all on public.other_proofs from public, anon, authenticated;

insert into public.telegram_bot_settings (key, value)
values ('keep_limit', '{"on": false, "min": 40, "loans": 3, "days": 21}')
on conflict (key) do nothing;

create or replace function app_private.keep_limit_settings()
returns table (is_on boolean, min_usd numeric, loans int, days int)
language plpgsql stable security definer set search_path to ''
as $function$
declare
  v jsonb;
begin
  select s.value::jsonb into v from public.telegram_bot_settings s where s.key = 'keep_limit';
  return query select coalesce((v->>'on')::boolean, false), coalesce((v->>'min')::numeric, 40), coalesce((v->>'loans')::int, 3), coalesce((v->>'days')::int, 21);
exception when others then
  return query select false, 40::numeric, 3, 21;
end;
$function$;

-- Are they at that level? Their limit and how they paid back, nothing else.
create or replace function app_private.keep_limit_level(p_user uuid)
returns boolean
language plpgsql stable security definer set search_path to ''
as $function$
declare
  cfg record;
  v_good int;
  v_bad int;
begin
  select * into cfg from app_private.keep_limit_settings();
  if not cfg.is_on or p_user is null then return false; end if;
  if not exists (
    select 1 from public.users u
    where u.id = p_user and not coalesce(u.is_test, false) and u.market is distinct from 'ID'
      and u.loan_access_status::text = 'approved' and coalesce(u.account_status::text, 'active') = 'active'
      and u.blocked_for_good_at is null and u.ghosted_at is null and not coalesce(u.credit_progression_paused, false)
      and u.cs is not null and app_private.effective_limit(u.cs) >= cfg.min_usd) then
    return false;
  end if;
  select count(*) filter (where l.repayment_status::text = 'Paid' and l.repaid_at < e.day_end and l.repaid_at >= l.funded_at + make_interval(days => cfg.days)),
         count(*) filter (where l.repaid_at >= e.day_end or (l.repayment_status::text <> 'Paid' and app_private.loan_past_due_at(l) <= now()))
    into v_good, v_bad
  from public.loans l
  cross join lateral (select app_private.loan_day_end((l.due_date at time zone 'UTC')::date, l.due_timezone) as day_end) e
  where l.borrower_user_id = p_user and l.funded_at is not null and l.refunded_at is null and not coalesce(l.is_test, false);
  return v_good >= cfg.loans and v_bad = 0;
exception when others then
  raise warning 'keep_limit_level(%): %', p_user, sqlerrm;
  return false;
end;
$function$;

-- What they may keep, in dollars, or null when it is not offered.
create or replace function app_private.limit_keep_offer(p_user uuid)
returns numeric
language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_usd numeric;
  v_before numeric;
  v_checks jsonb;
begin
  if not app_private.keep_limit_level(p_user) then return null; end if;
  -- The team's own pass asks for no papers at all: nothing to choose.
  if exists (select 1 from public.paper_passes p where p.user_id = p_user and p.cancelled_at is null and p.ends_at > now()
             and not exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at > p.created_at)) then
    return null;
  end if;
  if exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at is not null and l.refunded_at is null
             and not coalesce(l.is_test, false) and l.repayment_status::text <> 'Paid') then
    return null;
  end if;
  -- A person of the team asked for something: that first. "No documents" would not be true.
  if exists (select 1 from public.proof_requests r where r.user_id = p_user and r.status in ('open', 'submitted')
             and r.created_by is distinct from 'Papers rule' and app_private.proof_link_holds(r, p_user)) then
    return null;
  end if;
  v_checks := app_private.request_decline_reasons(p_user);
  if v_checks ? 'skip' or coalesce((v_checks->>'hold')::boolean, false) or coalesce(jsonb_array_length(v_checks->'reasons'), 0) > 0 then return null; end if;
  if coalesce(app_private.bet_gate_state(p_user)->>'stage', 'none') not in ('none', 'within') then return null; end if;

  select app_private.effective_limit(u.cs) into v_usd from public.users u where u.id = p_user;
  -- Kept before and borrowed with it: the same amount again, until a paper of theirs was approved since.
  select min(k.usd) into v_before from public.limit_keeps k
  where k.user_id = p_user
    and exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at > k.chosen_at
                and l.funded_at < coalesce(k.cancelled_at, k.ends_at))
    and not exists (select 1 from public.income_documents d where d.user_id = p_user and d.decision = 'approved' and d.decided_at > k.chosen_at);
  return least(v_usd, v_before);
exception when others then
  raise warning 'limit_keep_offer(%): %', p_user, sqlerrm;
  return null;
end;
$function$;

-- The kept limit that counts now, in dollars, or null. One loan, 7 days, and never for more than was kept: not for the amount
-- being asked about (moodeng.ask_usd) and not for a request that is already in.
create or replace function app_private.limit_keep_active(p_user uuid)
returns numeric
language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_usd numeric;
begin
  if p_user is null or not (select s.is_on from app_private.keep_limit_settings() s) then return null; end if;
  select k.usd into v_usd from public.limit_keeps k
  where k.user_id = p_user and k.cancelled_at is null and now() < k.ends_at
    and not exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at > k.chosen_at)
  order by k.chosen_at desc limit 1;
  if v_usd is null then return null; end if;
  if coalesce(nullif(current_setting('moodeng.ask_usd', true), '')::numeric, 0) > v_usd then return null; end if;
  if exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.loan_status::text = 'Requested' and l.funded_at is null
             and l.lender_user_id is null and l.loan_amount > v_usd) then
    return null;
  end if;
  return v_usd;
exception when others then
  return null;
end;
$function$;

-- For the form: may they choose, how much they keep, what they chose last, and may they send something else.
create or replace function public.my_limit_choice()
returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_usd numeric;
begin
  if v_uid is null or not app_private.keep_limit_level(v_uid) then return jsonb_build_object('usd', null, 'kept', false, 'other', false); end if;
  v_usd := app_private.limit_keep_offer(v_uid);
  return jsonb_build_object('usd', v_usd, 'kept', v_usd is not null and app_private.limit_keep_active(v_uid) is not null, 'other', true);
end;
$function$;

create or replace function public.choose_limit(p_choice text)
returns jsonb
language plpgsql security definer set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_usd numeric;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'signed_out'); end if;
  if p_choice is null or p_choice not in ('keep', 'new') then return jsonb_build_object('ok', false, 'reason', 'choice'); end if;
  perform pg_advisory_xact_lock(hashtextextended('limit_keep:' || v_uid::text, 0));
  if p_choice = 'keep' then
    v_usd := app_private.limit_keep_offer(v_uid);
    if v_usd is null then return jsonb_build_object('ok', false, 'reason', 'not_offered'); end if;
  end if;
  update public.limit_keeps set cancelled_at = now() where user_id = v_uid and cancelled_at is null and ends_at > now()
    and not exists (select 1 from public.loans l where l.borrower_user_id = v_uid and l.funded_at > chosen_at);
  if p_choice = 'keep' then
    insert into public.limit_keeps (user_id, usd, ends_at) values (v_uid, v_usd, now() + interval '7 days');
  end if;
  begin
    perform app_private.sync_proof_holds(v_uid);
  exception when others then
    raise warning 'choose_limit(%): %', v_uid, sqlerrm;
  end;
  return jsonb_build_object('ok', true, 'usd', v_usd);
end;
$function$;

-- "Send something else": a file they already sent (submit_income_document) stands in for a paper they can't get. A person decides.
-- Not for the money history (nothing else shows it), and the electric bill has its own "I don't have one".
create or replace function public.say_other_proof(p_paper text, p_doc uuid, p_what text)
returns jsonb
language plpgsql security definer set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_what text := left(btrim(regexp_replace(translate(coalesce(p_what, ''), '·', ','), '[[:space:][:cntrl:]]+', ' ', 'g')), 200);
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'signed_out'); end if;
  if not app_private.keep_limit_level(v_uid) then return jsonb_build_object('ok', false, 'reason', 'not_offered'); end if;
  if p_paper is null or p_paper not in ('papers_payslips', 'papers_pay_lands', 'papers_bill', 'papers_gscore') then
    return jsonb_build_object('ok', false, 'reason', 'paper');
  end if;
  if char_length(v_what) < 3 then return jsonb_build_object('ok', false, 'reason', 'say_what'); end if;
  if not exists (select 1 from public.income_documents d where d.id = p_doc and d.user_id = v_uid and d.created_at > now() - interval '1 day') then
    return jsonb_build_object('ok', false, 'reason', 'file');
  end if;
  insert into public.other_proofs (user_id, paper, doc_id, what) values (v_uid, p_paper, p_doc, v_what)
  on conflict (user_id, paper) do update set doc_id = excluded.doc_id, what = excluded.what, sent_at = now();
  -- Where the team reads every note on a paper.
  perform public.save_paper_note(p_paper, 'Sent something else instead: ' || v_what);
  return jsonb_build_object('ok', true);
end;
$function$;


-- The three places that already know the team's pass, with what is new in them. Otherwise as live.
CREATE OR REPLACE FUNCTION app_private.papers_pass(p_user uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.paper_passes p
             where p.user_id = p_user and p.cancelled_at is null and now() < p.ends_at
               and not exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.funded_at > p.created_at)) then
    return true;
  end if;
  -- They chose to keep their limit (choose_limit): the same amount again needs no new papers.
  if app_private.limit_keep_active(p_user) is not null then return true; end if;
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
$function$;

CREATE OR REPLACE FUNCTION app_private.income_doc_tiers_for(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tiers jsonb;
  v_max numeric;
  v_over jsonb;
  v_free numeric;
begin
  select value::jsonb into v_tiers from public.telegram_bot_settings where key = 'income_doc_tiers';
  v_tiers := coalesce(v_tiers, '[]'::jsonb);
  begin
    -- No income paper for what goes without papers: up to the limit they chose to keep, or under $60 with the team's pass.
    v_free := app_private.limit_keep_active(p_user);
    if v_free is null and app_private.papers_pass(p_user) then v_free := 59; end if;
    if v_free is not null then
      -- The step that covered it goes on from the next dollar, unless a step starts there already.
      select t || jsonb_build_object('min', v_free + 1) into v_over
      from jsonb_array_elements(v_tiers) t
      where (t->>'min')::numeric <= v_free
      order by (t->>'min')::numeric desc
      limit 1;
      select coalesce(jsonb_agg(x order by (x->>'min')::numeric), '[]'::jsonb) into v_tiers
      from (
        select t as x from jsonb_array_elements(v_tiers) t where (t->>'min')::numeric > v_free
        union all
        select v_over where v_over is not null
          and not exists (select 1 from jsonb_array_elements(v_tiers) t where (t->>'min')::numeric = v_free + 1)
      ) s;
      v_over := null;
    end if;

    select max((p->>'max_usd')::numeric) into v_max
    from public.telegram_bot_settings s, jsonb_array_elements(s.value::jsonb) p
    where s.key = 'income_doc_passes'
      and p->>'user' = p_user::text
      and now() between (p->>'from')::timestamptz and (p->>'until')::timestamptz
      and not exists (
        select 1 from public.loans l
        where l.borrower_user_id = p_user and l.funded_at > (p->>'from')::timestamptz
      );
    if v_max is null then return v_tiers; end if;

    -- The step that covered max_usd goes on from the next dollar, unless a step starts there already.
    select t || jsonb_build_object('min', v_max + 1) into v_over
    from jsonb_array_elements(v_tiers) t
    where (t->>'min')::numeric <= v_max
    order by (t->>'min')::numeric desc
    limit 1;

    return (
      select coalesce(jsonb_agg(x order by (x->>'min')::numeric), '[]'::jsonb)
      from (
        select case when (t->>'min')::numeric <= v_max then t || '{"months": 0, "fresh": false}'::jsonb else t end as x
        from jsonb_array_elements(v_tiers) t
        union all
        select v_over where v_over is not null
          and not exists (select 1 from jsonb_array_elements(v_tiers) t where (t->>'min')::numeric = v_max + 1)
      ) s
    );
  exception when others then
    return v_tiers;
  end;
end;
$function$;

CREATE OR REPLACE FUNCTION app_private.paper_states(p_user uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  x jsonb;
  d record;
  a record;
  v_state text;
  v_code text;
  v_days int;
  v_doc uuid;
  v_landing timestamptz;
  v_link jsonb;
  v_medical boolean;
  v_sent timestamptz;
  v_cash text;
  v_file text;
  v_again timestamptz;
  v_none text;
  v_ask text;
  v_wait boolean;
  out jsonb := '[]'::jsonb;
  v_held text[] := app_private.papers_held_only(p_user, p_reason);
begin
  for x in select * from jsonb_array_elements(app_private.papers_check(p_user, p_reason)) loop
    v_medical := x->>'kind' is not distinct from 'medical';
    v_state := 'missing'; v_code := null; v_days := null; v_doc := null; v_link := null; v_sent := null; v_cash := null; v_file := null; v_none := null; v_wait := false;
    v_again := app_private.paper_asked_again(p_user, x);
    -- They tapped "paid in cash" but named a bank before: one screenshot of it is asked for (cash_screenshot_ask).
    v_ask := case when x->>'id' = 'papers_pay_lands' then app_private.cash_screenshot_ask(p_user, (x->>'from')::date) end;
    if (x->>'done')::boolean then
      v_state := 'done';
    elsif x->>'id' = any(v_held) then
      v_state := 'waiting_team';
    elsif x->>'id' = 'papers_pay_lands' and v_ask is null and exists (select 1 from public.paid_in_cash_says c
                                                   where c.user_id = p_user and c.said_at > now() - interval '90 days') then
      -- They said they are paid in cash (say_paid_in_cash): a person checks it with the employer. Only this paper.
      v_state := 'waiting_team'; v_cash := 'said';
    elsif x->>'id' = 'papers_electric' and exists (select 1 from public.no_electric_bill_says n
                                                   where n.user_id = p_user and n.said_at > now() - interval '90 days' and n.said_at > v_again) then
      -- They have no electric bill and wrote how they pay for it (say_no_electric_bill): a person decides. Only this paper.
      v_state := 'waiting_team'; v_none := 'said';
    elsif x->>'id' <> 'papers_history' and exists (select 1 from public.other_proofs o
                                                   where o.user_id = p_user and o.paper = x->>'id' and o.sent_at > now() - interval '90 days' and o.sent_at > v_again) then
      -- They can't get this one and sent something else for it (say_other_proof): a person decides. Only this paper.
      v_state := 'waiting_team';
    elsif x->>'id' in ('papers_history', 'papers_payslips', 'papers_pay_lands') then
      select i.id, i.status, i.doc_type, i.verdict, i.resend_reason, i.decision, i.extracted, i.metrics, i.questions, i.answers, i.created_at, i.error, i.read_retry_at,
             greatest(i.created_at, coalesce(i.password_at, i.created_at)) as started, s.created_at as sent_at
        into d
      from public.paper_sends s join public.income_documents i on i.id = s.doc_id
      where s.user_id = p_user and s.paper = x->>'id' and s.created_at > now() - interval '14 days'
      order by s.created_at desc limit 1;
      if found and d.sent_at > v_again then
        v_doc := d.id; v_sent := d.sent_at;
        if d.verdict = 'resend' and d.resend_reason = 'password_protected' and d.decision is null then
          v_state := 'not_enough'; v_code := 'locked_pdf';
        elsif d.status in ('pending', 'processing') then
          v_state := case when d.started > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        elsif d.status in ('failed', 'skipped') and d.verdict is distinct from 'resend' then
          v_state := 'waiting_team';
          -- In Claude's waiting line (claudeLine.ts WAITS_WORDS): it is read at the next batch. Nobody of the team has
          -- to look, and nothing is broken. Still "waiting_team" for the form, so the request can go out as before.
          v_wait := d.status = 'failed' and d.read_retry_at is not null and d.decision is null
                    and position('waits for Claude' in coalesce(d.error, '')) > 0
                    and d.created_at > now() - interval '24 hours';
        elsif d.decision = 'declined' then
          v_state := 'not_enough'; v_code := 'wrong_paper';
        elsif d.verdict = 'resend' then
          -- The read's own "send again" reason (incomeDocs.ts ResendReason) as the one thing to fix.
          v_state := 'not_enough';
          v_code := case d.resend_reason
                      when 'old_document' then 'old_history'
                      when 'short_history' then 'short_history'
                      when 'not_financial' then 'wrong_paper'
                      when 'cut_off' then 'cut_off'
                      when 'garbled_print' then 'garbled_print'
                      when 'no_income' then case when x->>'id' = 'papers_history' then 'no_money' else 'wrong_paper' end
                      else 'unreadable' end;
          if v_code = 'short_history' then v_days := app_private.paper_span_days(d.extracted, d.created_at); end if;
        elsif coalesce(d.extracted->>'readable', 'true') = 'false' then
          v_state := 'not_enough'; v_code := 'unreadable';
        elsif x->>'id' in ('papers_history', 'papers_pay_lands') and d.doc_type not in ('gcash_history', 'maya_history', 'bank_statement') then
          v_state := 'not_enough'; v_code := 'wrong_paper';
        elsif x->>'id' = 'papers_history' then
          v_days := app_private.paper_span_days(d.extracted, d.created_at);
          v_state := 'not_enough';
          v_code := case when coalesce(v_days, 0) >= 28 then 'old_history' else 'short_history' end;
          if app_private.history_two_months(p_user) then v_code := 'short_history'; v_days := app_private.history_days_together(p_user); end if;
        elsif x->>'id' = 'papers_pay_lands' then
          -- The pay landing is worked out again just after the read (kyc-cross-check): wait for it.
          select l.checked_at into v_landing from public.pay_landings l where l.user_id = p_user;
          if v_landing is null or v_landing < d.created_at then
            v_state := case when d.started > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
          elsif x->>'from' is not null
                and not exists (select 1 from app_private.paper_periods(d.extracted) p
                                where app_private.pay_history_covers(p.day_from, p.day_to, (x->>'from')::date, (d.created_at at time zone 'Asia/Manila')::date)) then
            -- (3b) it does not reach from that payday to the day it was sent: the fix line says the dates
            v_state := 'not_enough'; v_code := 'old_history';
          else
            v_state := 'not_enough'; v_code := 'wrong_paper';
          end if;
        elsif d.doc_type = 'payslip' and d.metrics->'pay_month'->>'status' = 'part' then
          v_state := 'not_enough'; v_code := 'half_month';
        elsif x->>'id' = 'papers_payslips' and d.doc_type = 'other' and d.verdict = 'needs_review' then
          v_state := 'waiting_team';   -- their own sales record, or an invoice they wrote
        elsif x->>'id' = 'papers_payslips' and x->>'label' = 'Payslips for the whole month' and app_private.is_earnings_paper(d.doc_type) then
          if (select count(*) > 0 and bool_and(f.answered) from app_private.paper_form_questions(d.questions, d.answers) f) then
            v_state := 'waiting_team';
          else
            v_state := 'not_enough'; v_code := 'short_earnings';
          end if;
        elsif d.doc_type = 'payslip' or d.doc_type in ('coe', 'salary_notice', 'contract') then
          -- Read, but the month is not worked out (or it waits on the team's look): a person decides.
          v_state := 'waiting_team';
        else
          v_state := 'not_enough'; v_code := 'wrong_paper';
        end if;
        -- A fault named more than a day ago: the paper is simply missing again.
        if v_state <> 'waiting_team' and d.sent_at <= now() - interval '1 day' then
          v_state := 'missing'; v_code := null; v_days := null; v_doc := null;
        end if;
      end if;
      -- Sent in batches: all of them read first, and a fault in an earlier one is named (history_batch).
      if x->>'id' = 'papers_history' and v_doc is not null and v_state <> 'done' then
        select b.state, b.code, b.doc into v_state, v_code, v_doc from app_private.history_batch(p_user, v_doc, v_state, v_code) b;
      end if;
      if v_state in ('missing', 'not_enough') then v_link := app_private.paper_link_state(p_user, x->>'id'); end if;
      -- (item 2 of the review) Where the pay arrives: a history sent on a team link after the landing was last worked
      -- out, or read since, waits until kyc-cross-check works it out again with it (payLanding.ts, documentScans.ts).
      if x->>'id' = 'papers_pay_lands' and v_state = 'missing' and v_link is null then
        select l.checked_at into v_landing from public.pay_landings l where l.user_id = p_user;
        if exists (select 1 from public.proof_requests p
                   cross join lateral jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) f
                   where p.user_id = p_user and (p.status = 'submitted' or (p.status = 'reviewed' and p.review = 'ok'))
                     and coalesce(p.submitted_at, p.created_at) > coalesce(v_landing, '-infinity'::timestamptz)
                     and jsonb_typeof(f) = 'object' and coalesce(f->>'path', '') <> ''
                     and f->>'item' in ('cf_bank', 'wallet', 'papers_history', 'papers_pay_lands'))
           or exists (select 1 from app_private.paper_link_scans(p_user) s
                      where s.s_type in ('gcash_history', 'maya_history', 'bank_statement')
                        and s.s_created > coalesce(v_landing, '-infinity'::timestamptz)) then
          v_state := 'waiting_team';
        end if;
      end if;
    elsif x->>'id' in ('papers_bill', 'papers_electric', 'papers_gscore') then
      -- The medical loan's paper is sent as bill-med-… (src/lib/evidence/cardSend.ts): it and the utility bill never
      -- stand in for each other, not even while one is being read.
      select e.readable, e.created_at, e.failed, e.path into a from public.evidence_card_attempts e
      where e.user_id = p_user and e.card = case when x->>'id' in ('papers_bill', 'papers_electric') then 'bill' else 'gscore' end
        and e.created_at > now() - interval '14 days'
        and (x->>'id' <> 'papers_bill' or (e.path ~ '/evidence/bill-med-') = v_medical)
        -- The electric row's sends are bill-elec-…: its own, and never the bill this loan will pay.
        and (x->>'id' = 'papers_gscore' or (e.path ~ '/evidence/bill-elec-') = (x->>'id' = 'papers_electric'))
      order by e.created_at desc limit 1;
      if found and a.created_at > v_again then
        v_sent := a.created_at;
        if a.failed or a.readable is null or a.readable then
          v_file := a.path;
          v_state := case when not a.failed and a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        elsif a.created_at > now() - interval '1 day' then
          v_state := 'not_enough'; v_code := 'unreadable';
        end if;
      end if;
      -- An app from before this migration sends the prescription as a plain bill-…, read with the utility words: a
      -- person looks at it. Without this the medical paper would be missing for ever on an old app.
      if v_medical and v_state = 'missing' then
        select e.readable, e.created_at, e.failed into a from public.evidence_card_attempts e
        where e.user_id = p_user and e.card = 'bill' and e.path !~ '/evidence/bill-(med|elec)-' and e.created_at > now() - interval '1 day'
        order by e.created_at desc limit 1;
        if found and a.created_at > v_again then
          v_state := case when not a.failed and a.readable is null and a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        end if;
      end if;
      if v_state in ('missing', 'not_enough') then
        v_link := app_private.paper_link_state(p_user, x->>'id', v_medical);
      end if;
    end if;
    -- Sent on a link nobody has reviewed yet (a file, not typed text): never "missing" again. Next to a faulty send on
    -- the form, the newer of the two counts.
    if v_state = 'not_enough' and (v_link->>'sent')::timestamptz <= v_sent then v_link := null; end if;
    if v_link is not null then
      v_doc := null;
      v_state := v_link->>'state'; v_code := v_link->>'code'; v_days := (v_link->>'days')::int;
    end if;
    -- What they sent before the tap is not the answer to it: the row says which screenshot, not what was wrong before.
    if v_ask is not null and v_state = 'not_enough' and v_code in ('wrong_paper', 'old_history', 'short_history', 'no_money') then
      v_state := 'missing'; v_code := null; v_days := null; v_doc := null;
    end if;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', x->>'id', 'label', x->>'label', 'kind', x->>'kind',
      -- The form has no "I don't have this" (that is the /proof link's button): its own words for this one.
      'hint', case when v_ask is not null then v_ask
                   when x->>'id' = 'papers_pay_lands' and x->>'account' is not null then x->>'hint'
                   when x->>'id' = 'papers_pay_lands' and x->>'from' is not null
                   then 'The history of the account your pay goes into, from ' || to_char((x->>'from')::date, 'FMDD Mon') || ' to today'
                   when x->>'id' = 'papers_pay_lands' then 'The history of the account your pay goes into, showing your last payday'
                   else x->>'hint' end,
      -- what the same paper says on a proof link, where there is an "I don't have this" button (papers_items)
      'link_hint', case when x->>'id' = 'papers_pay_lands' then x->>'hint' end,
      'done', v_state = 'done',
      'state', v_state, 'code', v_code, 'days', v_days, 'doc', v_doc,
      -- 'claude' = sent and in Claude's waiting line: our software's turn, not a person's
      'wait', case when v_wait and v_state = 'waiting_team' and v_link is null then 'claude' end,
      'file', case when v_state = 'waiting_team' and v_link is null then v_file end,
      -- (3b) the payday asked from: the form's fix line says "Send it from 30 Nov to today"
      'from', x->>'from',
      -- "letter": done by a certificate or contract, no payslip (papers_check)
      'by', case when v_state = 'done' then x->>'by' end,
      'cash', case when v_ask is not null then null when x->>'id' = 'papers_pay_lands' and v_state in ('missing', 'not_enough') then 'offer' else v_cash end,
      -- "I don't have one" on the electric bill row (say_no_electric_bill)
      'none', case when x->>'id' = 'papers_electric' and v_state in ('missing', 'not_enough') then 'offer' else v_none end)));
  end loop;
  return out;
end;
$function$;

revoke all on function app_private.keep_limit_settings(), app_private.keep_limit_level(uuid), app_private.limit_keep_offer(uuid), app_private.limit_keep_active(uuid) from public, anon, authenticated;
revoke all on function public.my_limit_choice(), public.choose_limit(text), public.say_other_proof(text, uuid, text) from public, anon;
grant execute on function public.my_limit_choice(), public.choose_limit(text), public.say_other_proof(text, uuid, text) to authenticated;
