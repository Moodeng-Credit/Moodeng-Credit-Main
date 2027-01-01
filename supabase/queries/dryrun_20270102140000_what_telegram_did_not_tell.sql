-- DRY RUN of 20270102140000_what_telegram_did_not_tell. Changes nothing, posts nothing, calls nothing.
-- Run this ONE statement. The last line raises an error on purpose: everything is rolled back and the answer comes back in the error text.
-- Names are initials. It reads the list of stuck people once (about as long as Admin → Stuck people takes to open) and holds the new
-- triggers' tables for that time, so run it at a quiet minute (it gives up after 3 s of waiting for a lock).
--
-- "switches" MUST be five times off, and reply_wait_quiet_min 30. "new_rules" MUST be 1, "rules_changed" MUST be 0. "areas" = as before. "job" = when the money post would run.
-- "queued" MUST be 0 (telegram_outbox), "called" MUST be 0 (net.http_post), "kept" MUST be 0 (admin_message_refs), "money_call_while_off" MUST be null.
-- "guard": a team group gives the group of its area, "person" and "lenders" MUST be null. "levels_changed" MUST be 0: the plan of the last 300 posts, before and after.
-- "money" = the post of the last evening. "due" = the lines of today's due list that get a tail, and "due_lines" = all lines.
-- "queue" = the third part of the queue post. "waiting" = cards that would stand open now if the card had been on for 7 days, newest first (no words of theirs).
-- The texts are made here in SQL after the same rules; the real ones are made by moneyDay.ts, teamLoansDue.ts, queueReady.ts, replyWaitCard.ts.
do $do$
declare
  v_rules jsonb;
  v_queue bigint; v_called bigint; v_refs bigint;
  v_plan jsonb; v_loud int;
  f jsonb; v_money text; v_due jsonb; v_lines int; v_ready text; v_wait jsonb; v_list jsonb;
  v_out jsonb;
begin
  select jsonb_object_agg(t.id, to_jsonb(t)) into v_rules from public.team_post_rules t;
  select count(*) into v_queue from private.telegram_outbox;
  select count(*) into v_called from net.http_request_queue;
  select count(*) into v_refs from public.admin_message_refs;
  create temp table dry_lines on commit drop as
    select p.chat_id, p.title, public.team_post_plan(p.chat_id, p.title, p_can_move => true, p_count => false) as was from public.team_posts p order by p.last_at desc limit 300;
  execute $mig$-- What the team's Telegram did not tell (2027-01-01, round 4 of the clean-up of the team posts). FIVE SWITCHES, ALL SHIP OFF: rows of
-- telegram_bot_settings. Only 'on' is on; a row that is missing or reads anything else is off.
--
--   money_day_post      one post at 21:06 Bangkok: money in, money out          loan-weekly-digest {event: 'money_day'}, _shared/moneyDay.ts
--   loans_due_promises  "· promised Fri 3 Jan" behind a name on the due list    loan-weekly-digest {event: 'team_due'}, _shared/teamLoansDue.ts
--   reply_wait_card     one card per person who waits for our reply             sendpulse-events, _shared/replyWaitCard.ts
--   queue_ready_part    "💚 Ready, no loan yet" under the queue                 close-people, _shared/queuePost.ts
--   board_card_waits    "⏳ 24 hours on the board" on the card of a request     close-people, _shared/boardWaits.ts
--
-- On:    update public.telegram_bot_settings set value = 'on' where key = 'money_day_post';
-- Look:  supabase/queries/money_day_look.sql, supabase/queries/reply_cards_look.sql
--
-- And without a switch: team_post_plan only moves a post that was sent to one of the team's own groups (part 1).
-- APPLY THIS BEFORE the functions are uploaded. Nothing is sent by this file. Safe to run again.
set lock_timeout = '3s';

