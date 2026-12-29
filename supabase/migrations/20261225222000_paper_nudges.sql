-- Papers people were asked for and never sent, where no reminder reaches them today (2026-12-25).
-- The proof guard only reminds while a loan request is held for the link (awaiting_proof). A link sent to someone with no
-- request, and a loan form left at "Before you send", get nothing after the first message.
--
-- 1. paper_nudges: those two groups are reminded by the SAME 15-minute run as the proof guard (kyc-cross-check
--    {"proof_guard": true} → _shared/paperNudge.ts). A reminder only: nothing is removed, held, approved or turned down.
--      link  : their newest open link (sent, not expired, at least one paper on it), no request held for it.
--              First reminder 24 h after it was sent.
--      draft : loan form stopped at the papers step and not sent, a paper still missing (paper_states), last touched 20 h
--              to 7 days ago.
--    When in doubt, nothing goes out:
--      * They wrote to us since we asked, by any way we store (wrote_to_us), also "I can't get this" (2) or a note on a paper:
--        a person reads that first. The loan form's group: such words in the last 7 days on a paper still missing.
--      * Something came in since we asked, or a paper of theirs waits for our team or failed on our side
--        (paper_waits_for_us, the lines of proof_came_in): our move, no reminder.
--      * At most one message about papers a day and 3 reminders in any 7 days per person, counted over every system that
--        asks for papers (paper_messages): the proof guard, a link just sent, sign-up without papers, paper questions, the
--        AI's questions, a PDF password. 3 in all per link.
--      * 08:00-21:00 in Manila AND where they are (users.timezone).
--      * Never someone whose next request would be refused or turned down (paper_request_refused), nor anyone the team let
--        through without papers (papers_pass). The loan form's group only while the papers rule is on.
--      * Never a test, blocked, banned or turned-down account, one the team said no to, or Indonesia. Never while a request
--        is held for a link (proof guard, papers_forgotten) or after the guard removed that request, nor once they were
--        approved or funded after the ask. Never about a paper they said they cannot get in the last 7 days.
--      * Nobody we cannot reach (reach: push, Messenger inside its 24 hours, Telegram, a real email): no row, no reminder used up.
--        The dry look names them under "unreachable", so that a person can write to them.
--    SWITCH: telegram_bot_settings 'paper_nudge' = {"on": true}. No row = off, and this file adds no row.
--    Dry look, with the switch off too, sends and writes nothing: select public.paper_nudge_sweep(true);
--    (at night it shows who would be due at 08:00 Manila; "unreachable" = due, but no way to reach them)
-- 2. paper_cant_says: "I can't get this" on the papers step opened Messenger and saved nothing. Now the paper and the
--    reason are saved (say_cant_get_paper) and the team reads them where they read every note on a paper (paper_notes).
--    It decides nothing: the paper stays asked until a person of the team says otherwise.
-- 3. The stuck list (page and 09:10 post) names whoever our reminders cannot reach, so that a person writes to them.
-- Safe to run twice.

-- ── 1 ──
create table if not exists public.paper_nudges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null check (kind in ('link', 'draft')),
  proof_id uuid references public.proof_requests(id) on delete cascade,
  step smallint not null check (step between 1 and 3),
  papers jsonb not null default '[]'::jsonb,
  sent_at timestamptz not null default now(),
  ways text[]
);
comment on table public.paper_nudges is 'Reminders for papers nobody else reminds about (paper_nudge_sweep). kind link = an open proof link, draft = loan form left at the papers step.';
comment on column public.paper_nudges.papers is 'What the reminder named: [{"label": …, "code": …}].';
comment on column public.paper_nudges.ways is 'The ways that took the message (push, Messenger, Telegram, email). Empty = nobody could be reached. Null = the send did not report back.';
create index if not exists paper_nudges_user_sent on public.paper_nudges (user_id, sent_at desc);
create index if not exists paper_nudges_proof on public.paper_nudges (proof_id) where proof_id is not null;
alter table public.paper_nudges enable row level security;
revoke all on table public.paper_nudges from public, anon, authenticated;

create table if not exists public.paper_cant_says (
  user_id uuid not null references public.users(id) on delete cascade,
  paper text not null check (paper in ('papers_history', 'papers_payslips', 'papers_bill', 'papers_electric', 'papers_gscore', 'papers_pay_lands')),
  why text not null check (char_length(why) between 3 and 300),
  said_at timestamptz not null default now(),
  primary key (user_id, paper)
);
comment on table public.paper_cant_says is 'They said they cannot get this paper, and why (say_cant_get_paper). One row per person and paper, the newest. A fact for the team: it changes no rule.';
alter table public.paper_cant_says enable row level security;
revoke all on table public.paper_cant_says from public, anon, authenticated;

