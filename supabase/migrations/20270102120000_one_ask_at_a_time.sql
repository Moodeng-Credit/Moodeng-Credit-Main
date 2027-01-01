-- One ask at a time, and a person first when they did not understand (George, 2027-01-01).
--
-- WHAT HAPPENED: a new applicant got three automatic Messenger messages in ten minutes, from three senders that each
-- decided alone: a copy of her app answers, the betting questions, and "please send the missing days". She wrote
-- "What ?". Nobody answered, and three hours later the betting questions came again, word for word.
-- George: "maybe the bot is giving her too much info"; "build all three ... one ask at a time, and a person after What ?".
--
-- THE RULE, in one place: app_private.ask_hold(user). It answers why an automatic ask must WAIT, or null = go.
--   'person'     their last chat message says they do not understand, they sent it already, they cannot get it, our
--                link does not work, or they are upset (public.stuck_chats, read by the chat reader), and nobody of the
--                team has typed since. No bot asks again before a person answered. It ends by itself when the team types,
--                when they do something in the app after it (send a paper, a link, the interview), or after 7 days.
--   'just_asked' another automatic ask went to them less than 3 hours ago (app_private.our_reminders, the one list of
--                all our automatic asks), or a copy of their app answers less than 30 minutes ago, and they have done
--                nothing since: not written or tapped in the chat, nothing sent in the app. The next ask goes when they
--                react, or when the 3 hours are over.
-- An ask that waits is DELAYED, never dropped: the jobs below look again on their next run.
--
-- WHO ASKS IT (patched in place, on what is live, one line each):
--   public.betting_goal_due        the questions our AI asks on Messenger (every 5 minutes)
--   app_private.links_ask_missing  "We need a bit more from you" for a paper that is still missing (every 30 minutes)
-- Not changed: public.app_answers_due (the copy of their answers already waits for an open chat problem, a betting
-- question and a message just sent), and everything a person of the team sends.
--
-- SWITCH: telegram_bot_settings 'ask_hold' = 'on' (set here). Any other value or no row = ask_hold always answers null,
-- and both jobs behave as before.
--
-- ROLLBACK: update public.telegram_bot_settings set value = 'off' where key = 'ask_hold'; (enough to switch it off.)
-- To take it out: create betting_goal_due and links_ask_missing again without the lines marked 20270102120000, then
-- drop function app_private.ask_hold(uuid).
--
-- Later changes that write betting_goal_due or links_ask_missing again must keep the lines marked 20270102120000.

create or replace function app_private.ask_hold(p_user uuid)
returns text
language sql
stable
security definer
set search_path to ''
cost 5000
as $fn$
  with o as (
    select coalesce((select lower(btrim(replace(s.value, '"', ''))) from public.telegram_bot_settings s where s.key = 'ask_hold'), 'off') = 'on' as is_on
  ),
  -- The last thing they did in the app: something they sent us.
  app as (
    select greatest(
      (select max(greatest(k.submitted_at, app_private.stage_ts(k.ai_ask ->> 'done_at'))) from public.proof_requests k where k.user_id = p_user),
      (select max(d.created_at) from public.income_documents d where d.user_id = p_user),
      (select max(b.submitted_at) from public.borrower_statements b where b.user_id = p_user),
      (select max(s.sent_at) from public.pre_screenings s where s.user_id = p_user)) as at
  ),
  -- The last time they wrote or tapped in the chat.
  chat as (select max(m.last_seen_at) as at from public.messenger_contacts m where m.user_id = p_user),
  -- Our last automatic message: an ask of the last 3 hours, or a copy of their answers of the last 30 minutes.
  ours as (
    select greatest(
      (select max(r.at) from app_private.our_reminders(p_user) r where r.at > now() - interval '3 hours'),
      (select max(c.copied_at) from public.app_answer_copies c where c.user_id = p_user and c.result = 'sent' and c.copied_at > now() - interval '30 minutes')) as at
  )
  select case
    when not o.is_on or p_user is null then null
    when exists (select 1 from public.stuck_chats c
                  where c.user_id = p_user and c.problem in ('not_clear', 'sent_already', 'cannot_get', 'broken', 'upset')
                    and c.problem_at > now() - interval '7 days'
                    and app_private.stuck_chat_waits(c)
                    and coalesce(app.at, '-infinity'::timestamptz) <= c.problem_at) then 'person'
    when ours.at is not null and coalesce(greatest(app.at, chat.at), '-infinity'::timestamptz) <= ours.at then 'just_asked'
  end
  from o, app, chat, ours;
$fn$;
revoke all on function app_private.ask_hold(uuid) from public, anon, authenticated;
comment on function app_private.ask_hold(uuid) is
  'Why an automatic ask to this person must wait: person (they did not understand or said they sent it, nobody of the team answered yet), just_asked (another automatic ask under 3 hours ago, nothing done since), or null = go. Switch: telegram_bot_settings ask_hold = on. 20270102120000';

-- The questions our AI asks on Messenger.
do $piece$
declare
  d text := pg_get_functiondef('public.betting_goal_due(integer)'::regprocedure);
  a constant text := E'  where (case\n';
  b constant text := E'interval ''12 hours'')))\n  order by p.news_at';
  times constant integer[] := array[(length(d) - length(replace(d, a, ''))) / length(a), (length(d) - length(replace(d, b, ''))) / length(b)];
begin
  if position('20270102120000' in d) > 0 then return; end if;
  if times <> array[1, 1] then raise exception 'betting_goal_due is not the text this change was written for (%)', times; end if;
  d := replace(d, a, E'  where ((case\n');
  d := replace(d, b, E'interval ''12 hours''))))\n'
    || E'    -- 20270102120000: one ask at a time, and a person first when they did not understand (app_private.ask_hold)\n'
    || E'    and app_private.ask_hold(p.user_id) is null\n'
    || E'  order by p.news_at');
  execute d;
end $piece$;

-- "We need a bit more from you", for a paper that is still missing.
do $piece$
declare
  d text := pg_get_functiondef('app_private.links_ask_missing(boolean)'::regprocedure);
  a constant text := E'    select q.id from public.proof_requests q\n';
  b constant text := E'    v_seen := v_seen + 1;\n';
  times constant integer[] := array[(length(d) - length(replace(d, a, ''))) / length(a), (length(d) - length(replace(d, b, ''))) / length(b)];
begin
  if position('20270102120000' in d) > 0 then return; end if;
  if times <> array[1, 1] then raise exception 'links_ask_missing is not the text this change was written for (%)', times; end if;
  d := replace(d, a, E'    select q.id, q.user_id from public.proof_requests q\n');
  d := replace(d, b, b
    || E'    -- 20270102120000: one ask at a time, and a person first when they did not understand (app_private.ask_hold)\n'
    || E'    continue when app_private.ask_hold(r.user_id) is not null;\n');
  execute d;
end $piece$;

insert into public.telegram_bot_settings (key, value) values ('ask_hold', 'on') on conflict (key) do nothing;
