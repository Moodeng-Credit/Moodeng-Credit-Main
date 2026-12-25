-- "Your next step" card (George, 2026-12-25: "every time someone is stuck … the user seems confused on what they're
-- stuck on"). People who had sent their interview opened the waiting screen again and again and learned nothing.
--
-- public.my_next_step() tells the signed-in borrower where they are and the ONE next thing, for the whole way from
-- sign-up to a request on the board. The stage and whose move it is come from app_private.person_stage (the one
-- source of truth, built in its own migration); this function only turns it into what a borrower may see:
--   on, stage, whose, step (the key the app has words for), since, items (named missing things: label, kind, hint),
--   call_at, amount, link (the screen that fixes it), usual_days, progress, closed_kind, retry_at, blocker.
-- Never returned: hold reasons, team notes, flags, scores, how we can reach them, other people. The blocker code is
-- returned only when the move is THEIRS (it names their own missing step, which the card says in words anyway) and it
-- does not read like a risk code; when the move is ours it is left out, so a hold reason never reaches the phone.
-- The named things come from public.my_info_needed() (their open link, a locked PDF) and, when nothing is there, from
-- person_stage's list of papers still missing: the labels of public.my_papers, which their loan form already shows them.
-- No other text is taken from person_stage.
--
-- It always says something true:
--   a request our team holds        "Our team is checking your request", never "on the board"
--   a hold the team keeps quiet     (team_hidden, risk_stop) the same answer as "nothing to say": home stays as it was
--   stopped by the request check    (not_sent) also "nothing to say", as public.my_request_status: the board tells them
--   an interview they left          can be picked up for 20 hours (public.pre_screening_start_base). After that they start
--                                   again: never "finish", never a count
--   a half-filled request           "not sent yet"
--   ran out, or past its due day    after 7 days it has ended; past its due day no lender sees it: never "on the board"
--   turned down                     the kind closed words the app already has (closedWords.ts). An old loan that is still
--                                   being paid off (old_loan_plans) is said, never "you don't owe us anything"
--   asked again after that no       an open question is their turn; an answer nobody has read is "We got your answers."
--   asked after a yes               an unread answer never hides their own next step: the call, or the loan form
--   a call nobody marked            after a day it is their turn again ("The time of your call has passed"), unless our team
--                                   has their case (pending) or already said yes
--   can't get a paper               our turn, and the paper is not asked for again here
--   through the sign-up gate        (needs_pre_kyc_gate is false) never sign-up, Messenger, interview or call steps: those
--                                   pages send them away. Only the call their own held request waits for stays.
--
-- Safe in any deploy order: while app_private.person_stage does not exist, or if it (or anything else here) fails,
-- the answer is {"on": false} and every screen stays as before.
-- Nothing here writes. No loan, hold, limit or decision is touched.
--
-- Switch: telegram_bot_settings.next_step_card. No row = on. 'off' = {"on": false} for everyone.
--   Off:  insert into public.telegram_bot_settings (key, value) values ('next_step_card', 'off')
--           on conflict (key) do update set value = excluded.value;
--   On:   delete from public.telegram_bot_settings where key = 'next_step_card';
-- Test accounts and Indonesia: off, like public.my_request_status.
-- Deploy with it: the kind closed words also go out in the automatic message (closedWords.ts, stopNewLoans in
-- loanAccess.ts), and that part is live only once these edge functions are deployed again: admin-call-approvals,
-- admin-fund-loan, admin-messenger, check-loan-input, kyc-cross-check, loan-request-telegram-notification,
-- loan-weekly-digest, sendpulse-events, telegram-webhook.
-- Tests: supabase/tests/my_next_step.sh
-- ROLLBACK: drop function public.my_next_step(), app_private.next_step_card_on(), app_private.old_loan_left(uuid);
--   delete from public.telegram_bot_settings where key = 'next_step_card';

create or replace function app_private.next_step_card_on()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select lower(btrim(replace(s.value, '"', ''))) <> 'off'
                     from public.telegram_bot_settings s where s.key = 'next_step_card'), true);
