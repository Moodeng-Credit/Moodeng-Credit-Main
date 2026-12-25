-- WHO IS STUCK, AND ON WHAT (George, 2026-12-25: "every time someone is stuck we dont really know they are stuck and
-- stuck on what"). One function says, for any person: the step they stand on, what blocks them, whose move it is and
-- since when. The admin list and the team's daily Telegram post both read it, so they always say the same thing.
-- Read only: nothing here approves, turns down, holds, asks or messages anyone.
--
--   app_private.person_stage(user)        the one answer for one person (service side only)
--   app_private.stage_team_line(stage)    the same answer as ONE plain sentence for the team
--   app_private.stuck_people_rows(days)   everyone who is not 'active' and not 'closed'
--   public.admin_stuck_people(days)       the same rows for admins and the service role
--   cron stuck-people-daily               09:10 Bangkok → kyc-cross-check {"stuck_people": "post", "daily": true}
--
-- STAGES, in the order a person moves (whose move in brackets):
--   signup           account made, first questions not finished                     (them)
--   contact          first questions done, or a Messenger code asked for, and no way to reach them   (them)
--   interview_start  ready, the interview was never opened                          (them)
--   interview_open   interview opened, not sent                                     (them)
--   grading          sent, our AI has not graded it                                 (system; us after 3 failed tries)
--   decision         graded, the team has not said yes or no; or an answer to our question nobody has looked at  (us)
--   asked            we asked them something and wait for the answer                (them; us when they say they cannot get any of it)
--   book_call        told to book a call, none booked                               (them)
--   call             call booked / missed / done and not decided                    (nobody, them or us)
--   form             approved, no request sent, or the last one ran out             (them)
--   papers           a paper is missing on the loan form or on a held request       (them; system while our AI reads one;
--                    us when they say they cannot get any of what is missing, or when the form does not let them send without us)
--   team_check       request sent and held for the team                             (us; system when it closes by itself)
--   board            on the board, not funded                                       (us)
--   active           a loan is out and no request waits, or nothing to do           (nobody)
--   closed           rejected, not a fit, blocked, or told "not yet" until a day    (nobody)
--
-- BLOCKER CODES (a closed list; a new one is added here first):
--   first_questions · no_contact · not_started · other_market
--   nothing_answered · videos_left · questions_left · papers_left · not_sent        (interview_open)
--   ai_not_graded · ai_grade_failed                                                 (grading)
--   team_decision                                                                   (decision)
--   answer_not_read   they answered a link the team made AFTER saying yes or no     (decision)
--   ai_question_open · team_question_open                                           (asked)
--   call_not_booked · call_slot_released (booked, did not confirm, slot given up)   (book_call, or call for a held request)
--                     a cancelled call is call_not_booked with detail.cancelled_at + cancelled_by ('them' / 'us')
--   call_booked · call_missed · call_no_outcome · call_done_no_decision             (call)
--   form_not_opened · form_no_amount · form_stopped_at_<the form's step>            (form)
--   request_expired   their request ran out after 7 days, no newer one, no newer form and no call waiting   (form)
--   paper_missing · paper_question_open · locked_pdf · paper_team_check             (papers)
--   paper_reading     our AI is reading what they sent                              (papers, system)
--   paper_cannot_get  they say they cannot get ANY of the papers we still want: our move   (papers, or asked for an open link)
--   team_check_<hold> · team_check_not_approved                                     (team_check)
--   not_funded                                                                      (board)
--   repaying · no_open_loan                                                         (active)
--   rejected · not_fit · blocked · ghosted                                          (closed)
--   not_yet           our interview told them to come back on a day (detail.retry_on) (closed)
--
-- A REQUEST NOBODY FUNDED RUNS OUT AFTER 7 DAYS (REQUEST_EXPIRATION_DAYS, src/lib/borrowerCreditUsage.ts). The row stays
-- 'Requested' for ever, so an older one is never "on the board" and never "held" here.
--
-- A REQUEST'S HOLD (loans.on_hold_reason, held while on_hold_since is set) → where it shows:
--   awaiting_proof          papers / paper_missing · paper_question_open · locked_pdf (their move),
--                           or team_check / team_check_papers once they answered or a paper waits for our read
--   awaiting_call · no_show call / call_not_booked · call_booked · call_missed · call_no_outcome · call_done_no_decision
--   rebooked                not a hold: the request is back on the board (board / not_funded, detail.mark = 'rebooked');
--                           if it ever carries a "since" it should have been back up: team_check / team_check_rebooked
--   team_check              team_check / team_check_betting
--   over_cap                team_check / team_check_over_cap
--   not_sent                team_check / team_check_not_sent (our system: it closes by itself)
--   id_payout_in_progress   team_check / team_check_id_payout_in_progress, WITHOUT a "since" too: Moodeng is paying it out
--                           (Indonesia), no lender is waited for. It does not run out after 7 days: money may be on its way
--   team_hidden · risk_stop · paid_scammer    team_check / team_check_<the same word>
--   anything else           team_check / team_check_<reason>, read as "held: <reason>, a person must look"
-- A held request is never called "on the board". The words follow supabase/functions/_shared/requestHoldWords.ts.
--
-- The rules are not written again here: papers come from app_private.paper_states (the loan form's own check), holds
-- from loans.on_hold_reason, the request's reading order from admin_request_pipeline / requestPipeline.ts, "did they
-- answer our question" from newApplicants.ts (standingOf), reach from admin_reminder_reach.
-- No score is returned for anyone (George's rule): only facts.
-- Read only when they exist, so this file can go live before or after them: person_risk_group (20261225214000),
-- paper_cant_says and paper_nudges (20261225222000), signup_stuck and signup_email_nudges (20261225215000).
-- Undo: drop the functions below and `select cron.unschedule('stuck-people-daily')`. Nothing else is changed.

-- ── small helpers ───────────────────────────────────────────────────────────────────────────────────
-- Saved text that should be a time. Odd data = null, never an error.
create or replace function app_private.stage_ts(p_text text)
returns timestamptz
language plpgsql
stable
set search_path to ''
as $$
begin
  return p_text::timestamptz;
exception when others then
  return null;
end;
$$;
revoke all on function app_private.stage_ts(text) from public, anon, authenticated;

-- "25 min", "5 hours", "3 days".
create or replace function app_private.stage_ago(p_at timestamptz)
returns text
language sql
stable
set search_path to ''
as $$
  select case
    when p_at is null then null
    when m < 60 then greatest(m, 1) || ' min'
    when m < 90 then '1 hour'
    when m < 48 * 60 then round(m / 60.0) || ' hours'
    else round(m / 1440.0) || ' days' end
  from (select greatest(0, floor(extract(epoch from now() - p_at) / 60))::bigint as m) x;
$$;
revoke all on function app_private.stage_ago(timestamptz) from public, anon, authenticated;

-- "Dec 23", Bangkok (the team's day).
create or replace function app_private.stage_day(p_at timestamptz)
returns text
language sql
stable
set search_path to ''
as $$
  select to_char(p_at at time zone 'Asia/Bangkok', 'Mon FMDD');
$$;
revoke all on function app_private.stage_day(timestamptz) from public, anon, authenticated;

-- "$12345", "$12345.60".
create or replace function app_private.stage_money(p_amount numeric)
returns text
language sql
immutable
set search_path to ''
as $$
  select case when p_amount is null then null
              when p_amount = trunc(p_amount) then '$' || trunc(p_amount)::text
              else '$' || to_char(p_amount, 'FM999999990.00') end;
$$;
revoke all on function app_private.stage_money(numeric) from public, anon, authenticated;

-- "a", "a and b", "a, b and c", for the middle of a sentence to the team: the form's own labels without "Your" and
-- without the capital ("Your electric bill" → "electric bill", "GCash" stays). Nothing in the list = null.
create or replace function app_private.stage_list(p_items jsonb)
returns text
language sql
immutable
set search_path to ''
as $$
  select case when n = 0 then null when n = 1 then a[1]
              else array_to_string(a[1:n - 1], ', ') || ' and ' || a[n] end
  from (select array_agg(case when y ~ '^[A-Z][a-z]' then lower(left(y, 1)) || substr(y, 2) else y end order by o) as a, count(*)::int as n
          from jsonb_array_elements_text(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end)
               with ordinality t(x, o),
               -- Health is never spelled out next to a name, also not through the name of a paper.
               lateral (select case when x = 'The prescription or hospital bill' then 'the bill this loan is for'
                                    when x ~* '(prescription|hospital|medic|clinic|doctor|surgery|health)' then 'a paper (see their page)'
                                    else replace(regexp_replace(x, '^Your ', ''), 'your ', 'their ') end as y) w) s;
$$;
revoke all on function app_private.stage_list(jsonb) from public, anon, authenticated;

-- ── how we can reach them: the same tests as public.admin_reminder_reach ─────────────────────────────
-- messenger_open = they wrote to us in the last 24 hours (Facebook lets us message freely only inside that window).
create or replace function app_private.person_reach(u public.users)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select jsonb_build_object(
    'push', u.notif_push is not false and exists (
       select 1 from public.push_subscriptions s
        where s.user_id = u.id and s.failure_count < 3
          and (s.last_success_at is not null or s.created_at > now() - interval '30 days')),
    'messenger', u.messenger_psid is not null,
    'messenger_open', u.messenger_psid is not null and coalesce((
       select max(e.occurred_at) from public.messenger_contact_events e
        where e.kind = 'message' and (e.user_id = u.id or e.contact_id = u.messenger_psid)) > now() - interval '24 hours', false),
    'whatsapp', u.whatsapp_contact_id is not null and u.notif_whatsapp is not false,
    'viber', u.viber_number is not null and u.notif_viber is not false,
    'telegram', u.chat_id is not null,
    'email', coalesce(u.email, '') <> '' and u.email !~* '^(telegram|line|phone)_[^@]+@moodeng\.(app|credit)$'
             and u.email_unsubscribed_at is null);
$$;
revoke all on function app_private.person_reach(public.users) from public, anon, authenticated;

-- ── the papers the loan form wants, as the Requests page reads them (unsentWhy.ts paperLine) ─────────
-- missing = not sent, not enough, a question of ours not answered, a paper in another name with no "whose".
-- reading = our AI is reading it now.
-- ours    = sent and waiting for a person.
-- blocks  = the ones of `ours` the form does not let them send with (papersCanSend, src/lib/papersStep.ts): only while the
--           proof guard is off, and never when they said "paid in cash" or "no electric bill".
-- papers  = [{id, label}] of `missing`. null = the papers rule does not apply to them now.
create or replace function app_private.stage_papers(p_user uuid, p_reason text, p_market text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v jsonb;
  v_park boolean;
begin
  if not coalesce(app_private.papers_rule_on(), false) or p_market = 'ID' then return null; end if;
  if exists (select 1 from public.paper_passes p where p.user_id = p_user and p.cancelled_at is null and now() < p.ends_at) then
    return null;
  end if;
  v_park := coalesce((select g.is_on from app_private.proof_guard_settings() g), false);
  v := app_private.papers_with_names(p_user,
         app_private.papers_with_questions(p_user, app_private.paper_states(p_user, coalesce(p_reason, ''))));
  return (
    select jsonb_build_object(
      'missing', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'theirs'), '[]'::jsonb),
      'papers', coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label) order by t.o) filter (where t.tone = 'theirs'), '[]'::jsonb),
      'reading', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'reading'), '[]'::jsonb),
      'ours', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'ours'), '[]'::jsonb),
      'blocks', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'ours' and not v_park and not t.said), '[]'::jsonb),
      'question', coalesce(bool_or(t.asked), false))
    from (
      select o, p ->> 'id' as id, coalesce(nullif(p ->> 'label', ''), p ->> 'id', 'a paper') as label,
             coalesce(p ->> 'none' = 'said', false) or coalesce(p ->> 'cash' = 'said', false) as said,
             jsonb_array_length(case when jsonb_typeof(p -> 'ask' -> 'open') = 'array' then p -> 'ask' -> 'open' else '[]'::jsonb end) > 0 as asked,
             case
               when jsonb_array_length(case when jsonb_typeof(p -> 'ask' -> 'open') = 'array' then p -> 'ask' -> 'open' else '[]'::jsonb end) > 0 then 'theirs'
               when jsonb_typeof(p -> 'whose') = 'object' and coalesce(p -> 'whose' ->> 'who', '') = '' then 'theirs'
               when p ->> 'checking' = 'true' or p ->> 'state' = 'reading' then 'reading'
               when p ->> 'state' = 'done' then 'done'
               when p ->> 'none' = 'said' or p ->> 'cash' = 'said' then 'ours'
               when p ->> 'state' in ('missing', 'not_enough') then 'theirs'
               else 'ours' end as tone
        from jsonb_array_elements(case when jsonb_typeof(v) = 'array' then v else '[]'::jsonb end) with ordinality x(p, o)
    ) t);