create or replace function app_private.paper_nudge_settings()
returns table (is_on boolean, first_h numeric, gap_h numeric, max_n integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text;
  s jsonb;
begin
  begin
    select t.value into v from public.telegram_bot_settings t where t.key = 'paper_nudge';
    s := case when lower(btrim(coalesce(v, ''))) = 'on' then '{"on": true}'::jsonb else coalesce(v, '{}')::jsonb end;
    is_on := coalesce((s->>'on')::boolean, false);
    first_h := greatest(coalesce((s->>'first_h')::numeric, 20), 1);
    -- never more than one a day, never more than 3, whatever the row says
    gap_h := greatest(coalesce((s->>'gap_h')::numeric, 24), 24);
    max_n := least(greatest(coalesce((s->>'max')::integer, 3), 0), 3);
  exception when others then
    is_on := false; first_h := 20; gap_h := 24; max_n := 3;
  end;
  return next;
end;
$$;
revoke all on function app_private.paper_nudge_settings() from public, anon, authenticated;

-- 08:00-21:00 in Manila and where they are. A time zone we do not know counts as Manila.
create or replace function app_private.paper_nudge_awake(p_now timestamptz, p_zone text)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_hour integer;
begin
  if extract(hour from p_now at time zone 'Asia/Manila') not between 8 and 20 then return false; end if;
  begin
    v_hour := extract(hour from p_now at time zone coalesce(nullif(btrim(p_zone), ''), 'Asia/Manila'));
  exception when others then
    return true;
  end;
  return v_hour between 8 and 20;
end;
$$;
revoke all on function app_private.paper_nudge_awake(timestamptz, text) from public, anon, authenticated;

-- Every message about papers we know of, whoever sent it. is_reminder = it asked for something they were already asked for.
create or replace function app_private.paper_messages(p_user uuid)
returns table (at timestamptz, is_reminder boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select n.sent_at, true from public.paper_nudges n where n.user_id = p_user
  union all
  select x.at, x.rem from public.proof_requests p
  cross join lateral (values (p.sent_at, false), (p.reminded_at, true), (p.last_call_at, true), (p.loan_removed_at, false)) x(at, rem)
  where p.user_id = p_user and x.at is not null
  union all
  select coalesce(s.sent_at, s.claimed_at), true from public.signup_no_papers_steps s
  where s.user_id = p_user and s.voided_at is null and coalesce(s.sent_at, s.claimed_at) is not null
  union all
  select x.at, x.rem from public.income_documents d
  cross join lateral (values (d.questions_told_at, true), (d.messenger_asked_at, false), (d.notified_at, false)) x(at, rem)
  where d.user_id = p_user and x.at is not null
  union all
  select x.at, x.rem from public.pre_screenings s
  cross join lateral (values (s.followup_sent_at, false), (s.followup_nudged_at, true), (s.intake_reminded_at, true)) x(at, rem)
  where s.user_id = p_user and x.at is not null
  union all
  select k.asked_at, false from public.locked_pdfs k where k.user_id = p_user and k.asked_at is not null;
$$;
revoke all on function app_private.paper_messages(uuid) from public, anon, authenticated;

-- They wrote to us after p_since, by any way we store. What they say is for a person to read, so any words count, whatever
-- they are about. Not stored anywhere, so not seen here: what they type to the Telegram bot outside a support talk, and an
-- email from an address that is not the one on their account.
create or replace function app_private.wrote_to_us(p_user uuid, p_since timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Messenger, also when the chat was linked to them only later
  select exists (select 1 from public.messenger_contact_events e
                 where e.user_id = p_user and e.kind = 'message' and e.occurred_at > p_since)
      or exists (select 1 from public.messenger_contacts c join public.messenger_contact_events e on e.contact_id = c.contact_id
                 where c.user_id = p_user and e.kind = 'message' and e.occurred_at > p_since)
      or exists (select 1 from public.messenger_meta_links l join public.messenger_inbound i on i.psid = l.meta_psid
                 where l.user_id = p_user and i.created_at > p_since)
      -- the support chat in the app, and emails to support
      or exists (select 1 from public.widget_messages m join public.widget_conversations c on c.id = m.conversation_id
                 where m.sender = 'visitor' and m.created_at > p_since
                   and (position(p_user::text in coalesce(c.bot_context, '')) > 0
                        or lower(btrim(c.visitor_email)) = (select lower(btrim(u.email)) from public.users u where u.id = p_user)
                        or c.messenger_contact_id in (select k.contact_id from public.messenger_contacts k where k.user_id = p_user)))
      -- papers sent by email
      or exists (select 1 from public.email_paper_pickups p where p.user_id = p_user and p.created_at > p_since)
      or exists (select 1 from public.whatsapp_contact_events w where w.user_id = p_user and w.direction = 'in' and w.occurred_at > p_since)
      or exists (select 1 from public.viber_inbox v where v.user_id = p_user and v.received_at > p_since)
      -- a Telegram support talk: its texts are not kept, only that it is open
      or exists (select 1 from public.support_sessions s join public.users u on u.chat_id = s.customer_chat_id
                 where u.id = p_user and (s.status = 'open' or greatest(s.created_at, s.resolved_at) > p_since))
      -- their answers to our other questions
      or exists (select 1 from public.reminder_answers r where r.user_id = p_user and r.created_at > p_since)
      or exists (select 1 from public.cashout_checkins k where k.user_id = p_user and greatest(k.replied_at, k.extras_replied_at) > p_since)
      -- "I can't get this" and the notes next to a paper
      or exists (select 1 from public.paper_cant_says c where c.user_id = p_user and c.said_at > p_since)
      or exists (select 1 from public.paper_notes n where n.user_id = p_user and n.updated_at > p_since);
$$;
revoke all on function app_private.wrote_to_us(uuid, timestamptz) from public, anon, authenticated;

-- Papers they told us something about: "I can't get this" after p_cant, or a note next to the paper after p_note.
create or replace function app_private.papers_they_spoke_of(p_user uuid, p_cant timestamptz, p_note timestamptz)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array(select c.paper from public.paper_cant_says c where c.user_id = p_user and c.said_at > p_cant
               union
               select n.paper from public.paper_notes n where n.user_id = p_user and n.updated_at > p_note);
$$;
revoke all on function app_private.papers_they_spoke_of(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- The papers as the loan form shows them for this amount: over $20 asks for two months of history, and that rule reads the
-- amount from moodeng.ask_usd (my_papers_for sets it for the form). An error gives no papers, so no reminder.
create or replace function app_private.paper_states_for(p_user uuid, p_reason text, p_amount numeric)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_before text := coalesce(current_setting('moodeng.ask_usd', true), '');
  v_out jsonb;
begin
  perform set_config('moodeng.ask_usd', coalesce(p_amount::text, ''), true);
  v_out := app_private.paper_states(p_user, p_reason);
  perform set_config('moodeng.ask_usd', v_before, true);
  return coalesce(v_out, '[]'::jsonb);
exception when others then
  raise warning 'paper_states_for(%): %', p_user, sqlerrm;
  perform set_config('moodeng.ask_usd', v_before, true);
  return '[]'::jsonb;
end;
$$;
revoke all on function app_private.paper_states_for(uuid, text, numeric) from public, anon, authenticated;

-- Our move, not theirs: something came in from them since p_since, or a paper of theirs waits for our team or failed on
-- our side. The lines are those of proof_came_in (which needs a held request). p_link = the link we would remind about.
-- Without a link (the loan form) p_since is their last touch of the form, and they may have written while they filled it in:
-- their words count from a day before that.
create or replace function app_private.paper_waits_for_us(p_user uuid, p_since timestamptz, p_link uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_since is null
      or app_private.wrote_to_us(p_user, case when p_link is null then p_since - interval '1 day' else p_since end)
      or app_private.proof_sent_elsewhere(p_user, p_since)
      or exists (select 1 from public.messenger_attachments m where m.user_id = p_user and coalesce(m.sent_at, m.created_at) > p_since)
      or exists (select 1 from public.borrower_statements b where b.user_id = p_user and b.submitted_at > p_since)
      or exists (select 1 from public.pre_screenings s where s.user_id = p_user and s.sent_at > p_since)
      or exists (select 1 from public.evidence_card_attempts e
                 where e.user_id = p_user
                   and (e.created_at > p_since
                        -- our read of it broke, and nothing newer of that kind came through
                        or (e.failed and e.created_at > p_since - interval '14 days'
                            and not exists (select 1 from public.evidence_card_attempts n
                                            where n.user_id = p_user and n.card = e.card and n.created_at > e.created_at and not coalesce(n.failed, false)))))
      or exists (select 1 from public.proof_requests q
                 where q.user_id = p_user
                   and (q.submitted_at > p_since
                        -- sent on a link and nobody has looked at it yet
                        or (q.status = 'submitted' and q.submitted_at > p_since - interval '30 days')
                        or (q.id is distinct from p_link and q.review = 'ok' and q.reviewed_at > p_since)))
      or exists (select 1 from public.income_documents d
                 where d.user_id = p_user
                   and (d.password_at > p_since
                        or (d.decision = 'approved' and d.decided_at > p_since and coalesce(d.decided_by, 'auto') not like 'auto%')
                        or (d.created_at > p_since - interval '14 days' and d.decision is null
                            and (d.status <> 'done' or d.verdict = 'needs_review'))));
$$;
revoke all on function app_private.paper_waits_for_us(uuid, timestamptz, uuid) from public, anon, authenticated;

-- Would their next loan request be refused by the database, or turned down the moment it is sent? True = no reminder.
-- p_amount null = a link: any amount at all ($1), and without the contacts and the ID check, which a new applicant does after the
-- papers. With an amount (a request left at the papers step): that request, as it is today. The same checks as the triggers on
-- public.loans; it only reads, and an error counts as refused.
create or replace function app_private.paper_request_refused(p_user uuid, p_amount numeric default null)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  u public.users%rowtype;
  v jsonb;
  v_used numeric;
  v_loans integer;
  v_amount numeric := coalesce(p_amount, 1);
begin
  select * into u from public.users x where x.id = p_user;
  if not found then return true; end if;
  -- private.enforce_loan_requests_blocked, app_private.enforce_borrower_role_on_loan
  if coalesce(u.loan_requests_blocked, false) or u.user_role::text = 'lender' then return true; end if;
  -- app_private.block_loans_outside_market
  if exists (select 1 from public.kyc_identities k where k.user_id = p_user and nullif(btrim(k.issuing_state), '') is not null
             and upper(btrim(k.issuing_state)) not in ('PHL', 'IDN'))
     and not exists (select 1 from public.kyc_identities k where k.user_id = p_user
                     and upper(btrim(coalesce(k.issuing_state, ''))) in ('PHL', 'IDN')) then
    return true;
  end if;
  -- app_private.hold_request_decline (betting, "paid in cash" with no trace)
  v := app_private.request_decline_reasons(p_user);
  if v is null or v->>'skip' = 'error' or jsonb_array_length(coalesce(v->'reasons', '[]'::jsonb)) > 0 then return true; end if;

  -- public.enforce_loan_access_approved, private.enforce_loan_request_contact_lines
  if public.get_loan_flow() <> 'open' and u.loan_access_status::text is distinct from 'approved' then return true; end if;
  if p_amount is not null
     and (u.messenger_psid is null or u.messenger_verified_at is null
          or (u.whatsapp_verified_at is null and coalesce(public.get_whatsapp_reminders_enabled(), false))) then
    return true;
  end if;
  -- app_private.enforce_old_loan_contract (my_old_loan_unsigned for this person)
  if app_private.old_loan_contract_on() and app_private.old_loan_extra(p_user) > 0
     and exists (select 1 from public.old_loan_plans p where p.user_id = p_user and p.status = 'active'
                 and not exists (select 1 from public.old_loan_contracts c where c.plan_id = p.id)) then
    return true;
  end if;
  -- public.enforce_borrower_credit_limits, app_private.pace_enforce_request
  if p_amount is not null and not coalesce(u.is_world_id::text = 'ACTIVE' or u.is_didit::text = 'ACTIVE', false) then return true; end if;
  select coalesce(sum(l.loan_amount), 0), count(*) into v_used, v_loans from public.loans l
  where l.borrower_user_id = p_user
    and ((l.loan_status::text = 'Requested' and l.created_at > now() - interval '7 days')
         or (l.loan_status::text = 'Lent' and l.repayment_status::text is distinct from 'Paid'));
  if coalesce(u.mal, 0) > 0 and v_loans >= u.mal then return true; end if;
  if v_used + v_amount > app_private.effective_limit(u.cs) then return true; end if;
  if app_private.pace_mode() <> 'off' and app_private.pace_applies(p_user)
     and v_used + v_amount > app_private.paced_limit_at(p_user, now(), true) then
    return true;
  end if;
  -- a late loan: the app asks them to pay it first
  return exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.loan_status::text = 'Lent'
                 and l.repayment_status::text is distinct from 'Paid' and l.due_date < now());
exception when others then
  raise warning 'paper_request_refused(%): %', p_user, sqlerrm;
  return true;
end;
$$;
revoke all on function app_private.paper_request_refused(uuid, numeric) from public, anon, authenticated;

-- Who is due a reminder at p_now, also whoever none of our ways reaches (reachable = false: the sweep sends them nothing).
-- reach says the same as the sender does (tellPerson in _shared/paperNudge.ts). Reads only.
create or replace function app_private.paper_nudge_rows(p_now timestamptz)
returns table (user_id uuid, kind text, proof_id uuid, token text, step integer, papers jsonb, asked_at timestamptz,
               opened boolean, until timestamptz, reach jsonb, reachable boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with cfg as (select * from app_private.paper_nudge_settings()),
  people as (
    select u.id,
           jsonb_build_object(
             'push', exists (select 1 from public.push_subscriptions s where s.user_id = u.id),
             'messenger_open', exists (select 1 from public.messenger_contacts m where m.user_id = u.id and m.contact_id = u.messenger_psid
                                       and m.stopped_at is null and m.last_seen_at > p_now - interval '24 hours'),
             'telegram', u.chat_id is not null and u.notif_account_activity is distinct from false,
             -- not the made-up address of a sign-up without email (placeholderEmail.ts, the same pattern)
             'email', btrim(coalesce(u.email, '')) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
                      and btrim(u.email) !~* '^(telegram|line|phone|guest|tiktok|facebook)_[^@]+@moodeng[.](app|credit)$'
                      and u.email_unsubscribed_at is null) as reach,
           u.loan_access_approved_at as approved_at, u.timezone
    from public.users u
    where not coalesce(u.is_test, false)
      and u.blocked_for_good_at is null
      and u.account_status::text = 'active'
      and u.loan_access_status::text is distinct from 'rejected'
      and u.market is distinct from 'ID'
      -- the team let them through without papers
      and not app_private.papers_pass(u.id)
      -- the team's newest word on their sign-up is no
      and (select s.team_decision from public.pre_screenings s where s.user_id = u.id order by s.created_at desc limit 1) is distinct from 'not_fit'
      -- a request held for a link: the proof guard and papers_forgotten talk to them (reminders, last call, removed)
      and not exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested'
                      and l.funded_at is null and l.on_hold_reason = 'awaiting_proof')
  ),
  links as (
    select distinct on (p.user_id)
           p.user_id, p.id as proof_id, p.token, p.opened_at, p.expires_at, p.sent_at,
           greatest(p.sent_at, p.reminded_at, p.last_call_at) as told_at,
           -- asked again: what counts is what came after that word
           greatest(p.sent_at, case when p.review = 'ask_again' then p.reviewed_at end) as since,
           cant.ids as cant,
           p.review is not distinct from 'ask_again' as again, p.items,
           case when p.review = 'ask_again' and btrim(coalesce(p.review_note, '')) <> ''
                then jsonb_build_array(jsonb_build_object('label', btrim(p.review_note)))
                else (select coalesce(jsonb_agg(jsonb_build_object('label', i->>'label') order by o), '[]'::jsonb)
                      from jsonb_array_elements(p.items) with ordinality t(i, o)
                      where btrim(coalesce(i->>'label', '')) <> ''
                        and not coalesce(i->>'id' = any(cant.ids), false)) end as papers,
           -- the proof guard's reminders about this link count too: 3 in all, whoever sent them
           (select count(*) from public.paper_nudges n where n.proof_id = p.id)
             + (p.reminded_at is not null and p.reminded_at > p.sent_at)::integer
             + (p.last_call_at is not null and p.last_call_at > p.sent_at)::integer as n
    from public.proof_requests p
    -- "I can't get this" (said since we asked, or in the last 7 days) and notes on a paper (since we asked), as the items a
    -- link can ask it with
    cross join lateral (select array(select unnest(app_private.paper_link_items(s.paper))
                                     from unnest(app_private.papers_they_spoke_of(p.user_id, least(p.sent_at, p_now - interval '7 days'), p.sent_at)) s(paper)) as ids) cant
    where p.status = 'open' and p.sent_at is not null and p.declined_at is null
      and p.expires_at > p_now + interval '1 hour'
      -- the guard removed the request this link held and told them so: that was the last word
      and (p.loan_removed_at is null or p.loan_removed_at < p.sent_at)
      and jsonb_typeof(p.items) = 'array'
      and exists (select 1 from jsonb_array_elements(p.items) i where i->>'kind' = 'proof')
      -- "Ask them" on New applicants: the team asks again from the board (applicantAsk.ts)
      and not exists (select 1 from jsonb_array_elements(p.items) i where i->>'id' = 'applicant_ask')
    order by p.user_id, p.sent_at desc
  ),
  link_due as (
    select l.user_id, 'link'::text as kind, l.proof_id, l.token, (l.n + 1)::integer as step, l.papers, l.told_at as asked_at,
           l.opened_at is not null as opened, l.expires_at as until
    from links l join people w on w.id = l.user_id cross join cfg c
    where l.n < c.max_n
      and l.told_at <= p_now - make_interval(secs => (3600 * c.gap_h)::double precision)
      -- the note of an asked-again link is one text: with a paper on it they cannot get, a person looks first
      and not (l.again and exists (select 1 from jsonb_array_elements(l.items) i where i->>'id' = any(l.cant)))
      and not app_private.paper_waits_for_us(l.user_id, l.since, l.proof_id)
      -- approved or funded since: the ask was overtaken (as in proof_hold_needed)
      and (w.approved_at is null or w.approved_at <= l.sent_at)
      and not exists (select 1 from public.loans f where f.borrower_user_id = l.user_id and f.funded_at > l.sent_at)
      and not app_private.paper_request_refused(l.user_id)
  ),
  drafts as (
    select d.user_id, d.updated_at, d.amount, st.states,
           (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('label', x->>'label',
                     -- where the pay arrives: its "too old" means it stops too early, not "we need last month"
                     'code', case when x->>'id' is distinct from 'papers_pay_lands' then x->>'code' end)) order by o), '[]'::jsonb)
            from jsonb_array_elements(st.states) with ordinality t(x, o)
            where x->>'state' in ('missing', 'not_enough') and btrim(coalesce(x->>'label', '')) <> '') as papers,
           (select count(*) from public.paper_nudges n where n.user_id = d.user_id and n.kind = 'draft'
              and n.sent_at > p_now - interval '14 days') as n -- (one draft row per person, used again and again: its started_at says nothing)
    from public.loan_request_drafts d
    cross join lateral (select app_private.paper_states_for(d.user_id, d.reason, d.amount) as states) st
    where d.stopped_at = 'papers' and d.sent_at is null and d.loan_id is null
      -- the rule is off: the form asks for nothing
      and app_private.papers_rule_on()
      and d.updated_at > p_now - interval '7 days'
      and d.user_id in (select p.id from people p)
      and not exists (select 1 from public.loans l where l.borrower_user_id = d.user_id and l.created_at > d.updated_at)
  ),
  draft_due as (
    select d.user_id, 'draft'::text as kind, null::uuid as proof_id, null::text as token, (d.n + 1)::integer as step, d.papers,
           d.updated_at as asked_at, true as opened, null::timestamptz as until
    from drafts d cross join cfg c
    where d.n < c.max_n and jsonb_array_length(d.papers) > 0
      and d.updated_at <= p_now - make_interval(secs => (3600 * c.first_h)::double precision)
      -- another paper of the same request is being read, or waits for our team
      and not exists (select 1 from jsonb_array_elements(d.states) x where x->>'state' in ('reading', 'waiting_team'))
      -- "I can't get this" or a note, in the last 7 days, on a paper that is still missing: our team's move, however often they
      -- open the form again. Not a reminder about the other papers either: the form would refuse them because of this one.
      and not exists (select 1 from jsonb_array_elements(d.states) x where x->>'state' in ('missing', 'not_enough')
                      and x->>'id' = any(app_private.papers_they_spoke_of(d.user_id, p_now - interval '7 days', p_now - interval '7 days')))
      and not app_private.paper_waits_for_us(d.user_id, d.updated_at)
      and not app_private.paper_request_refused(d.user_id, coalesce(d.amount, 1))
  ),
  due as (
    -- one reminder per person: what the team asked for comes first
    select distinct on (x.user_id) x.*
    from (select * from link_due union all select * from draft_due) x
    order by x.user_id, (x.kind = 'link') desc, x.asked_at
  )
  select d.user_id, d.kind, d.proof_id, d.token, d.step, d.papers, d.asked_at, d.opened, d.until, p.reach,
         jsonb_path_exists(p.reach, '$.* ? (@ == true)') as reachable
  from due d
  join people p on p.id = d.user_id
  cross join cfg c
  where jsonb_array_length(d.papers) > 0
    and app_private.paper_nudge_awake(p_now, p.timezone)
    -- one message about papers a day, 3 reminders in any 7 days, whoever sent them
    and not exists (select 1 from app_private.paper_messages(d.user_id) m where m.at > p_now - make_interval(secs => (3600 * c.gap_h)::double precision))
    and (select count(*) from app_private.paper_messages(d.user_id) m where m.is_reminder and m.at > p_now - interval '7 days') < c.max_n;
$$;
revoke all on function app_private.paper_nudge_rows(timestamptz) from public, anon, authenticated;

-- p_dry (the default): what would go out, the switch does not matter, nothing is written.
-- Not dry: only with the switch on; each reminder is written down BEFORE it is sent, so a crash can never send it twice.
create or replace function public.paper_nudge_sweep(p_dry boolean default true, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_on boolean;
  v_now timestamptz := p_now;
  v_items jsonb := '[]'::jsonb;
  v_unreachable jsonb;
  v_id uuid;
  r record;
begin
  select s.is_on into v_on from app_private.paper_nudge_settings() s;
  v_on := coalesce(v_on, false);
  if not coalesce(p_dry, true) then
    if not v_on then
      return jsonb_build_object('on', false, 'items', '[]'::jsonb);
    end if;
    -- two runs at the same moment: the second does nothing
    if not pg_try_advisory_xact_lock(hashtextextended('paper_nudge_sweep', 0)) then
      return jsonb_build_object('on', true, 'busy', true, 'items', '[]'::jsonb);
    end if;
  else
    -- a dry look at night: who would be due when the day starts
    v_now := app_private.proof_guard_daytime(p_now);
  end if;
  -- at most 10 a run, the longest-waiting first; the rest go with the next run
  for r in select * from app_private.paper_nudge_rows(v_now) x where x.reachable order by x.asked_at limit 10 loop
    v_id := null;
    if not coalesce(p_dry, true) then
      insert into public.paper_nudges (user_id, kind, proof_id, step, papers, sent_at)
      values (r.user_id, r.kind, r.proof_id, r.step, r.papers, v_now)
      returning id into v_id;
    end if;
    v_items := v_items || jsonb_build_object(
      'id', v_id, 'user_id', r.user_id, 'kind', r.kind, 'proof_id', r.proof_id, 'token', r.token, 'step', r.step,
      'papers', r.papers, 'asked_at', r.asked_at, 'opened', r.opened, 'until', r.until, 'reach', r.reach);
  end loop;
  if coalesce(p_dry, true) then
    -- due, but there is no way to reach them: for a person to write to
    select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'kind', x.kind, 'step', x.step, 'papers', x.papers,
                                                 'asked_at', x.asked_at, 'opened', x.opened) order by x.asked_at), '[]'::jsonb)
      into v_unreachable from app_private.paper_nudge_rows(v_now) x where not x.reachable;
    return jsonb_build_object('on', v_on, 'dry', true, 'as_of', v_now, 'items', v_items, 'unreachable', v_unreachable);
  end if;
  return jsonb_build_object('on', v_on, 'dry', false, 'as_of', v_now, 'items', v_items);