-- ── 1. Only a post to a team group can be moved ────────────────────────────────
-- From the live definition; my lines are marked. Until now an area that is on gave a group for ANY chat that was asked for.
CREATE OR REPLACE FUNCTION public.team_post_plan(p_chat_id text, p_text text, p_about uuid[] DEFAULT '{}'::uuid[], p_mentioned uuid[] DEFAULT '{}'::uuid[], p_has_action_buttons boolean DEFAULT false, p_has_reply boolean DEFAULT false, p_is_edit boolean DEFAULT false, p_count boolean DEFAULT true, p_can_move boolean DEFAULT false, p_buttons text[] DEFAULT '{}'::text[], p_areas text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  cfg jsonb;
  v_mark text;
  v_text text := coalesce(p_text, '');
  v_line text;
  v_discord boolean := coalesce(p_chat_id, '') like 'discord:%';
  r record;
  v_hit boolean;
  v_level text := 'normal';
  v_label text := 'other posts';
  v_urgent boolean := false;
  v_send boolean;
  v_silent boolean;
  v_hour integer;
  v_from integer;
  v_to integer;
  v_night boolean;
  v_people uuid[];
  v_reply bigint;
  v_area text; -- 20270102110000: the area of the rule that matched
  v_areas jsonb; -- 20270102110000: the areas that are on
  v_to_chat text; -- 20270102110000: the group of that area, null = the post stays
  v_chat text := p_chat_id; -- 20270102110000: the group the post will stand in
begin
  select value::jsonb into cfg from public.telegram_bot_settings where key = 'team_post_plan';
  if cfg is null or coalesce((cfg->>'on')::boolean, false) is not true then
    return jsonb_build_object('on', false, 'send', true);
  end if;

  -- The first line, made as log_team_post makes its title. An edited card may still carry the mark.
  v_mark := nullif(cfg->>'mark', '');
  if v_mark is not null and starts_with(v_text, v_mark) then
    v_text := substr(v_text, length(v_mark) + 1);
  end if;
  v_line := btrim(regexp_replace(split_part(btrim(v_text, E' \n\r\t'), E'\n', 1), '<[^>]+>', '', 'g'));

  for r in
    select t.pattern, t.level, t.label, t.urgent, t.area -- 20270102110000: area
    from public.team_post_rules t
    where t.active
      and (
        t.chat_key is null
        or (v_discord and t.chat_key in ('discord', p_chat_id))
        or (not v_discord and exists (
          select 1 from public.telegram_bot_settings s
          where s.key = t.chat_key and btrim(s.value, E'" \n\r\t') = btrim(p_chat_id)
        ))
      )
    order by t.position, t.id
  loop
    begin
      v_hit := v_line ~* r.pattern;
    exception when others then
      v_hit := false; -- a pattern that can't be read is skipped
    end;
    if v_hit then
      v_level := r.level;
      v_label := r.label;
      v_urgent := r.urgent;
      v_area := r.area; -- 20270102110000: new
      exit;
    end if;
  end loop;

  -- 20270102110000: the group where this kind belongs, when its area is on. Never for an edit or an answer: they stay with their
  -- message. Never a card to a group where telegram-webhook does not take its buttons, and never out of the groups of
  -- team_post_fixed_chats(). Anything odd = the post stays.
  if v_area is not null and not v_discord and coalesce(p_can_move, false) and not coalesce(p_has_reply, false) and not coalesce(p_is_edit, false) then
    v_areas := case when p_areas is not null then to_jsonb(p_areas) else cfg->'areas' end;
    if jsonb_typeof(v_areas) = 'array' and v_areas ? v_area and public.team_post_buttons_ok(v_area, p_buttons)
       and not (btrim(p_chat_id) = any (public.team_post_fixed_chats()))
       and exists (select 1 from public.telegram_bot_settings s where s.key like '%\_chat\_id' and s.key <> 'lender_group_chat_id' -- 20270102140000: only out of a team group
                    and btrim(s.value, E'" \n\r\t') = btrim(p_chat_id)) then -- 20270102140000
      select btrim(s.value, E'" \n\r\t') into v_to_chat from public.telegram_bot_settings s where s.key = 'area_' || v_area || '_chat_id';
      if v_to_chat !~ '^-[0-9]{5,20}$' or v_to_chat = btrim(p_chat_id) then v_to_chat := null; end if;
      v_chat := coalesce(v_to_chat, p_chat_id);
    end if;
  end if;

  v_send := not (v_level = 'log' and not coalesce(p_has_action_buttons, false) and not coalesce(p_is_edit, false));

  v_hour := extract(hour from now() at time zone coalesce(
    (select nullif(btrim(value, E'" \n\r\t'), '') from public.telegram_bot_settings where key = 'team_timezone'), 'Asia/Bangkok'));
  v_from := (cfg #>> '{night,from}')::integer;
  v_to := (cfg #>> '{night,to}')::integer;
  v_night := coalesce(case when v_from <= v_to then v_hour >= v_from and v_hour < v_to else v_hour >= v_from or v_hour < v_to end, false);
  v_silent := not coalesce(p_is_edit, false) and (v_level = 'fyi' or (v_night and not v_urgent));

  -- Under the person's last post here, when the post is about exactly one person.
  if coalesce((cfg->>'threads')::boolean, false) and not v_discord
     and not coalesce(p_has_reply, false) and not coalesce(p_is_edit, false) then
    select coalesce(array_agg(distinct u), '{}') into v_people from unnest(p_about) as u where u is not null;
    if cardinality(v_people) = 0 then
      -- Team members named on a post ("by @someone") aren't who it is about.
      select coalesce(array_agg(distinct m), '{}') into v_people
      from unnest(p_mentioned) as m
      where m is not null and not exists (select 1 from public.admin_users a where a.user_id = m and a.active);
    end if;
    if cardinality(v_people) = 1 then
      select t.message_id into v_reply
      from public.team_posts t
      where t.user_id = v_people[1] and t.chat_id = v_chat -- 20270102110000: was p_chat_id
        and t.message_id is not null
        and t.last_at > now() - coalesce((cfg->>'thread_hours')::numeric, 72)::double precision * interval '1 hour'
      order by t.last_at desc
      limit 1;
    end if;
  end if;

  if coalesce(p_count, true) and not coalesce(p_is_edit, false) then
    insert into public.team_post_counts as c (hour, chat_id, level, label, n)
    values (date_trunc('hour', now()), v_chat, -- 20270102110000: was p_chat_id
      case when v_send then v_level else 'held' end, v_label, 1)
    on conflict (hour, chat_id, level, label) do update set n = c.n + 1;
  end if;

  return jsonb_build_object(
    'on', true,
    'level', v_level,
    'label', v_label,
    'send', v_send,
    'silent', v_silent,
    'reply_to', v_reply,
    'mark', case when v_level = 'act' then v_mark end,
    'bold', coalesce((cfg->>'bold')::boolean, false),
    -- The mark whatever the level: an edit takes it out of the old text (a decided card no longer needs anyone).
    'strip', v_mark,
    -- 20270102110000: where it goes instead of the chat asked for (null = there), and the area of its rule
    'chat', v_to_chat,
    'area', v_area
  );
exception when others then
  return jsonb_build_object('on', false, 'send', true);
end;
$function$;

-- ── 2. The switches ────────────────────────────────────────────────────────────
insert into public.telegram_bot_settings (key, value, description) values
  ('money_day_post', 'off', 'on = one post a day at 21:06 Bangkok with the money that came in and went out.'),
  ('loans_due_promises', 'off', 'on = the morning due list says who promised, who got more days, who asked for them.'),
  ('reply_wait_card', 'off', 'on = one card per person who wrote on Messenger, closed when somebody of the team answers.'),
  ('queue_ready_part', 'off', 'on = the queue post also names approved people without a loan and requests nobody funded for a day.'),
  ('reply_wait_quiet_min', '30', 'No switch: after this many minutes without a message from them, their next one makes a new card with sound (reply_wait_card).'),
  ('board_card_waits', 'off', 'on = the card of a request says so, once, after 24 hours on the board without a lender.')
on conflict (key) do nothing;

create or replace function app_private.team_switch_on(p_key text) returns boolean
 language sql stable security definer set search_path to ''
as $function$
  select coalesce((select lower(btrim(s.value, E'" \n\r\t')) = 'on' from public.telegram_bot_settings s where s.key = p_key), false)
$function$;

-- ── 3. The one new kind of post ────────────────────────────────────────────────
-- The card of a borrower's message keeps its first line, so its rule (area reply) is there already.
insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 140, '^💵 Money today · ', 'normal', 'the money of the day', false, true, 'money_in', 'moneyDay.ts, 21:06 Bangkok. Information: nothing ends it'
 where not exists (select 1 from public.team_post_rules t where t.pattern = '^💵 Money today · ');

-- ── 4. Money, once a day ───────────────────────────────────────────────────────
-- The 24 hours up to the last 21:00 in Bangkok before p_at: what comes in after the post is in the next one, and nothing is in two.
-- Where each number comes from (the same as in the post about the one event):
--   repaid      loans.repaid_at + repaid_amount, less the part that was paid before. A first part: state_events 'partial'.
--               Closed without money (paid outside, given back, forgiven) has no repaid_at and is not in it.
--   auto        what auto-pay itself sent (auto_repays.amount), which can be less than the repayment: the rest was paid by hand
--   parts_open  a second part of a loan that is still not paid: only repay_payment_facts knows it, without an amount
--   funded      loans.funded_at + loan_amount: money out, said once
--   cashed_out  withdrawals: the borrower's own money on its way to an exchange, in no sum
--   partners    affiliate_payments (one row a transfer); payouts marked as paid that no transfer covers count by themselves
--   vault       credit_facility_ledger: paid back (out), lent to us (in)
--   lenders     loan_refunds and lender_covers: what we gave back to a lender
-- Left out: test loans, test people, and loans the team marked "not counted" (loan_not_counted).
create or replace function public.money_day_facts(p_at timestamptz default now()) returns jsonb
 language sql stable security definer set search_path to ''
as $function$
  with t as (select (date_trunc('day', (p_at at time zone 'Asia/Bangkok') - interval '21 hours') + interval '21 hours') at time zone 'Asia/Bangkok' as till),
  w as (select t.till - interval '24 hours' as since, t.till from t),
  counted as (
    select l.* from public.loans l
     where coalesce(l.is_test, false) = false and not exists (select 1 from public.loan_not_counted n where n.loan_id = l.id)),
  paid as (
    select l.id, true as whole,
           greatest(coalesce(l.repaid_amount, l.total_repayment_amount, 0) - coalesce((
             select max((e.meta->>'repaid_amount')::numeric) from public.state_events e
              where e.kind = 'loan' and e.ref_id = l.id::text and e.to_state = 'partial' and e.created_at < l.repaid_at), 0), 0) as amount
      from counted l, w
     where l.repaid_at >= w.since and l.repaid_at < w.till and l.repayment_status::text = 'Paid' and l.refunded_at is null and l.offplatform_settled_at is null
    union all
    select l.id, false, coalesce((e.meta->>'repaid_amount')::numeric, 0)
      from w join public.state_events e on e.created_at >= w.since and e.created_at < w.till and e.kind = 'loan' and e.to_state = 'partial'
      join counted l on l.id = app_private.team_post_uuid(e.ref_id)),
  auto as (
    select a.amount from public.auto_repays a join counted l on l.id = a.loan_id, w
     where a.status = 'paid' and l.refunded_at is null and l.offplatform_settled_at is null
       -- Its row is marked paid some seconds after the loan: at 21:00 both belong to the same day.
       and case when l.repaid_at between a.updated_at - interval '5 minutes' and a.updated_at then l.repaid_at else a.updated_at end >= w.since
       and case when l.repaid_at between a.updated_at - interval '5 minutes' and a.updated_at then l.repaid_at else a.updated_at end < w.till),
  parts as (
    select count(*) as n from public.repay_payment_facts f, w where f.created_at >= w.since and f.created_at < w.till and not f.closed_loan
       and exists (select 1 from counted l where l.id = f.loan_id)
       -- The first part has its state_events row, written by the same payment.
       and not exists (select 1 from public.state_events e where e.kind = 'loan' and e.ref_id = f.loan_id::text and e.to_state = 'partial'
                        and e.created_at between f.created_at - interval '5 minutes' and f.created_at + interval '5 minutes')),
  funded as (select l.id, l.loan_amount as amount from counted l, w where l.funded_at >= w.since and l.funded_at < w.till),
  cashed as (
    select x.amount from public.withdrawals x join public.users u on u.id = x.borrower_user_id, w
     where x.created_at >= w.since and x.created_at < w.till and u.is_test is not true),
  partners as (
    select p.amount from public.affiliate_payments p, w where p.sent_at >= w.since and p.sent_at < w.till
    union all
    select coalesce(p.amount, c.payout_amount, 0) from public.referral_code_payouts p join public.referral_codes c on c.id = p.referral_code_id, w
     where p.status = 'paid' and p.paid_at >= w.since and p.paid_at < w.till and coalesce(p.paid_by, '') not like '%paid ahead%'
       and not exists (select 1 from public.affiliate_payments a where a.owner_user_id = p.owner_user_id and a.sent_at between p.paid_at - interval '1 hour' and p.paid_at + interval '1 hour')
    union all
    select r.amount_usd from public.interest_refunds r, w
     where r.status = 'sent' and r.sent_at >= w.since and r.sent_at < w.till and r.tx_hash is not null and r.voucher_claim_id is null
       and not exists (select 1 from public.affiliate_payments a where a.owner_user_id = r.user_id and a.sent_at between r.sent_at - interval '1 hour' and r.sent_at + interval '1 hour')),
  vault as (
    select g.kind, abs(g.amount_usd) as amount from public.credit_facility_ledger g, w
     where g.occurred_at >= w.since and g.occurred_at < w.till and g.kind in ('principal_return', 'interest_payment', 'advance')),
  lenders as (
    select r.amount from public.loan_refunds r, w where r.created_at >= w.since and r.created_at < w.till and exists (select 1 from counted l where l.id = r.loan_id)
    union all
    select c.amount from public.lender_covers c, w where c.created_at >= w.since and c.created_at < w.till and exists (select 1 from counted l where l.id = c.loan_id)),
  -- What stands out: [order, what, line, user, came today]. The first line of the post that told it.
  odd as (
    select 1 as o, a.created_at as at, 'held' as what, split_part(a.original_text, E'\n', 1) as line, a.user_id, a.created_at >= w.since as today
      from public.admin_message_refs a, w
     where a.kind = 'money' and a.channel = 'telegram' and a.asks and a.state in ('open', 'old', 'again') and a.original_payload->>'waits' is distinct from 'limit'
    union all
    select 2, p.first_at, 'warned', p.title, p.user_id, true
      from public.team_posts p, w
     where p.first_at >= w.since and p.first_at < w.till
       and p.title ~ '^(NEEDS YOU · )?(🚨 Funded .+, although|🛡️? Funded .+ although|🔓 Cap override: |⚠️? .+ was funded OVER their cap|⚠️? .+ chose to fund .+ WITHOUT)'
    union all
    select 3, a.created_at, 'cashout', split_part(a.original_text, E'\n', 1), a.user_id, a.created_at >= w.since
      from public.admin_message_refs a, w
     where a.kind = 'cashout_help' and a.channel = 'telegram' and a.asks and a.state in ('open', 'old', 'again'))
  select jsonb_build_object(
    'since', (select since from w), 'till', (select till from w),
    'repaid', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(amount), 0), 'parts', count(*) filter (where not whole)) from paid),
    'auto', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(amount), 0)) from auto),
    'parts_open', (select n from parts),
    'funded', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(amount), 0)) from funded),
    'cashed_out', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(amount), 0)) from cashed),
    'partners', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(amount), 0)) from partners),
    'vault_out', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(amount), 0)) from vault where kind <> 'advance'),
    'vault_in', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(amount), 0)) from vault where kind = 'advance'),
    'lenders', (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(amount), 0)) from lenders),
    'odd', coalesce((select jsonb_agg(jsonb_build_object('what', x.what, 'line', left(x.line, 200), 'user', x.user_id, 'name', app_private.team_post_name(x.user_id), 'today', x.today) order by x.o, x.at desc)
                       from (select distinct on (d.what, d.user_id, d.line) d.* from odd d order by d.what, d.user_id, d.line, d.at desc) x), '[]'::jsonb))