exception when others then
  raise warning 'stage_papers(%): %', p_user, sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.stage_papers(uuid, text, text) from public, anon, authenticated;

-- ── papers they told us they cannot get (paper_cant_says, migration 20261225222000) ──────────────────────
-- p_papers = [{id, label}]: the papers still asked. p_sent = when the link that asks them went out, null for the loan form.
-- → {"cannot_get": [labels], "cannot_get_why": ["label: their words"], "cannot_get_at": the newest one,
--    "cannot_get_all": true when it is every one of p_papers}.
-- The same time window as the paper reminders (paper_nudge_rows): said in the last 7 days, or since the link went out. The
-- table keeps one row per person and paper for ever, so an older answer says nothing about today.
-- The sentence for the team names the paper only; their own words stay in the detail. No table yet, or it fails = {}.
create or replace function app_private.stage_cannot_get(p_user uuid, p_papers jsonb, p_sent timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v jsonb;
begin
  if to_regclass('public.paper_cant_says') is null or jsonb_typeof(p_papers) is distinct from 'array' then return '{}'::jsonb; end if;
  execute $q$
    select jsonb_build_object('cannot_get', jsonb_agg(t.label order by t.o) filter (where c.why is not null),
                              'cannot_get_why', jsonb_agg(t.label || ': ' || btrim(c.why) order by t.o) filter (where c.why is not null),
                              'cannot_get_at', max(c.said_at),
                              'cannot_get_all', bool_and(c.why is not null))
      from (select o, x ->> 'id' as id, app_private.paper_of_item(x) as paper, coalesce(nullif(x ->> 'label', ''), x ->> 'id') as label
              from jsonb_array_elements($2) with ordinality e(x, o)) t
      left join lateral (select coalesce(s.why, '') as why, s.said_at from public.paper_cant_says s
                          where s.user_id = $1 and (s.paper = t.id or s.paper = t.paper)
                            and s.said_at > least($3, now() - interval '7 days')
                          order by s.said_at desc limit 1) c on true
    having count(c.why) > 0 $q$ into v using p_user, p_papers, p_sent;
  return coalesce(v, '{}'::jsonb);
exception when others then
  raise warning 'stage_cannot_get(%): %', p_user, sqlerrm;
  return '{}'::jsonb;
end;
$$;
revoke all on function app_private.stage_cannot_get(uuid, jsonb, timestamptz) from public, anon, authenticated;

-- ── reminders about papers (paper_nudges, the same migration) ───────────────────────────────────────────
-- kind 'link' = about this proof link, 'draft' = about the loan form since p_from. → {"told_at", "via"} for the newest that
-- reached them, else {"tried_at"} when none did (ways '{}'). ways null = the send did not report back: nothing is claimed.
create or replace function app_private.stage_paper_nudge(p_user uuid, p_kind text, p_proof uuid, p_from timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v jsonb;
begin
  if to_regclass('public.paper_nudges') is null then return '{}'::jsonb; end if;
  execute $q$
    select case when cardinality(n.ways) > 0 then jsonb_build_object('told_at', n.sent_at, 'via', array_to_string(n.ways, '+'))
                else jsonb_build_object('tried_at', n.sent_at) end
      from public.paper_nudges n
     where n.user_id = $1 and n.kind = $2 and ($3 is null or n.proof_id = $3) and n.sent_at >= $4 and n.ways is not null
     order by (cardinality(n.ways) > 0) desc, n.sent_at desc limit 1 $q$ into v using p_user, p_kind, p_proof, p_from;
  return coalesce(v, '{}'::jsonb);
exception when others then
  raise warning 'stage_paper_nudge(%): %', p_user, sqlerrm;
  return '{}'::jsonb;
end;
$$;
revoke all on function app_private.stage_paper_nudge(uuid, text, uuid, timestamptz) from public, anon, authenticated;

-- ── where the app saw them stop on the way in (signup_stuck, migration 20261225215000) ────────────────────
-- {"screen", "problem", "contact", "no_push"}, each {"label", "at"}. Labels only: the raw detail is what a phone sent us, and
-- a screen code that does not look like one of ours is left out, because the label repeats it. Not there, or it fails = {}.
create or replace function app_private.stage_signup_stuck(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  g jsonb;
begin
  if to_regprocedure('app_private.signup_stuck(uuid)') is null then return '{}'::jsonb; end if;
  execute 'select app_private.signup_stuck($1)' into g using p_user;
  return coalesce((
    select jsonb_object_agg(k.word, jsonb_build_object('label', left(g -> k.key ->> 'label', 90), 'at', g -> k.key ->> 'at'))
      from (values ('screen', 'interview_screen'), ('problem', 'interview_problem'), ('contact', 'contact'), ('no_push', 'reminders')) k(word, key)
     where jsonb_typeof(g -> k.key) = 'object' and coalesce(g -> k.key ->> 'label', '') <> ''
       and app_private.stage_ts(g -> k.key ->> 'at') is not null
       and (k.word <> 'screen' or g -> k.key ->> 'detail' ~ '^[a-z0-9_:]{1,40}$')), '{}'::jsonb);
exception when others then
  raise warning 'stage_signup_stuck(%): %', p_user, sqlerrm;
  return '{}'::jsonb;
end;
$$;
revoke all on function app_private.stage_signup_stuck(uuid) from public, anon, authenticated;

-- ── the sign-up reminder by email (signup_email_nudges, the same migration) ──────────────────────────────
-- → {"told_at", "via": "email"}, or {"tried_at"} when it reached nobody. No result saved = nothing is claimed.
create or replace function app_private.stage_signup_email(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v jsonb;
begin
  if to_regclass('public.signup_email_nudges') is null then return '{}'::jsonb; end if;
  execute $q$
    select case n.result when 'email' then jsonb_build_object('told_at', n.last_at, 'via', 'email')
                         when 'unreached' then jsonb_build_object('tried_at', n.last_at) end
      from public.signup_email_nudges n where n.user_id = $1 $q$ into v using p_user;
  return coalesce(v, '{}'::jsonb);
exception when others then
  raise warning 'stage_signup_email(%): %', p_user, sqlerrm;
  return '{}'::jsonb;
end;
$$;
revoke all on function app_private.stage_signup_email(uuid) from public, anon, authenticated;

-- ── what became of their last booking, once the call fields on the account are empty ─────────────────────
-- A slot nobody confirmed is given up (_shared/callStrikes.ts) and a cancelled one is cleared: the account then looks as if
-- they never booked. Two places know better, and the newer one counts: the call request (loan_access_requests, not made for
-- every booking any more) and the booking log (call_events: booked, moved, team_moved, unconfirmed).
--   {"released_at"}                  they did not confirm, the slot was given up
--   {"cancelled_at", "cancelled_by"} 'them' = on Cal.com or with the Messenger bot, 'us' = our Cancel call button, a new offer…
--   {"booked_at"}                    booked, and gone without a note of who cancelled it (a cancel writes nothing in the log)
--   {}                               no such booking
create or replace function app_private.stage_last_booking(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((
    select case
      when e.recorded_at > coalesce(r.decided_at, r.created_at, '-infinity'::timestamptz) then
        case when e.kind = 'unconfirmed' then jsonb_build_object('released_at', e.recorded_at)
             else jsonb_build_object('booked_at', e.recorded_at) end
      when r.status::text is distinct from 'expired' or r.decided_at is null or r.decided_by = 'cron' then '{}'::jsonb
      when r.decided_by = 'unconfirmed-slot-released' then jsonb_build_object('released_at', r.decided_at)
      else jsonb_build_object('cancelled_at', r.decided_at, 'cancelled_by',
             case when r.decided_by like 'booking-cancelled%' or r.decided_by like 'call-cancelled by the borrower%' then 'them' else 'us' end) end
      from (select 1) one
      left join lateral (select * from public.loan_access_requests x where x.user_id = p_user and x.kind = 'call' order by x.created_at desc limit 1) r on true
      left join lateral (select * from public.call_events x where x.user_id = p_user order by x.recorded_at desc limit 1) e on true), '{}'::jsonb);
$$;
revoke all on function app_private.stage_last_booking(uuid) from public, anon, authenticated;

-- ── their call, from the account's own call fields. null = no call was ever booked ───────────────────
create or replace function app_private.stage_call(u public.users)
returns jsonb
language sql
stable
set search_path to ''
as $$
  select case
    when u.video_call_starts_at is null and u.video_call_outcome is null then null
    when u.video_call_starts_at > now() - interval '1 hour' then
      jsonb_build_object('blocker', 'call_booked', 'whose', 'nobody',
        'since', coalesce(u.video_call_scheduled_at, u.video_call_starts_at), 'call_at', u.video_call_starts_at,
        'confirmed', u.video_call_confirmed_at is not null)
    when u.video_call_outcome = 'attended' then
      jsonb_build_object('blocker', 'call_done_no_decision', 'whose', 'us',
        'since', coalesce(u.video_call_outcome_at, u.video_call_starts_at), 'call_at', u.video_call_starts_at)
    when u.video_call_outcome = 'no_show' then
      jsonb_build_object('blocker', 'call_missed', 'whose', 'them',
        'since', coalesce(u.video_call_outcome_at, u.video_call_starts_at), 'call_at', u.video_call_starts_at)
    else
      jsonb_build_object('blocker', 'call_no_outcome', 'whose', 'us', 'since', u.video_call_starts_at,
        'call_at', u.video_call_starts_at)
  end;
$$;
revoke all on function app_private.stage_call(public.users) from public, anon, authenticated;

-- ── THE ONE ANSWER ──────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.person_stage(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  u public.users;
  s public.pre_screenings;
  l public.loans;
  lo public.loans;
  lx public.loans;
  d public.loan_request_drafts;
  k public.proof_requests;
  ii public.intake_interviews;
  v_access text;
  v_stage text;
  v_whose text;
  v_blocker text;
  v_since timestamptz;
  v_detail jsonb := '{}'::jsonb;
  v_told timestamptz;
  v_via text;
  v_reach jsonb;
  v_contact boolean;
  v_papers jsonb;
  v_missing jsonb := '[]'::jsonb;
  v_ours jsonb := '[]'::jsonb;
  v_hold text;
  v_locked boolean := false;
  v_call jsonb;
  v_loop jsonb;
  v_asked timestamptz;
  v_answered boolean;
  v_link_open boolean := false;
  v_link_answered boolean := false;
  v_total integer;
  v_done integer;
  v_next_id text;
  v_next_kind text;
  v_seen timestamptz;
  v_market text;
  v_closed boolean;
  v_unread boolean := false;
  v_reading jsonb := '[]'::jsonb;
  v_decided timestamptz;
  v_after text;
  v_part text;
  v_first timestamptz;
  v_booking jsonb;
  v_nudge jsonb := '{}'::jsonb;
  v_app jsonb := '{}'::jsonb;
  v_last timestamptz;
  v_cannot jsonb;
  v_call_waits boolean := false;
begin
  select * into u from public.users x where x.id = p_user_id;
  if not found then return null; end if;
  v_access := coalesce(u.loan_access_status::text, 'none');
  v_market := coalesce(u.market, 'PH');
  v_reach := app_private.person_reach(u);
  -- the app's own test for "contact step done" (authSlice hasVerifiedContact): Messenger or WhatsApp confirmed
  v_contact := u.messenger_verified_at is not null or u.whatsapp_verified_at is not null;

  select * into s from public.pre_screenings x
   where x.user_id = u.id order by (x.status <> 'open') desc, x.created_at desc limit 1;
  select * into d from public.loan_request_drafts x
   where x.user_id = u.id and x.sent_at is null
     and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.created_at >= x.updated_at);
  -- the newest proof link, as the Requests page takes it. After 30 days it is forgotten, except an answer nobody has looked
  -- at: that one never goes away by itself.
  select * into k from public.proof_requests x where x.user_id = u.id order by x.created_at desc limit 1;
  if k.created_at < now() - interval '30 days'
     and not (k.status = 'submitted' and k.submitted_at is not null and (k.reviewed_at is null or k.submitted_at > k.reviewed_at)) then
    k := null;
  end if;
  v_link_open := k.id is not null and k.status = 'open' and k.expires_at > now();
  v_link_answered := k.id is not null and k.submitted_at is not null
     and (k.status = 'submitted'
          or (k.status = 'reviewed' and jsonb_typeof(k.items) = 'array' and k.items @> '[{"id": "applicant_ask"}]'));

  -- sent back and nobody has looked since. "Ask again" leaves reviewed_at on the link, so a second answer is newer than it.
  v_unread := k.id is not null and k.status = 'submitted' and (k.reviewed_at is null or k.submitted_at > k.reviewed_at);

  -- the last thing they did that we can see
  v_seen := greatest(
    (select max(a.last_sign_in_at) from auth.users a where a.id = u.id),
    (select max(g.last_seen_at) from public.auth_ip_log g where g.user_id = u.id),
    (select max(e.occurred_at) from public.messenger_contact_events e
      where e.kind = 'message' and (e.user_id = u.id or (u.messenger_psid is not null and e.contact_id = u.messenger_psid))),
    (select max(i.created_at) from public.income_documents i where i.user_id = u.id),
    (select max(n.created_at) from public.loans n where n.borrower_user_id = u.id),
    s.draft_at, s.sent_at, s.created_at, d.updated_at, k.opened_at, k.submitted_at,
    u.about_you_at, u.household_pledge_at, u.messenger_verified_at, u.created_at);

  -- 1. A loan is out: nothing on the way to a loan is stuck, unless they also have a request waiting (it is still on the
  --    board or held, and somebody has to fund it or take it off). An old form they never sent does not count: they
  --    cannot borrow again until this loan is repaid.
  v_closed := u.blocked_for_good_at is not null or u.account_status::text <> 'active' or v_access = 'rejected' or u.ghosted_at is not null;
  select * into l from public.loans x
   where x.borrower_user_id = u.id and x.loan_status::text = 'Requested' and x.funded_at is null
     and not coalesce(x.is_test, false)
     -- after 7 days it has run out, except while Moodeng is paying it out (Indonesia)
     and (x.created_at > now() - interval '7 days' or x.on_hold_reason = 'id_payout_in_progress')
   order by x.created_at desc limit 1;
  select * into lo from public.loans x
   where x.borrower_user_id = u.id and x.funded_at is not null and x.repaid_at is null and x.refunded_at is null
     and x.repayment_status::text is distinct from 'Paid' and not coalesce(x.is_test, false)
   order by x.created_at desc limit 1;
  -- their last request when it ran out and nothing came after it
  if l.id is null and lo.id is null then
    select * into lx from public.loans x
     where x.borrower_user_id = u.id and x.loan_status::text = 'Requested' and x.funded_at is null and not coalesce(x.is_test, false)
       and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.created_at > x.created_at and not coalesce(n.is_test, false))
     order by x.created_at desc limit 1;
  end if;
  -- A call that still waits for somebody comes before a request that ran out. For someone approved, only a call after that
  -- request counts: the one they were approved on is history.
  if lx.id is not null then
    v_call := app_private.stage_call(u);
    v_call_waits := v_call is not null and (v_access <> 'approved'
      or (v_call ->> 'blocker' in ('call_booked', 'call_no_outcome') and u.video_call_starts_at > lx.created_at));
  end if;
  -- the team's last yes or no, and when: an answer to a question asked after it still waits for us. A loan funded later
  -- settles what was asked before it, so for someone approved the newest funding counts as the decision.
  v_after := case when v_access = 'rejected' then 'rejected' when u.ghosted_at is not null then 'ghosted'
                  when v_access = 'approved' then 'approved' else s.team_decision end;
  v_decided := case v_after
    when 'rejected' then (select max(e.created_at) from public.state_events e where e.user_id = u.id and e.kind = 'loan_access' and e.to_state = 'rejected')
    when 'ghosted' then u.ghosted_at
    when 'approved' then greatest(coalesce(u.loan_access_approved_at,
      (select max(e.created_at) from public.state_events e where e.user_id = u.id and e.kind = 'loan_access' and e.to_state = 'approved')),
      (select max(n.funded_at) from public.loans n where n.borrower_user_id = u.id and not coalesce(n.is_test, false)))
    else coalesce(s.team_decided_at, s.team_rejected_at) end;
  if lo.id is not null and (l.id is null or v_closed) then
    v_stage := 'active'; v_whose := 'nobody'; v_blocker := 'repaying'; v_since := lo.funded_at;
    v_detail := jsonb_build_object('amount', lo.loan_amount, 'due_date', lo.due_date);

  -- 2. Closed.
  elsif u.blocked_for_good_at is not null or u.account_status::text <> 'active' then
    v_stage := 'closed'; v_whose := 'nobody'; v_blocker := 'blocked';
    v_since := coalesce(u.blocked_for_good_at,
      (select max(e.created_at) from public.state_events e where e.user_id = u.id and e.kind = 'account'));
  -- 2b. They answered a link the team made after its last yes or no, and nobody has looked: our move, whatever came
  --     before. A "Papers rule" link belongs to a request (the hold reads it) and goes with it.
  elsif v_unread and (l.id is null or v_closed) and k.created_at > v_decided and k.created_by is distinct from 'Papers rule'
        and (v_market <> 'ID' or v_access = 'approved') then
    v_stage := 'decision'; v_whose := 'us'; v_blocker := 'answer_not_read'; v_since := k.submitted_at;
    v_detail := jsonb_strip_nulls(jsonb_build_object('answered_at', k.submitted_at, 'asked_at', coalesce(k.sent_at, k.created_at),
      'asked_by', k.created_by, 'after', v_after, 'decided_at', v_decided,
      'call_at', case when u.video_call_starts_at > now() then u.video_call_starts_at end));
    if v_after = 'good' and u.video_call_starts_at is null then
      v_detail := v_detail || app_private.stage_last_booking(u.id);
    end if;
  elsif v_access = 'rejected' then
    v_stage := 'closed'; v_whose := 'nobody'; v_blocker := 'rejected';
    v_since := (select max(e.created_at) from public.state_events e
                 where e.user_id = u.id and e.kind = 'loan_access' and e.to_state = 'rejected');
    v_detail := jsonb_strip_nulls(jsonb_build_object('reason', u.loan_access_reject_reason, 'retry_at', u.loan_access_retry_at));
  elsif u.ghosted_at is not null then
    v_stage := 'closed'; v_whose := 'nobody'; v_blocker := 'ghosted'; v_since := u.ghosted_at;

  else
    if l.id is not null then
      -- 3. A request they sent. Held = on_hold_since is set, as the board reads it. A reason left with no "since" is
      --    only a mark: 'rebooked' = back on the board after a missed call, held again if they cancel.
      v_hold := case when l.on_hold_since is not null then coalesce(nullif(btrim(l.on_hold_reason), ''), 'unknown') end;
      v_detail := jsonb_strip_nulls(jsonb_build_object('request_id', l.id, 'amount', l.loan_amount, 'hold', v_hold, 'sent_at', l.created_at,
        'mark', case when l.on_hold_since is null then nullif(btrim(l.on_hold_reason), '') end,
        'loan_out', case when lo.id is not null then jsonb_build_object('amount', lo.loan_amount, 'funded_at', lo.funded_at, 'due_date', lo.due_date) end));
      if l.on_hold_reason = 'id_payout_in_progress' then
        -- written with no "since", and still not waiting for a lender: record_loan_payment refuses them
        v_stage := 'team_check'; v_whose := 'us'; v_blocker := 'team_check_id_payout_in_progress'; v_since := coalesce(l.on_hold_since, l.created_at);
      elsif v_hold in ('awaiting_call', 'no_show') then
        -- the request waits for a call: "since" is the day the request was held, the call facts say who moves
        v_call := app_private.stage_call(u);
        v_stage := 'call'; v_since := l.on_hold_since;
        v_blocker := coalesce(v_call ->> 'blocker', 'call_not_booked');
        v_whose := coalesce(v_call ->> 'whose', 'them');
        if v_call is not null then
          v_detail := v_detail || jsonb_strip_nulls(jsonb_build_object('call_at', v_call -> 'call_at', 'confirmed', v_call -> 'confirmed'));
        else
          v_booking := app_private.stage_last_booking(u.id);
          v_detail := v_detail || v_booking;
          if v_booking ? 'released_at' then v_blocker := 'call_slot_released'; end if;
        end if;
      elsif v_hold is null and v_access <> 'approved' then
        v_stage := 'team_check'; v_whose := 'us'; v_blocker := 'team_check_not_approved'; v_since := l.created_at;
      elsif v_hold is null then
        v_stage := 'board'; v_whose := 'us'; v_blocker := 'not_funded'; v_since := l.created_at;
        if v_detail ->> 'mark' = 'rebooked' and u.video_call_starts_at > now() then
          v_detail := v_detail || jsonb_build_object('call_at', u.video_call_starts_at);
        end if;
      elsif v_hold = 'awaiting_proof' then
        -- an old answer that a later yes or a later loan settled is not about this request
        if v_unread and k.created_at <= v_decided and k.created_at < l.created_at then
          k := null; v_unread := false;
        end if;
        v_papers := app_private.stage_papers(u.id, l.reason, v_market);
        v_missing := coalesce(v_papers -> 'missing', '[]'::jsonb);
        v_ours := coalesce(v_papers -> 'ours', '[]'::jsonb);
        v_reading := coalesce(v_papers -> 'reading', '[]'::jsonb);
        v_cannot := app_private.stage_cannot_get(u.id,
          case when jsonb_array_length(v_missing) > 0 then v_papers -> 'papers' when k.status = 'open' then k.items end,
          case when k.status = 'open' then k.sent_at end);
        v_detail := v_detail || jsonb_build_object('missing', v_missing, 'waiting_on_us', v_ours, 'reading', v_reading) || v_cannot;
        if (jsonb_array_length(v_missing) > 0 or (k.id is not null and k.status = 'open'))
           and not v_unread
           and jsonb_array_length(v_ours) = 0 then
          v_stage := 'papers'; v_whose := 'them';
          v_locked := exists (
              select 1 from (select i.decision, i.verdict, i.resend_reason from public.income_documents i
                              where i.user_id = u.id order by i.created_at desc limit 1) n
               where n.decision is null and n.verdict = 'resend' and n.resend_reason = 'password_protected')
            or (k.id is not null and app_private.link_pdf_waits(k.id) is not null);
          v_blocker := case when v_locked then 'locked_pdf'
                            when coalesce((v_papers ->> 'question')::boolean, false) then 'paper_question_open'
                            else 'paper_missing' end;
          v_since := case when k.id is not null and k.status = 'open' then coalesce(k.sent_at, k.created_at)
                          else coalesce(l.on_hold_since, l.created_at) end;
          if coalesce((v_cannot ->> 'cannot_get_all')::boolean, false) then
            -- nothing left that they can send: a person of the team says what now
            v_whose := 'us'; v_blocker := 'paper_cannot_get'; v_since := app_private.stage_ts(v_cannot ->> 'cannot_get_at');
          end if;
        elsif jsonb_array_length(v_reading) > 0 and jsonb_array_length(v_ours) = 0 then
          -- our AI is reading it now (3 minutes at most, then it waits for a person)
          v_stage := 'papers'; v_whose := 'system'; v_blocker := 'paper_reading';
          v_since := coalesce(case when v_unread then k.submitted_at end, l.on_hold_since, l.created_at);
        else
          v_stage := 'team_check'; v_whose := 'us'; v_blocker := 'team_check_papers';
          v_since := case when v_unread then k.submitted_at else coalesce(l.on_hold_since, l.created_at) end;
          if v_unread then
            v_detail := v_detail || jsonb_build_object('answered_at', k.submitted_at);
          end if;
        end if;
        if k.id is not null then
          v_told := greatest(k.sent_at, k.reminded_at);
          v_via := nullif(array_to_string(k.sent_via, '+'), '');
          v_detail := v_detail || jsonb_build_object('asked_at', coalesce(k.sent_at, k.created_at), 'opened', k.opened_at is not null,
                                                     'reminded', k.reminded_at is not null);
        end if;
      else
        -- every other hold, known or new: held, and it says which one. Never "on the board".
        v_stage := 'team_check';
        v_whose := case when v_hold = 'not_sent' then 'system' else 'us' end;
        v_blocker := 'team_check_' || case when v_hold = 'team_check' then 'betting' else v_hold end;
        v_since := l.on_hold_since;
      end if;

    elsif lx.id is not null and d.user_id is null and not v_call_waits and (v_access = 'approved' or s.id is null) then
      -- 3b. Their request ran out after 7 days and nothing came after it: no new request, no new form, no call. How long
      --     ago is for the list to judge.
      v_stage := 'form'; v_whose := 'them'; v_blocker := 'request_expired'; v_since := lx.created_at + interval '7 days';
      v_detail := jsonb_strip_nulls(jsonb_build_object('amount', lx.loan_amount, 'sent_at', lx.created_at,
        'held_for', case when lx.on_hold_since is not null then coalesce(nullif(btrim(lx.on_hold_reason), ''), 'unknown') end));

    elsif lx.id is not null and d.user_id is null and v_call_waits and v_access = 'approved' then
      -- 3c. Approved, the request ran out, and the call it waited for is booked or nobody marked how it went.
      v_stage := 'call'; v_blocker := v_call ->> 'blocker'; v_whose := v_call ->> 'whose';
      v_since := (v_call ->> 'since')::timestamptz;
      v_detail := jsonb_strip_nulls(jsonb_build_object('call_at', v_call -> 'call_at', 'confirmed', v_call -> 'confirmed'));

    elsif v_access = 'approved' then
      -- 4. Approved, nothing sent.
      if d.user_id is not null then
        v_detail := jsonb_build_object('amount', d.amount, 'stopped_at', d.stopped_at, 'form_opened_at', d.started_at);
        v_since := d.updated_at;
        v_papers := app_private.stage_papers(u.id, d.reason, v_market);
        v_missing := coalesce(v_papers -> 'missing', '[]'::jsonb);
        v_ours := coalesce(v_papers -> 'blocks', '[]'::jsonb);
        v_reading := coalesce(v_papers -> 'reading', '[]'::jsonb);
        if jsonb_array_length(v_missing) > 0 then
          v_stage := 'papers'; v_whose := 'them';
          v_locked := exists (
              select 1 from (select i.decision, i.verdict, i.resend_reason from public.income_documents i
                              where i.user_id = u.id order by i.created_at desc limit 1) n
               where n.decision is null and n.verdict = 'resend' and n.resend_reason = 'password_protected');
          v_blocker := case when v_locked then 'locked_pdf'
                            when coalesce((v_papers ->> 'question')::boolean, false) then 'paper_question_open'
                            else 'paper_missing' end;
          v_cannot := app_private.stage_cannot_get(u.id, v_papers -> 'papers');
          v_detail := v_detail || jsonb_build_object('missing', v_missing, 'waiting_on_us', v_ours) || v_cannot;
          if coalesce((v_cannot ->> 'cannot_get_all')::boolean, false) then
            v_whose := 'us'; v_blocker := 'paper_cannot_get'; v_since := app_private.stage_ts(v_cannot ->> 'cannot_get_at');
          end if;
        elsif jsonb_array_length(v_reading) > 0 then
          v_stage := 'papers'; v_whose := 'system'; v_blocker := 'paper_reading';
          v_detail := v_detail || jsonb_build_object('reading', v_reading);
        -- Papers a person still has to look at do not stop them: the form sends, and the request is held for our look.
        -- Our move only when the form really refuses (proof guard off).
        elsif jsonb_array_length(v_ours) > 0 then
          v_stage := 'papers'; v_whose := 'us'; v_blocker := 'paper_team_check';
          v_detail := v_detail || jsonb_build_object('missing', v_missing, 'waiting_on_us', v_ours);
        else
          v_stage := 'form'; v_whose := 'them';
          v_blocker := case when coalesce(d.amount, 0) < 1 then 'form_no_amount'
                            else 'form_stopped_at_' || coalesce(nullif(d.stopped_at, ''), 'unknown') end;
        end if;
        v_nudge := app_private.stage_paper_nudge(u.id, 'draft', null, d.started_at);
      elsif exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.funded_at is not null) then
        v_stage := 'active'; v_whose := 'nobody'; v_blocker := 'no_open_loan';
        v_since := (select max(coalesce(n.repaid_at, n.funded_at)) from public.loans n
                     where n.borrower_user_id = u.id and n.funded_at is not null);
      else
        v_stage := 'form'; v_whose := 'them'; v_blocker := 'form_not_opened';
        v_since := coalesce(u.loan_access_approved_at, (select max(e.created_at) from public.state_events e
                     where e.user_id = u.id and e.kind = 'loan_access' and e.to_state = 'approved'));
        v_detail := jsonb_build_object('id_check', coalesce(u.is_didit = 'ACTIVE', false));
      end if;

    elsif v_market = 'ID' then
      -- The Indonesia track has its own steps (docs/INDONESIA_TRACK.md): not judged here.
      v_stage := 'signup'; v_whose := 'nobody'; v_blocker := 'other_market'; v_since := u.created_at;

    else
      -- 5. Not approved yet: the way in.
      v_call := app_private.stage_call(u);
      if s.id is not null and s.team_decision = 'not_fit' then
        v_stage := 'closed'; v_whose := 'nobody'; v_blocker := 'not_fit'; v_since := coalesce(s.team_decided_at, s.team_rejected_at);

      elsif v_call is not null and (s.id is null or s.team_decision = 'good' or not coalesce(u.prescreen_path, false)) then
        v_stage := 'call'; v_blocker := v_call ->> 'blocker'; v_whose := v_call ->> 'whose';
        v_since := (v_call ->> 'since')::timestamptz;
        v_detail := jsonb_strip_nulls(jsonb_build_object('call_at', v_call -> 'call_at', 'confirmed', v_call -> 'confirmed'));

      elsif s.id is not null and s.team_decision = 'good' then
        v_stage := 'book_call'; v_whose := 'them'; v_blocker := 'call_not_booked'; v_since := s.team_decided_at;
        v_told := greatest(case when s.good_sms_result = 'sent' then s.good_sms_at end,
                           case when coalesce(s.book_nudge_result, '') not in ('', 'unreached') then s.book_nudged_at end);
        v_via := case when v_told is null then null
                      when v_told = s.book_nudged_at then s.book_nudge_result else 'text' end;
        v_booking := app_private.stage_last_booking(u.id);
        v_detail := jsonb_build_object('reminders', coalesce(s.book_nudges, 0), 'good_at', s.team_decided_at) || v_booking;
        if v_booking ? 'released_at' then
          v_blocker := 'call_slot_released';
          v_since := greatest(app_private.stage_ts(v_booking ->> 'released_at'), s.team_decided_at);
        elsif v_booking ? 'cancelled_at' then
          v_since := greatest(app_private.stage_ts(v_booking ->> 'cancelled_at'), s.team_decided_at);
        end if;
        if v_told is null and s.book_nudged_at is not null then
          v_detail := v_detail || jsonb_build_object('tried_at', s.book_nudged_at);
        end if;

      elsif s.id is not null and s.status = 'sent' then
        v_stage := 'grading'; v_whose := 'system'; v_blocker := 'ai_not_graded'; v_since := s.sent_at;
        v_detail := jsonb_build_object('too_long', s.sent_at < now() - interval '15 minutes', 'tries', coalesce(s.ai_retries, 0));

      elsif s.id is not null and s.status = 'failed' then
        v_stage := 'grading'; v_blocker := 'ai_grade_failed'; v_since := s.sent_at;
        v_whose := case when coalesce(s.ai_retries, 0) >= 3 then 'us' else 'system' end;
        v_detail := jsonb_build_object('tries', coalesce(s.ai_retries, 0));

      elsif s.id is not null and s.status <> 'open' then
        -- graded, nobody said yes or no
        v_loop := case when jsonb_typeof(s.asks -> '_loop') = 'object' then s.asks -> '_loop' else '{}'::jsonb end;
        v_asked := s.followup_sent_at;
        -- the same "did they answer" as New applicants (newApplicants.ts standingOf)
        v_answered := coalesce(v_loop ->> 'stopped', '') <> ''
          or coalesce(app_private.stage_ts(v_loop ->> 'thanked_for') = v_asked, false)
          or coalesce(app_private.stage_ts(v_loop ->> 'evaluated_through') >= v_asked, false)
          or coalesce(app_private.stage_ts(case when jsonb_typeof(s.asks -> '_followups') = 'array'
                                                then s.asks -> '_followups' -> -1 ->> 'at' end) >= v_asked, false);
        v_detail := jsonb_strip_nulls(jsonb_build_object(
          'flags', case when jsonb_typeof(s.auto_check -> 'flags') = 'array' and jsonb_array_length(s.auto_check -> 'flags') > 0 then s.auto_check -> 'flags' end,
          'holds', case when jsonb_typeof(s.intake_result -> 'holds') = 'array' and jsonb_array_length(s.intake_result -> 'holds') > 0 then s.intake_result -> 'holds' end,
          'stopped', nullif(v_loop ->> 'stopped', '')));
        -- When the team could first decide. Every full re-grade writes graded_at again, so graded_at alone restarts the wait:
        -- no failed try and graded over an hour after it was sent = a re-grade, the first grade came within minutes.
        v_first := case when coalesce(s.ai_retries, 0) = 0 and s.ai_retried_at is null and s.graded_at > s.sent_at + interval '1 hour' then s.sent_at
                        else greatest(least(coalesce(s.graded_at, s.sent_at), s.team_reminded_at), s.sent_at) end;
        if v_link_open then
          v_stage := 'asked'; v_whose := 'them'; v_blocker := 'team_question_open';
          v_since := coalesce(k.sent_at, k.created_at);
          v_told := greatest(k.sent_at, k.reminded_at);
          v_via := nullif(array_to_string(k.sent_via, '+'), '');
          v_detail := v_detail || jsonb_build_object('asked_at', v_since, 'opened', k.opened_at is not null,
            'reminded', k.reminded_at is not null, 'asked_by', k.created_by,
            'things', jsonb_array_length(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end))
            || app_private.stage_cannot_get(u.id, k.items, k.sent_at);
          if coalesce((v_detail ->> 'cannot_get_all')::boolean, false) then
            v_whose := 'us'; v_blocker := 'paper_cannot_get'; v_since := app_private.stage_ts(v_detail ->> 'cannot_get_at');
          end if;
          v_nudge := app_private.stage_paper_nudge(u.id, 'link', k.id, k.created_at);
        elsif v_link_answered and k.submitted_at >= v_first then
          v_stage := 'decision'; v_whose := 'us'; v_blocker := 'team_decision'; v_since := k.submitted_at;
          v_detail := v_detail || jsonb_build_object('answered_at', k.submitted_at);
        elsif v_asked is not null and not v_answered and v_asked > now() - interval '3 days' then
          v_stage := 'asked'; v_whose := 'them'; v_blocker := 'ai_question_open'; v_since := v_asked;
          v_told := greatest(v_asked, s.followup_nudged_at); v_via := 'Messenger';
          v_detail := v_detail || jsonb_build_object('asked_at', v_asked, 'reminded', s.followup_nudged_at is not null,
            'questions', jsonb_array_length(case when jsonb_typeof(s.followup_questions) = 'array' then s.followup_questions else '[]'::jsonb end));
        else
          v_stage := 'decision'; v_whose := 'us'; v_blocker := 'team_decision';
          v_since := greatest(v_first,
                              case when v_asked is not null and not v_answered then v_asked + interval '3 days' end,
                              case when v_asked is not null and v_answered
                                   then coalesce(app_private.stage_ts(v_loop ->> 'evaluated_through'), v_asked) end);
          if v_asked is not null then
            v_detail := v_detail || jsonb_build_object('asked_at', v_asked, 'answered', v_answered);
          end if;
        end if;

      elsif s.id is not null then
        -- interview opened, not sent
        v_stage := 'interview_open'; v_whose := 'them'; v_since := s.created_at;
        select * into ii from public.intake_interviews x where x.pre_screening_id = s.id;
        v_seen := greatest(v_seen, ii.updated_at);
        select count(*), count(*) filter (where coalesce(s.draft_answers ? q.id, false)),
               (array_agg(q.id order by q.o) filter (where not coalesce(s.draft_answers ? q.id, false)))[1],
               (array_agg(q.kind order by q.o) filter (where not coalesce(s.draft_answers ? q.id, false)))[1]
          into v_total, v_done, v_next_id, v_next_kind
          from (select coalesce(e ->> 'id', e ->> 'q') as id,
                       case when coalesce(e ->> 'id', e ->> 'q') = 'intro' then 'video' else coalesce(e ->> 'kind', e ->> 'type', 'text') end as kind, o
                  from jsonb_array_elements(case when jsonb_typeof(s.questions) = 'array' then s.questions else '[]'::jsonb end)
                       with ordinality t(e, o)) q
         where q.id is not null;
        -- The money questions and the talk after them come BEFORE the last question, 'medical' (src/app/screen/page.tsx).
        if s.intake_flow and s.intake is null and ii.finished_at is null and (v_next_id is null or v_next_kind = 'medical') then
          v_part := case when ii.pre_screening_id is null then 'money' else 'interview' end;
          v_next_id := null; v_next_kind := null;
        end if;
        v_blocker := case
          when coalesce(v_done, 0) = 0 and s.draft_at is null then 'nothing_answered'
          when v_next_id is not null and v_next_kind = 'video' then 'videos_left'
          when v_next_id is not null and v_next_kind in ('photo', 'doc') then 'papers_left'
          when v_next_id is not null then 'questions_left'
          when v_part is not null then 'questions_left'
          else 'not_sent' end;
        v_detail := jsonb_strip_nulls(jsonb_build_object(
          'answered', coalesce(v_done, 0), 'total', coalesce(v_total, 0), 'next', v_next_id, 'next_kind', v_next_kind,
          'part', coalesce(v_part, case when v_next_id is not null then 'questions' else 'send' end),
          'last_answer_at', greatest(s.draft_at, ii.updated_at)));
        v_told := greatest(
          case when s.intake_remind_result = 'sent' then s.intake_reminded_at end,
          (select max(n.sent_at) from public.signup_no_papers_steps n where n.user_id = u.id and n.voided_at is null),
          case when coalesce(u.prescreen_start_nudge_result, '') not in ('', 'unreached') and u.prescreen_start_nudged_at > s.created_at
               then u.prescreen_start_nudged_at end);
        v_via := case when v_told is null then null
                      when v_told = u.prescreen_start_nudged_at then u.prescreen_start_nudge_result
                      when v_told = s.intake_reminded_at then 'Messenger'
                      else (select nullif(array_to_string(n.ways, '+'), '') from public.signup_no_papers_steps n
                             where n.user_id = u.id and n.voided_at is null and n.sent_at = v_told limit 1) end;
        if v_told is null and u.prescreen_start_nudge_result = 'unreached' and u.prescreen_start_nudged_at > s.created_at then
          v_detail := v_detail || jsonb_build_object('tried_at', u.prescreen_start_nudged_at);
        end if;
        -- Our interview told them "not yet" and a day to come back: nothing is expected from them before it.
        if ii.not_now_until > (now() at time zone 'Asia/Manila')::date then
          v_stage := 'closed'; v_whose := 'nobody'; v_blocker := 'not_yet'; v_since := coalesce(ii.finished_at, ii.updated_at);
          v_detail := jsonb_build_object('retry_on', ii.not_now_until);
        end if;

      elsif v_contact and not coalesce(u.prescreen_path, false) then
        -- not on the interview path (they did not come in by a /screen link): the app tells them to book the call
        v_stage := 'book_call'; v_whose := 'them'; v_blocker := 'call_not_booked';
        v_since := coalesce(least(u.messenger_verified_at, u.whatsapp_verified_at), u.created_at);
        v_booking := app_private.stage_last_booking(u.id);
        v_detail := jsonb_build_object('old_path', true, 'connected_at', v_since) || v_booking;
        if v_booking ? 'released_at' then
          v_blocker := 'call_slot_released'; v_since := app_private.stage_ts(v_booking ->> 'released_at');
        elsif v_booking ? 'cancelled_at' then
          v_since := greatest(app_private.stage_ts(v_booking ->> 'cancelled_at'), v_since);
        end if;

      elsif v_contact then
        v_stage := 'interview_start'; v_whose := 'them'; v_blocker := 'not_started';
        v_since := coalesce(least(u.messenger_verified_at, u.whatsapp_verified_at), u.created_at);
        v_told := case when coalesce(u.prescreen_start_nudge_result, '') not in ('', 'unreached') then u.prescreen_start_nudged_at end;
        v_via := case when v_told is not null then u.prescreen_start_nudge_result end;
        v_detail := jsonb_build_object('reminders', coalesce(u.prescreen_start_nudges, 0));
        if v_told is null and u.prescreen_start_nudged_at is not null then
          v_detail := v_detail || jsonb_build_object('tried_at', u.prescreen_start_nudged_at);
        end if;

      -- A code asked for = they stand at the Messenger step, also when the first questions are empty: the app let people
      -- past them, and before Nov 25 and Dec 2, 2026 they did not exist.
      elsif (u.about_you_at is not null and u.household_pledge_at is not null)
            or u.messenger_stuck_alerted_at is not null or exists (select 1 from public.contact_verification_codes c where c.user_id = u.id) then
        v_stage := 'contact'; v_whose := 'them'; v_blocker := 'no_contact';
        -- old codes are cleared away; our alert about a code they did not finish says they asked before it
        v_first := least((select min(c.created_at) from public.contact_verification_codes c where c.user_id = u.id), u.messenger_stuck_alerted_at);
        v_since := case when u.about_you_at is not null and u.household_pledge_at is not null
                        then greatest(u.about_you_at, u.household_pledge_at) else v_first end;
        v_detail := jsonb_strip_nulls(jsonb_build_object('skipped', u.contact_step_skipped_at is not null, 'tried_messenger', v_first is not null,
          'questions_open', case when u.about_you_at is null or u.household_pledge_at is null then true end,
          'help_at', case when u.messenger_stuck_alerted_at >= u.created_at then u.messenger_stuck_alerted_at end));
        v_nudge := app_private.stage_signup_email(u.id);
        if u.prescreen_start_nudged_at is not null then
          v_detail := v_detail || jsonb_build_object('tried_at', u.prescreen_start_nudged_at);
        end if;

      else
        v_stage := 'signup'; v_whose := 'them'; v_blocker := 'first_questions'; v_since := u.created_at;
        -- the household promise is asked since Dec 2, 2026: nothing is said about it for people from before
        v_detail := jsonb_strip_nulls(jsonb_build_object('about_you', u.about_you_at is not null,
          'household', case when u.created_at >= '2026-12-03 00:00+00' or u.household_pledge_at is not null then u.household_pledge_at is not null end,
          'help_at', case when u.messenger_stuck_alerted_at >= u.created_at then u.messenger_stuck_alerted_at end));
        v_nudge := app_private.stage_signup_email(u.id);
        if u.prescreen_start_nudged_at is not null then
          v_detail := v_detail || jsonb_build_object('tried_at', u.prescreen_start_nudged_at);
        end if;
      end if;
    end if;
  end if;

  -- a request that ran out and is not what they are stuck on now: still worth a word
  if lx.id is not null and v_blocker <> 'request_expired' and v_stage not in ('active', 'closed') and lx.created_at > now() - interval '52 days' then
    v_detail := v_detail || jsonb_build_object('ran_out_at', lx.created_at + interval '7 days');
  end if;

  -- a reminder about papers, or the sign-up email, that reached them after the last one we know of, or one that reached nobody
  if v_nudge ? 'told_at' and app_private.stage_ts(v_nudge ->> 'told_at') > coalesce(v_told, '-infinity'::timestamptz) then
    v_told := app_private.stage_ts(v_nudge ->> 'told_at'); v_via := v_nudge ->> 'via';
    v_detail := v_detail || jsonb_build_object('reminded', true);
  elsif v_nudge ? 'tried_at' then
    v_detail := v_detail || jsonb_build_object('tried_at', v_nudge -> 'tried_at');
  end if;

  -- where the app itself saw them stop: better than what we can work out from the answers
  if v_stage in ('signup', 'contact', 'interview_start', 'interview_open', 'book_call') then
    v_app := app_private.stage_signup_stuck(u.id);
    v_last := coalesce(app_private.stage_ts(v_detail ->> 'last_answer_at'), '-infinity'::timestamptz);
    if v_stage in ('signup', 'contact') and u.messenger_verified_at is null and v_app ? 'contact' then
      v_detail := v_detail || jsonb_build_object('contact_stuck', v_app -> 'contact' -> 'label', 'contact_stuck_at', v_app -> 'contact' -> 'at');
    end if;
    -- An answer saved long after the screen was noted = they moved on and the newer note never came: not used.
    if v_stage in ('interview_start', 'interview_open') and v_app ? 'screen'
       and app_private.stage_ts(v_app -> 'screen' ->> 'at') > v_last - interval '1 hour' then
      v_detail := v_detail || jsonb_build_object('stuck_at', v_app -> 'screen' -> 'label', 'stuck_since', v_app -> 'screen' -> 'at');
    end if;
    -- A camera or sound problem counts only when nothing came after it.
    if v_stage in ('interview_start', 'interview_open') and v_app ? 'problem'
       and app_private.stage_ts(v_app -> 'problem' ->> 'at')
           >= greatest(v_last, coalesce(app_private.stage_ts(v_app -> 'screen' ->> 'at'), '-infinity'::timestamptz)) then
      v_detail := v_detail || jsonb_build_object('problem', v_app -> 'problem' -> 'label', 'problem_at', v_app -> 'problem' -> 'at');
    end if;
    if v_app ? 'no_push' and not coalesce((v_reach ->> 'push')::boolean, false) then
      v_detail := v_detail || jsonb_build_object('no_push', v_app -> 'no_push' -> 'label');
    end if;
  end if;

  return jsonb_build_object(
    'stage', v_stage,
    'since', v_since,
    'whose', v_whose,
    'blocker', v_blocker,
    'detail', coalesce(v_detail, '{}'::jsonb),
    'reach', v_reach,
    'last_seen_at', v_seen,
    'last_told_at', v_told,
    'last_told_via', case when v_told is not null then v_via end);
end;
$$;
revoke all on function app_private.person_stage(uuid) from public, anon, authenticated;
comment on function app_private.person_stage(uuid) is
  'Where one person stands on the way to a loan: stage, since, whose move, blocker, detail, reach, last seen, last told. Read only. The list of stages and blockers is at the top of migration 20261225219000.';

-- ── a warning of our own check, in OUR words ──────────────────────────────────────────────────────────
-- The saved flag can quote what they typed, a word printed on their paper, an illness or another borrower's username, so it
-- is never shown. Its known start picks one of the phrases below and nothing of the flag itself comes through. Anything about
-- health, and anything not listed here, is "a warning on their page". The starts are written in preScreeningAsk.ts
-- (plainRedFlags, redFlags), heldAsk.ts (FLAG_LABEL), intakeEvaluate.ts (HOLD_LABEL), prescreenV2.ts, statementGambling.ts,
-- gamblingBackup.ts, latePapers.ts, leftOutPhotos.ts, garbledWords.ts, freetimeGambling.ts, linkedAccounts.ts, marketCountry.ts.
create or replace function app_private.stage_flag_words(p_flag text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case when btrim(coalesce(p_flag, '')) = '' then null else coalesce((
    select w.words from (values
      (1, '^name on the document doesn.t match', 'the name on a paper does not match'),
      (2, '^document looks fake or edited', 'a paper looks fake or edited'),
      (3, '^(document tagged as AI-made|proof of income looks made by an AI tool)', 'a paper looks made by an AI tool'),
      (4, '^AI stamp on a paper', 'an AI stamp on a paper, maybe only a photo enhancer'),
      (5, '^Printed words came out wrong', 'words printed wrong on a paper'),
      (6, '^borrowing to repay other loans', 'borrowing to repay other loans'),
      (7, '^money is only allowance', 'only allowance or family support'),
      (8, '^possible mule', 'money that does not fit them'),
      (9, '^payslip from their own business', 'a payslip from their own business'),
      (10, '^doesn.t need a small loan', 'may not need a small loan'),
      (11, '^the AI red-flag check didn.t run', 'our AI check for warnings did not run'),
      (12, '^they sent a PDF with a password', 'a locked PDF our AI has not read'),
      (13, '^a paper they sent after applying has not been read', 'a paper our AI has not read'),
      (14, '^a file they sent on Messenger or the link could not be opened', 'a file we could not open'),
      (15, '^we could not hear their intro video', 'an intro video we could not hear'),
      (16, '^nobody on camera', 'nobody on camera in an answer'),
      (17, '^says they urgently need the loan', 'says they urgently need the loan'),
      (18, '^typed answers in CAPS', 'answers typed in capital letters'),
      (19, '^job photo [^:]{1,12}: skipped', 'a job photo they skipped'),
      (20, '^job photo [^:]{1,12}: (LATE|no ask time)', 'a job photo sent late'),
      (21, '^job photo [^:]{1,12}: photo is older', 'an old job photo'),
      (22, '^job photo [^:]{1,12}: looks made by an AI', 'a job photo that looks made by an AI tool'),
      (23, '^job photo [^:]{1,12}: looks like a photo of a screen', 'a job photo taken of a screen or a printout'),
      (24, '^job photo ', 'a job photo'),
      (25, '^changed the job', 'changed their job answer several times'),
      (26, '^sensitive work', 'work we check by hand'),
      (27, '^OFW: no work permit', 'no work permit checked'),
      (28, '^OFW: work permit', 'a problem with their work permit'),
      (29, '^outside the Philippines and Indonesia', 'may live outside the Philippines and Indonesia'),
      (30, '^linked to ', 'linked to a bad account'),
      (31, '^Betting / game money in their answers', 'betting or game money in their answers'),
      (32, '^(Gambling|Small betting|Betting) in their statement', 'betting in their history'),
      (33, '^(Gambling on|May be betting on|Our backup reader saw)', 'maybe betting on a paper or photo'),
      (34, '^(Gambling check couldn.t|A scanned PDF couldn.t|A locked PDF couldn.t|Our main AI couldn.t read)', 'papers our betting check could not read'),
      (35, '^((A paper|[0-9]+ papers) they sent after applying|(A photo|[0-9]+ photos) they sent during sign-up)', 'papers our betting check could not read'),
      (36, '^Couldn.t check whether they left out a photo', 'maybe a photo they left out'),
      (40, '^income questions: Not sure how they will pay', 'not sure how they will pay it back'),
      (41, '^income questions: Money from family', 'money from family'),
      (42, '^income questions: Family money is not regular', 'family money that is not regular'),
      (43, '^income questions: Money from other relatives', 'money from other relatives'),
      (44, '^income questions: Loan to pay a lending app', 'borrowing to repay other loans'),
      (45, '^income questions: A bill is more than', 'a bill they are months late with'),
      (46, '^income questions: Nothing left after', 'nothing left after rent, bills and debts'),
      (47, '^income questions: Betting', 'betting, by their own answers'),
      (48, '^income questions: Proof could not be read', 'a proof of income we could not read'),
      (49, '^income questions: Some answers are missing', 'income answers that are missing'),
      (50, '^income questions: Said at least twice', 'said far more income than the proof shows'),
      (51, '^income questions: No 30-day', 'no bank or e-wallet history'),
      (52, '^income questions: Tier 1', 'low income, a person decides')) w(o, start, words)
     where regexp_replace(p_flag, '^[^A-Za-z0-9]+', '') ~ w.start
     order by w.o limit 1), 'a warning on their page') end;
$$;
revoke all on function app_private.stage_flag_words(text) from public, anon, authenticated;

-- ── the same answer as one plain sentence for the team ──────────────────────────────────────────────
-- The admin page and the Telegram post show these words as they are.
create or replace function app_private.stage_team_line(p jsonb)
returns text
language plpgsql
stable
set search_path to ''
as $$
declare
  b text := coalesce(p ->> 'blocker', '');
  dt jsonb := coalesce(p -> 'detail', '{}'::jsonb);
  r jsonb := coalesce(p -> 'reach', '{}'::jsonb);
  v_since timestamptz := app_private.stage_ts(p ->> 'since');
  v_ago text := coalesce(app_private.stage_ago(app_private.stage_ts(p ->> 'since')), 'some time');
  v_told timestamptz := app_private.stage_ts(p ->> 'last_told_at');
  v_money text := app_private.stage_money((dt ->> 'amount')::numeric);
  v_req text;
  v_form text;
  v_told_words text;
  v_missing text := app_private.stage_list(dt -> 'missing');
  v_ours text := app_private.stage_list(dt -> 'waiting_on_us');
  v_reading text := app_private.stage_list(dt -> 'reading');
  v_cannot text := app_private.stage_list(dt -> 'cannot_get');
  -- job F: "Stopped at: the photo at work (Dec 24). Camera or microphone not allowed."
  v_app text := concat_ws(' ', (dt ->> 'stuck_at') || coalesce(' (' || app_private.stage_day(app_private.stage_ts(dt ->> 'stuck_since')) || ')', '') || '.',
                               (dt ->> 'problem') || '.');
  v_ask text;
  v_call text := to_char(app_private.stage_ts(dt ->> 'call_at') at time zone 'Asia/Bangkok', 'Mon FMDD, FMHH12:MI AM');
  v_flag text := app_private.stage_flag_words(dt -> 'flags' ->> 0);
  v_push text := coalesce(' ' || (dt ->> 'no_push') || ': better to call them.', '');
  -- the Messenger alert saves only the moment: it may have gone out, reached nobody, or told only the team
  v_help text := 'Messenger help was sent or tried ' || app_private.stage_day(app_private.stage_ts(dt ->> 'help_at')) || '.';
  -- a booking that is gone, who cancelled it when we know
  v_cancel text := case
    when dt ? 'cancelled_at' then case when dt ->> 'cancelled_by' = 'us' then 'we' else 'they' end || ' cancelled their call '
      || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'cancelled_at')), '(day not saved)')
    when dt ? 'booked_at' then 'the call they booked ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'booked_at')), 'before') || ' was cancelled' end;
  -- "Oct 2 (84 days)": the day and how long, never a weekday
  v_since_words text;
  v_no_reach boolean := not (coalesce((r ->> 'push')::boolean, false) or coalesce((r ->> 'messenger')::boolean, false)
    or coalesce((r ->> 'whatsapp')::boolean, false) or coalesce((r ->> 'viber')::boolean, false) or coalesce((r ->> 'telegram')::boolean, false));
  out text;
begin
  v_req := 'Request' || coalesce(' for ' || v_money, '');
  v_since_words := coalesce(app_private.stage_day(v_since) || ' (' || v_ago || ')', 'a day we could not read');
  v_form := 'Loan form' || coalesce(' for ' || v_money, '');
  v_told_words := case
    when v_told is not null then 'Reminded ' || app_private.stage_day(v_told) || coalesce(' (' || replace(p ->> 'last_told_via', '+', ', ') || ')', '') || '.'
    when dt ? 'tried_at' then 'A reminder was tried ' || app_private.stage_day(app_private.stage_ts(dt ->> 'tried_at')) || ', nothing reached them.'
    when v_help is not null then v_help
    when v_no_reach and coalesce((r ->> 'email')::boolean, false) then 'No reminder on record, we only have their email.'
    when v_no_reach then 'No reminder: we have no way to reach them.'
    else 'No reminder on record.' end
    || case when v_help is not null and (v_told is not null or dt ? 'tried_at') then ' ' || v_help else '' end || v_push;
  v_ask := case
    when dt ? 'asked_at' then 'Asked ' || app_private.stage_day(app_private.stage_ts(dt ->> 'asked_at'))
      || coalesce(' (' || replace(p ->> 'last_told_via', '+', ', ') || ')', '')
      || case when coalesce((dt ->> 'opened')::boolean, false) then ', opened' else ', not opened' end
      || case when coalesce((dt ->> 'reminded')::boolean, false) then ', reminded'
              when dt ? 'tried_at' then ', a reminder reached nobody' else '' end || ', no answer.'
    else 'Nobody asked them yet.' end;

  out := case
    when b = 'first_questions' then
      'Signed up ' || v_ago || ' ago, first questions not finished'
      || case when dt ->> 'about_you' = 'true' and dt ->> 'household' = 'false' then ' (about you done, the household promise is not)' else '' end || '. '
      || coalesce((dt ->> 'contact_stuck') || '. ', '') || v_told_words
    when b = 'no_contact' then
      case when coalesce((dt ->> 'questions_open')::boolean, false) then 'Asked for a Messenger code ' else 'First questions done ' end
      || v_ago || ' ago, Messenger not connected'
      || case when dt ? 'contact_stuck' then ': ' || (dt ->> 'contact_stuck')
                || coalesce(' (' || app_private.stage_day(app_private.stage_ts(dt ->> 'contact_stuck_at')) || ')', '')
              when coalesce((dt ->> 'tried_messenger')::boolean, false) and not coalesce((dt ->> 'questions_open')::boolean, false) then ' (they started, it did not finish)' else '' end
      || case when coalesce((r ->> 'push')::boolean, false) then '. We can still reach them by notification.'
              when not v_no_reach then '. We can still reach them another way.'
              when coalesce((r ->> 'email')::boolean, false) then '. We only have their email.'
              else '. We cannot reach them.' end
      || case when v_told is not null or dt ? 'tried_at' or v_help is not null then ' ' || v_told_words else v_push end
    when b = 'not_started' then 'Ready for the interview for ' || v_ago
      || case when v_app <> '' then ', opened it and answered nothing. ' || v_app || ' ' else ', never opened it. ' end || v_told_words
    when b = 'other_market' then 'Indonesia track: not followed on this list.'
    when b = 'nothing_answered' then 'Opened the interview ' || v_ago || ' ago, answered nothing. ' || coalesce(nullif(v_app, '') || ' ', '') || v_told_words
    when b in ('videos_left', 'questions_left', 'papers_left') then
      'Interview started ' || v_ago || ' ago' || case when dt ? 'stuck_at' then '. ' || rtrim(v_app, '.') else ', stopped at '
      || case when dt ->> 'part' = 'money' then 'the money questions'
              when dt ->> 'part' = 'interview' then 'the interview after the money questions'
              when b = 'videos_left' then 'a video'
              when b = 'papers_left' then case when dt ->> 'next_kind' = 'photo' then 'a photo' else 'a paper' end
              else 'a question' end || case when dt ? 'problem' then ': ' || (dt ->> 'problem') else '' end end
      || ' (' || coalesce(dt ->> 'answered', '0') || ' of ' || coalesce(dt ->> 'total', '0') || ' answered'
      || coalesce(', last one ' || app_private.stage_day(app_private.stage_ts(dt ->> 'last_answer_at')), '') || '). ' || v_told_words
    when b = 'not_sent' then 'Interview answered, never sent. Started ' || v_ago || ' ago. ' || coalesce(nullif(v_app, '') || ' ', '') || v_told_words
    when b = 'ai_not_graded' then
      'Sent the interview ' || v_ago || ' ago, our AI has not graded it'
      || case when coalesce((dt ->> 'too_long')::boolean, false) then ': too long, our system is stuck.' else ' yet.' end
    when b = 'ai_grade_failed' then
      'Sent the interview ' || v_ago || ' ago, our AI could not grade it'
      || case when p ->> 'whose' = 'us' then ' after ' || coalesce(dt ->> 'tries', '3') || ' tries: look yourself.' else ', it tries again by itself.' end
    when b = 'team_decision' then
      case when dt ? 'answered_at' then 'They answered your question ' || app_private.stage_day(app_private.stage_ts(dt ->> 'answered_at')) || ': waiting ' || v_ago || ' for your yes or no.'
           when dt ? 'asked_at' and not coalesce((dt ->> 'answered')::boolean, false) then 'Asked on Messenger ' || app_private.stage_day(app_private.stage_ts(dt ->> 'asked_at')) || ', never answered: waiting for your yes or no.'
           else 'Waiting ' || v_ago || ' for your yes or no.' end
      || coalesce(' To look at: ' || v_flag || '.', '')
    when b = 'answer_not_read' then
      'They answered what ' || coalesce(nullif(dt ->> 'asked_by', ''), 'the team') || ' asked ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'answered_at')), 'them')
      || ', nobody has looked (' || v_ago || '). '
      || case dt ->> 'after'
           when 'rejected' then 'They were turned down ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'decided_at')), 'before') || ' and asked again after that.'
           when 'not_fit' then 'They were "not a fit" ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'decided_at')), 'before') || ' and asked again after that.'
           when 'approved' then 'Approved, no open request.'
           when 'good' then 'Good fit since ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'decided_at')), 'a while')
             || case when dt ? 'call_at' then ', call booked for ' || v_call || ' (Bangkok).'
                     when dt ? 'released_at' then ', did not confirm the call they booked: slot given up '
                       || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'released_at')), '') || ', none booked now.'
                     when v_cancel is not null then ', ' || v_cancel || ', none booked now.'
                     else ', no call booked now.' end
           else 'Asked again after we closed it.' end
    when b = 'ai_question_open' then
      'Our AI asked ' || coalesce(nullif(dt ->> 'questions', '0'), 'a few') || ' questions on Messenger ' || v_ago || ' ago, no answer yet'
      || case when coalesce((dt ->> 'reminded')::boolean, false) then ' (reminded once).' else '.' end
    when b = 'team_question_open' then
      coalesce(nullif(dt ->> 'asked_by', ''), 'The team') || ' asked them for ' || coalesce(dt ->> 'things', '1') || ' thing'
      || case when dt ->> 'things' = '1' then '' else 's' end || ' ' || v_ago || ' ago'
      || case when coalesce((dt ->> 'opened')::boolean, false) then ': opened, no answer' else ': not opened' end
      || case when coalesce((dt ->> 'reminded')::boolean, false) then ', reminded.'
              when dt ? 'tried_at' then ', a reminder reached nobody.' else '.' end
      || coalesce(' They say they cannot get: ' || v_cannot || '.', '')

    -- a request that waits for a call: holds awaiting_call, no_show
    when dt ? 'request_id' and b in ('call_not_booked', 'call_slot_released', 'call_booked', 'call_missed', 'call_no_outcome', 'call_done_no_decision') then
      v_req || ' held since ' || v_since_words || ': '
      || case when b = 'call_booked' then
                case when dt ->> 'hold' = 'awaiting_call' then 'first call' else 'new call' end
                || ' booked for ' || coalesce(v_call, 'a day we could not read') || ' (Bangkok)'
                || case when coalesce((dt ->> 'confirmed')::boolean, false) then ', confirmed.' else ', not confirmed.' end
              when b = 'call_no_outcome' then 'the call was ' || coalesce(v_call, 'booked') || ', nobody marked how it went.'
              when b = 'call_done_no_decision' then 'the call is done (' || coalesce(v_call, 'day not saved') || ') but the request is still held: a person must look.'
              when b = 'call_slot_released' then case when dt ->> 'hold' = 'no_show' then 'they missed their call, booked again,' else 'they booked their first call,' end
                || ' did not confirm it and the slot was given up ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'released_at')), '') || '.'
              when v_cancel is not null and b = 'call_not_booked' then 'waiting for a call: ' || v_cancel || ', none booked now.'
              when dt ->> 'hold' = 'awaiting_call' and b = 'call_not_booked' then 'waiting for their first call, none booked.'
              when dt ->> 'hold' = 'awaiting_call' then 'waiting for their first call. They missed the one on ' || coalesce(v_call, 'a day we could not read') || ' and have not booked again.'
              else 'they missed their call' || coalesce(' on ' || v_call, '') || ' and have not booked a new one.' end
    when b = 'call_not_booked' then
      case when coalesce((dt ->> 'old_path')::boolean, false) then
                'Messenger connected ' || coalesce(app_private.stage_ago(app_private.stage_ts(dt ->> 'connected_at')), v_ago) || ' ago, '
                || coalesce(v_cancel || ', none booked now', 'no call booked') || ' (not on the interview path).'
           else 'Good fit since ' || coalesce(app_private.stage_day(coalesce(app_private.stage_ts(dt ->> 'good_at'), v_since)), 'a while')
                || coalesce(', ' || v_cancel || ', none booked now. ', ', told to book a call, none booked. ') || v_told_words end
    when b = 'call_slot_released' then
      'Booked a call, did not confirm it: the slot was given up ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'released_at')), 'since')
      || '. They have to book again. '
      || case when coalesce((dt ->> 'old_path')::boolean, false) then 'Not on the interview path.'
              else 'Good fit since ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'good_at')), 'a while') || '. ' || v_told_words end
    when b = 'call_booked' then
      'Call booked for ' || coalesce(v_call, 'a day we could not read') || ' (Bangkok)'
      || case when coalesce((dt ->> 'confirmed')::boolean, false) then ', confirmed.' else ', not confirmed.' end
    when b = 'call_missed' then 'Missed their call on ' || coalesce(v_call, app_private.stage_day(v_since), 'a day we could not read') || '. They have to book again.'
    when b = 'call_no_outcome' then 'Call was ' || coalesce(v_call, app_private.stage_day(v_since), 'booked') || ', nobody marked how it went.'
    when b = 'call_done_no_decision' then 'Call done ' || coalesce(app_private.stage_day(v_since), '') || ', not approved or turned down yet.'

    when b = 'form_not_opened' then
      -- Loan forms are saved since late Nov 18, 2026: before that, no form on record says nothing.
      'Approved ' || v_ago || ' ago, ' || case when v_since >= '2026-11-19 00:00+00' then 'never opened the loan form.' else 'no loan request on record.' end
      || case when dt ->> 'id_check' = 'false' then ' ID check not done.' else '' end
    when b = 'form_no_amount' then 'Loan form open for ' || v_ago || ', no amount typed.'
    when b like 'form_stopped_at_%' then
      v_form || ' not sent: stopped ' || v_ago || ' ago at "' || replace(substr(b, length('form_stopped_at_') + 1), '_', ' ') || '".'
      || case when v_told is not null or dt ? 'tried_at' then ' ' || v_told_words else '' end
    when b = 'request_expired' then
      'Their request' || coalesce(' for ' || v_money, '') || ' ran out ' || coalesce(app_private.stage_day(v_since), 'a while ago') || ' after 7 days, no new one sent.'
      || coalesce(' It was held, waiting for ' || case dt ->> 'held_for'
           when 'awaiting_call' then 'their video call'
           when 'no_show' then 'a new call (they missed theirs)'
           when 'awaiting_proof' then 'papers, or for our look at them'
           when 'team_check' then 'our decision (betting in their history)'
           when 'over_cap' then 'our decision (more than their cap)'
           when 'risk_stop' then 'our decision (our risk check said stop)'
           when 'team_hidden' then 'us (our team had hidden it)'
           when 'paid_scammer' then 'us (an old scam hold)'
           when 'not_sent' then 'nothing: a rule had turned it down'
           else 'us (' || replace(dt ->> 'held_for', '_', ' ') || ')' end || '.', '')
    when b = 'paper_missing' then
      case when dt ? 'request_id' then v_req || ' held, ' || coalesce('still missing: ' || v_missing, 'waiting for what we asked') || '. ' || v_ask
           else v_form || ' not sent, still missing: ' || coalesce(v_missing, 'a paper') || ' (' || v_ago || ').'
                || case when v_told is not null or dt ? 'tried_at' then ' ' || v_told_words else '' end end
      || coalesce(' They say they cannot get: ' || v_cannot || '.', '')
    when b = 'paper_cannot_get' then
      case when dt ? 'request_id' then v_req || ' held'
           when dt ? 'things' then coalesce(nullif(dt ->> 'asked_by', ''), 'The team') || ' asked them ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'asked_at')), 'before')
           else v_form || ' not sent' end
      || ': they say they cannot get ' || coalesce(v_cannot, 'what is missing')
      || coalesce(' (told us ' || app_private.stage_day(app_private.stage_ts(dt ->> 'cannot_get_at')) || ')', '') || '. You decide what they can send instead.'
    when b = 'paper_reading' then
      case when dt ? 'request_id' then v_req || ' held' else v_form || ' not sent yet' end || ': our AI is reading their ' || coalesce(v_reading, 'papers') || '.'
    when b = 'paper_question_open' then
      case when dt ? 'request_id' then v_req || ' held' else v_form || ' not sent' end
      || ': our AI asked about ' || coalesce(v_missing, 'a paper') || ', not answered (' || v_ago || ').'
    when b = 'locked_pdf' then
      case when dt ? 'request_id' then v_req || ' held' else v_form || ' not sent' end
      || ': their PDF is locked, we wait for the password (' || v_ago || ').'
    when b = 'paper_team_check' then v_form || ' not sent, waiting for our check: ' || coalesce(v_ours, 'a paper') || ' (' || v_ago || ').'

    -- a held request, one true sentence for each loans.on_hold_reason
    when b = 'team_check_papers' then
      v_req || ' held: '
      || case when dt ? 'answered_at' then 'they sent back what we asked ' || app_private.stage_day(app_private.stage_ts(dt ->> 'answered_at')) || ', nobody has looked'
              when v_ours is not null then 'waiting for our check: ' || v_ours
              else 'nobody has looked yet' end
      || ' (' || v_ago || ').' || coalesce(' Still missing: ' || v_missing || '.', '') || coalesce(' They say they cannot get: ' || v_cannot || '.', '')
    when b = 'team_check_betting' then v_req || ' held since ' || v_since_words || ': betting in their history, you decide.'
    when b = 'team_check_over_cap' then v_req || ' held since ' || v_since_words || ': they asked for more than their cap, you decide.'
    when b = 'team_check_not_sent' then v_req || ' turned down by a rule ' || v_ago || ' ago: it closes by itself.'
      || case when v_since < now() - interval '1 hour' then ' Still here after an hour: a person must look.' else '' end
    when b = 'team_check_id_payout_in_progress' then v_req || ' (Indonesia), sent ' || v_ago || ' ago: Moodeng started paying it out. Check that it went out: if it failed, pay it by hand.'
    when b = 'team_check_rebooked' then v_req || ' held since ' || v_since_words || ': they booked a new call, so it should be back on the board. A person must look.'
    when b = 'team_check_team_hidden' then v_req || ' held since ' || v_since_words || ': our team hid it and they are not told. Put it back or remove it.'
    when b = 'team_check_risk_stop' then v_req || ' held since ' || v_since_words || ': our risk check says stop, you decide.'
    when b = 'team_check_paid_scammer' then v_req || ' held since ' || v_since_words || ': an old scam hold we stopped using on Dec 22. A person must look.'
    when b = 'team_check_not_approved' then v_req || ' sent ' || v_ago || ' ago, but they are not approved to borrow: decide on their page.'
    when b like 'team_check_%' then
      v_req || ' held: ' || replace(substr(b, length('team_check_') + 1), '_', ' ') || ', a person must look. Since ' || v_since_words || '.'
    when b = 'not_funded' then
      v_req || ' sent ' || v_ago || ' ago, on the board, not funded yet.'
      || case when dt ->> 'mark' = 'rebooked' then ' Back on the board after a missed call' || coalesce(': new call ' || v_call, '') || '.' else '' end
    when b = 'repaying' then 'Has a loan out.'
    when b = 'no_open_loan' then 'Repaid, no new request.'
    when b = 'not_yet' then 'Our interview told them "not yet": they can come back ' || coalesce(to_char((dt ->> 'retry_on')::date, 'Mon FMDD'), 'later') || '.'
    when b in ('rejected', 'not_fit', 'blocked', 'ghosted') then 'Closed (' || replace(b, '_', ' ') || ').'
    else null end;
  if dt ? 'loan_out' then
    out := out || ' They also have a ' || coalesce(app_private.stage_money((dt -> 'loan_out' ->> 'amount')::numeric) || ' ', '') || 'loan out since '
      || coalesce(app_private.stage_day(app_private.stage_ts(dt -> 'loan_out' ->> 'funded_at')), 'a day we could not read') || '.';
  end if;
  if dt ? 'ran_out_at' then
    out := rtrim(out) || ' Their last request ran out ' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'ran_out_at')), 'before') || '.';
  end if;
  return coalesce(out, 'Stage: ' || coalesce(p ->> 'stage', 'unknown') || '.');