end;
$$;
revoke all on function public.paper_nudge_sweep(boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.paper_nudge_sweep(boolean, timestamptz) to service_role;

-- ── 2 ──
create or replace function public.say_cant_get_paper(p_paper text, p_why text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  -- one line of plain text: no control characters, no long gaps
  v_why text := left(btrim(regexp_replace(translate(coalesce(p_why, ''), '·', ','), '[[:space:][:cntrl:]]+', ' ', 'g')), 240);
  v_old text;
  v_note text;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'signed_out'); end if;
  if p_paper is null or p_paper not in ('papers_history', 'papers_payslips', 'papers_bill', 'papers_electric', 'papers_gscore', 'papers_pay_lands') then
    return jsonb_build_object('ok', false, 'reason', 'paper');
  end if;
  if char_length(v_why) < 3 then return jsonb_build_object('ok', false, 'reason', 'say_why'); end if;
  insert into public.paper_cant_says (user_id, paper, why, said_at) values (v_uid, p_paper, v_why, now())
  on conflict (user_id, paper) do update set why = excluded.why, said_at = excluded.said_at;
  -- The team reads it where they read every note on a paper: the newest one per paper. So what they wrote there earlier
  -- today stays in it, whole, behind this ("Can't get this: … · the older note"); the reason is cut first (whole above).
  perform pg_advisory_xact_lock(hashtextextended('paper_note:' || v_uid::text || p_paper, 0));
  select n.note into v_old from public.paper_notes n
  where n.user_id = v_uid and n.paper = p_paper and n.created_at > now() - interval '1 day'
  order by n.created_at desc limit 1;
  if v_old like 'Can''t get this%' then
    v_old := case when position(' · ' in v_old) > 0 then substr(v_old, position(' · ' in v_old) + 3) end;
  end if;
  v_old := nullif(btrim(coalesce(v_old, '')), '');
  v_note := 'Can''t get this: ' || v_why;
  if v_old is not null then
    v_note := case when 297 - char_length(v_old) >= 26 then left(v_note, 297 - char_length(v_old)) else 'Can''t get this' end || ' · ' || v_old;
  end if;
  return jsonb_build_object('ok', true, 'note', public.save_paper_note(p_paper, v_note)->>'note');
end;
$$;
revoke all on function public.say_cant_get_paper(text, text) from public, anon;
grant execute on function public.say_cant_get_paper(text, text) to authenticated;

-- ── 3 ── the stuck list (20261225219000, already on live: these two functions are its own, with only this changed)
-- person_reach: the made-up address of a sign-up by guest, TikTok or Facebook is not an email way either.
-- stuck_people_rows: whoever has an open link and no way our reminders use, gets one sentence more, for a person to write to
-- them. Their step, whose move it is and every count stay as they were.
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
    'email', coalesce(u.email, '') <> '' and u.email !~* '^(telegram|line|phone|guest|tiktok|facebook)_[^@]+@moodeng\.(app|credit)$'
             and u.email_unsubscribed_at is null);
