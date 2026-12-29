-- How each automatic team post goes out: with sound or without, marked "NEEDS YOU", under the person's last post, or
-- not posted at all. callTelegramApi asks team_post_plan() before a team post and does what it answers. Every decision
-- lives HERE, so tuning one is a change to a row, never an upload of the 56 functions that bundle telegram.ts.
--
-- Levels: act = a person has to do something (gets the mark) · normal = news, posted as always
--         fyi = good to know, posted without sound           · log = the bot about itself, only saved and counted
--
--   team_post_rules   which first line gets which level; lowest position first, the first match wins
--   team_post_counts  how many posts of each kind an hour, held ones too (level 'held')
--   team_post_plan()  the answer for one post. Never fails: any error = "send it as before"
-- Switch: telegram_bot_settings.team_post_plan = {"on": false, ...}. Off = every post goes out as before.
-- A card with a button that does something, and every edit, always goes out, whatever its level.
-- The mark is only for cards whose TEXT changes when they are decided (the edit takes it away). The pre-screening
-- card is decided by swapping its buttons, so it has no rule here: a mark on it would stay after the decision.

create table if not exists public.team_post_rules (
  id bigint generated always as identity primary key,
  position integer not null default 100,
  -- Case-insensitive regular expression, tried on the first line of the post.
  pattern text not null,
  level text not null check (level in ('act', 'normal', 'fyi', 'log')),
  -- Read after a number: "9 reminders sent".
  label text not null,
  -- null = any team chat; a telegram_bot_settings key = only the chat it points to; 'discord' = any Discord channel;
  -- 'discord:KYC' = that Discord channel.
  chat_key text,
  -- Keeps its sound at night.
  urgent boolean not null default false,
  active boolean not null default true,
  note text,
  created_at timestamptz default now()
);

create table if not exists public.team_post_counts (
  hour timestamptz not null,
  chat_id text not null,
  level text not null,
  label text not null,
  n integer not null default 0,
  primary key (hour, chat_id, level, label)
);

alter table public.team_post_rules enable row level security;
alter table public.team_post_counts enable row level security;
revoke all on public.team_post_rules from anon, authenticated;
revoke all on public.team_post_counts from anon, authenticated;
grant select, insert, update, delete on public.team_post_rules to service_role;
grant select, insert, update, delete on public.team_post_counts to service_role;

insert into public.telegram_bot_settings (key, value, description)
values (
  'team_post_plan',
  '{"on": false, "threads": true, "thread_hours": 72, "mark": "NEEDS YOU · ", "bold": true, "night": {"from": 22, "to": 7}}',
  'How team posts go out (team_post_plan, rules in team_post_rules). on; threads = reply to the person''s last post of the last thread_hours; mark = in front of a post that needs a person; bold = first line; night = no sound between these hours (team_timezone), except urgent rules.'
)
on conflict (key) do nothing;

create or replace function public.team_post_plan(
  p_chat_id text,
  p_text text,
  p_about uuid[] default '{}',
  p_mentioned uuid[] default '{}',
  p_has_action_buttons boolean default false,
  p_has_reply boolean default false,
  p_is_edit boolean default false,
  p_count boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
    select t.pattern, t.level, t.label, t.urgent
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
      exit;
    end if;
  end loop;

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
      where t.user_id = v_people[1] and t.chat_id = p_chat_id and t.message_id is not null
        and t.last_at > now() - coalesce((cfg->>'thread_hours')::numeric, 72)::double precision * interval '1 hour'
      order by t.last_at desc
      limit 1;
    end if;
  end if;

  if coalesce(p_count, true) and not coalesce(p_is_edit, false) then
    insert into public.team_post_counts as c (hour, chat_id, level, label, n)
    values (date_trunc('hour', now()), p_chat_id, case when v_send then v_level else 'held' end, v_label, 1)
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
    'strip', v_mark
  );
exception when others then
  return jsonb_build_object('on', false, 'send', true);
end;
$function$;

