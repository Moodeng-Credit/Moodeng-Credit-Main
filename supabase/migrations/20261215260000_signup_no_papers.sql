-- Gap fixes round 2 (GAPS2.md, George "okay build" 2026-12-15), parts B and C. Both switches ship OFF and nothing
-- here turns them on.
--
-- B. "A few questions about your money" on the dashboard (switch returning_card_home: off | on | JSON list of user ids)
--    public.home_checkin_card(): should the signed-in borrower's home show the card? Approved, not test, not
--    Indonesia, active, never answered "Your money now" (the same 'full' rule as loan_checkin_state, without its
--    returning_card switch), and no open loan past its due time. Answers are saved by the existing save_loan_checkin,
--    so the loan form does not ask again. loan_checkin_state itself is NOT changed.
--
-- C. New sign-ups who send no papers (switch signup_no_papers, JSON, default {"on": false, "remind_days": [2, 5],
--    "reject_days": 7}). A person who started pre-screening, is not decided yet and sent NOT ONE money paper
--    anywhere gets a reminder on day 2 and day 5 and is turned down on day 7 (the existing rejection path,
--    loanAccess.rejectUser, in _shared/signupNoPapers.ts). The clock is the LATEST of: pre-screening started,
--    the switch turned on (on_since, stamped here by a trigger, never typed), their last answer, their last
--    message to us, the team's /reopen, an optional "paused_until" in the switch. Any upload stops it for good.
--      app_private.no_papers_switch()        the switch, checked; null = off (anything odd = off)
--      app_private.no_papers_has_any(user)   any money paper from anywhere (an error counts as "yes")
--      app_private.no_papers_state(user,…)   one person: skip (why) | wait | day2 | day5 | reject
--      public.signup_no_papers_sweep(dry)    service role: who is due; claims each reminder once (not on a dry run)
--      public.signup_no_papers_reject(user)  service role: locks the person, checks EVERYTHING again and only then
--                                            sets loan_access_status = 'rejected' (reason no_papers), all in one
--                                            transaction; one last look for papers after the write undoes it
--    The run rides on loan-access action=start_nudge (hourly cron, already scheduled): no new cron job and no new
--    edge function. Dry run: loan-access {"signup_no_papers": true, "dry": true}.
--    The new-users pause is not stored on the server (only src/components/NewUserPauseGate.tsx's constant, which
--    ended 2026-12-12): "paused_until" in the switch is the only pause this rule knows.
--
-- Safe to run twice. Nothing here reads or writes real borrower data.
--
-- ROLLBACK (nothing here is destructive)
--   a. Switches off: returning_card_home = 'off'; signup_no_papers = '{"on": false}'. Both are read on every call.
--   b. Optional: drop function public.home_checkin_card(), private.returning_card_home_for(uuid),
--      public.signup_no_papers_sweep(boolean), public.signup_no_papers_reject(uuid), app_private.no_papers_state(uuid,
--      jsonb, timestamptz), app_private.no_papers_has_any(uuid), app_private.no_papers_clock(uuid, jsonb),
--      app_private.no_papers_switch(), app_private.no_papers_manila_day(date, text); drop trigger
--      signup_no_papers_switch_stamp on public.telegram_bot_settings and its function; drop table
--      public.signup_no_papers_steps (its rows are the record of who was reminded / turned down: keep it if unsure).
--   c. A person turned down by this rule: /reopen then /approve, as for any automatic rejection.
--
-- Tests: supabase/tests/signup_no_papers.test.sql.

-- ── switches (OFF) ─────────────────────────────────────────────────────────────────────────────────────────
insert into public.telegram_bot_settings (key, value, description) values
  ('returning_card_home', 'off',
   'Dashboard card "A few questions about your money" for approved borrowers who never answered: off | on | JSON list of user ids'),
  ('signup_no_papers', '{"on": false, "remind_days": [2, 5], "reject_days": 7}',
   'New sign-ups who sent no papers: reminders on remind_days, turned down on reject_days. on_since is stamped by the database. Optional paused_until.')
on conflict (key) do nothing;

-- ══ B. Home card ════════════════════════════════════════════════════════════════════════════════════════════