$$;
revoke all on function app_private.person_reach(public.users) from public, anon, authenticated;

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
      'team_line', app_private.stage_team_line(g.st) || case when h.by_hand then ' Our reminders cannot reach them: write to them by hand.' else '' end,
      'request', case when g.st -> 'detail' ? 'request_id'
                      then jsonb_build_object('amount', g.st -> 'detail' -> 'amount', 'hold', g.st -> 'detail' -> 'hold') end,
      -- RISK HOOK (docs/RISK_GROUPS.md): for reading only. Never use it for the order, the stage or who is listed.
      'risk', app_private.stage_risk(u.id))
      -- for the daily post; only on the people it is about
      || case when h.by_hand then '{"write_by_hand": true}'::jsonb else '{}'::jsonb end
    order by case g.st ->> 'whose' when 'us' then 0 when 'system' then 1 when 'them' then 2 else 3 end,
             (g.st ->> 'since')::timestamptz nulls last), '[]'::jsonb)
    from span, staged g
    join public.users u on u.id = g.id
    -- their newest link is open and not answered a day after our last word, and none of the ways our reminders use is there
    cross join lateral (
      select g.st ->> 'whose' = 'them' and g.st ->> 'stage' in ('asked', 'papers')
         and not coalesce((g.st -> 'reach' ->> 'push')::boolean, false)
         and not coalesce((g.st -> 'reach' ->> 'messenger_open')::boolean, false)
         and not (coalesce((g.st -> 'reach' ->> 'telegram')::boolean, false) and u.notif_account_activity is distinct from false)
         and not coalesce((g.st -> 'reach' ->> 'email')::boolean, false)
         and coalesce((select k.status = 'open' and k.sent_at is not null and k.declined_at is null and k.expires_at > now()
                              and greatest(k.sent_at, k.reminded_at, k.last_call_at) <= now() - interval '24 hours'
                         from public.proof_requests k where k.user_id = u.id order by k.created_at desc limit 1), false) as by_hand) h
   where g.st ->> 'stage' not in ('active', 'closed')
     and g.st ->> 'blocker' is distinct from 'other_market'
     and not (g.st ->> 'blocker' = 'request_expired' and (g.st ->> 'since')::timestamptz < span.since);
$$;
revoke all on function app_private.stuck_people_rows(integer) from public, anon, authenticated;