revoke all on function public.team_post_plan(text, text, uuid[], uuid[], boolean, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.team_post_plan(text, text, uuid[], uuid[], boolean, boolean, boolean, boolean) to service_role;

-- The first rules, only into an empty table: rules the team changed later stay as they are. The words are the first
-- lines the code writes. "Didit KYC" is the old name of the ID check post, still sent by functions not uploaded yet.
insert into public.team_post_rules (position, pattern, level, label, urgent, note)
select v.position, v.pattern, v.level, v.label, v.urgent, v.note
from (values
  -- A person has to do something
  -- An alarm keeps its sound at night, but gets no mark: 🚨 also opens good news ("repaid", "funded").
  (10, '^🚨 ', 'normal', 'alarms', true, null),
  (11, '^🆘 ', 'act', 'help requests', true, 'messengerSupport.ts, support-chat'),
  (12, '^(🟢|🟡) .+ (just joined the call|is in the waiting room|is in the call now)', 'act', 'people in a call', true, 'zoom-webhook: a person is waiting in the video call'),
  (20, 'Your yes or no now', 'act', 'answers that wait for a yes or no', false, 'proofRequests.ts, bettingGoal.ts'),
  (21, '^👀 .+ asked for \$.+ and waits for you', 'act', 'requests with one thing open', false, 'lastCheck.ts'),
  (22, '^👀 .+ sent the info we asked for\. Nobody has reviewed it yet', 'act', 'papers nobody has reviewed', false, 'proofGuard.ts'),
  (23, '^👀 .+''s papers need a look', 'act', 'papers that need a look', false, 'proofGuard.ts'),
  (24, '^📵 Facebook not confirmed — ', 'act', 'Facebook accounts not confirmed', false, 'messengerStuckAlert.ts'),
  (25, '^🤔 Is this them\? ', 'act', 'Facebook chats to match', false, 'messengerStuckAlert.ts'),
  (26, '^🎰 May be betting, please look', 'act', 'possible bets to look at', false, 'proofBets.ts, receiptBets.ts'),
  (27, '^🪪 (Didit KYC|ID check) — ❌ Declined', 'act', 'ID checks declined', false, 'diditNotifications.ts'),
  (28, '^📞 (Did .+ show up\?|.+''s call is starting — tap below)', 'act', 'calls to mark', false, 'videoCallOutcome.ts: one card, at the start and 20 minutes in'),
  (30, '^🔔 (A loan request waits|[0-9]+ loan requests wait) for you', 'act', 'reminders of waiting requests', false, 'app_private.tell_requests_waiting'),
  -- The bot about itself: saved and counted, not posted
  (40, '^✍️ Finish-your-pre-screening reminder', 'log', 'reminders sent', false, 'prescreenStartNudge.ts'),
  (41, '^📅 Book-your-call reminder', 'log', 'reminders sent', false, 'bookCallNudge.ts'),
  (42, '^📎 Stopped before the end of sign-up', 'log', 'reminders sent', false, 'unfinishedSignup.ts'),
  (44, '^🪪 (Didit KYC|ID check) — ⚠️ (Not Started|In Progress)', 'log', 'ID check steps', false, 'diditNotifications.ts'),
  (45, '^🔕 Reminders didn''t turn on — ', 'log', 'reminders not turned on', false, 'remindersStuck.ts'),
  (46, '^📎 Proof sent by ', 'log', 'proof links sent', false, 'proofRequests.ts: "AI read of" follows within 2 minutes'),
  -- Good to know: posted without sound
  -- Posted, without sound: this report can carry a line that asks a person to decide ("check WhatsApp, then decide").
  (59, '^📎 New sign-ups who sent no papers:$', 'fyi', 'reminders sent', false, 'signupNoPapers.ts. Not the ": turned down" post: that one is a rejection'),
  (60, '^✅ Facebook connected — ', 'fyi', 'Facebook connections', false, 'facebookConnectedAlert.ts'),
  (61, '^🪪 (Didit KYC|ID check) — ✅ Approved', 'fyi', 'ID checks approved', false, 'diditNotifications.ts'),
  (62, '^🏠 Same home check: ', 'fyi', 'same home checks', false, 'householdLinks.ts'),
  (63, '^⏱️ Matched by timing: ', 'fyi', 'Facebook chats matched', false, 'sendpulse-events'),
  (64, '^🤝 Matched by name: ', 'fyi', 'Facebook chats matched', false, 'sendpulse-events'),
  (65, '^📄 Proof of income from (?!.*, read now \(our first read did not work\)$)', 'fyi', 'papers received', false, 'incomeDocs.ts: the first post; the result comes as a reply. "read now" is a result, so it keeps its sound'),
  (66, '^✅ .+''s info is OK', 'fyi', 'papers marked OK', false, 'proofGuard.ts'),
  (67, '^🔓 .+''s password worked', 'fyi', 'locked papers opened', false, 'lockedPdfChat.ts'),
  (68, '^🟢 AI read of ', 'fyi', 'AI reads with nothing odd', false, 'proofRequests.ts'),
  (69, '^✅ .+ confirmed they''ll attend their call', 'fyi', 'calls confirmed', false, 'callConfirm.ts'),
  (70, '^💬 .+ connected WhatsApp: ', 'fyi', 'WhatsApp connections', false, 'sendpulse-messenger-verify'),
  (71, '^📝 Loan request started, not sent', 'fyi', 'loan requests started, not sent', false, 'unsentLoanRequests.ts'),
  (72, '^🧾 Statement uploaded ', 'fyi', 'statements read', false, 'statementCard.ts'),
  (73, '^📵 Quiet, and our automatic ', 'fyi', 'lists of quiet people', false, 'quietCheck.ts'),
  (74, '^⏰ Quiet for [0-9]+ days', 'fyi', 'lists of quiet people', false, 'quietCheck.ts'),
  (75, '^🔎 Onboarding friction', 'fyi', 'sign-up reports', false, 'clarityDigest.ts'),
  (76, '^💰 .+ was funded ', 'fyi', 'loans funded', false, 'teamLoanFeed.ts'),
  (77, '^💬 Cash-out check-in', 'fyi', 'cash-out answers', false, 'cashoutCheckin.ts; "needs help" starts with 🚨'),
  (78, '^🔕 Cash-out check-in: no reply', 'fyi', 'cash-out questions without an answer', false, 'cashoutCheckin.ts'),
  (79, '^⏳ Auto-pay waiting: ', 'fyi', 'auto-payments waiting', false, 'autoRepayRun.ts'),
  (80, '^✅ Auto-pay self-test passed', 'fyi', 'auto-pay self-tests', false, 'autoRepayRun.ts')
) as v(position, pattern, level, label, urgent, note)
where not exists (select 1 from public.team_post_rules);