$$;
revoke all on function app_private.next_step_card_on() from public, anon, authenticated;

-- What is still to pay on an old loan the team closed for them (20261224100000_old_loan_plan). 0 = nothing. That loan reads
-- "Paid" in public.loans, so their loans alone never show it.
create or replace function app_private.old_loan_left(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(greatest(p.owed - x.paid, 0)), 0)
    from public.old_loan_plans p cross join lateral app_private.old_loan_plan_sums(p.id) x
   where p.user_id = p_user and p.status = 'active';
$$;
revoke all on function app_private.old_loan_left(uuid) from public, anon, authenticated;

create or replace function public.my_next_step()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_off constant jsonb := jsonb_build_object('on', false);
  v_uid uuid := auth.uid();
  v_call timestamptz;
  v_outcome text;
  v_access text;
  v_retry timestamptz;
  v_closed text;
  v_blocker text;
  v_held boolean := false;
  v_has_draft boolean := false;
  v_resume boolean := false;
  v_request uuid;
  v_hold text;
  v_past_due boolean;
  v_gated boolean;
  v_on_request boolean;
  v_asked_again boolean := false;
  s jsonb;
  v_stage text;
  v_whose text;
  v_since timestamptz;
  v_step text;
  v_info jsonb;
  v_items jsonb := '[]'::jsonb;
  v_token text;
  v_locked_doc boolean := false;
  v_link text;
  v_amount numeric;
  v_usual integer;
  v_done text;
  v_total text;