exception when others then
  -- odd saved data never takes the list down
  return 'Stage: ' || coalesce(p ->> 'stage', 'unknown') || '. Open the person to see why.';
end;
$$;
revoke all on function app_private.stage_team_line(jsonb) from public, anon, authenticated;

-- ── the risk group, as words to read: its label and the first line of evidence ─────────────────────────
-- It lives in its own migration (20261225214000). Not there, or it fails = null, and the list still works.
create or replace function app_private.stage_risk(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  g jsonb;
begin
  if to_regprocedure('app_private.person_risk_group(uuid)') is null then return null; end if;
  execute 'select app_private.person_risk_group($1)' into g using p_user;
  if coalesce(g ->> 'label', '') = '' then return null; end if;
  return jsonb_build_object('group', g -> 'group', 'label', g -> 'label',
    'evidence', case when jsonb_typeof(g -> 'evidence') = 'array' and jsonb_array_length(g -> 'evidence') > 0
                     then jsonb_build_array(g -> 'evidence' -> 0) else '[]'::jsonb end);
exception when others then
  raise warning 'stage_risk(%): %', p_user, sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.stage_risk(uuid) from public, anon, authenticated;

-- ── everyone who is stuck ───────────────────────────────────────────────────────────────────────────
-- Who is looked at: borrowers who joined in the last p_days, plus anyone older with something OPEN, whatever their
-- join date: a request waiting (any hold), one that ran out in the last p_days, a loan form never sent, an approval never used, a call booked
-- or never decided, an answer to us nobody has looked at. Older people with only a missed, given-up or cancelled call, an
-- interview or a question of ours are in while that moved in the last p_days. Test accounts, the team, lenders and affiliates are left out.
-- Order: our move first, then our system, then theirs; inside each, the longest wait first.
create or replace function app_private.stuck_people_rows(p_days integer default 45)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  with span as (
    select now() - make_interval(days => greatest(1, least(coalesce(p_days, 45), 120))) as since
  ),
  who as (
    select u.id
      from public.users u, span
     where u.is_test is not true
       and coalesce(u.user_role, 'borrower') not in ('lender', 'affiliate')
       and not exists (select 1 from public.admin_users a where a.user_id = u.id and a.active)
       and (u.created_at >= span.since
            -- something open keeps a person on the list whatever their join date:
            -- a request waiting (any hold), or one that ran out in the window
            or exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested'
                         and l.funded_at is null and not coalesce(l.is_test, false)
                         and (l.created_at > span.since - interval '7 days' or l.on_hold_reason = 'id_payout_in_progress'))
            -- a loan form they started and never sent
            or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null
                         and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.created_at >= d.updated_at))
            -- an approval they never used
            or (u.loan_access_status::text = 'approved'
                and not exists (select 1 from public.loans n where n.borrower_user_id = u.id and n.funded_at is not null))
            -- a call booked, or a call nobody decided on
            or u.video_call_starts_at > now() - interval '1 hour'
            or (u.video_call_starts_at is not null and u.video_call_outcome is distinct from 'no_show'
                and u.loan_access_status::text is distinct from 'approved')
            -- and anything that moved in the window: a missed call, an interview, a question of ours
            or u.video_call_starts_at >= span.since
            or exists (select 1 from public.pre_screenings s where s.user_id = u.id
                         and coalesce(s.team_decided_at, s.graded_at, s.sent_at, s.draft_at, s.created_at) >= span.since)
            -- a booking, a slot given up or a call cancelled: the call fields on the account are empty after that
            or exists (select 1 from public.loan_access_requests r where r.user_id = u.id and r.kind = 'call'
                         and (r.created_at >= span.since or (r.decided_at >= span.since and r.decided_by is distinct from 'cron')))
            or exists (select 1 from public.call_events e where e.user_id = u.id and e.recorded_at >= span.since)
            or exists (select 1 from public.proof_requests k where k.user_id = u.id
                         and ((k.status in ('open', 'submitted') and k.created_at >= span.since)
                              -- whatever its age: nobody has looked at what they sent back
                              or (k.status = 'submitted' and (k.reviewed_at is null or k.submitted_at > k.reviewed_at)))))
     limit 2000
  ),
  staged as materialized (
    select w.id, app_private.person_stage(w.id) as st from who w
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'user_id', u.id,
      'username', u.username,
      'name', coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''),
                (select nullif(btrim(s.name), '') from public.pre_screenings s where s.user_id = u.id order by s.created_at desc limit 1)),
      'joined_at', u.created_at,
      'market', coalesce(u.market, 'PH'),
      'stage', g.st -> 'stage',
      'since', g.st -> 'since',
      'whose', g.st -> 'whose',
      'blocker', g.st -> 'blocker',
      'detail', g.st -> 'detail',
      'reach', g.st -> 'reach',
      'last_seen_at', g.st -> 'last_seen_at',
      'last_told_at', g.st -> 'last_told_at',
      'last_told_via', g.st -> 'last_told_via',
      'team_line', app_private.stage_team_line(g.st),
      'request', case when g.st -> 'detail' ? 'request_id'
                      then jsonb_build_object('amount', g.st -> 'detail' -> 'amount', 'hold', g.st -> 'detail' -> 'hold') end,
      -- RISK HOOK (docs/RISK_GROUPS.md): for reading only. Never use it for the order, the stage or who is listed.
      'risk', app_private.stage_risk(u.id))
    order by case g.st ->> 'whose' when 'us' then 0 when 'system' then 1 when 'them' then 2 else 3 end,
             (g.st ->> 'since')::timestamptz nulls last), '[]'::jsonb)
    from span, staged g
    join public.users u on u.id = g.id
   where g.st ->> 'stage' not in ('active', 'closed')
     and g.st ->> 'blocker' is distinct from 'other_market'
     and not (g.st ->> 'blocker' = 'request_expired' and (g.st ->> 'since')::timestamptz < span.since);