$function$;

-- The job. Off = one look at the switch, and nothing is called.
create or replace function app_private.money_day_call() returns bigint
 language plpgsql security definer set search_path to ''
as $function$
begin
  if not app_private.team_switch_on('money_day_post') then return null; end if;
  return net.http_post(
    url := (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/loan-weekly-digest',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'SUPABASE_SECRET_KEY' limit 1)),
    body := '{"event": "money_day"}'::jsonb,
    timeout_milliseconds := 60000);
end;
$function$;

-- Once a day, so it is a pg_cron job of its own (docs/SCHEDULED_JOBS.md). 14:06 UTC = 21:06 Bangkok: no other job stands in that minute.
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('money-day-daily', '6 14 * * *', 'select app_private.money_day_call()');
  end if;
end;
$cron$;

-- ── 5. What a person on the due list said or got ───────────────────────────────
-- One row for each of these loans that has something. _shared/teamLoansDue.ts says it, one thing a line.
--   promised_on     the newest thing they said is a day: to us in the chat (chat_promises), or on the phone (call_outcomes). Not when
--                   the loan got more days, or something was paid, after they said it: that promise is settled.
--   extended_to     the due day of now comes from an extension
--   asked_days      "I need more days", nobody answered
--   no_answer       the last call in 7 days was not picked up
create or replace function public.loans_due_said(p_loans uuid[]) returns table (loan_id uuid, promised_on date, extended_to date, asked_days boolean, no_answer boolean)
 language sql stable security definer set search_path to ''
as $function$
  with l as (select x.id, x.due_date from public.loans x where x.id = any (p_loans)),
  said as (
    select distinct on (s.loan_id) s.loan_id, s.day, s.at from (
      select c.loan_id, case when c.kind = 'will_pay' then c.day end as day, c.said_at as at from app_private.chat_promises_now() c where c.loan_id = any (p_loans)
      union all
      select o.loan_id, o.promised_on, o.created_at from public.call_outcomes o where o.loan_id = any (p_loans) and o.outcome = 'reached' and o.promised_on is not null
    ) s order by s.loan_id, s.at desc),
  facts as (
    select l.id,
           (select s.day from said s where s.loan_id = l.id
               and not exists (select 1 from public.loan_extensions e where e.loan_id = l.id and e.created_at > s.at)
               and not exists (select 1 from public.repay_payment_facts f where f.loan_id = l.id and f.created_at > s.at)
               and not exists (select 1 from public.state_events v where v.kind = 'loan' and v.ref_id = l.id::text and v.to_state = 'partial' and v.created_at > s.at)) as promised_on,
           (select (e.new_due_date at time zone 'Asia/Bangkok')::date from public.loan_extensions e
             where e.loan_id = l.id and e.new_due_date = l.due_date order by e.created_at desc limit 1) as extended_to,
           exists (select 1 from public.reminder_answers a where a.loan_id = l.id and a.answer = 'more_days' and a.handled_at is null
                      and not exists (select 1 from public.loan_extensions e where e.loan_id = l.id and e.created_at > a.created_at)) as asked_days,
           coalesce((select o.outcome = 'no_answer' and o.created_at > now() - interval '7 days' from public.call_outcomes o
                      where o.loan_id = l.id order by o.created_at desc, o.id desc limit 1), false) as no_answer
      from l)
  select f.id, f.promised_on, f.extended_to, f.asked_days, f.no_answer from facts f
   where f.promised_on is not null or f.extended_to is not null or f.asked_days or f.no_answer
$function$;

-- ── 6. Ready, no loan yet ──────────────────────────────────────────────────────
-- Who is approved and who is on the board is not decided here: the caller brings the people of person_stage (stages form and board).
--   asked      they have sent a request before
--   board_at   when the request went on the board: its card in the team's group was posted then. No card = the day it was sent.
create or replace function public.queue_ready_facts(p_users uuid[]) returns table (user_id uuid, approved_at timestamptz, limit_usd numeric, asked boolean, loan_id uuid, loan_usd numeric, board_at timestamptz)
 language sql stable security definer set search_path to ''
as $function$
  select u.id,
         coalesce(u.loan_access_approved_at, (select max(e.created_at) from public.state_events e where e.user_id = u.id and e.kind = 'loan_access' and e.to_state = 'approved')),
         u.cs::numeric,
         exists (select 1 from public.loans x where x.borrower_user_id = u.id and coalesce(x.is_test, false) = false),
         b.id, b.loan_amount,
         greatest(b.created_at, (select max(a.created_at) from public.admin_message_refs a
           where a.kind = 'loan' and a.ref_id = b.id::text and a.channel = 'telegram' and a.original_text ~ '^(💸|🇮🇩) New loan request'))
    from public.users u
    left join lateral (select x.id, x.loan_amount, x.created_at from public.loans x
       where x.borrower_user_id = u.id and x.loan_status::text = 'Requested' and x.funded_at is null and x.on_hold_since is null and coalesce(x.is_test, false) = false
       order by x.created_at desc limit 1) b on true
   where u.id = any (p_users)
$function$;

-- ── 7. Waiting for our reply: one card per person ──────────────────────────────
-- The post itself is kept in admin_message_refs (kind reply_wait, ref_id = the chat), like every post that asks (20270102010000). Here:
-- what the card says now, and who is posting it. One row a chat, and every function below holds its lock while it decides, so two
-- messages in the same second can not make two cards.
--   version      one up with every message. Who wrote an older one to Telegram is told to write again (reply_card_done).
--   posting_at   somebody is sending the first post of a new card. Older than 15 seconds = that run died, the next one takes over.
--   last         the newest 3 messages, short
--   last_at      when the newest came: an answer before it is no answer to it (team_post_outcome)
create table if not exists public.reply_cards (
  contact_id text primary key,
  version bigint not null default 0,
  n integer not null default 0,
  since timestamptz not null default now(),
  last jsonb not null default '[]'::jsonb,
  last_at timestamptz,
  posting_at timestamptz
);
comment on table public.reply_cards is 'What the card "waiting for our reply" of a Messenger chat says now. Written by reply_card_add / _next / _done (_shared/replyWaitCard.ts). The post: admin_message_refs, kind reply_wait.';
alter table public.reply_cards enable row level security;
revoke all on public.reply_cards from public, anon, authenticated;
grant select on public.reply_cards to service_role;

-- When is it over. From the live definition; my lines are marked.
CREATE OR REPLACE FUNCTION app_private.team_post_outcome(p admin_message_refs)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  x jsonb := coalesce(p.original_payload, '{}'::jsonb);
  v_id uuid := app_private.team_post_uuid(split_part(p.ref_id, ':', 1));
  v_send integer := case when x->>'send' ~ '^[0-9]{1,6}$' then (x->>'send')::integer end;
  v_tx text := lower(nullif(x->>'tx', ''));
  r record;
  o jsonb;
begin
  -- A post that asks for nobody stays as it is. Only a paper card keeps its buttons after "sent back", so a later yes or no closes it.
  if not p.asks and p.kind <> 'paper' then return null; end if;

  if p.kind = 'paper' then
    select d.decision, d.decided_by, d.decision_reason, d.verdict, d.user_id, d.file_hashes into r from public.income_documents d where d.id = v_id;
    if not found then return jsonb_build_object('line', '⌛ No longer open'); end if;
    if r.decision = 'approved' then return jsonb_build_object('line', '✅ Approved' || app_private.team_post_by(r.decided_by)); end if;
    if r.decision = 'declined' then
      return jsonb_build_object('line', '❌ Declined' || app_private.team_post_by(r.decided_by), 'detail', 'Reason: ' || nullif(left(btrim(r.decision_reason), 300), ''));
    end if;
    if not p.asks then return null; end if;
    if r.verdict = 'resend' then return jsonb_build_object('line', '↩️ Sent back to them'); end if;
    if exists (select 1 from public.income_documents n where n.user_id = r.user_id and n.id <> v_id and n.created_at > p.created_at and n.file_hashes && r.file_hashes) then
      return jsonb_build_object('line', '⬇️ They sent it again, see the newer post');
    end if;
    return app_private.team_post_person_outcome(r.user_id, p.created_at, 'no');

  elsif p.kind = 'prescreen_card' then
    select s.team_decision, s.team_decided_by, s.team_reason, s.loan_no_call_at, s.loan_no_call_by, s.user_id into r from public.pre_screenings s where s.id = v_id;
    if not found then return jsonb_build_object('line', '⌛ No longer open'); end if;
    if r.team_decision = 'not_fit' then
      return jsonb_build_object('line', '❌ Not a fit' || app_private.team_post_by(r.team_decided_by), 'detail', 'Reason: ' || nullif(left(btrim(r.team_reason), 200), ''));
    end if;
    -- Two different yeses: never one plain "approved".
    if r.loan_no_call_at is not null then return jsonb_build_object('line', '✅ Yes for a loan, no call' || app_private.team_post_by(r.loan_no_call_by)); end if;
    if r.team_decision = 'good' then return jsonb_build_object('line', '✅ Yes for a call' || app_private.team_post_by(r.team_decided_by)); end if;
    return app_private.team_post_person_outcome(r.user_id, p.created_at);

  elsif p.kind in ('proof_link', 'proof_read') then
    -- "applicant": an answer that waits for the yes or no for the person. That yes or no closes the link too, but it is what the team wants to read.
    return coalesce(case when (x->>'applicant')::boolean then app_private.team_post_person_outcome(p.user_id, p.created_at) end,
                    app_private.team_post_link_outcome(v_id, v_send), app_private.team_post_loan_outcome(app_private.team_post_uuid(x->>'loan')),
                    app_private.team_post_person_outcome(p.user_id, p.created_at, 'no'));

  elsif p.kind = 'request_open' then
    return coalesce(app_private.team_post_loan_outcome(v_id), app_private.team_post_link_outcome(app_private.team_post_uuid(x->>'link'), null),
                    app_private.team_post_person_outcome(p.user_id, p.created_at, 'no'));

  elsif p.kind = 'requests_wait' then
    -- request_waits is what tell_requests_waiting told and still waits: it takes a decided one off every 10 minutes.
    if exists (select 1 from app_private.request_waits w where x->'loans' ? w.loan_id::text) then return null; end if;
    if jsonb_array_length(coalesce(x->'loans', '[]'::jsonb)) = 1 then
      return coalesce(app_private.team_post_loan_outcome(app_private.team_post_uuid(x->'loans'->>0)), jsonb_build_object('line', '✅ Decided'));
    end if;
    return jsonb_build_object('line', '✅ All of these are decided');

  elsif p.kind in ('call_soon', 'in_call') then
    select u.video_call_outcome::text as said, u.video_call_starts_at as at, u.video_call_timezone into r from public.users u where u.id = v_id;
    if not found then return jsonb_build_object('line', '⌛ No longer open'); end if;
    if r.said in ('attended', 'no_show') and (r.at is null or r.at is not distinct from (x->>'starts')::timestamptz) then
      return jsonb_build_object('line', case r.said when 'attended' then '✅ They came to the call' else '🚫 They did not come' end);
    end if;
    if r.at is null then return jsonb_build_object('line', '🗑 The call was cancelled'); end if;
    if r.at is distinct from (x->>'starts')::timestamptz then
      return jsonb_build_object('line', '📅 The call moved to ' || to_char(r.at at time zone 'Asia/Bangkok', 'Dy FMDD Mon, HH24:MI') || ' Bangkok');
    end if;
    if r.at < now() - interval '2 hours' then return jsonb_build_object('line', '⌛ The call time is over'); end if;
    return null;

  elsif p.kind in ('help', 'cashout_help') then
    if exists (select 1 from public.messenger_contacts c where c.user_id = p.user_id and c.team_typed_at > p.created_at) then
      return jsonb_build_object('line', '✅ Answered in the Page inbox');
    end if;
    if exists (select 1 from public.messenger_contacts c join public.widget_conversations w on w.messenger_contact_id = c.contact_id
                where c.user_id = p.user_id and w.resolved_at > p.created_at) then
      return jsonb_build_object('line', '✅ The ticket is closed');
    end if;
    return null;

  elsif p.kind = 'reply_wait' then -- 20270102140000: a borrower wrote. ref_id = their chat (messenger_contacts.contact_id), also without an account
    -- After their LAST message: an answer to the one before it is none to this one. -- 20270102140000
    if exists (select 1 from public.messenger_contacts c left join public.reply_cards k on k.contact_id = c.contact_id -- 20270102140000
                where c.contact_id = p.ref_id and c.team_typed_at > coalesce(k.last_at, p.created_at)) then -- 20270102140000
      return jsonb_build_object('line', '✅ Answered in the Page inbox'); -- 20270102140000
    end if; -- 20270102140000
    if exists (select 1 from public.widget_conversations w where w.messenger_contact_id = p.ref_id and w.resolved_at > p.created_at) then -- 20270102140000
      return jsonb_build_object('line', '✅ The ticket is closed'); -- 20270102140000
    end if; -- 20270102140000
    -- From the Discord ticket: our own app sends it, so team_typed_at does not know. channel_delivered_at is empty when it did not arrive. -- 20270102140000
    if exists (select 1 from public.widget_conversations w join public.widget_messages m on m.conversation_id = w.id -- 20270102140000
                where w.messenger_contact_id = p.ref_id and m.sender = 'agent' and m.channel_delivered_at is not null -- 20270102140000
                  and m.created_at > coalesce((select k.last_at from public.reply_cards k where k.contact_id = p.ref_id), p.created_at)) then -- 20270102140000
      return jsonb_build_object('line', '✅ Answered in the Discord ticket'); -- 20270102140000
    end if; -- 20270102140000
    return null; -- 20270102140000

  elsif p.kind in ('person_decide', 'bets', 'file_find') then
    -- "Please look": over when a PERSON looked, or when the person is turned down. Never because a rule, an AI or the app was satisfied, and
    -- never because the link is open (the betting is often found while they still have to send something).
    return coalesce(app_private.team_post_person_outcome(p.user_id, p.created_at, 'person'), (
      select app_private.team_post_link_outcome(q.id, null) from public.proof_requests q
       where q.id = app_private.team_post_uuid(x->>'link') and q.review is not null and q.reviewed_at > p.created_at and app_private.team_post_person(q.reviewed_by)));

  elsif p.kind = 'id_declined' then
    if exists (select 1 from public.users u where u.id = v_id and (u.is_didit::text = 'ACTIVE' or lower(u.didit_id_status::text) = 'approved')) then
      return jsonb_build_object('line', '✅ ID check approved later');
    end if;
    return app_private.team_post_person_outcome(v_id, p.created_at, 'no');

  elsif p.kind = 'money' then
    if x->>'waits' = 'booked' then
      -- A payment spends more than its transaction hash, and one from a smart wallet not even that: its operation and a key of its own
      -- (paymentTransfers.ts). The note brings all of them ("spends"). Only what was booked after the note: some say "probably counted already".
      if exists (select 1 from public.used_payment_hashes h where h.created_at > p.created_at and (h.hash = v_tx or coalesce(x->'spends', '[]'::jsonb) ? h.hash)) then return jsonb_build_object('line', '✅ The payment is booked'); end if;
      if exists (select 1 from public.loans l where l.id = v_id and (l.refunded_at > p.created_at or l.offplatform_settled_at > p.created_at)) then
        return jsonb_build_object('line', '✅ The loan is settled');
      end if;
    elsif x->>'waits' = 'due' then
      if exists (select 1 from public.loan_extensions e where e.loan_id = v_id and e.created_at > p.created_at) then return jsonb_build_object('line', '✅ The due date was moved'); end if;
    elsif x->>'waits' = 'limit' then
      select u.cs into r from public.users u where u.id = p.user_id and u.cs > coalesce((x->>'cs')::integer, 2147483647);
      if found then return jsonb_build_object('line', '✅ The limit is $' || r.cs || ' now'); end if;
      return app_private.team_post_person_outcome(p.user_id, p.created_at, 'no');
    end if;
    -- No "waits" = money somebody has to send back, or a loan to make by hand. No row says that it was done, so only a person closes it:
    -- select app_private.close_team_posts(array['<id>'::uuid], '✅ Done');
    return null;

  -- The cards of adminCards.ts: a decision stamps them by itself. Some keep their row after the stamp ("rejected for now"), and then the 7 days
  -- must not write over it.
  elsif p.kind = 'messenger' then
    if exists (select 1 from public.users u where u.id = v_id and u.messenger_verified_at is not null) then return '{"silent": true}'::jsonb; end if;
  elsif p.kind = 'loan_access' then
    if exists (select 1 from public.state_events e where e.user_id = v_id and e.created_at > p.created_at
                  and ((e.kind = 'loan_access' and e.to_state in ('approved', 'rejected')) or (e.kind = 'video_call' and e.to_state = 'no_show')))
       or exists (select 1 from public.users u where u.id = v_id and u.loan_access_status::text in ('approved', 'rejected')) then
      return '{"silent": true}'::jsonb;
    end if;
  elsif p.kind in ('kyc_tries', 'kyc_review') then
    if exists (select 1 from public.users u where u.id = v_id and u.is_didit::text = 'ACTIVE') then return '{"silent": true}'::jsonb; end if;
  end if;
  return null;
end;
$function$;

-- The card of this chat that still waits. A card that is open too long ("old") is not it: then there is a new one, and the old points to it.
create or replace function app_private.reply_card_open(p_contact text) returns public.admin_message_refs
 language plpgsql stable security definer set search_path to ''
as $function$
declare a public.admin_message_refs;
begin
  select * into a from public.admin_message_refs x where x.kind = 'reply_wait' and x.ref_id = p_contact and x.channel = 'telegram' and x.asks order by x.created_at desc limit 1;
  -- Answered, also when nobody wrote that on the card yet (closing is switched off, or a minute late).
  if not found or a.state not in ('open', 'again') or app_private.team_post_outcome_safe(a) is not null then return null; end if;
  return a;
end;
$function$;

create or replace function app_private.reply_card_says(p_do text, k public.reply_cards, a public.admin_message_refs) returns jsonb
 language sql stable set search_path to ''
as $function$
  select jsonb_build_object('do', p_do, 'version', k.version, 'n', k.n, 'since', k.since, 'last', k.last, 'chat', a.chat_id, 'message', a.message_id, 'text', a.original_text)
$function$;

-- How long a pause may be before a message makes a new card.
create or replace function app_private.reply_card_quiet() returns interval
 language plpgsql stable security definer set search_path to ''
as $function$
begin
  return coalesce((select make_interval(mins => btrim(s.value, E'" \n\r\t')::integer) from public.telegram_bot_settings s
                    where s.key = 'reply_wait_quiet_min' and btrim(s.value, E'" \n\r\t') ~ '^[0-9]{1,5}$'), interval '30 minutes');
end;
$function$;

-- A message came. An edit makes no sound, so it is one only right after their last message (reply_wait_quiet_min). After a longer pause there
-- is a new card, with sound, at the bottom of the group: it goes on counting, and the older card points to it (team_post_newer).
-- → {"do": "post"} = send a new card · "edit" = this card says more now · "wait" = another message is sending the card
-- at this moment, and will write this one on it (reply_card_done).
create or replace function public.reply_card_add(p_contact text, p_line text, p_at timestamptz default now()) returns jsonb
 language plpgsql security definer set search_path to '' set lock_timeout to '5s'
as $function$
declare
  k public.reply_cards;
  a public.admin_message_refs;
  v_do text;
  v_lost boolean; -- somebody began to send a card and never did
begin
  insert into public.reply_cards (contact_id) values (p_contact) on conflict (contact_id) do nothing;
  select * into k from public.reply_cards x where x.contact_id = p_contact for update;
  a := app_private.reply_card_open(p_contact);
  v_lost := k.posting_at is not null and not coalesce(a.created_at >= k.posting_at, false);
  v_do := case when k.posting_at > clock_timestamp() - interval '15 seconds' then 'wait' when v_lost then 'post'
               when a.id is not null and coalesce(k.last_at, p_at) >= p_at - app_private.reply_card_quiet() then 'edit' else 'post' end;
  -- Nothing of theirs waits: start from nothing. A card that still waits, or was never sent, keeps its messages.
  if v_do = 'post' and a.id is null and not v_lost then k.n := 0; k.last := '[]'; k.since := p_at; end if;
  update public.reply_cards x
     set version = k.version + 1, n = k.n + 1, since = k.since, last_at = greatest(case when k.n > 0 then k.last_at end, p_at),
         last = (select jsonb_agg(m.v order by m.i) from (select e.v, e.i from jsonb_array_elements(k.last || to_jsonb(left(p_line, 1000))) with ordinality e(v, i) order by e.i desc limit 3) m),
         posting_at = case v_do when 'post' then clock_timestamp() when 'wait' then k.posting_at end
   where x.contact_id = p_contact returning * into k;
  return app_private.reply_card_says(v_do, k, a);
end;
$function$;

-- Asked again by the one who got "wait", and by the one whose edit failed (p_gone: the post is not there any more).
-- → "wait", "post" (the sender died: send it yourself), "edit" (it died after the card stood: write on it), "none" (all is said).
create or replace function public.reply_card_next(p_contact text, p_gone boolean default false) returns jsonb
 language plpgsql security definer set search_path to '' set lock_timeout to '5s'
as $function$
declare
  k public.reply_cards;
  a public.admin_message_refs;
begin
  select * into k from public.reply_cards x where x.contact_id = p_contact for update;
  if not found or (k.posting_at is null and not p_gone) then return '{"do": "none"}'; end if;
  if k.posting_at > clock_timestamp() - interval '15 seconds' then return '{"do": "wait"}'; end if;
  a := app_private.reply_card_open(p_contact);
  if not p_gone and a.created_at >= k.posting_at then
    update public.reply_cards x set posting_at = null where x.contact_id = p_contact returning * into k;
    return app_private.reply_card_says('edit', k, a);
  end if;
  update public.reply_cards x set posting_at = clock_timestamp() where x.contact_id = p_contact returning * into k;
  return app_private.reply_card_says('post', k, null);
end;
$function$;

-- This version stands in the group now. → "edit" when more came meanwhile, else "none".
-- p_posted = it was the first post. p_message = the post that was edited: when it was closed meanwhile, our edit stands on top of the
-- outcome, so the outcome is written once more.
create or replace function public.reply_card_done(p_contact text, p_version bigint, p_posted boolean default false, p_message text default null) returns jsonb
 language plpgsql security definer set search_path to '' set lock_timeout to '5s'
as $function$
declare
  k public.reply_cards;
  a public.admin_message_refs;
  v_id uuid;
begin
  select * into k from public.reply_cards x where x.contact_id = p_contact for update;
  if not found then return '{"do": "none"}'; end if;
  if p_posted then update public.reply_cards x set posting_at = null where x.contact_id = p_contact returning * into k; end if;
  if p_message is not null then
    update public.admin_message_refs x set closed_at = null
     where x.kind = 'reply_wait' and x.ref_id = p_contact and x.channel = 'telegram' and x.message_id = p_message and x.state in ('over', 'newer', 'old') and x.close_line is not null
     returning x.id into v_id;
    if v_id is not null then
      perform private.telegram_outbox_add('close_posts', '-', jsonb_build_object('refs', jsonb_build_array(v_id))::text);
      return '{"do": "none"}';
    end if;
  end if;
  -- A new card is on its way: the one who sends it brings the rest along.
  if k.posting_at > clock_timestamp() - interval '15 seconds' then return '{"do": "none"}'; end if;
  if k.version <= p_version then return '{"do": "none"}'; end if;
  select * into a from public.admin_message_refs x where x.kind = 'reply_wait' and x.ref_id = p_contact and x.channel = 'telegram' and x.asks and x.state in ('open', 'again')
   order by x.created_at desc limit 1;
  return app_private.reply_card_says(case when a.id is null then 'none' else 'edit' end, k, a);
end;
$function$;

-- Somebody of the team wrote to them. From the live definition; my lines are marked.
CREATE OR REPLACE FUNCTION app_private.tg_close_team_posts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '1s'
AS $function$
declare
  v_ids uuid[];
  v_screen public.pre_screenings;
  v_user uuid;
  v_key text;
  v_back boolean := false;
  -- The kinds a yes or a no for the person can end, so taking it back can open them again.
  c_back constant text[] := array['paper', 'prescreen_card', 'proof_link', 'proof_read', 'request_open', 'person_decide', 'bets', 'file_find', 'id_declined'];
begin
  if tg_table_name = 'income_documents' then
    select array_agg(a.id) into v_ids from public.admin_message_refs a where a.kind = 'paper' and a.ref_id = new.id::text;

  elsif tg_table_name = 'pre_screenings' then
    v_screen := new;
    -- A card from before its text was kept: its place is known, so it is remembered now. No text = only its buttons go (closePosts.ts).
    v_back := v_screen.team_decision is null;
    if not v_back and v_screen.team_card->>'chat' is not null and v_screen.team_card->>'msg' ~ '^[0-9]+$'
       and not exists (select 1 from public.admin_message_refs a where a.kind = 'prescreen_card' and a.ref_id = v_screen.id::text) then
      insert into public.admin_message_refs (kind, ref_id, channel, chat_id, message_id, user_id, asks, original_payload, created_at)
      values ('prescreen_card', v_screen.id::text, 'telegram', v_screen.team_card->>'chat', v_screen.team_card->>'msg', v_screen.user_id, true,
              jsonb_build_object('name', left(v_screen.name, 60), 'links', jsonb_build_array(jsonb_build_array(jsonb_build_object(
                'text', '▶️ Watch the answers', 'url', 'https://moodeng.app/admin/pre-screening?screen=' || v_screen.id))
                || case when v_screen.user_id is null then '[]'::jsonb
                        else jsonb_build_array(jsonb_build_object('text', '👤 Open profile', 'url', 'https://moodeng.app/admin/user/' || v_screen.user_id)) end)),
              coalesce(v_screen.graded_at, v_screen.created_at));
    end if;
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where (a.kind = 'prescreen_card' and a.ref_id = v_screen.id::text)
        or (a.user_id = v_screen.user_id and a.asks and (a.state in ('open', 'old', 'again')
            or (v_back and a.state = 'over' and a.kind = any (c_back) and a.created_at > now() - interval '30 days')));

  elsif tg_table_name = 'proof_requests' then
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where (a.kind = 'proof_link' and a.ref_id = new.id::text)
        or (a.kind = 'proof_read' and a.ref_id in (select new.id::text || ':' || g from generate_series(1, least(greatest(new.submit_count, 1), 100)) g))
        or (a.user_id = new.user_id and a.asks and a.kind in ('request_open', 'person_decide', 'bets', 'file_find')
            and (a.state in ('open', 'old', 'again') or (a.state = 'over' and a.original_payload->>'link' = new.id::text)));

  elsif tg_table_name = 'loans' then
    v_user := case when tg_op = 'DELETE' then old.borrower_user_id else new.borrower_user_id end;
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where a.user_id = v_user and a.asks and a.state in ('open', 'old', 'again') and a.kind in ('proof_link', 'proof_read', 'request_open', 'money');

  elsif tg_table_name = 'users' then
    -- Let back in (or a yes taken back): what that decision had closed in the last 30 days is looked at again.
    v_back := old.loan_access_status is distinct from new.loan_access_status and old.loan_access_status::text in ('approved', 'rejected');
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where a.user_id = new.id and a.asks and (a.state in ('open', 'old', 'again')
            or (v_back and a.state = 'over' and a.kind = any (c_back) and a.created_at > now() - interval '30 days')) and a.kind not in ('messenger', 'loan_access', 'kyc_tries', 'kyc_review');

  elsif tg_table_name in ('messenger_contacts', 'loan_extensions') then
    if tg_table_name = 'messenger_contacts' then v_user := new.user_id;
    else select l.borrower_user_id into v_user from public.loans l where l.id = new.loan_id; end if;
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where a.user_id = v_user and a.asks and a.state in ('open', 'old', 'again') and a.kind in ('help', 'cashout_help', 'money');
    if tg_table_name = 'messenger_contacts' then -- 20270102140000: the card of this chat, also of somebody without an account
      v_ids := v_ids || array(select a.id from public.admin_message_refs a -- 20270102140000
        where a.kind = 'reply_wait' and a.ref_id = new.contact_id and a.asks and a.state in ('open', 'old', 'again')); -- 20270102140000
    end if; -- 20270102140000

  elsif tg_table_name = 'used_payment_hashes' then
    v_key := new.hash;
    select array_agg(a.id) into v_ids from public.admin_message_refs a
     where a.asks and a.state in ('open', 'old', 'again') and a.kind = 'money' and (lower(a.original_payload->>'tx') = v_key or a.original_payload->'spends' ? v_key);
  end if;
  perform app_private.close_team_posts(v_ids);
  return null;
exception when others then
  -- The decision counts, never the post. The sweep closes it a few minutes later.
  raise warning 'tg_close_team_posts(%): %', tg_table_name, sqlerrm;
  return null;
end;
$function$;
-- As before, and now for people without an account too: their card is found by the chat.
drop trigger if exists zz_close_team_posts on public.messenger_contacts;
create trigger zz_close_team_posts after update of team_typed_at on public.messenger_contacts for each row
  when (new.team_typed_at is distinct from old.team_typed_at)
  execute function app_private.tg_close_team_posts();

-- A newer card of the same chat: the one before points to it. The same list as before, and reply_wait.
drop trigger if exists team_post_newer on public.admin_message_refs;
create trigger team_post_newer after insert on public.admin_message_refs for each row
  when (new.asks and new.channel = 'telegram' and new.kind in ('paper', 'proof_link', 'request_open', 'requests_wait', 'call_soon', 'in_call', 'help',
        'cashout_help', 'id_declined', 'money', 'person_decide', 'reply_wait'))
  execute function app_private.tg_team_post_newer();

-- After 7 days it stops asking; text and buttons stay. From the live definition; my line is marked.
CREATE OR REPLACE FUNCTION app_private.team_post_ages(p_kind text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select p_kind in ('paper', 'prescreen_card', 'proof_link', 'proof_read', 'request_open', 'requests_wait', 'call_soon', 'in_call', 'help', 'cashout_help',
    'person_decide', 'bets', 'file_find', 'id_declined', 'security', 'messenger', 'reminder_answer',
    'reply_wait') -- 20270102140000
$function$;

-- ── 8. Who may call these ──────────────────────────────────────────────────────
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in ('team_post_plan', 'money_day_facts', 'loans_due_said', 'queue_ready_facts', 'reply_card_add', 'reply_card_next', 'reply_card_done'))
       or (n.nspname = 'app_private' and p.proname in ('team_switch_on', 'money_day_call', 'reply_card_open', 'reply_card_says', 'reply_card_quiet', 'team_post_outcome', 'tg_close_team_posts', 'team_post_ages')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text ~ '^(public\.)?(team_post_plan|money_day_facts|loans_due_said|queue_ready_facts|reply_card_)' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
$mig$;
  create function pg_temp.initials(p uuid) returns text language sql as $i$ select string_agg(left(w, 1), '.') from regexp_split_to_table(app_private.team_post_name(p), '\s+') w $i$;
  select count(*) into v_loud from dry_lines d where d.was is distinct from public.team_post_plan(d.chat_id, d.title, p_can_move => true, p_count => false);

  -- Money: the last evening.
  f := public.money_day_facts(now());
  v_money := '💵 Money today · ' || to_char((f->>'till')::timestamptz at time zone 'Asia/Bangkok', 'Dy FMDD Mon')
    || ' · in $' || to_char((f#>>'{repaid,sum}')::numeric + (f#>>'{vault_in,sum}')::numeric, 'FM999990.00')
    || ' · out $' || to_char((f#>>'{funded,sum}')::numeric + (f#>>'{partners,sum}')::numeric + (f#>>'{vault_out,sum}')::numeric + (f#>>'{lenders,sum}')::numeric, 'FM999990.00')
    || coalesce((select string_agg(E'\n' || w || ' · ' || (f->k->>'n') || ' · $' || to_char((f->k->>'sum')::numeric, 'FM999990.00') || case when k = 'cashed_out' then ' · not in the sums' when k <> 'repaid' or (f#>>'{auto,n}')::int = 0 then ''
              when round((f#>>'{auto,sum}')::numeric, 2) = round((f#>>'{repaid,sum}')::numeric, 2) then ' · all by auto-pay' else ' · $' || to_char((f#>>'{auto,sum}')::numeric, 'FM999990.00') || ' of it by auto-pay' end, '' order by o)
         from (values (1, 'repaid', '✅ Repaid'), (2, 'vault_in', '🏦 The vault lent us'), (3, 'funded', '💰 Lent to borrowers'), (4, 'partners', '🎁 To partners'), (5, 'vault_out', '🏦 Back to the vault'),
                      (6, 'lenders', '↩️ Back to lenders'), (7, 'cashed_out', '💸 Borrowers cashed out')) x(o, k, w) where (f->k->>'n')::int > 0), '')
    || case when jsonb_array_length(f->'odd') > 0 then E'\n👀 Look at: ' || jsonb_array_length(f->'odd') || ' (' || (select string_agg(distinct x->>'what', ', ') from jsonb_array_elements(f->'odd') x) || ')' else '' end;

  -- Due: the same loans as teamLoansDueRows.ts.
  with l as (
    select x.id, x.borrower_user_id as u, app_private.loan_next_due_on(x.id) as d from public.loans x
     where x.loan_status::text = 'Lent' and x.repayment_status::text in ('Unpaid', 'Partial') and x.repaid_at is null and x.is_test is not true and x.refunded_at is null
       and x.offplatform_settled_at is null and x.due_date is not null and not exists (select 1 from public.loan_not_counted n where n.loan_id = x.id)),
  w as (select * from l where l.d < (now() at time zone 'Asia/Bangkok')::date + 7)
  select (select count(*) from w), coalesce(jsonb_agg(y.line) filter (where y.line is not null), '[]') into v_lines, v_due from (
    select to_char(w.d, 'FMDD Mon') || ' · ' || pg_temp.initials(w.u) || case
        when s.promised_on < t.d then ' · broke a promise of ' || to_char(s.promised_on, 'Dy FMDD Mon') when s.promised_on is not null then ' · promised ' || to_char(s.promised_on, 'Dy FMDD Mon')
        when s.extended_to >= t.d then ' · extended to ' || to_char(s.extended_to, 'FMDD Mon') when s.asked_days then ' · asked for more days' when s.no_answer then ' · called, no answer' end as line
      from w cross join (select (now() at time zone 'Asia/Bangkok')::date as d) t join public.loans_due_said(array(select id from w)) s on s.loan_id = w.id) y;

  -- Queue: the people of the list close-people reads.
  v_list := app_private.stuck_people_rows(45);
  with p as (select (x->>'user_id')::uuid as id, x->>'stage' as stage from jsonb_array_elements(v_list) x where x->>'stage' in ('form', 'board')),
  q as (select p.stage, r.* from p join public.queue_ready_facts(array(select id from p)) r on r.user_id = p.id),
  y as (select q.* from q where q.stage = 'form' and not q.asked),
  a as (select y.*, row_number() over (order by y.approved_at desc) as n from y where y.approved_at >= now() - interval '14 days'),
  b as (select q.*, row_number() over (order by q.board_at) as n from q where q.stage = 'board' and q.loan_id is not null and q.board_at < now() - interval '24 hours')
  select '💚 Ready, no loan yet'
    || coalesce((select string_agg(E'\n• ' || pg_temp.initials(a.user_id) || ' · approved ' || (now()::date - a.approved_at::date) || ' days ago · limit $' || a.limit_usd, '' order by a.n) from a where a.n <= 8), '')
    || coalesce((select E'\n… and ' || count(*) - 8 || ' more: Admin → Users → Can borrow' from a having count(*) > 8), '')
    || coalesce((select E'\n' || count(*) || ' approved over 14 days ago, no loan yet: Admin → Users → Can borrow' from y where y.approved_at is null or y.approved_at < now() - interval '14 days' having count(*) > 0), '')
    || coalesce((select string_agg(E'\n⏳ ' || pg_temp.initials(b.user_id) || ' · $' || round(b.loan_usd) || ' · on the board ' || (now()::date - b.board_at::date) || ' days, nobody funded it', '' order by b.n) from b where b.n <= 5), '')
    into v_ready;

  -- Waiting for our reply: who wrote after our last answer.
  select coalesce(jsonb_agg(z.line), '[]') into v_wait from (
    select '💬 ' || coalesce(pg_temp.initials(k.user_id), 'no account') || ' on Messenger: · ' || count(*) || ' messages since ' || to_char(min(m.created_at) at time zone 'Asia/Bangkok', 'Dy HH24:MI') as line
      from public.widget_messages m join public.widget_conversations c on c.id = m.conversation_id join public.messenger_contacts k on k.contact_id = c.messenger_contact_id
     where c.channel = 'messenger' and m.sender = 'visitor' and m.created_at > now() - interval '7 days' and m.created_at > coalesce(k.team_typed_at, '-infinity') and m.created_at > coalesce(c.resolved_at, '-infinity')
     group by k.contact_id, k.user_id order by max(m.created_at) desc limit 12) z;

  select jsonb_build_object(
    'switches', (select jsonb_object_agg(s.key, s.value) from public.telegram_bot_settings s where s.key in ('money_day_post', 'loans_due_promises', 'reply_wait_card', 'queue_ready_part', 'board_card_waits', 'reply_wait_quiet_min')),
    'new_rules', (select count(*) from public.team_post_rules t where not v_rules ? t.id::text),
    'rules_changed', (select count(*) from jsonb_each(v_rules) b where not exists (select 1 from public.team_post_rules t where t.id::text = b.key and to_jsonb(t) = b.value)),
    'areas', (select s.value::jsonb->'areas' from public.telegram_bot_settings s where s.key = 'team_post_plan'),
    'job', (select j.schedule from cron.job j where j.jobname = 'money-day-daily'),
    'queued', (select count(*) from private.telegram_outbox) - v_queue, 'called', (select count(*) from net.http_request_queue) - v_called, 'kept', (select count(*) from public.admin_message_refs) - v_refs,
    'money_call_while_off', app_private.money_day_call(),
    'guard', jsonb_build_object(
      'team_group', public.team_post_plan((select s.value from public.telegram_bot_settings s where s.key = 'kyc_alert_chat_id'), '💵 Money today · Fri 1 Jan', p_can_move => true, p_count => false)->>'chat' is not null,
      'person', public.team_post_plan('5550001234', '💵 Money today · Fri 1 Jan', p_can_move => true, p_count => false)->'chat',
      'lenders', public.team_post_plan((select s.value from public.telegram_bot_settings s where s.key = 'lender_group_chat_id'), '💵 Money today · Fri 1 Jan', p_can_move => true, p_count => false)->'chat'),
    'levels_changed', v_loud, 'money', v_money, 'due_lines', v_lines, 'due', v_due, 'queue', v_ready, 'waiting', v_wait) into v_out;
  raise exception 'DRYRUN %', v_out;
end;
$do$;
