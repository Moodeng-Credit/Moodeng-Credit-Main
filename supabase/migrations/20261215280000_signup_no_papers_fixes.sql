-- New sign-ups who send no papers: fixes after review (PR 2285). 20261215260000 is already applied live with the
-- switch off; this file changes nothing about that switch and turns nothing on. Safe to run twice.
--
-- 1. A warning only counts while the person stayed eligible without a break. Whenever someone with an open cycle
--    (a day2 / day5 row, no turn-down) is skipped for ANY reason, the cycle is voided and their clock restarts from
--    that moment (public.signup_no_papers_restarts). It happens:
--      - in every non-dry run, for everyone with an open cycle (also when the run stops for night or a pause);
--      - on the status change itself: a trigger on users (loan_access_status / blocked_for_good_at / ghosted_at)
--        restarts their clock; it can never make the user's own update fail;
--      - when the switch's paused_until changes (pause_changed_at, stamped by the database like on_since);
--    and the clock also moves with call, request, proof-link, pass, hold and team-decision times. Backstop: a day 5
--    warning whose deadline passed more than 3 days ago is void and the cycle starts again. Someone this rule
--    turned down and the team reopened gets a fresh clock (never the same unique key, never the 10-a-run list).
-- 2. Papers: ANY object in their pre-screening folder counts unless it is an answer video / audio / photo (the
--    upload code's names: <token>/interview-…, <token>/<question>-….webm|mp4|mov|wav…, or a path saved as an
--    answer's video, audio or photo); any "doc" path in draft_answers / answers / followup_answers counts.
-- 3/4. The turn-down is recorded as 'flipped' in SQL, 'telling' once one run claims it
--    (signup_no_papers_claim_untold) and 'told' with the channels that took it (signup_no_papers_told). One left at
--    'telling' for over an hour (the run died while telling) is never resent; the team gets it once
--    (signup_no_papers_stuck_telling).
-- 5. Speed: byte-range lookups on storage names (~>=~ / ~<~, the text_pattern_ops index) per folder.
-- 6. A day 5 warning delivered ONLY by WhatsApp never leads to a turn-down: the sweep lists them once
--    (check_whatsapp) for the team to decide.
-- 7. The 10-an-hour cap is counted under a lock, so two runs cannot reach 20.
-- 9. A pre-screening the team marked good ("book your call") is not eligible: skip 'told_to_book'.
-- 10. Never a short week: day 5 goes out only (d5 - d2) days after the day 2 reminder was delivered in this cycle,
--     its promised date is at least (dr - d5) days after it is sent, and the turn-down only after that date. A day 2
--     that reached no channel: no day 5, no turn-down.
-- 11. At most 2 cycles per person since the team's last /reopen (linked_account_alerts.team_cleared_at). After that:
--     no more messages, no turn-down; the sweep lists them once (reminded_twice) for the team. A cycle counts only
--     when its day 2 reminder was delivered, or tried on every channel and failed, and WE did not end it (a pause,
--     the switch off and on, a run that died): signup_no_papers_steps.void_why.
-- 12. A reminder claimed over an hour ago with no result and no channel saved (the run died): the cycle starts again.
-- 13. The open cycles are checked in their own short call, signup_no_papers_void(), before the sweep. A status change
--     only ADDS a row to signup_no_papers_restarts (no row is ever updated there), so it never waits for a run.
-- 14. Never a second message from us on one Manila day: that holds for the turn-down too (it waits a day).
--
-- ROLLBACK (nothing here is destructive; the switch stays as it is)
--   a. Switch off: signup_no_papers = '{"on": false}' (read on every call).
--   b. Optional: drop trigger signup_no_papers_status_restart on public.users and function
--      app_private.no_papers_status_restart(); drop functions public.signup_no_papers_void(), public.signup_no_papers_claim_untold(uuid),
--      public.signup_no_papers_told(uuid, text[]), public.signup_no_papers_stuck_telling(), app_private.no_papers_restart(uuid, text, timestamptz),
--      app_private.no_papers_void_broken(jsonb, timestamptz, boolean), app_private.no_papers_messaged_today(uuid, timestamptz), app_private.no_papers_json_strings(jsonb, text);
--      then re-run 20261215260000_signup_no_papers.sql to put its function bodies back. The new columns
--      (voided_at, void_why, team_told_at, telling_at) and table signup_no_papers_restarts can stay (unused) or be dropped.
--
-- Tests: supabase/tests/signup_no_papers.test.sql.

alter table public.signup_no_papers_steps add column if not exists voided_at timestamptz;
-- Why a reminder stopped counting. 'paused', 'switch' and 'lost' (a run died) = ended by us: not one of their 2 cycles.
alter table public.signup_no_papers_steps add column if not exists void_why text;
alter table public.signup_no_papers_steps add column if not exists team_told_at timestamptz;
alter table public.signup_no_papers_steps add column if not exists telling_at timestamptz;
-- 'team': the person was listed for the team ("reminded twice, no papers: your call"), once per allowance.
alter table public.signup_no_papers_steps drop constraint if exists signup_no_papers_steps_step_check;
alter table public.signup_no_papers_steps add constraint signup_no_papers_steps_step_check
  check (step in ('day2', 'day5', 'reject', 'team'));
create index if not exists signup_no_papers_steps_user_idx on public.signup_no_papers_steps (user_id, step);
create index if not exists signup_no_papers_steps_open_idx on public.signup_no_papers_steps (user_id)
  where voided_at is null and step in ('day2', 'day5');

-- Every time a person's clock restarted, and why (the latest counts). Rows are only ever added, never changed, so two
-- writers never wait for each other. The foreign key needs a lock on public.users: never wait long for it.
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;
  create table if not exists public.signup_no_papers_restarts (
    id bigint generated always as identity primary key,
    user_id uuid not null references public.users(id) on delete cascade,
    restart_at timestamptz not null,
    why text
  );
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;
create index if not exists signup_no_papers_restarts_user_idx on public.signup_no_papers_restarts (user_id, restart_at desc);
alter table public.signup_no_papers_restarts enable row level security;
revoke all on public.signup_no_papers_restarts from public, anon, authenticated;
grant select on public.signup_no_papers_restarts to service_role;
comment on table public.signup_no_papers_restarts is
  'New sign-ups who sent no papers: each time a person''s clock restarted (a break in eligibility). Rows are only added. Server only.';

-- Restart one person's clock at p_at and void their open reminders (not a cycle that ended in a turn-down).
create or replace function app_private.no_papers_restart(p_user uuid, p_why text, p_at timestamptz default now())
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  insert into public.signup_no_papers_restarts (user_id, restart_at, why) values (p_user, p_at, left(p_why, 80));
  update public.signup_no_papers_steps x
     set voided_at = p_at, void_why = left(p_why, 80)
   where x.user_id = p_user and x.step in ('day2', 'day5') and x.voided_at is null
     and not exists (select 1 from public.signup_no_papers_steps j
                      where j.user_id = x.user_id and j.step = 'reject' and j.clock_at = x.clock_at);
end;
$$;
revoke all on function app_private.no_papers_restart(uuid, text, timestamptz) from public, anon, authenticated;

-- Any change of status, block or ghost restarts their clock. Only adds one row (a moved clock makes the old reminders
-- stop counting at once; the next run marks them void), so it never waits for a run. Never fails the user's own
-- update, and gives up after 0.2 s should the whole table be locked.
create or replace function app_private.no_papers_status_restart()
returns trigger
language plpgsql
security definer
set search_path = ''
set lock_timeout = '200ms'
as $$
begin
  begin
    insert into public.signup_no_papers_restarts (user_id, restart_at, why) values (new.id, now(), 'status_changed');
  exception when others then
    raise warning 'signup_no_papers: restart not saved for %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function app_private.no_papers_status_restart() from public, anon, authenticated;
-- The trigger needs a lock on public.users: wait at most 5 seconds for it, as 20261129200000 does (run again if it fails).
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;
  drop trigger if exists signup_no_papers_status_restart on public.users;
  create trigger signup_no_papers_status_restart
    after update of loan_access_status, blocked_for_good_at, ghosted_at on public.users
    for each row
    when (old.loan_access_status is distinct from new.loan_access_status
          or old.blocked_for_good_at is distinct from new.blocked_for_good_at
          or old.ghosted_at is distinct from new.ghosted_at)
    execute function app_private.no_papers_status_restart();
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;

-- The switch stamp, now also pause_changed_at: stamped whenever paused_until is set, moved or removed (a typed one
-- is never trusted), so ending a pause early restarts everyone's clock.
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
    if jsonb_typeof(o) is distinct from 'object' then
      o := null;
    end if;
    v_was_on := coalesce(o -> 'on' = 'true'::jsonb and jsonb_typeof(o -> 'on_since') = 'string', false);
  end if;
  if n -> 'on' = 'true'::jsonb then
    n := n || jsonb_build_object('on_since', case when v_was_on then o -> 'on_since' else to_jsonb(now()) end);
    if nullif(n -> 'paused_until', 'null'::jsonb) is distinct from nullif(o -> 'paused_until', 'null'::jsonb) then
      n := n || jsonb_build_object('pause_changed_at', now());
    elsif v_was_on and o ? 'pause_changed_at' then
      n := n || jsonb_build_object('pause_changed_at', o -> 'pause_changed_at');
    else
      n := n - 'pause_changed_at';
    end if;
  else
    n := n - 'on_since' - 'pause_changed_at';
  end if;
  new.value := n::text;
  return new;
end;
$$;
revoke all on function app_private.no_papers_switch_stamp() from public, anon, authenticated;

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
  v_pause_changed timestamptz;
  r2 integer;
  r5 integer;
  rj integer;
begin
  select s.value::jsonb into j from public.telegram_bot_settings s where s.key = 'signup_no_papers';
  if jsonb_typeof(j) is distinct from 'object' or j -> 'on' is distinct from 'true'::jsonb then
    return null;
  end if;
  v_since := (j ->> 'on_since')::timestamptz;
  v_pause_changed := (j ->> 'pause_changed_at')::timestamptz;
  r2 := coalesce((j -> 'remind_days' ->> 0)::integer, 2);
  r5 := coalesce((j -> 'remind_days' ->> 1)::integer, 5);
  rj := coalesce((j ->> 'reject_days')::integer, 7);
  if v_since is null or v_since > now() or r2 < 1 or r5 < r2 + 1 or rj < r5 + 1 or rj > 60 then
    return null;
  end if;
  return jsonb_build_object('on_since', v_since, 'd2', r2, 'd5', r5, 'dr', rj,
                            'paused_until', (j ->> 'paused_until')::timestamptz,
                            'pause_changed_at', case when v_pause_changed <= now() then v_pause_changed end);
exception when others then
  return null;
end;
$$;
revoke all on function app_private.no_papers_switch() from public, anon, authenticated;

-- Every string value under `key`, at any depth.
create or replace function app_private.no_papers_json_strings(p_json jsonb, p_key text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(v #>> '{}'), '{}')
    from jsonb_path_query(coalesce(p_json, '{}'::jsonb), ('strict $.**.' || p_key)::jsonpath) v
   where jsonb_typeof(v) = 'string';
$$;
revoke all on function app_private.no_papers_json_strings(jsonb, text) from public, anon, authenticated;

-- Any money paper from anywhere, readable or not, in any state. An error answers true.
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
  s record;
  v_media text[];
begin
  select u.messenger_psid into v_psid from public.users u where u.id = p_user;
  select m.meta_psid into v_meta from public.messenger_meta_links m where m.user_id = p_user;
  if exists (select 1 from public.income_documents d where d.user_id = p_user)
     or exists (select 1 from public.borrower_statements b where b.user_id = p_user)
     or exists (select 1 from public.borrower_evidence e where e.user_id = p_user)
     or exists (select 1 from public.evidence_card_attempts a where a.user_id = p_user)
     or exists (select 1 from public.paper_sends ps where ps.user_id = p_user)
     or exists (select 1 from public.proof_requests r
                 where r.user_id = p_user and jsonb_typeof(r.files) = 'array' and jsonb_array_length(r.files) > 0)
     or exists (select 1 from public.messenger_attachments a where a.user_id = p_user)
     or (v_psid is not null and exists (select 1 from public.messenger_attachments a where a.contact_id = v_psid))
     or (v_meta is not null and exists (select 1 from public.messenger_attachments a where a.contact_id = v_meta))
     -- Their own folder in income-docs (byte range = prefix '<uid>/').
     or exists (select 1 from storage.objects o
                 where o.bucket_id = 'income-docs' and o.name ~>=~ (p_user::text || '/') and o.name ~<~ (p_user::text || '0')) then
    return true;
  end if;
  for s in
    select p.token, p.income_files, p.draft_docs, p.intake_reads, p.payslip_month, p.coe_read, p.draft_intake, p.intake,
           p.draft_answers, p.answers, p.followup_answers
      from public.pre_screenings p where p.user_id = p_user
  loop
    if (jsonb_typeof(s.income_files) = 'array' and jsonb_array_length(s.income_files) > 0)
       or (s.draft_docs is not null and s.draft_docs not in ('null'::jsonb, '[]'::jsonb, '{}'::jsonb))
       or (jsonb_typeof(s.intake_reads) = 'object' and exists (select 1 from jsonb_object_keys(s.intake_reads) k where k <> 'rules'))
       or s.payslip_month is not null
       or s.coe_read is not null
       or jsonb_path_exists(coalesce(s.draft_intake, '{}'::jsonb), '$.*.files[*]')
       or jsonb_path_exists(coalesce(s.intake, '{}'::jsonb), '$.*.files[*]')
       -- A COE or any other document answer (draft or sent, first questions or the follow-ups).
       or cardinality(app_private.no_papers_json_strings(s.draft_answers, 'doc')) > 0
       or cardinality(app_private.no_papers_json_strings(s.answers, 'doc')) > 0
       or cardinality(app_private.no_papers_json_strings(s.followup_answers, 'doc')) > 0 then
      return true;
    end if;
    continue when s.token is null or s.token = '';
    -- Every file in their folder counts, except the answer clips and photos (src/app/screen/page.tsx,
    -- LivePhoto.tsx, lib/intake/interviewUi.ts): <token>/interview-…, video / audio by extension, and any path
    -- saved as an answer's video, audio or photo. An answer photo not saved yet counts as a paper (safe side).
    v_media := app_private.no_papers_json_strings(s.draft_answers, 'video') || app_private.no_papers_json_strings(s.draft_answers, 'audio')
            || app_private.no_papers_json_strings(s.draft_answers, 'photo') || app_private.no_papers_json_strings(s.answers, 'video')
            || app_private.no_papers_json_strings(s.answers, 'audio') || app_private.no_papers_json_strings(s.answers, 'photo')
            || app_private.no_papers_json_strings(s.followup_answers, 'video') || app_private.no_papers_json_strings(s.followup_answers, 'audio')
            || app_private.no_papers_json_strings(s.followup_answers, 'photo');
    if exists (
      select 1 from storage.objects o
       where o.bucket_id = 'pre-screenings' and o.name ~>=~ (s.token || '/') and o.name ~<~ (s.token || '0')
         and substr(o.name, length(s.token) + 2) !~ '^interview-'
         and lower(o.name) !~ '\.(webm|mp4|m4v|mov|wav|m4a|mp3|ogg|oga|opus|aac|3gp|mkv)$'
         and not (o.name = any(v_media))) then
      return true;
    end if;
  end loop;
  return false;
exception when others then
  return true;
end;
$$;
revoke all on function app_private.no_papers_has_any(uuid) from public, anon, authenticated;

-- The clock: the LATEST of pre-screening started, the switch on, a pause changed or ended, a restart (a break in
-- eligibility), their last answer or message, connecting Facebook / WhatsApp, the team's /reopen, a hold, a call
-- booked / moved / held, a request, a proof link, a pass, the team's decision on the pre-screening. Only times not
-- in the future count. WhatsApp messages and emails are not stored on our side, so they cannot move it.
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
  v_now timestamptz := now();
  v timestamptz;
begin
  select x.messenger_psid, x.messenger_verified_at, x.whatsapp_verified_at, x.video_call_starts_at into u
    from public.users x where x.id = p_user;
  select m.meta_psid into v_meta from public.messenger_meta_links m where m.user_id = p_user;
  v := greatest(
    (p_sw ->> 'on_since')::timestamptz,
    (p_sw ->> 'pause_changed_at')::timestamptz,
    case when (p_sw ->> 'paused_until')::timestamptz <= v_now then (p_sw ->> 'paused_until')::timestamptz end,
    (select max(r.restart_at) from public.signup_no_papers_restarts r where r.user_id = p_user),
    u.messenger_verified_at,
    u.whatsapp_verified_at,
    case when u.video_call_starts_at <= v_now then u.video_call_starts_at end,
    (select greatest(max(s.created_at), max(s.draft_at), max(s.sent_at), max(s.intake_at), max(s.claimed_at),
                     max(s.team_decided_at), max(s.followup_sent_at))
       from public.pre_screenings s where s.user_id = p_user),
    (select max(e.occurred_at) from public.messenger_contact_events e where e.kind = 'message' and e.user_id = p_user),
    case when u.messenger_psid is not null then
      (select max(e.occurred_at) from public.messenger_contact_events e where e.kind = 'message' and e.contact_id = u.messenger_psid) end,
    (select max(c.last_seen_at) from public.messenger_contacts c where c.user_id = p_user),
    case when u.messenger_psid is not null then
      (select max(c.last_seen_at) from public.messenger_contacts c where c.contact_id = u.messenger_psid) end,
    case when u.messenger_psid is not null then (select max(i.created_at) from public.messenger_inbound i where i.psid = u.messenger_psid) end,
    case when v_meta is not null then (select max(i.created_at) from public.messenger_inbound i where i.psid = v_meta) end,
    (select max(a.sent_at) from public.messenger_attachments a where a.user_id = p_user),
    case when u.messenger_psid is not null then
      (select max(a.sent_at) from public.messenger_attachments a where a.contact_id = u.messenger_psid) end,
    (select greatest(l.team_cleared_at, l.hold_released_at, l.hold_at) from public.linked_account_alerts l where l.user_id = p_user),
    (select greatest(max(c.recorded_at), max(case when c.call_at <= v_now then c.call_at end))
       from public.call_events c where c.user_id = p_user),
    (select greatest(max(r.created_at), max(r.decided_at)) from public.loan_access_requests r where r.user_id = p_user),
    (select max(r.created_at) from public.proof_requests r where r.user_id = p_user),
    (select greatest(max(p.created_at), max(p.cancelled_at)) from public.paper_passes p where p.user_id = p_user));
  return case when v > v_now then v_now else v end;
end;
$$;
revoke all on function app_private.no_papers_clock(uuid, jsonb) from public, anon, authenticated;

-- Did they already get one of our nudges on this Manila day?
create or replace function app_private.no_papers_messaged_today(p_user uuid, p_now timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.signup_no_papers_steps x
                  where x.user_id = p_user and x.step <> 'team'
                    and (x.claimed_at at time zone 'Asia/Manila')::date = (p_now at time zone 'Asia/Manila')::date)
      or exists (select 1 from public.users u
                  where u.id = p_user
                    and (p_now at time zone 'Asia/Manila')::date in ((u.prescreen_start_nudged_at at time zone 'Asia/Manila')::date,
                                                                    (u.id_nudged_at at time zone 'Asia/Manila')::date))
      or exists (select 1 from public.pre_screenings s
                  where s.user_id = p_user
                    and (p_now at time zone 'Asia/Manila')::date in ((s.book_nudged_at at time zone 'Asia/Manila')::date,
                                                                    (s.followup_nudged_at at time zone 'Asia/Manila')::date,
                                                                    (s.followup_sent_at at time zone 'Asia/Manila')::date,
                                                                    (s.intake_reminded_at at time zone 'Asia/Manila')::date,
                                                                    (s.good_sms_at at time zone 'Asia/Manila')::date));
$$;
revoke all on function app_private.no_papers_messaged_today(uuid, timestamptz) from public, anon, authenticated;

-- One person, now: {verdict: skip | wait | day2 | day5 | reject, why, clock, deadline}. Any error = skip.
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
  v_reopen timestamptz;
  v_cycles integer;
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
    when u.video_call_booking_uid is not null or u.video_call_outcome is not null
      or u.video_call_starts_at > p_now - interval '7 days' then 'call'
    when exists (select 1 from public.loan_access_requests r
                  where r.user_id = p_user and (r.status = 'pending' or r.created_at > p_now - interval '7 days'
                                                or r.decided_at > p_now - interval '7 days')) then 'call_or_request'
    when exists (select 1 from public.call_events c
                  where c.user_id = p_user and (c.recorded_at > p_now - interval '7 days' or c.call_at > p_now - interval '7 days')) then 'call'
    when exists (select 1 from public.proof_requests r
                  where r.user_id = p_user and (r.status = 'open' or r.created_at > p_now - interval '7 days')) then 'proof_link'
    when exists (select 1 from public.paper_passes p where p.user_id = p_user)
      or exists (select 1 from public.telegram_bot_settings t
                  where t.key = 'income_doc_passes' and position(p_user::text in t.value) > 0) then 'pass'
    -- The team marked the pre-screening good: we told them to book their call.
    when exists (select 1 from public.pre_screenings s where s.user_id = p_user and s.team_decision = 'good') then 'told_to_book'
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
  if v_clock is null then
    return jsonb_build_object('verdict', 'wait', 'why', 'clock');
  end if;
  -- This clock already ended in a turn-down (reopened without a restart): never again on it.
  if exists (select 1 from public.signup_no_papers_steps x where x.user_id = p_user and x.step = 'reject' and x.clock_at >= v_clock) then
    return jsonb_build_object('verdict', 'skip', 'why', 'turned_down_on_this_clock');
  end if;
  select * into s2 from public.signup_no_papers_steps x
   where x.user_id = p_user and x.step = 'day2' and x.clock_at = v_clock and x.voided_at is null;
  select * into s5 from public.signup_no_papers_steps x
   where x.user_id = p_user and x.step = 'day5' and x.clock_at = v_clock and x.voided_at is null;

  -- Claimed over an hour ago, no result and no channel saved: that run died, so nobody knows. The run starts the cycle
  -- again (its day 2 comes 2+ days later), and it is not one of their 2 cycles.
  if (s2.id is not null and s2.result is null and s2.sent_at is null and s2.claimed_at < p_now - interval '1 hour')
     or (s5.id is not null and s5.result is null and s5.sent_at is null and s5.claimed_at < p_now - interval '1 hour') then
    return jsonb_build_object('verdict', 'wait', 'why', 'claim_lost', 'clock', v_clock);
  end if;
  -- Backstop: a warning whose date passed more than 3 days ago no longer counts (the run restarts the cycle).
  if s5.id is not null and s5.deadline < v_today - 3 then
    return jsonb_build_object('verdict', 'wait', 'why', 'stale_warning', 'clock', v_clock);
  end if;
  if p_now >= v_clock + make_interval(days => (p_sw ->> 'dr')::int)
     and s2.sent_at is not null
     and s5.sent_at is not null and s5.sent_at <= p_now - interval '24 hours'
     and s5.deadline is not null and v_today > s5.deadline then
    -- Delivered only by WhatsApp: their reply would be invisible to us, so a person decides.
    if not coalesce(s5.ways && array['Messenger', 'push'], false) then
      return jsonb_build_object('verdict', 'wait', 'why', 'whatsapp_only', 'clock', v_clock, 'step_id', s5.id,
                                'team_told', s5.team_told_at is not null);
    end if;
    -- One message from us a day, the turn-down included: it waits for the next day.
    if app_private.no_papers_messaged_today(p_user, p_now) then
      return jsonb_build_object('verdict', 'wait', 'why', 'messaged_today', 'clock', v_clock);
    end if;
    return jsonb_build_object('verdict', 'reject', 'clock', v_clock, 'deadline', s5.deadline);
  end if;
  if s5.id is not null then
    return jsonb_build_object('verdict', 'wait', 'why', case when s5.sent_at is null then 'day5_not_delivered' else 'after_day5' end,
                              'clock', v_clock);
  end if;
  -- At most 2 cycles per person, counted since the team's last /reopen: a day 2 reminder that was delivered, or tried
  -- on every channel and failed, on its own clock. Not counted: a cycle we ended ourselves (pause, switch, a dead run). After that: no more messages and no turn-down; the team decides (listed once).
  select l.team_cleared_at into v_reopen from public.linked_account_alerts l where l.user_id = p_user;
  if s2.id is null then
    select count(distinct x.clock_at) into v_cycles from public.signup_no_papers_steps x
     where x.user_id = p_user and x.step = 'day2' and x.claimed_at > coalesce(v_reopen, '-infinity'::timestamptz)
       and (x.sent_at is not null or x.result = 'unreached')
       and coalesce(x.void_why, '') not in ('paused', 'switch', 'lost');
    if v_cycles >= 2 then
      return jsonb_build_object('verdict', 'wait', 'why', 'reminded_twice', 'clock', v_clock,
        'team_told', exists (select 1 from public.signup_no_papers_steps x
                              where x.user_id = p_user and x.step = 'team' and x.claimed_at > coalesce(v_reopen, '-infinity'::timestamptz)));
    end if;
  end if;
  -- A day 2 reminder that reached no channel: no day 5 and no turn-down on this cycle.
  if s2.id is not null and s2.sent_at is null then
    return jsonb_build_object('verdict', 'wait', 'why', 'day2_not_delivered', 'clock', v_clock);
  end if;
  if app_private.no_papers_messaged_today(p_user, p_now) then
    return jsonb_build_object('verdict', 'wait', 'why', 'messaged_today', 'clock', v_clock);
  end if;
  -- Never a short week: day 5 only (d5 - d2) days after the day 2 reminder was DELIVERED, and the date it promises
  -- at least (dr - d5) days after it is sent. With 2/5/7 nobody is turned down within 5 days of a delivered day 2.
  if p_now >= v_clock + make_interval(days => (p_sw ->> 'd5')::int)
     and s2.sent_at is not null
     and s2.sent_at <= p_now - make_interval(days => (p_sw ->> 'd5')::int - (p_sw ->> 'd2')::int) then
    return jsonb_build_object('verdict', 'day5', 'clock', v_clock,
      'deadline', greatest((v_clock + make_interval(days => (p_sw ->> 'dr')::int)) at time zone 'Asia/Manila',
                           (p_now + make_interval(days => (p_sw ->> 'dr')::int - (p_sw ->> 'd5')::int)) at time zone 'Asia/Manila')::date);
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

-- Every open cycle (a day2 / day5 row, not voided, no turn-down on its clock): a break in eligibility voids it and
-- restarts the clock now; a cycle whose clock already moved on is voided. p_paused: the rule is paused, so every
-- open cycle breaks. Answers how many were restarted.
create or replace function app_private.no_papers_void_broken(p_sw jsonb, p_now timestamptz, p_paused boolean)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c record;
  st jsonb;
  n integer := 0;
begin
  for c in
    select x.user_id, max(x.clock_at) as clock_at
      from public.signup_no_papers_steps x
     where x.voided_at is null and x.step in ('day2', 'day5')
       and not exists (select 1 from public.signup_no_papers_steps j
                        where j.user_id = x.user_id and j.step = 'reject' and j.clock_at = x.clock_at)
     group by x.user_id
  loop
    if p_paused then
      perform app_private.no_papers_restart(c.user_id, 'paused', p_now);
      n := n + 1;
      continue;
    end if;
    st := app_private.no_papers_state(c.user_id, p_sw, p_now);
    if st ->> 'verdict' = 'skip' then
      perform app_private.no_papers_restart(c.user_id, 'skip:' || coalesce(st ->> 'why', '?'), p_now);
      n := n + 1;
    elsif st ->> 'why' = 'claim_lost' then
      perform app_private.no_papers_restart(c.user_id, 'lost', p_now);
      n := n + 1;
    elsif st ->> 'why' = 'stale_warning' then
      perform app_private.no_papers_restart(c.user_id, 'stale_warning', p_now);
      n := n + 1;
    elsif (st ->> 'clock')::timestamptz is distinct from c.clock_at then
      update public.signup_no_papers_steps x
         set voided_at = p_now,
             void_why = case (st ->> 'clock')::timestamptz
                          when (p_sw ->> 'on_since')::timestamptz then 'switch'
                          when (p_sw ->> 'pause_changed_at')::timestamptz then 'paused'
                          when (p_sw ->> 'paused_until')::timestamptz then 'paused'
                          else 'clock_moved' end
       where x.user_id = c.user_id and x.step in ('day2', 'day5') and x.voided_at is null
         and x.clock_at is distinct from (st ->> 'clock')::timestamptz;
    end if;
  end loop;
  return n;
end;
$$;
revoke all on function app_private.no_papers_void_broken(jsonb, timestamptz, boolean) from public, anon, authenticated;

-- Service role. Step 1 of a run, in its own short call (also at night and while paused): starts again every open cycle
-- that a break, a pause or a dead run ended. Answers how many. Off: 0.
create or replace function public.signup_no_papers_void()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_sw jsonb := app_private.no_papers_switch();
begin
  if v_sw is null then
    return 0;
  end if;
  return app_private.no_papers_void_broken(v_sw, now(), coalesce((v_sw ->> 'paused_until')::timestamptz > now(), false));
end;
$$;
revoke all on function public.signup_no_papers_void() from public, anon, authenticated;
grant execute on function public.signup_no_papers_void() to service_role;

-- Service role. Step 2, after signup_no_papers_void() has committed. {on, night, paused, preview, items: [...],
-- rejects: [user ids, at most 10], check_whatsapp / reminded_twice: [{user_id, username}]}.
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
  v_check jsonb := '[]'::jsonb;
  v_twice jsonb := '[]'::jsonb;
  v_skips jsonb := '{}'::jsonb;
  c record;
  st jsonb;
  v_step_id uuid;
  v_deadline date;
  v_sent integer := 0;
begin
  if v_sw is null then
    if not p_dry then
      return jsonb_build_object('on', false, 'items', '[]'::jsonb, 'rejects', '[]'::jsonb, 'check_whatsapp', '[]'::jsonb);
    end if;
    v_preview := true;
    v_sw := jsonb_build_object('on_since', null, 'd2', 2, 'd5', 5, 'dr', 7, 'paused_until', null);
  end if;
  if not p_dry then
    if not app_private.no_papers_daytime(v_now) then
      return jsonb_build_object('on', true, 'night', true,
                                'items', '[]'::jsonb, 'rejects', '[]'::jsonb, 'check_whatsapp', '[]'::jsonb);
    end if;
    if (v_sw ->> 'paused_until')::timestamptz > v_now then
      return jsonb_build_object('on', true, 'paused', true,
                                'items', '[]'::jsonb, 'rejects', '[]'::jsonb, 'check_whatsapp', '[]'::jsonb);
    end if;
  end if;

  for c in
    select x.id, x.username, x.display_name, x.preferred_locale, x.messenger_psid,
           x.whatsapp_contact_id, x.whatsapp_number, x.whatsapp_verified_at
      from public.users x
     where coalesce(x.loan_access_status::text, 'none') in ('none', 'pending')
       and not coalesce(x.is_test, false)
       and coalesce(x.market, 'PH') <> 'ID'
       and x.ghosted_at is null and x.blocked_for_good_at is null
       and exists (select 1 from public.pre_screenings s where s.user_id = x.id)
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
    if st ->> 'why' = 'reminded_twice' then
      if not (st ->> 'team_told')::boolean then
        if not p_dry then
          v_step_id := null;
          insert into public.signup_no_papers_steps (user_id, step, clock_at, result)
          values (c.id, 'team', (st ->> 'clock')::timestamptz, 'listed')
          on conflict (user_id, step, clock_at) do nothing
          returning id into v_step_id;
          continue when v_step_id is null;
        end if;
        v_twice := v_twice || jsonb_build_array(jsonb_build_object('user_id', c.id, 'username', c.username));
      end if;
      continue;
    end if;
    if st ->> 'why' = 'whatsapp_only' then
      if not (st ->> 'team_told')::boolean then
        if not p_dry then
          update public.signup_no_papers_steps x set team_told_at = v_now
           where x.id = (st ->> 'step_id')::uuid and x.team_told_at is null;
          continue when not found;
        end if;
        v_check := v_check || jsonb_build_array(jsonb_build_object('user_id', c.id, 'username', c.username));
      end if;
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
                            'items', v_items, 'rejects', v_rejects, 'check_whatsapp', v_check,
                            'reminded_twice', v_twice, 'skipped', v_skips);
end;
$$;
revoke all on function public.signup_no_papers_sweep(boolean) from public, anon, authenticated;
grant execute on function public.signup_no_papers_sweep(boolean) to service_role;

-- Service role. One turn-down in ONE transaction (see 20261215260000), now with the cap counted under a lock and
-- the step saved as 'flipped' (rejected, not told yet).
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
  -- One turn-down at a time: the cap below is then counted with every earlier one committed.
  perform pg_advisory_xact_lock(hashtext('signup_no_papers_reject'));
  perform 1 from public.users u where u.id = p_user for update;
  if not found then return 'no_account'; end if;
  if (select count(*) from public.signup_no_papers_steps x
       where x.step = 'reject' and x.result in ('rejected', 'flipped', 'telling', 'told')
         and x.claimed_at > now() - interval '1 hour') >= 10 then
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
    values (p_user, 'reject', (st ->> 'clock')::timestamptz, 'flipped');
  exception when others then
    return case when sqlerrm = 'papers_arrived' then 'papers_arrived' else 'failed' end;
  end;
  return 'rejected';
end;
$$;
revoke all on function public.signup_no_papers_reject(uuid) from public, anon, authenticated;
grant execute on function public.signup_no_papers_reject(uuid) to service_role;

-- Service role. Claims turn-downs not told yet ('flipped' → 'telling'), one person or all, daytime only; each is
-- claimed by exactly one caller. A claim that dies stays 'telling' and is never sent twice.
create or replace function public.signup_no_papers_claim_untold(p_user uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if not app_private.no_papers_daytime() then
    return '[]'::jsonb;
  end if;
  with claimed as (
    update public.signup_no_papers_steps x set result = 'telling', telling_at = now()
     where x.step = 'reject' and x.result = 'flipped' and (p_user is null or x.user_id = p_user)
    returning x.id, x.user_id)
  select coalesce(jsonb_agg(jsonb_build_object(
           'step_id', c.id, 'user_id', c.user_id, 'username', u.username, 'name', u.display_name,
           'locale', u.preferred_locale, 'whatsapp_contact_id', u.whatsapp_contact_id,
           'whatsapp_number', u.whatsapp_number, 'whatsapp_verified_at', u.whatsapp_verified_at)), '[]'::jsonb)
    into v
    from claimed c left join public.users u on u.id = c.user_id;
  return v;
end;
$$;
revoke all on function public.signup_no_papers_claim_untold(uuid) from public, anon, authenticated;
grant execute on function public.signup_no_papers_claim_untold(uuid) to service_role;

-- Service role. The turn-down message went out: 'told', with the channels that took it (empty = nobody reached).
create or replace function public.signup_no_papers_told(p_step uuid, p_ways text[])
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  update public.signup_no_papers_steps x
     set result = 'told', ways = coalesce(p_ways, '{}'), sent_at = case when cardinality(p_ways) > 0 then now() end
   where x.id = p_step and x.result = 'telling'
  returning true;
$$;
revoke all on function public.signup_no_papers_told(uuid, text[]) from public, anon, authenticated;
grant execute on function public.signup_no_papers_told(uuid, text[]) to service_role;

-- Service role. Turn-downs a run claimed more than an hour ago and never marked 'told' (it died while telling):
-- never sent again; listed once for the team (team_told_at).
create or replace function public.signup_no_papers_stuck_telling()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  with stuck as (
    update public.signup_no_papers_steps x set team_told_at = now()
     where x.step = 'reject' and x.result = 'telling' and x.team_told_at is null and x.telling_at < now() - interval '1 hour'
    returning x.user_id)
  select coalesce(jsonb_agg(jsonb_build_object('user_id', s.user_id, 'username', u.username)), '[]'::jsonb)
    into v
    from stuck s left join public.users u on u.id = s.user_id;
  return v;
end;
$$;
revoke all on function public.signup_no_papers_stuck_telling() from public, anon, authenticated;
grant execute on function public.signup_no_papers_stuck_telling() to service_role;