begin
  if v_uid is null or not app_private.next_step_card_on() then return v_off; end if;
  select u.video_call_starts_at, u.video_call_outcome, u.loan_access_status::text, u.loan_access_retry_at
    into v_call, v_outcome, v_access, v_retry from public.users u
    where u.id = v_uid and not coalesce(u.is_test, false) and u.market is distinct from 'ID';
  if not found then return v_off; end if;

  -- The one source of truth. Not there yet, or it failed: no card (the handler at the end).
  s := app_private.person_stage(v_uid);
  if s is null or jsonb_typeof(s) <> 'object' then return v_off; end if;
  v_stage := s->>'stage';
  v_whose := case when s->>'whose' in ('them', 'us', 'system', 'nobody') then s->>'whose' end;
  begin
    v_since := (s->>'since')::timestamptz;
  exception when others then
    v_since := null;
  end;
  -- A stage this function has no words for: no card rather than a wrong one.
  if v_stage is null or v_stage not in ('signup', 'contact', 'interview_start', 'interview_open', 'grading', 'decision',
       'asked', 'book_call', 'call', 'form', 'papers', 'team_check', 'board', 'active', 'closed') then
    return v_off;
  end if;
  -- Turned down keeps the closed words. person_stage says "answer_not_read" only for a link our team made after its last
  -- yes or no; their open link from after the no is looked up here (public.my_info_needed is empty for them).
  if v_access = 'rejected' and v_stage <> 'active' and not (v_stage = 'decision' and s->>'blocker' = 'answer_not_read') then
    select 'asked', 'them', coalesce(k.sent_at, k.created_at), k.token,
           -- sent back with "one more thing": the note says what, as in public.my_info_needed
           case when k.review = 'ask_again' and coalesce(k.review_note, '') <> ''
                then jsonb_build_array(jsonb_build_object('label', 'One more thing for our team', 'kind', null, 'hint', left(k.review_note, 400)))
                else (select jsonb_agg(jsonb_build_object('label', left(i->>'label', 120), 'kind', i->>'kind', 'hint', left(i->>'hint', 400)) order by o)
              from jsonb_array_elements(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end) with ordinality t(i, o)
             where coalesce(i->>'label', '') <> '') end
      into v_stage, v_whose, v_since, v_token, v_items
      from (select * from public.proof_requests p where p.user_id = v_uid order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1) k
     where k.status = 'open' and k.expires_at > now()
       and k.created_at > (select max(e.created_at) from public.state_events e
                            where e.user_id = v_uid and e.kind = 'loan_access' and e.to_state = 'rejected');
    v_asked_again := found and v_items is not null;
    if not v_asked_again then
      v_stage := 'closed'; v_whose := 'nobody'; v_token := null; v_items := '[]'::jsonb;
    end if;
  end if;
  if v_asked_again then
    return jsonb_strip_nulls(jsonb_build_object('on', true, 'stage', v_stage, 'whose', v_whose, 'step', 'answer_again',
      'since', v_since, 'link', '/proof/' || v_token)) || jsonb_build_object('items', v_items);
  end if;
  -- Funded or nothing to do: no card.
  if v_stage = 'active' then
    return jsonb_build_object('on', true, 'stage', v_stage, 'whose', v_whose, 'step', null);
  end if;
  -- Closed: the kind closed words, chosen from their own loans as closedWords.ts does (repaid / owing / old_loan /
  -- applied), and the day they can ask again when it is closed only for now. Never why. Blocked some other way: no card.
  if v_stage = 'closed' then
    if v_access is distinct from 'rejected' then
      return jsonb_build_object('on', true, 'stage', v_stage, 'whose', v_whose, 'step', null);
    end if;
    select case when coalesce(bool_or(l.repayment_status is distinct from 'Paid' and l.offplatform_settled_at is null), false) then 'owing'
                when coalesce(bool_or(l.repayment_status = 'Paid'), false) then 'repaid'
                else 'applied' end
      into v_closed
      from public.loans l
     where l.borrower_user_id = v_uid and l.loan_status = 'Lent' and l.refunded_at is null;
    -- An old loan still being paid off: never "you don't owe us anything", never "thank you for applying".
    if v_closed <> 'owing' and app_private.old_loan_left(v_uid) > 0 then v_closed := 'old_loan'; end if;
    return jsonb_strip_nulls(jsonb_build_object('on', true, 'stage', v_stage, 'whose', v_whose, 'step', 'closed',
      'closed_kind', v_closed, 'retry_at', case when v_retry > now() then v_retry end));
  end if;

  -- Their newest request that is not funded.
  select l.id, l.loan_amount, case when l.on_hold_since is not null then coalesce(l.on_hold_reason, '') end,
         coalesce(app_private.loan_past_due_at(l) <= now(), false)
    into v_request, v_amount, v_hold, v_past_due from public.loans l
   where l.borrower_user_id = v_uid and l.loan_status = 'Requested' and l.funded_at is null and not coalesce(l.is_test, false)
     -- after 7 days it has run out: not sent, not held, not on the board
     and l.created_at > now() - interval '7 days'
   order by l.created_at desc limit 1;
  -- Our team keeps the first two to itself (src/lib/borrowerCreditUsage.ts QUIET_HOLDS): the very same answer as "nothing
  -- to say", so home stays as it was and nothing here hints at it. not_sent: the request check stopped it, and the board
  -- and our message say so; public.my_request_status is silent for it too.
  if v_hold in ('team_hidden', 'risk_stop', 'not_sent') then
    return jsonb_build_object('on', true, 'stage', 'active', 'whose', 'nobody', 'step', null);
  end if;
  -- Its due day is over: no lender can see or fund it any more.
  if v_past_due then v_request := null; v_hold := null; v_amount := null; end if;
  v_held := v_hold is not null;
  -- An unsent one ("Your request" can take them straight back into it only when it stopped at the papers or the video
  -- answers, for 7 days: public.my_request_status).
  if v_request is null then
    select true, d.stopped_at in ('papers', 'video_answers') and d.updated_at > now() - interval '7 days', d.amount
      into v_has_draft, v_resume, v_amount
      from public.loan_request_drafts d where d.user_id = v_uid and d.sent_at is null and d.amount > 0
       and not exists (select 1 from public.loans n where n.borrower_user_id = v_uid and n.created_at >= d.updated_at)
      order by d.updated_at desc limit 1;
    v_has_draft := coalesce(v_has_draft, false);
    v_resume := coalesce(v_resume, false);
  end if;

  -- They answered a link from after our last yes or no and nobody has read it. After a no (or "ghosted") that is all we can
  -- say. After a yes their own next step has not changed: the call, or the loan form. Anything else: no card.
  if v_stage = 'decision' and s->>'blocker' = 'answer_not_read' then
    case s->'detail'->>'after'
      when 'rejected' then null;
      when 'ghosted' then null;
      when 'good' then
        v_stage := case when v_call is null and v_outcome is null then 'book_call' else 'call' end;
        v_whose := 'nobody';
        v_since := coalesce(v_call, v_since);
      when 'approved' then v_stage := 'form'; v_whose := 'them';
      else return jsonb_build_object('on', true, 'stage', v_stage, 'whose', v_whose, 'step', null);
    end case;
  end if;

  -- What we wait for from them, by name: the same list their screens already show (an open proof link, a locked PDF).
  -- They told us they can't get any of it: our turn, and nothing is asked for again.
  if v_stage in ('asked', 'papers', 'decision', 'team_check') and s->>'blocker' is distinct from 'paper_cannot_get' then
    v_info := public.my_info_needed();
    v_items := coalesce((
      select jsonb_agg(jsonb_build_object('label', left(i->>'label', 120), 'kind', i->>'kind', 'hint', left(i->>'hint', 400)) order by o)
        from jsonb_array_elements(case when jsonb_typeof(v_info->'items') = 'array' then v_info->'items' else '[]'::jsonb end)
             with ordinality t(i, o)
       where coalesce(i->>'label', '') <> ''), '[]'::jsonb);
    v_token := coalesce(nullif(v_info->>'token', ''), nullif(v_info->'locked_link'->>'token', ''));
    v_locked_doc := jsonb_typeof(v_info->'locked') = 'object';
    if jsonb_typeof(v_info->'locked_link') = 'object' or v_locked_doc then
      v_items := v_items || jsonb_build_array(jsonb_build_object('label', 'Your PDF password', 'kind', 'pdf_password', 'hint', null));
    end if;
    -- No link and no locked PDF: the papers still missing, by the names the loan form uses.
    if v_stage = 'papers' and v_whose = 'them' and jsonb_array_length(v_items) = 0 then
      v_items := coalesce((
        select jsonb_agg(jsonb_build_object('label', left(t.x, 120), 'kind', 'paper', 'hint', null) order by t.o)
          from jsonb_array_elements_text(case when jsonb_typeof(s->'detail'->'missing') = 'array' then s->'detail'->'missing' else '[]'::jsonb end)
               with ordinality t(x, o)
         where coalesce(t.x, '') <> '' and t.o <= 30), '[]'::jsonb);
    end if;
  end if;

  v_step := case when s->>'blocker' = 'paper_cannot_get' then 'cannot_get' else case v_stage
    when 'signup' then 'finish_signup'
    when 'contact' then 'connect'
    when 'interview_start' then 'start_interview'
    -- Nothing answered yet, or left over 20 hours ago (public.pre_screening_start_base makes a new one then): "finish" and
    -- a count of what is done would not be true.
    when 'interview_open' then case
      when s->>'blocker' = 'nothing_answered' then 'start_interview'
      when exists (select 1 from public.pre_screenings p
                    where p.user_id = v_uid and p.status = 'open' and p.created_at > now() - interval '20 hours') then 'finish_interview'
      else 'start_interview' end
    when 'grading' then 'reading'
    -- Our team has not decided, and something of theirs is still open: their turn.
    when 'decision' then case when s->>'blocker' = 'answer_not_read' then 'answers_in' when jsonb_array_length(v_items) > 0 then 'answer' else 'reading' end
    when 'asked' then case when jsonb_array_length(v_items) > 0 then 'answer' else 'answer_chat' end
    when 'book_call' then case when v_outcome = 'no_show' then 'rebook_call' else 'book_call' end
    when 'call' then case
      -- Booked and not over (a call takes 15 minutes; the app's own call screen keeps "Join" for 30).
      when v_call is not null and v_call > now() - interval '30 minutes' then 'call_booked'
      when v_outcome = 'no_show' then 'rebook_call'
      -- An older call is over and a new one is needed (a request waits for it).
      when s->>'blocker' in ('call_not_booked', 'call_slot_released') then 'book_call'
      when v_outcome = 'attended' then 'call_done'
      when v_call is null then 'book_call'
      -- The time has passed and nobody has written down if they joined: never "thanks for joining", never "we missed you".
      -- For a day that is ours to sort out. After it, waiting brings nothing: they pick a new time.
      when v_call < now() - interval '1 day' and coalesce(v_access, 'none') not in ('pending', 'approved') then 'call_again'
      else 'call_over' end
    -- A request they started and did not send, stopped on any step, however long ago.
    -- Their last request ran out. Not approved = the form would not take a new one: no card, the screens as before.
    when 'form' then case
      when s->>'blocker' = 'request_expired' and v_access is distinct from 'approved' then null
      when v_has_draft then 'finish_request'
      when s->>'blocker' = 'request_expired' then 'request_ended'
      else 'request' end
    when 'papers' then case
      when jsonb_array_length(v_items) = 0 and v_whose is distinct from 'them' then 'papers_check'
      when v_token is not null or v_locked_doc then 'send_papers'
      -- The papers belong to a form they left before its papers step: the form comes first, the papers are named.
      when v_has_draft and not v_resume then 'finish_request'
      else 'send_papers' end
    -- Held for our team, and something of theirs is still open: their turn.
    when 'team_check' then case when jsonb_array_length(v_items) > 0 then 'send_papers' else 'team_check' end
    when 'board' then 'on_board'
  end end;
  -- No request younger than 7 days with its due day ahead: nothing is with our team or on the board, whatever the stage says.
  if v_request is null and (v_step in ('team_check', 'on_board') or s->'detail' ? 'request_id') then v_step := null; end if;

  -- Through the gate (approved, ID checked, or a loan before): the sign-up, interview and booking pages send them on to the
  -- loan form, so none of those is a step of theirs. The call a request of theirs waits for is booked on the request itself.
  v_gated := coalesce(public.needs_pre_kyc_gate(v_uid), false);
  v_on_request := v_request is not null and not v_gated;
  if not v_gated and v_request is null and v_step in ('finish_signup', 'connect', 'start_interview', 'finish_interview',
       'book_call', 'rebook_call', 'call_again', 'call_booked', 'call_over', 'call_done') then
    v_step := null;
  end if;

  -- While our team holds their request (whatever the reason), the card never says moo-lenders can see it.
  if v_step = 'on_board' and v_held then v_step := 'team_check'; v_whose := 'us'; end if;
  if v_step in ('call_over', 'call_done', 'cannot_get') then v_whose := 'us'; end if;
  if v_step in ('book_call', 'rebook_call', 'call_again') then v_whose := 'them'; end if;

  -- person_stage said "our move", and their own screens show something still open for them: the card says the same
  -- as those screens (their turn), and so does `whose`.
  if v_stage in ('decision', 'team_check', 'papers') and v_step in ('answer', 'send_papers') then v_whose := 'them'; end if;

  if v_step not in ('send_papers', 'papers_check', 'finish_request', 'team_check', 'on_board')
     and not (v_step = 'cannot_get' and v_stage = 'papers') then
    v_amount := null;
  end if;

  v_link := case v_step
    when 'finish_signup' then '/continue?via=next_step'
    when 'connect' then '/onboarding/connect'
    when 'start_interview' then '/screen'
    when 'finish_interview' then '/screen'
    when 'answer' then case when v_token is not null then '/proof/' || v_token when v_locked_doc then '/documents?again=1' else '/screen' end
    -- Asked in the chat: the app opens Messenger (its own help link).
    when 'answer_chat' then 'messenger'
    -- A request of theirs waits for the call: the booking is on the request itself. Everyone else: the onboarding page, with
    -- no step named, so it asks what is still missing first and opens the calendar when nothing is.
    when 'book_call' then case when v_on_request then '/request-board?highlight=' || v_request else '/onboarding/connect' end
    when 'rebook_call' then case when v_on_request then '/request-board?highlight=' || v_request else '/onboarding/connect' end
    when 'call_again' then case when v_on_request then '/request-board?highlight=' || v_request else '/onboarding/connect' end
    when 'call_booked' then case when v_on_request then '/request-board?highlight=' || v_request else '/onboarding/connect' end
    when 'request' then '/request-board?applyLoan=1'
    when 'request_ended' then '/request-board?applyLoan=1'
    when 'finish_request' then '/request-board?applyLoan=1'
    when 'send_papers' then case
      when v_token is not null then '/proof/' || v_token
      when v_locked_doc then '/documents?again=1'
      when v_resume then '/request-board?continue=1'
      else '/documents?again=1' end
  end;

  -- "Usually within N days": measured, never promised. Interviews sent 2 to 30 days ago, from sent to our team's
  -- decision (still waiting = counted as waiting until now), 75th percentile, rounded up to whole days.
  -- Too few to tell, or over 5 days: no number, and the card says nothing about time.
  if v_step = 'reading' then
    select case when count(*) >= 10 then
             greatest(1, ceil(percentile_cont(0.75) within group (
               order by extract(epoch from (coalesce(p.team_decided_at, now()) - p.sent_at)) / 86400.0))::integer) end
      into v_usual
      from public.pre_screenings p join public.users x on x.id = p.user_id
     where p.sent_at > now() - interval '30 days' and p.sent_at < now() - interval '2 days'
       and not coalesce(x.is_test, false);
    if v_usual > 5 then v_usual := null; end if;
  end if;

  -- How far they are in the interview, only as two small whole numbers (never free text from person_stage), and only
  -- while its first questions are open: after them comes a part with no count, and "8 of 8" would read as done.
  if v_step = 'finish_interview' and s->'detail'->>'part' = 'questions' then
    v_done := s->'detail'->>'answered';
    v_total := s->'detail'->>'total';
    if v_done ~ '^\d{1,2}$' and v_total ~ '^\d{1,2}$' then
      if v_done::integer = 0 or v_done::integer >= v_total::integer then
        v_done := null;
      end if;
    else
      v_done := null;
    end if;
  end if;

  -- For our own measuring only (PostHog): their own missing step, never a reason of ours.
  if s->>'whose' = 'them' and v_whose = 'them' and s->>'blocker' ~ '^[a-z0-9_]{1,40}$'
     and s->>'blocker' !~ '(^|_)(risk|fraud|scam|flag|flags|flagged|hidden|block|blocked|gamble|gambling|bet|bets|betting|linked|mule|fake|dup|duplicate|ban|banned|stop|reject|rejected|decline|declined|score|bad|hold|held)(_|$)' then
    v_blocker := s->>'blocker';
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'on', true, 'stage', v_stage, 'whose', v_whose, 'step', v_step, 'since', v_since, 'blocker', v_blocker,
    'call_at', case when v_step = 'call_booked' then v_call end,
    'amount', v_amount, 'link', v_link, 'usual_days', v_usual,
    'progress', case when v_done is not null then jsonb_build_object('done', v_done::integer, 'total', v_total::integer) end))
    || jsonb_build_object('items', case when v_step in ('answer', 'send_papers', 'finish_request') then v_items else '[]'::jsonb end);
exception when others then
  -- person_stage not deployed yet, or anything above failed: the home screen must never break over this card.
  return jsonb_build_object('on', false);
end;
$$;
revoke all on function public.my_next_step() from public, anon;
grant execute on function public.my_next_step() to authenticated;
comment on function public.my_next_step() is
  'The borrower''s own "next step" card: where they are and the one next thing, from app_private.person_stage, borrower-safe fields only. Switch next_step_card (no row = on).';