$$;
revoke all on function app_private.stuck_people_rows(integer) from public, anon, authenticated;

-- Admin → Stuck people, and the daily post (the edge function reads it with the service role).
create or replace function public.admin_stuck_people(p_days integer default 45)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return app_private.stuck_people_rows(p_days);
end;
$$;
revoke all on function public.admin_stuck_people(integer) from public, anon;
grant execute on function public.admin_stuck_people(integer) to authenticated, service_role;

-- ── the daily post: 09:10 Bangkok (02:10 UTC), after the 09:00 new-applicants post ──────────────────
-- Switch: telegram_bot_settings.stuck_post. It starts OFF: the post sends the team to Admin → Stuck people, so it goes on
-- (value 'on') once that page is live. Running this file again never changes a switch somebody set. Chat: stuck_post_chat_id.
insert into public.telegram_bot_settings (key, value, description)
values ('stuck_post', 'off', 'Daily "Who is stuck" post at 09:10 Bangkok (kyc-cross-check {"stuck_people": "post"}). on / off.')
on conflict (key) do nothing;

do $$
begin
  perform cron.unschedule('stuck-people-daily');
exception
  when others then null;
end $$;

select cron.schedule(
  'stuck-people-daily',
  '10 2 * * *',
  $cron$select app_private.pre_screening_call('{"stuck_people": "post", "daily": true}'::jsonb)$cron$
);