-- off | on | a JSON list of user ids. Missing or anything unexpected = off.
create or replace function private.returning_card_home_for(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text;
  j jsonb;
begin
  select btrim(s.value) into v from public.telegram_bot_settings s where s.key = 'returning_card_home';
  if v is null or p_user is null then return false; end if;
  if lower(v) = 'on' then return true; end if;
  if lower(v) = 'off' then return false; end if;
  begin
    j := v::jsonb;
  exception when others then
    return false;
  end;
  return jsonb_typeof(j) = 'array'
     and exists (select 1 from jsonb_array_elements(j) e where jsonb_typeof(e) = 'string' and e #>> '{}' = p_user::text);
end;
$$;
revoke all on function private.returning_card_home_for(uuid) from public, anon, authenticated;

-- {show: false} | {show: true, known}: known = what they said at sign-up (the same keys loan_checkin_state pre-fills).
-- The 'full' rule of loan_checkin_state (20261215205000): never answered here, and not someone who answered the
-- sign-up cards and was never funded. Also while a loan is open, but never with one past its due time.
create or replace function public.home_checkin_card()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_none constant jsonb := jsonb_build_object('show', false);
  v_funded timestamptz;
  v_intake jsonb;
begin
  if v_uid is null or not private.returning_card_home_for(v_uid) then
    return v_none;
  end if;
  if not exists (
    select 1 from public.users u
     where u.id = v_uid
       and u.loan_access_status::text = 'approved'
       and not coalesce(u.is_test, false)
       and coalesce(u.market, 'PH') <> 'ID'
       and coalesce(u.account_status::text, 'active') = 'active') then
    return v_none;
  end if;
  if exists (select 1 from public.loan_checkins c where c.user_id = v_uid) then
    return v_none;
  end if;
  -- Late: the dashboard is locked to /repay, and repaying comes first anyway.
  if exists (
    select 1 from public.loans l
     where l.borrower_user_id = v_uid and l.loan_status::text = 'Lent'
       and l.repayment_status::text is distinct from 'Paid' and l.due_date < now()) then
    return v_none;
  end if;
  select max(l.funded_at) into v_funded from public.loans l where l.borrower_user_id = v_uid;
  select p.intake into v_intake from public.pre_screenings p
   where p.user_id = v_uid and jsonb_typeof(p.intake) = 'object' order by p.created_at desc limit 1;
  if v_funded is null and v_intake is not null then
    return v_none;
  end if;
  return jsonb_build_object('show', true, 'known', (
    select jsonb_object_agg(e.key, e.value) from jsonb_each(coalesce(v_intake, '{}'::jsonb)) e
     where e.key in ('work', 'worktime', 'jobstart', 'side', 'rent', 'bills', 'debts', 'apphist', 'appdebt')));
end;
$$;
revoke all on function public.home_checkin_card() from public, anon;
grant execute on function public.home_checkin_card() to authenticated;

-- ══ C. New sign-ups who send no papers ══════════════════════════════════════════════════════════════════════

-- One row per message or turn-down, per clock: the unique key is what stops two runs sending the same one.
-- A reminder counts as sent only when sent_at is set (at least one channel took it).
create table if not exists public.signup_no_papers_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  step text not null check (step in ('day2', 'day5', 'reject')),
  clock_at timestamptz not null,
  claimed_at timestamptz not null default now(),
  deadline date,
  ways text[],
  sent_at timestamptz,
  result text,
  unique (user_id, step, clock_at)
);
create index if not exists signup_no_papers_steps_claimed_idx on public.signup_no_papers_steps (claimed_at desc);
alter table public.signup_no_papers_steps enable row level security;
revoke all on public.signup_no_papers_steps from public, anon, authenticated;
grant select, insert, update on public.signup_no_papers_steps to service_role;
comment on table public.signup_no_papers_steps is
  'New sign-ups who sent no papers: each reminder (day2 / day5) and turn-down, per clock. Server only.';

-- on_since is the database's: stamped when "on" goes from false (or missing) to true, kept while it stays on,
-- dropped when it goes off. A typed on_since is never trusted, so nobody can be "on since last week".
create or replace function app_private.no_papers_switch_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  n jsonb;
  o jsonb;
  v_was_on boolean := false;
begin
  begin
    n := new.value::jsonb;
  exception when others then
    return new;  -- not JSON: the rule reads it as off
  end;
  if jsonb_typeof(n) <> 'object' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    begin
      o := old.value::jsonb;
    exception when others then
      o := null;
    end;
    v_was_on := coalesce(jsonb_typeof(o) = 'object' and o -> 'on' = 'true'::jsonb and jsonb_typeof(o -> 'on_since') = 'string', false);
  end if;
  if n -> 'on' = 'true'::jsonb then
    n := n || jsonb_build_object('on_since', case when v_was_on then o -> 'on_since' else to_jsonb(now()) end);
  else
    n := n - 'on_since';
  end if;
  new.value := n::text;
  return new;
end;
$$;
revoke all on function app_private.no_papers_switch_stamp() from public, anon, authenticated;
drop trigger if exists signup_no_papers_switch_stamp on public.telegram_bot_settings;
create trigger signup_no_papers_switch_stamp
  before insert or update on public.telegram_bot_settings
  for each row when (new.key = 'signup_no_papers')
  execute function app_private.no_papers_switch_stamp();

-- {on_since, d2, d5, dr, paused_until} or null (off). Anything odd = off: on not true, no on_since or one in the
-- future, days out of order, the day 5 reminder less than a day before the turn-down.
create or replace function app_private.no_papers_switch()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  j jsonb;
  v_since timestamptz;
  r2 integer;
  r5 integer;
  rj integer;
begin
  select s.value::jsonb into j from public.telegram_bot_settings s where s.key = 'signup_no_papers';
  if jsonb_typeof(j) is distinct from 'object' or j -> 'on' is distinct from 'true'::jsonb then
    return null;
  end if;
  v_since := (j ->> 'on_since')::timestamptz;
  r2 := coalesce((j -> 'remind_days' ->> 0)::integer, 2);
  r5 := coalesce((j -> 'remind_days' ->> 1)::integer, 5);
  rj := coalesce((j ->> 'reject_days')::integer, 7);
  if v_since is null or v_since > now() or r2 < 1 or r5 < r2 + 1 or rj < r5 + 1 or rj > 60 then
    return null;
  end if;
  return jsonb_build_object('on_since', v_since, 'd2', r2, 'd5', r5, 'dr', rj,
                            'paused_until', (j ->> 'paused_until')::timestamptz);
exception when others then
  return null;
end;
$$;
revoke all on function app_private.no_papers_switch() from public, anon, authenticated;

-- Any money paper from anywhere, readable or not, in any state. VOLATILE on purpose: every statement looks at what is
-- committed at that moment. An error answers true ("they sent something"), so a failed check never turns anyone down.
create or replace function app_private.no_papers_has_any(p_user uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_psid text;
  v_meta text;
begin
  select u.messenger_psid into v_psid from public.users u where u.id = p_user;
  select m.meta_psid into v_meta from public.messenger_meta_links m where m.user_id = p_user;
  return exists (select 1 from public.income_documents d where d.user_id = p_user)
      or exists (select 1 from public.borrower_statements b where b.user_id = p_user)
      or exists (select 1 from public.borrower_evidence e where e.user_id = p_user)
      or exists (select 1 from public.evidence_card_attempts a where a.user_id = p_user)
      or exists (select 1 from public.paper_sends ps where ps.user_id = p_user)
      or exists (select 1 from public.proof_requests r
                  where r.user_id = p_user and jsonb_typeof(r.files) = 'array' and jsonb_array_length(r.files) > 0)
      or exists (select 1 from public.messenger_attachments a
                  where a.user_id = p_user or a.contact_id = v_psid or a.contact_id = v_meta)
      or exists (
        select 1 from public.pre_screenings s
         where s.user_id = p_user
           and ((jsonb_typeof(s.income_files) = 'array' and jsonb_array_length(s.income_files) > 0)
             or (s.draft_docs is not null and s.draft_docs not in ('null'::jsonb, '[]'::jsonb, '{}'::jsonb))
             or (jsonb_typeof(s.intake_reads) = 'object' and exists (select 1 from jsonb_object_keys(s.intake_reads) k where k <> 'rules'))
             or s.payslip_month is not null
             or s.coe_read is not null
             or jsonb_path_exists(coalesce(s.draft_intake, '{}'::jsonb), '$.*.files[*]')
             or jsonb_path_exists(coalesce(s.intake, '{}'::jsonb), '$.*.files[*]')))
      -- The files themselves, even when nothing else was saved: their own folder in income-docs, and the money
      -- uploads in their pre-screening's folder (intake cards, income proof; not the answer videos).
      or exists (select 1 from storage.objects o where o.bucket_id = 'income-docs' and o.name like p_user::text || '/%')
      or exists (
        select 1 from public.pre_screenings s join storage.objects o on o.bucket_id = 'pre-screenings'
         where s.user_id = p_user and (o.name like s.token || '/intake-%' or o.name like s.token || '/income-%'));
exception when others then
  return true;
end;
$$;
revoke all on function app_private.no_papers_has_any(uuid) from public, anon, authenticated;

-- The clock: the LATEST of pre-screening started, the switch on (or paused_until), their last answer, their last
-- message to us (Messenger), connecting Facebook or WhatsApp, the team's /reopen, and a linked-home hold lifted.
-- WhatsApp messages are not stored on our side (SendPulse keeps them), so they cannot move it.
create or replace function app_private.no_papers_clock(p_user uuid, p_sw jsonb)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  u record;
  v_meta text;
begin
  select x.messenger_psid, x.messenger_verified_at, x.whatsapp_verified_at into u from public.users x where x.id = p_user;
  select m.meta_psid into v_meta from public.messenger_meta_links m where m.user_id = p_user;
  return greatest(
    (p_sw ->> 'on_since')::timestamptz,
    (p_sw ->> 'paused_until')::timestamptz,
    u.messenger_verified_at,
    u.whatsapp_verified_at,
    (select greatest(max(s.created_at), max(s.draft_at), max(s.sent_at), max(s.intake_at), max(s.claimed_at))
       from public.pre_screenings s where s.user_id = p_user),
    (select max(e.occurred_at) from public.messenger_contact_events e
      where e.kind = 'message' and (e.user_id = p_user or e.contact_id = u.messenger_psid)),
    (select max(c.last_seen_at) from public.messenger_contacts c where c.user_id = p_user or c.contact_id = u.messenger_psid),
    (select max(i.created_at) from public.messenger_inbound i where i.psid = u.messenger_psid or i.psid = v_meta),
    (select max(a.sent_at) from public.messenger_attachments a where a.user_id = p_user or a.contact_id = u.messenger_psid),
    (select greatest(l.team_cleared_at, l.hold_released_at) from public.linked_account_alerts l where l.user_id = p_user));
end;
$$;
revoke all on function app_private.no_papers_clock(uuid, jsonb) from public, anon, authenticated;

-- "Friday, December 19" / "Biyernes, Disyembre 19": the weekday comes from the date itself (to_char / isodow).
create or replace function app_private.no_papers_manila_day(p_day date, p_lang text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_lang = 'fil' then
      (array['Lunes', 'Martes', 'Miyerkules', 'Huwebes', 'Biyernes', 'Sabado', 'Linggo'])[extract(isodow from p_day)::int]
      || ', ' ||
      (array['Enero', 'Pebrero', 'Marso', 'Abril', 'Mayo', 'Hunyo', 'Hulyo', 'Agosto', 'Setyembre', 'Oktubre', 'Nobyembre', 'Disyembre'])[extract(month from p_day)::int]
      || ' ' || extract(day from p_day)::int
    else to_char(p_day, 'FMDay, FMMonth FMDD') end;
$$;
revoke all on function app_private.no_papers_manila_day(date, text) from public, anon, authenticated;

-- One person, now: {verdict: skip | wait | day2 | day5 | reject, why, clock, deadline}. Every rule that keeps someone
-- safe is here, so the sweep and the turn-down ask the same question. Any error = skip.
create or replace function app_private.no_papers_state(p_user uuid, p_sw jsonb, p_now timestamptz default now())
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  u record;
  v_clock timestamptz;
  v_today date := (p_now at time zone 'Asia/Manila')::date;
  s2 public.signup_no_papers_steps;
  s5 public.signup_no_papers_steps;
  v_skip text;
begin
  if p_sw is null then
    return jsonb_build_object('verdict', 'skip', 'why', 'switch_off');
  end if;
  select x.* into u from public.users x where x.id = p_user;
  v_skip := case
    when u.id is null then 'no_account'
    when coalesce(u.is_test, false) then 'test'
    when coalesce(u.market, 'PH') = 'ID' then 'indonesia'
    when coalesce(u.account_status::text, 'active') <> 'active' then 'account_not_active'
    when u.user_role::text in ('lender', 'affiliate') then 'not_a_borrower'
    when u.ghosted_at is not null or u.blocked_for_good_at is not null then 'blocked'
    when coalesce(u.loan_access_status::text, 'none') not in ('none', 'pending') then 'decided'
    when (p_sw ->> 'paused_until')::timestamptz > p_now then 'new_users_paused'
    when not exists (select 1 from public.pre_screenings s where s.user_id = p_user) then 'no_prescreening'
    when exists (select 1 from public.loans l where l.borrower_user_id = p_user) then 'had_a_loan'
    -- A call booked, done, or within 7 days either way.
    when u.video_call_booking_uid is not null or u.video_call_outcome is not null
      or u.video_call_starts_at > p_now - interval '7 days' then 'call'
    when exists (select 1 from public.loan_access_requests r
                  where r.user_id = p_user and (r.status = 'pending' or r.created_at > p_now - interval '7 days'
                                                or r.decided_at > p_now - interval '7 days')) then 'call_or_request'
    when exists (select 1 from public.call_events c where c.user_id = p_user and c.recorded_at > p_now - interval '7 days') then 'call'
    when exists (select 1 from public.proof_requests r
                  where r.user_id = p_user and (r.status = 'open' or r.created_at > p_now - interval '7 days')) then 'proof_link'
    when exists (select 1 from public.paper_passes p where p.user_id = p_user)
      or exists (select 1 from public.telegram_bot_settings t
                  where t.key = 'income_doc_passes' and position(p_user::text in t.value) > 0) then 'pass'
    -- Waiting on us: our read is still running or failed, or a finished pre-screening nobody decided and nobody
    -- asked a follow-up about since; the team's ❌ is theirs to send; a linked-home hold.
    when exists (select 1 from public.pre_screenings s
                  where s.user_id = p_user
                    and (s.status in ('sent', 'failed')
                      or s.team_decision = 'not_fit'
                      or (s.status = 'graded' and s.team_decision is null
                          and (s.followup_sent_at is null or s.followup_sent_at < coalesce(s.sent_at, s.created_at))))) then 'waiting_on_team'
    when exists (select 1 from public.linked_account_alerts l
                  where l.user_id = p_user and l.hold_at is not null and l.hold_released_at is null) then 'linked_hold'
  end;
  if v_skip is not null then
    return jsonb_build_object('verdict', 'skip', 'why', v_skip);
  end if;
  if app_private.no_papers_has_any(p_user) is distinct from false then
    return jsonb_build_object('verdict', 'skip', 'why', 'sent_papers');
  end if;

  v_clock := app_private.no_papers_clock(p_user, p_sw);
  if v_clock is null or v_clock > p_now then
    return jsonb_build_object('verdict', 'wait', 'why', 'clock', 'clock', v_clock);
  end if;
  select * into s2 from public.signup_no_papers_steps x where x.user_id = p_user and x.step = 'day2' and x.clock_at = v_clock;
  select * into s5 from public.signup_no_papers_steps x where x.user_id = p_user and x.step = 'day5' and x.clock_at = v_clock;

  -- Turn down: day 7 or later, the day 5 reminder went out on at least one channel 24+ hours ago, and the day it
  -- promised (Manila) is over.
  if p_now >= v_clock + make_interval(days => (p_sw ->> 'dr')::int)
     and s5.sent_at is not null and s5.sent_at <= p_now - interval '24 hours'
     and s5.deadline is not null and v_today > s5.deadline then
    return jsonb_build_object('verdict', 'reject', 'clock', v_clock, 'deadline', s5.deadline);
  end if;
  if s5.id is not null then
    return jsonb_build_object('verdict', 'wait', 'why', case when s5.sent_at is null then 'day5_not_delivered' else 'after_day5' end,
                              'clock', v_clock);
  end if;
  -- No two messages of ours on the same Manila day (our other nudges, and this rule's own).
  if exists (select 1 from public.signup_no_papers_steps x
              where x.user_id = p_user and (x.claimed_at at time zone 'Asia/Manila')::date = v_today)
     or (u.prescreen_start_nudged_at at time zone 'Asia/Manila')::date = v_today
     or (u.id_nudged_at at time zone 'Asia/Manila')::date = v_today
     or exists (select 1 from public.pre_screenings s
                 where s.user_id = p_user
                   and v_today in ((s.book_nudged_at at time zone 'Asia/Manila')::date,
                                   (s.followup_nudged_at at time zone 'Asia/Manila')::date,
                                   (s.followup_sent_at at time zone 'Asia/Manila')::date,
                                   (s.intake_reminded_at at time zone 'Asia/Manila')::date,
                                   (s.good_sms_at at time zone 'Asia/Manila')::date)) then
    return jsonb_build_object('verdict', 'wait', 'why', 'messaged_today', 'clock', v_clock);
  end if;
  -- Day 5 only a day or more after day 2 (so nobody gets both at once).
  if p_now >= v_clock + make_interval(days => (p_sw ->> 'd5')::int)
     and s2.id is not null and s2.claimed_at <= p_now - interval '24 hours' then
    return jsonb_build_object('verdict', 'day5', 'clock', v_clock,
      'deadline', greatest((v_clock + make_interval(days => (p_sw ->> 'dr')::int)) at time zone 'Asia/Manila',
                           (p_now + interval '24 hours') at time zone 'Asia/Manila')::date);
  end if;
  if p_now >= v_clock + make_interval(days => (p_sw ->> 'd2')::int) and s2.id is null then
    return jsonb_build_object('verdict', 'day2', 'clock', v_clock);
  end if;
  return jsonb_build_object('verdict', 'wait', 'why', 'not_yet', 'clock', v_clock);
exception when others then
  return jsonb_build_object('verdict', 'skip', 'why', 'check_failed');
end;
$$;
revoke all on function app_private.no_papers_state(uuid, jsonb, timestamptz) from public, anon, authenticated;

-- 08:00-21:00 Manila.
create or replace function app_private.no_papers_daytime(p_now timestamptz default now())
returns boolean
language sql
stable
set search_path = ''
as $$
  select extract(hour from p_now at time zone 'Asia/Manila') between 8 and 20;
$$;
revoke all on function app_private.no_papers_daytime(timestamptz) from public, anon, authenticated;

-- Service role. {on, night, paused, preview, items: [{user_id, step, step_id, clock, deadline, deadline_en,
-- deadline_fil, name, username, locale, messenger_psid, whatsapp…}], rejects: [user ids, at most 10]}.
-- Not dry: only at daytime with the switch on, and each reminder is claimed here (insert … on conflict do nothing):
-- a second run at the same time gets nothing to send. Dry: writes nothing; with the switch off it previews as if
-- it had been on all along ("preview": true), so the team can see who the rule would reach.
create or replace function public.signup_no_papers_sweep(p_dry boolean default true)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sw jsonb := app_private.no_papers_switch();
  v_preview boolean := false;
  v_now timestamptz := now();
  v_items jsonb := '[]'::jsonb;
  v_rejects jsonb := '[]'::jsonb;
  v_skips jsonb := '{}'::jsonb;
  c record;
  st jsonb;
  v_step_id uuid;
  v_deadline date;
  v_sent integer := 0;
begin
  if v_sw is null then
    if not p_dry then
      return jsonb_build_object('on', false, 'items', '[]'::jsonb, 'rejects', '[]'::jsonb);
    end if;
    v_preview := true;
    v_sw := jsonb_build_object('on_since', null, 'd2', 2, 'd5', 5, 'dr', 7, 'paused_until', null);
  end if;
  if not p_dry and not app_private.no_papers_daytime(v_now) then
    return jsonb_build_object('on', true, 'night', true, 'items', '[]'::jsonb, 'rejects', '[]'::jsonb);
  end if;
  if not p_dry and (v_sw ->> 'paused_until')::timestamptz > v_now then
    return jsonb_build_object('on', true, 'paused', true, 'items', '[]'::jsonb, 'rejects', '[]'::jsonb);
  end if;

  for c in
    select x.id, x.username, x.display_name, x.preferred_locale, x.messenger_psid,
           x.whatsapp_contact_id, x.whatsapp_number, x.whatsapp_verified_at
      from public.users x
     where coalesce(x.loan_access_status::text, 'none') in ('none', 'pending')
       and not coalesce(x.is_test, false)
       and coalesce(x.market, 'PH') <> 'ID'
       and exists (select 1 from public.pre_screenings s where s.user_id = x.id)
       -- Cheap skips first (the full check below decides; these only keep the 2000 for people it could apply to).
       and not exists (select 1 from public.loans l where l.borrower_user_id = x.id)
       and not exists (select 1 from public.income_documents d where d.user_id = x.id)
     order by x.created_at desc
     limit 2000
  loop
    st := app_private.no_papers_state(c.id, v_sw, v_now);
    if st ->> 'verdict' = 'skip' then
      v_skips := jsonb_set(v_skips, array[st ->> 'why'], to_jsonb(coalesce((v_skips ->> (st ->> 'why'))::int, 0) + 1));
      continue;
    end if;
    if st ->> 'verdict' = 'reject' then
      if jsonb_array_length(v_rejects) < 10 then
        v_rejects := v_rejects || jsonb_build_array(c.id);
      end if;
      continue;
    end if;
    continue when st ->> 'verdict' not in ('day2', 'day5') or v_sent >= 30;
    v_deadline := (st ->> 'deadline')::date;
    v_step_id := null;
    if not p_dry then
      insert into public.signup_no_papers_steps (user_id, step, clock_at, deadline)
      values (c.id, st ->> 'verdict', (st ->> 'clock')::timestamptz, v_deadline)
      on conflict (user_id, step, clock_at) do nothing
      returning id into v_step_id;
      continue when v_step_id is null;
    end if;
    v_sent := v_sent + 1;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'user_id', c.id, 'step', st ->> 'verdict', 'step_id', v_step_id, 'clock', st ->> 'clock',
      'deadline', v_deadline,
      'deadline_en', case when v_deadline is not null then app_private.no_papers_manila_day(v_deadline, 'en') end,
      'deadline_fil', case when v_deadline is not null then app_private.no_papers_manila_day(v_deadline, 'fil') end,
      'name', c.display_name, 'username', c.username, 'locale', c.preferred_locale, 'messenger_psid', c.messenger_psid,
      'whatsapp_contact_id', c.whatsapp_contact_id, 'whatsapp_number', c.whatsapp_number,
      'whatsapp_verified_at', c.whatsapp_verified_at));
  end loop;
  return jsonb_build_object('on', not v_preview, 'preview', v_preview, 'night', not app_private.no_papers_daytime(v_now),
                            'items', v_items, 'rejects', v_rejects, 'skipped', v_skips);
end;
$$;
revoke all on function public.signup_no_papers_sweep(boolean) from public, anon, authenticated;
grant execute on function public.signup_no_papers_sweep(boolean) to service_role;

-- Service role. One turn-down, in ONE transaction: lock the person, ask app_private.no_papers_state again (switch,
-- daytime, every rule, the papers, the day 5 reminder), set rejected + reason no_papers, then one last look for
-- papers with a fresh read: anything that arrived undoes the whole thing. At most 10 an hour.
-- Answers rejected | off | night | cap | papers_arrived | not_rejected | <why it is not due>. Only 'rejected'
-- changed anything; the caller then runs the existing reject (message, call cancel, cards, Discord) for that person.
create or replace function public.signup_no_papers_reject(p_user uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sw jsonb := app_private.no_papers_switch();
  st jsonb;
begin
  if v_sw is null then return 'off'; end if;
  if not app_private.no_papers_daytime() then return 'night'; end if;
  perform 1 from public.users u where u.id = p_user for update;
  if not found then return 'no_account'; end if;
  if (select count(*) from public.signup_no_papers_steps x
       where x.step = 'reject' and x.result = 'rejected' and x.claimed_at > now() - interval '1 hour') >= 10 then
    return 'cap';
  end if;
  st := app_private.no_papers_state(p_user, v_sw, now());
  if st ->> 'verdict' is distinct from 'reject' then
    return coalesce(st ->> 'why', st ->> 'verdict', 'not_due');
  end if;
  begin
    update public.users u
       set loan_access_status = 'rejected', loan_access_reject_reason = 'no_papers'
     where u.id = p_user and coalesce(u.loan_access_status::text, 'none') in ('none', 'pending');
    if not found then
      return 'not_rejected';
    end if;
    if app_private.no_papers_has_any(p_user) is distinct from false then
      raise exception 'papers_arrived';
    end if;
    insert into public.signup_no_papers_steps (user_id, step, clock_at, result)
    values (p_user, 'reject', (st ->> 'clock')::timestamptz, 'rejected');
  exception when others then
    -- Everything in this block is undone: they stay as they were.
    return case when sqlerrm = 'papers_arrived' then 'papers_arrived' else 'failed' end;
  end;
  return 'rejected';
end;
$$;
revoke all on function public.signup_no_papers_reject(uuid) from public, anon, authenticated;
grant execute on function public.signup_no_papers_reject(uuid) to service_role;
