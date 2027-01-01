-- Each kind of team post goes to the group where it belongs, and which group that is = a row (2027-01-01, round 3 of the
-- clean-up of the team posts). SHIPS OFF: telegram_bot_settings.team_post_plan gets "areas": [] and nothing moves.
--
--   team_post_rules.area           the area a kind belongs to; null = it stays where its sender sends it
--   area_<area>_chat_id            nine settings: the group of each area
--   team_post_plan "areas"         the areas that are on, for example ["reports", "calls"]. Empty, missing, unreadable = none
--   team_post_plan() → chat        the group this post goes to, null = where it was sent. telegram.ts does it
--   team_post_moves                where a post that went elsewhere is, so its answers, edits and files find it (teamPostMoves.ts)
--
-- Turn an area on:   update public.telegram_bot_settings set value = jsonb_set(value::jsonb, '{areas}', '["reports"]')::text where key = 'team_post_plan';
-- All off again:     … '[]' …
-- What it would do:  supabase/queries/replay_team_post_areas.sql
-- "alarms" and "reports" go to the same group but have a switch each: reports can be on while nobody is sure that group is watched.
--
-- TO MOVE THINGS. Each group id stands under two settings: the key its senders read (for example kyc_alert_chat_id) and
-- area_<area>_chat_id. Another Telegram group in the place of an old one: change BOTH. An area to another group: only the area's key.
--
-- A GROUP UPGRADED TO A SUPERGROUP. The bot numbers its messages in ONE row over all basic groups (live, 2027-01-01: 2,352 ids, none in
-- two groups), and team_post_moves relies on that. A supergroup gets a new id and numbers of its own: then a message id alone says
-- nothing, team_post_moves is right only with asked_chat AND message_id together (that is how it is read), rows from before the upgrade
-- point to a chat that is gone, and what closes old posts (closePosts.ts, admin_message_refs) has to be checked.
--
-- No rule changes its level, and no text changes. Nothing is sent by this file. Safe to run again.
set lock_timeout = '3s';

-- ── 1. The area of a kind ──────────────────────────────────────────────────────
alter table public.team_post_rules add column if not exists area text;
do $$ begin
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.team_post_rules'::regclass and conname = 'team_post_rules_area_check') then
    alter table public.team_post_rules add constraint team_post_rules_area_check
      check (area in ('decisions', 'pipeline', 'calls', 'money_in', 'money_out', 'loans_due', 'reply', 'alarms', 'reports'));
  end if;
end $$;
comment on column public.team_post_rules.area is 'The group this kind belongs to (setting area_<area>_chat_id), used while the area is in team_post_plan "areas". null = it stays where its sender sends it.';

-- ── 2. The group of each area: the ids of today, read from the settings ────────
insert into public.telegram_bot_settings (key, value, description)
select 'area_' || v.area || '_chat_id', btrim(s.value, E'" \n\r\t'), 'Team posts of the area "' || v.area || '" (' || v.what || ') go to this group while the area is on (team_post_plan "areas").'
  from (values
    ('decisions', 'kyc_alert_chat_id', 'what needs a yes or no from a person'),
    ('pipeline', 'prescreen_chat_id', 'where people are on their way to a loan'),
    ('calls', 'call_changes_chat_id', 'calls, all but the decision'),
    ('money_in', 'team_group_chat_id', 'repayments and money that arrives'),
    ('money_out', 'cashout_alert_chat_id', 'loans funded, cash-outs, payouts, vault, bills'),
    ('loans_due', 'loans_due_chat_id', 'what is due and who to call'),
    ('reply', 'messenger_alert_chat_id', 'a borrower wrote or needs an answer'),
    ('alarms', 'booking_bot_alert_chat_id', 'something is broken, runs out or looks wrong: a person may have to act'),
    ('reports', 'booking_bot_alert_chat_id', 'only to read')
  ) as v(area, key_now, what)
  join public.telegram_bot_settings s on s.key = v.key_now
on conflict (key) do nothing;

-- ── 3. The switch: no area is on ───────────────────────────────────────────────
update public.telegram_bot_settings
   set value = (value::jsonb || '{"areas": []}')::text
 where key = 'team_post_plan' and not (value::jsonb ? 'areas');

-- ── 4. Where a post that went elsewhere is ─────────────────────────────────────
create table if not exists public.team_post_moves (
  asked_chat text not null,
  message_id bigint not null,
  real_chat text not null,
  at timestamptz not null default now(),
  primary key (asked_chat, message_id)
);
comment on table public.team_post_moves is 'A team post its rule sent to another group than the sender asked for: asked_chat + message_id → real_chat. Written and read by _shared/teamPostMoves.ts.';
alter table public.team_post_moves enable row level security;
revoke all on public.team_post_moves from public, anon, authenticated;
grant select, insert, update, delete on public.team_post_moves to service_role;

-- ── 5. Which cards may go where ────────────────────────────────────────────────
-- telegram-webhook answers "Not allowed here." to a button tapped in a group it does not take that button in. Its lists, by the
-- first word of what a button calls back. Change this together with telegram-webhook/index.ts.
create or replace function public.team_post_buttons_ok(p_area text, p_buttons text[]) returns boolean
language sql immutable set search_path to '' as $$
  select case
    when p_area in ('decisions', 'money_in') then true -- the two admin groups take every button
    when p_area = 'pipeline' then coalesce(p_buttons, '{}') <@ array['pi', 'ps', 'pq', 'bk']
    when p_area = 'calls' then coalesce(p_buttons, '{}') <@ array['rs', 'cc', 'ta']
    else cardinality(coalesce(p_buttons, '{}')) = 0
  end
$$;
-- Groups with one subject of their own: no post leaves them by a rule.
create or replace function public.team_post_fixed_chats() returns text[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(btrim(s.value, E'" \n\r\t')), '{}') from public.telegram_bot_settings s
   where s.value is not null
     and s.key in ('affiliate_payday_chat_id', 'social_group_chat_id', 'voucher_alert_chat_id', 'id_alert_chat_id', 'id_bot_copy_chat_id', 'lender_group_chat_id')
$$;

-- ── 6. The plan says where ─────────────────────────────────────────────────────
-- From the live definition; my lines are marked. Three new arguments, so the old one goes (in the same transaction): a call
-- with the old seven names still finds this one.
--   p_can_move  the caller can send the post elsewhere. Code from before today does not say so: its posts stay, and "chat" is null
--   p_buttons   the first word of what each button calls back
--   p_areas     as if these areas were on (for the replay); null = the setting
drop function if exists public.team_post_plan(text, text, uuid[], uuid[], boolean, boolean, boolean, boolean);
create or replace function public.team_post_plan(
  p_chat_id text,
  p_text text,
  p_about uuid[] default '{}',
  p_mentioned uuid[] default '{}',
  p_has_action_buttons boolean default false,
  p_has_reply boolean default false,
  p_is_edit boolean default false,
  p_count boolean default true,
  p_can_move boolean default false,
  p_buttons text[] default '{}',
  p_areas text[] default null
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
       and not (btrim(p_chat_id) = any (public.team_post_fixed_chats())) then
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

revoke all on function public.team_post_plan(text, text, uuid[], uuid[], boolean, boolean, boolean, boolean, boolean, text[], text[]) from public, anon, authenticated;
revoke all on function public.team_post_buttons_ok(text, text[]) from public, anon, authenticated;
revoke all on function public.team_post_fixed_chats() from public, anon, authenticated;
grant execute on function public.team_post_plan(text, text, uuid[], uuid[], boolean, boolean, boolean, boolean, boolean, text[], text[]) to service_role;
grant execute on function public.team_post_buttons_ok(text, text[]) to service_role;
grant execute on function public.team_post_fixed_chats() to service_role;

-- ── 7. The rules ───────────────────────────────────────────────────────────────
-- Added by hand on live on 2027-01-01 (row 75): here too, so the repo says the same.
insert into public.team_post_rules (position, pattern, level, label, urgent, active, note)
select 58, '^👀 FOR YOUR EYES · ', 'fyi', 'papers read for the team only', false, true,
       'proofPost.ts: a late read, or a rejected or blocked person. Nothing acts on it by itself, so no sound. Added 2027-01-01'
 where not exists (select 1 from public.team_post_rules t where t.pattern = '^👀 FOR YOUR EYES · ');

-- The rules there are: only their area. "Facebook not confirmed" (button mv) and "Facebook connected" (button ta) belong to the
-- pipeline, but those buttons do not work in that group, so they have none and stay. '^🚨 ' is many kinds: see below.
update public.team_post_rules t set area = v.area
  from (values
    ('money_in', '^🛑 (Payment to check|Limit did not grow) · '),
    ('money_in', '^⏳ Auto-pay waiting: '),
    ('money_in', '^✅ Auto-pay self-test passed'),
    ('reply', '^🚨 Cash-out check-in'),
    ('reply', '^🆘 '),
    ('reply', '^📵 Quiet, and our automatic '),
    ('calls', '^(🟢|🟡) .+ (just joined the call|is in the waiting room|is in the call now)'),
    ('calls', '^✅ .+ confirmed they''ll attend their call'),
    ('alarms', '^🔴 \['),
    ('reports', '^🔎 Onboarding friction'),
    ('decisions', 'Your yes or no now'),
    ('decisions', '^👀 .+ asked for \$.+ and waits for you'),
    ('decisions', '^👀 .+ sent the info we asked for\. Nobody has reviewed it yet'),
    ('decisions', '^👀 .+''s papers need a look'),
    ('decisions', '^🤔 Is this them\? '),
    ('decisions', '^🎰 May be betting, please look'),
    ('decisions', '^👀 A file to look at: '),
    ('decisions', '^🪪 (Didit KYC|ID check) — ❌ Declined'),
    ('decisions', '^📞 (Did .+ show up\?|.+''s call is starting — tap below)'),
    ('decisions', '^\S+ AI read (of|—) .+ · your decision'),
    ('decisions', '^🟢 AI read of '),
    ('decisions', '^🔔 (A loan request waits|[0-9]+ loan requests wait) for you'),
    ('decisions', '^↩️ Open again'),
    ('decisions', '^👉 YOUR DECISION · '),
    ('decisions', '^(✅ APPROVED BY ITSELF|🚫 TURNED DOWN BY ITSELF|↩️ SENT BACK TO THEM) · '),
    ('decisions', '^📄 Paper read: '),
    ('decisions', '^👀 FOR YOUR EYES · '),
    ('decisions', '^📄 Proof of income from (?!.*, read now \(our first read did not work\)$)'),
    ('pipeline', '^✍️ Finish-your-pre-screening reminder'),
    ('pipeline', '^📅 Book-your-call reminder'),
    ('pipeline', '^📎 Stopped before the end of sign-up'),
    ('pipeline', '^🪪 (Didit KYC|ID check) — ⚠️ (Not Started|In Progress)'),
    ('pipeline', '^🔕 Reminders didn''t turn on — '),
    ('pipeline', '^📎 Proof sent by '),
    ('pipeline', '^📎 New sign-ups who sent no papers:$'),
    ('pipeline', '^🪪 (Didit KYC|ID check) — ✅ Approved'),
    ('pipeline', '^🏠 Same home check: '),
    ('pipeline', '^⏱️ Matched by timing: '),
    ('pipeline', '^🤝 Matched by name: '),
    ('pipeline', '^✅ .+''s info is OK'),
    ('pipeline', '^🔓 .+''s password worked'),
    ('pipeline', '^💬 .+ connected WhatsApp: '),
    ('pipeline', '^📝 Loan request started, not sent'),
    ('pipeline', '^🧾 Statement uploaded '),
    ('pipeline', '^⏰ Quiet for [0-9]+ days'),
    ('loans_due', '^✅ .+ repaid .*· ([0-9]+ loans? left, |no loans left on the list)'),
    ('money_out', '^💰 .+ was funded '),
    ('money_out', '^💬 Cash-out check-in'),
    ('money_out', '^🔕 Cash-out check-in: no reply')
  ) as v(area, pattern)
 where t.pattern = v.pattern and coalesce(t.chat_key, '') not like 'discord%' and t.area is null;

-- New rows: one for each kind that had none, with the level it had (normal), or, for 🚨 and the vault, the level, sound and mark
-- of the rule that took it until now. Positions: 9 and 12 stand before those rules; 100 and up stand behind every rule about loudness.
insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, chat_key, note)
select r.position, r.pattern, r.level, r.label, r.urgent, true, r.area, r.chat_key, r.note
  from (values
    (9, '^🚨 Possible fraud: ', 'normal', 'possible fraud', true, 'decisions', null::text, 'incomeDocs.ts'),
    (9, '^🚨 SAME PERSON\? ', 'normal', 'loan requests', true, 'decisions', null::text, 'fundingLinks.ts, on top of a request card'),
    (9, '^🚨 (Funded .+, although they share details with:|.+ funded it, but it was NOT recorded for them)', 'normal', 'funded against a warning', true, 'money_out', null::text, 'admin-fund-loan'),
    (9, '^🚨 Auto-pay ', 'normal', 'auto-pay trouble', true, 'money_in', null::text, 'autoRepayRun.ts'),
    (9, '^🚨 .+ repaid \$[0-9.,]+\.$', 'normal', 'watched people who repaid', true, 'money_in', null::text, 'public.notify_repay_watch'),
    (9, '^🚨 (DeepSeek credit has run out|Database almost full|[0-9]+ Moodeng accounts share wallet|[0-9]+ loan requests were due to be removed at once)', 'normal', 'system alarms', true, 'alarms', null::text, 'deepseekCredit.ts, dbSizeAlarm.ts, private.check_phone_signups, proofGuard.ts'),
    (12, '^🔴 \[vault\]', 'act', 'critical security alerts', true, 'money_out', null::text, 'securityAlerts.ts: the vault and its cover'),
    (100, '^⚠️? .+''s Zoom is disconnected in Cal\.com', 'normal', 'system alarms', true, 'alarms', 'team_group_chat_id', 'callBooking.ts. Only in the group it is sent to: its copy on Discord stays without sound at night'),
    (110, '^🎥 Pre-screening: ', 'normal', 'pre-screening cards', false, 'decisions', null::text, 'preScreenCard.ts'),
    (110, '^(🎥 Video answers|🎬 Paper questions): ', 'normal', 'video answers about papers', false, 'decisions', null::text, 'videoAnswers.ts'),
    (110, '^(📄 Proof of income (from .+, read now|sent on Messenger .*— result|result$)|🚫 No new loans, automatically)', 'normal', 'paper results', false, 'decisions', null::text, 'incomeDocs.ts, the older texts'),
    (110, '^💬 (.+ answered the AI''s questions|Still open, so the app asked them: )', 'normal', 'answers to read', false, 'decisions', null::text, 'incomeDocs.ts, proofRequests.ts'),
    (110, '^⚠️? The AI couldn''t read .+''s proof', 'normal', 'papers to read by hand', false, 'decisions', null::text, 'proofRequests.ts'),
    (110, '^📄 Our move: our AI could not read', 'normal', 'papers to read by hand', false, 'decisions', null::text, 'paperRetry.ts'),
    (110, '^📎 Proof link of .+: (nobody looked at|our AI could not read it)', 'normal', 'papers to read by hand', false, 'decisions', null::text, 'lateLinkFiles.ts, lateLinkReads.ts'),
    (110, '^🔒 .+: (a locked PDF|[0-9]+ locked PDFs) nobody has opened', 'normal', 'papers to read by hand', false, 'decisions', null::text, 'lockedPdfEnd.ts'),
    (110, '^(🎰 (GAMBLING FOUND|Some betting found|Late betting check|BETTING on a photo from Messenger)|⚪ Betting not checked): ', 'normal', 'betting to look at', false, 'decisions', null::text, 'proofBets.ts, receiptBets.ts, statementPhotoRecheck.ts'),
    (110, '^(🎰 .+ told us about the betting \(|(🎰|💬) .+ (answered .+\. (Now they have to show it|Still waiting for the papers you asked for)|has not said everything))', 'normal', 'answers to read', false, 'decisions', null::text, 'betExplain.ts, bettingGoal.ts'),
    (110, '^(📄|📎) .+: our check of .+ got no answer before\. It has now:', 'normal', 'late checks that found something', false, 'decisions', null::text, 'lateLooks.ts, lateCopies.ts'),
    (110, '^📥 .+ sent something\. Please check', 'normal', 'papers to read by hand', false, 'decisions', null::text, 'proofGuard.ts'),
    (110, '^🪪 .+: name on their proof of income reads ', 'normal', 'names that do not match', false, 'decisions', null::text, 'incomeDocs.ts'),
    (110, '^👥 Second account(:|\?) ', 'normal', 'second accounts', false, 'decisions', null::text, 'linkedHold.ts'),
    (110, '^⚠️? New account .+ is linked to .*bad account', 'normal', 'links to bad accounts', false, 'decisions', null::text, 'linkedAccounts.ts'),
    (110, '^(⏸️? On hold: |🤖 Auto-rejected .+ — same |🚫 Blocked automatically: |👀 Linked accounts \(observe only)', 'normal', 'linked accounts stopped', false, 'decisions', null::text, 'linkedHold.ts, linkedAccounts.ts: the way back (/reopen, /unghost) is typed in this group'),
    (110, '^(🚫 AUTO-REJECTED \(Facebook profile\)|👀 Facebook profile check)', 'normal', 'Facebook profiles turned down', false, 'decisions', null::text, 'facebookProfileCheck.ts'),
    (110, '^🪪 (Out of KYC tries — |(Didit KYC|ID check) — (👀 IN MANUAL REVIEW|🚫 Duplicate))', 'normal', 'ID checks to look at', false, 'decisions', null::text, 'diditNotifications.ts, create-didit-session'),
    (110, '^(📞 (New|Referred) borrower booked their |🤝 New borrower wants to connect)', 'normal', 'call cards', false, 'decisions', null::text, 'loanAccess.ts: its buttons decide'),
    (110, '^🤖 ❌ No-show: ', 'normal', 'missed calls', false, 'decisions', null::text, 'videoCallOutcome.ts: "They came after all"'),
    (110, '^☀️? Onboarding check-in', 'normal', 'morning check-ins', false, 'decisions', null::text, 'gateDigest.ts: its commands work in this group only'),
    (110, '^(🚀 New Loan Request|⏸️? (PARKED: |On hold( until|,| \()|WAITING FOR YOU)|🚧 OVER THEIR CAP: |⚠️? OVER THEIR SOFT CAP: |⚠️? Couldn’t check for other accounts|🧪 Tier 1|✅ On the board since )', 'normal', 'loan requests', false, 'decisions', null::text, 'loan-request-telegram-notification'),
    (110, '^🛡️? FINAL risk check before funding', 'normal', 'risk checks of a request', false, 'decisions', null::text, 'riskVerdict.ts, under the request'),
    (110, '^(🕒 Why now|🩺 (Someone is sick|Their reason mentions illness)|🤖 Would auto-approve|Request \S+, \$|🔎 Papers read by Claude)', 'normal', 'notes on a request', false, 'decisions', null::text, 'repeatAutoEligibleLoad.ts, sickReason.ts, handRead.ts'),
    (110, '^⚠️? Asked us to close their account', 'normal', 'people who want to leave', false, 'decisions', null::text, 'posted by hand so far'),
    (110, '^🎬 New creator application', 'normal', 'creator applications', false, 'decisions', null::text, 'creatorApplications.ts'),
    (110, '^🙋 .+ says a friend is missing from their total', 'normal', 'friends to check', false, 'decisions', null::text, 'referral-payout-telegram-notification'),
    (110, '^⏰ (Still waiting|Pre-screenings still waiting) for ✅ / ❌', 'normal', 'pre-screenings that still wait', false, 'decisions', null::text, 'preScreeningAsk.ts'),
    (110, '^(✅ Auto good fit|❌ Auto( not a fit|-declined)|🤖 (Not a fit, automatically|Round [0-9]+|.+ the AI asked them on Messenger)|🚩 [0-9]+/100|💬 .+ replied on Messenger:|📷 .+ sent photo\(s\) on Messenger|📤 Sent on Messenger by |🔔 No reply after |👤 .+ your call|🟢 .+: everything is in and checked|🗣️? Income interview|🔒 (Their PDF is still locked|What they sent didn))', 'normal', 'notes under a pre-screening card', false, 'decisions', null::text, 'preScreeningAsk.ts, preScreeningDecision.ts, cleanLoan.ts, intakeInterviewServer.ts, lockedPdfAsk.ts'),
    (115, '^(🙋 .+ needs .*more days|📞 .+ wants a call|👍 .+ will pay on time)', 'normal', 'answers to a repay reminder', false, null, null::text, 'reminderAnswers.ts. Belongs to loans_due, but its "Done" button (ra) works in Approvals & Risk and Repayments & Ops only'),
    (115, '^💸 .+ earned a referral reward', 'normal', 'referral rewards to pay', false, null, null::text, 'referralPayouts.ts. Belongs to money_out, but its buttons (rp) do not work there'),
    (115, '^👯 Second account — ', 'normal', 'second accounts', false, null, null::text, 'messengerStuckAlert.ts. Belongs to pipeline, but its buttons (mv, ta) do not work there'),
    (120, '^🚦 The queue', 'normal', 'queue posts', false, 'pipeline', null::text, 'queuePost.ts'),
    (120, '^🌙 Pre-screening — last 24 hours', 'normal', 'nightly pre-screening posts', false, 'pipeline', null::text, 'preScreenDaily.ts'),
    (120, '^🆕 New applicants, ', 'normal', 'new applicants posts', false, 'pipeline', null::text, 'newApplicants.ts'),
    (120, '^(🧭 Who got stuck|🧩 )', 'normal', 'lists of stuck people', false, 'pipeline', null::text, 'stuckPeople.ts, stuckChats.ts'),
    (120, '^(✅ Pre-screened person signed up|ℹ️? An existing account did the pre-screening): ', 'normal', 'pre-screened people who signed up', false, 'pipeline', null::text, 'preScreening.ts'),
    (120, '^📞 @\S+: .+ for a call\.', 'normal', 'notes by hand', false, 'pipeline', null::text, 'posted by hand through the database'),
    (120, '^(⏸️? Paused: |👋 Back again|📞 Most papers are in)', 'normal', 'lists of quiet people', false, 'pipeline', null::text, 'quietCheck.ts'),
    (120, '^(🟢|🟡|🔴) AI read (of|—) ', 'normal', 'AI reads, not a decision', false, 'decisions', null::text, 'proofRequests.ts. With "· your decision" (its own rule above): a second look edits the one into the other'),
    (120, '^\S+ Proof link of .+: our AI has read it now', 'normal', 'AI reads, not a decision', false, 'decisions', null::text, 'lateLinkReads.ts'),
    (120, '^✅ .+: proof of income approved automatically', 'normal', 'papers decided by a rule', false, 'pipeline', null::text, 'yesAgain.ts'),
    (121, '^📧 (.+ emailed |An email with )', 'normal', 'papers sent by email', false, 'pipeline', null::text, 'emailPapers.ts, proofRequests.ts'),
    (120, '^🔒 .+ sent a password in the chat', 'normal', 'passwords that did not work', false, 'pipeline', null::text, 'lockedPdfChat.ts'),
    (120, '^(✍️? .+ signed the promise|✅ Last check: )', 'normal', 'papers marked OK', false, 'pipeline', null::text, 'proofGuard.ts'),
    (120, '^(⏳ (.+ has NOT sent their info|LAST REMINDER: )|🗑️? Removed .+ request: they never sent|📎 (.+ was funded .+ but still has NOT sent|Our system asked ))', 'normal', 'papers that did not come', false, 'pipeline', null::text, 'proofGuard.ts'),
    (120, '^(🚫 .+ request.* was not sent to lenders and was removed|👀 Would be declined )', 'normal', 'requests removed by a rule', false, 'pipeline', null::text, 'requestDecline.ts'),
    (120, '^🎟️? Referral code .+ just used', 'normal', 'referral codes used', false, 'pipeline', null::text, 'loan-access'),
    (120, '^📎 New sign-ups who sent no papers: turned down', 'normal', 'turned down for no papers', false, 'pipeline', null::text, 'signupNoPapers.ts'),
    (120, '^⏰ "Remind me later"', 'normal', 'reminders sent', false, 'pipeline', null::text, 'intakeRemindLater.ts'),
    (120, '^(🚫 .+ tried to connect (Messenger|WhatsApp)|(🧪 )?(👥 .+ already has an account: |🙋 .+ tapped "This isn''t me"|🔀 .+ signed in to both accounts))', 'normal', 'accounts of the same person', false, 'pipeline', null::text, 'messengerOneAccount.ts, whatsappOneAccount.ts, duplicateAccount.ts'),
    (120, '^(▶️? Hold lifted|🏠 Same home: )', 'normal', 'same home checks', false, 'pipeline', null::text, 'linkedHold.ts'),
    (120, '^🐢 ', 'normal', 'people on small steps', false, 'pipeline', null::text, 'paceTeamAlert.ts'),
    (120, '^🏢 ', 'normal', 'agency news', false, 'pipeline', null::text, 'app_private.agency_team_line'),
    (130, '^📋 Call (in [0-9]+ min|starting now) — ', 'normal', 'calls about to start', false, 'calls', null::text, 'video-call-reminders'),
    (130, '^🛡️? Risk check before the call', 'normal', 'risk checks before a call', false, 'calls', null::text, 'riskVerdict.ts, under the call'),
    (130, '^⚠️? Couldn''t reach .+ for the ✅ — may not show', 'normal', 'people who may not show', false, 'calls', null::text, 'video-call-reminders'),
    (130, '^((✅|⚠️?) Call check — |📝 Call transcript in — )', 'normal', 'checks after a call', false, 'calls', null::text, 'callFormCheck.ts'),
    (130, '^📅 New Moodeng call booked', 'normal', 'calls booked', false, 'calls', null::text, 'callBooking.ts'),
    (130, '^🗓️? (Freed .+ slot |.+ cancelled their call)', 'normal', 'calls cancelled', false, 'calls', null::text, 'videoCallOutcome.ts, calcom-webhook'),
    (130, '^🔄 Call moved: ', 'normal', 'calls moved', false, 'calls', null::text, 'calcom-webhook'),
    (130, '^📅 (Call booked straight on Cal\.com|.+ booked (a second call )?straight on Cal\.com|.+ is rejected but booked a call straight)', 'normal', 'calls booked outside the app', false, 'calls', null::text, 'calcom-webhook/outside.ts'),
    (130, '^🤖 Auto-rejected — (missed|rescheduled) ', 'normal', 'turned down for missed calls', false, 'calls', null::text, 'callStrikes.ts'),
    (130, '^(📝|⏸️?) Booking bot · ', 'normal', 'notes for a call', false, 'calls', null::text, 'messengerBookingBot.ts'),
    (140, '^✅ (🇮🇩 )?Loan repaid', 'normal', 'loans repaid', false, 'money_in', null::text, 'loanNotifications.ts'),
    (140, '^🟡 .+ paid .+ \(partial\)$', 'normal', 'part payments', false, 'money_in', null::text, 'teamLoanFeed.ts'),
    (140, '^🤖 Next-loan read · ', 'normal', 'AI notes on a repayment', false, 'money_in', null::text, 'repayNextLoanRead.ts, under "Loan repaid"'),
    (140, '^💰 Money arrived in a borrower''s wallet', 'normal', 'money in a wallet', false, 'money_in', null::text, 'walletArrival.ts'),
    (140, '^(🤖 Auto-paid |✅ Auto-pay for |⚠️? Auto-pay failed for )', 'normal', 'auto-payments', false, 'money_in', null::text, 'autoRepayRun.ts'),
    (140, '^(🧭 (Money on the wrong network|Wrong-network money|.+ tapped "Get my money back")|🛠️? Instant Wallet contracts|⚠️? Wrong-network |✅ .+ is back on Base)', 'normal', 'money on the wrong network', false, 'money_in', null::text, 'wrongNetwork.ts'),
    (150, '^💸 New loan request', 'normal', 'requests on the board', false, 'money_out', null::text, 'lenderSuggestions.ts'),
    (150, '^💸 Cash-out: ', 'normal', 'cash-outs', false, 'money_out', null::text, 'cashoutAlert.ts'),
    (150, '^🎮 Cash-out check-in', 'normal', 'cash-out answers', false, 'money_out', null::text, 'cashoutCheckin.ts'),
    (150, '^(🛡️? Funded .+ although the risk check|🔓 Cap override: |⚠️? .+ was funded OVER their cap|⚠️? .+ chose to fund .+ WITHOUT the info)', 'normal', 'funded against a warning', false, 'money_out', null::text, 'admin-fund-loan, loanCap.ts, proofGuard.ts'),
    (150, '^((🎁|💸) Pay .+ USDC now — |🧾 .+ sent their .+ invoice — pay )', 'normal', 'partners to pay', false, 'money_out', null::text, 'referral-payout-telegram-notification'),
    (150, '^⛽ ', 'normal', 'low balances', false, 'money_out', null::text, 'selfGas.ts, openfort-gas-webhook'),
    (150, '^\S+ Fee discount', 'normal', 'fee discounts', false, 'money_out', null::text, 'feeDiscountHandler.ts, feeDiscountChain.ts'),
    (150, '^(🏦 Pay the vault|🤝 .+ said yes to the old loan plan|🟠 \[vault\])', 'normal', 'vault posts', false, 'money_out', null::text, 'idVaultBridge.ts, public.accept_old_loan_plan, securityAlerts.ts'),
    (150, '^💸 Bills due this week', 'normal', 'lists of bills', false, 'money_out', null::text, 'billsDigest.ts'),
    (160, '^💰 Loans due · ', 'normal', 'loans due lists', false, 'loans_due', null::text, 'teamLoansDue.ts'),
    (160, '^(📞 [0-9]+ calls? not made today|☎️? Wrong number: |📞 Call today — )', 'normal', 'calls to make', false, 'loans_due', null::text, 'public.call_queue_nudge, public.call_queue_mark, reminderAnswers.ts'),
    (160, '^(📅 Due today|⚠️? Overdue) \(', 'normal', 'loans due lists', false, 'loans_due', null::text, 'loanDueTeamFeed.ts'),
    (160, '^(📨 Messenger repay reminders to send by hand|🌙 Night-shift Messenger reminders|💜 Send on Viber by hand)', 'normal', 'reminders to send by hand', false, 'loans_due', null::text, 'private.messenger_reminder_watchdog, messenger_reminder_night_check, viber_watchdog'),
    (160, '^📅 (.+ moved the due date: |.+ extended .+ · fee |Loan extended$)', 'normal', 'due dates moved', false, 'loans_due', null::text, 'dueMove.ts, paidExtension.ts, admin-loan-notify'),
    (160, '^(🔔 Nudge sent|💚 Connect sent)$', 'normal', 'reminders sent', false, 'loans_due', null::text, 'admin-loan-notify'),
    (170, '^💬 (New Messenger chat from |.+ on Messenger:?$)', 'normal', 'messages from borrowers', false, 'reply', null::text, 'messengerSupport.ts'),
    (170, '^🎵 ', 'normal', 'messages from borrowers', false, 'reply', null::text, 'tiktokSupport.ts'),
    (170, '^💬 (Website chat|Viber) from ', 'normal', 'messages from borrowers', false, 'reply', null::text, 'ticketDoor.ts, public.viber_relay_inbound'),
    (120, '^📧 Email to support@ from ', 'normal', 'messages from borrowers', false, 'reply', null::text, 'ticketDoor.ts'),
    (170, '^(💬 Messenger message from .+ couldn''t (reach|be saved)|⚠️? A Discord reply to )', 'normal', 'messages that did not arrive', false, 'reply', null::text, 'messengerSupport.ts'),
    (170, '^⚠️? .+ May be gaming the limit', 'normal', 'questions about a new loan', false, 'reply', null::text, 'messengerLoanTiming.ts'),
    (170, '^🙋 .+ says they are not interested anymore', 'normal', 'people to win back', false, 'reply', null::text, 'stillInterested.ts'),
    (170, '^🩺 Check-in: ', 'normal', 'people to write to', false, 'reply', null::text, 'repayCheckInText.ts'),
    (180, '^📈 FX today', 'normal', 'daily reports', false, 'reports', null::text, 'fx-daily'),
    (180, '^(🟠|🟡|ℹ️?) \[', 'normal', 'security alerts', false, 'alarms', null::text, 'securityAlerts.ts'),
    (180, '^🛡️? KYC cross-check: ', 'normal', 'daily reports', false, 'reports', null::text, 'kyc-cross-check'),
    (180, '^(⚠️? Database is |✅ Database answering again|⚠️? The app''s server did not answer|⚠️? Moodeng sign-ups are busy|📱 First phone|📵 SMS codes|📨 Messenger reminder relay)', 'normal', 'system alarms', false, 'alarms', null::text, 'dbSizeAlarm.ts, private.check_auth_send_volume, check_phone_signups, sms_alert, public.messenger_relay_alert'),
    (180, '^💜 .+ turned on Viber', 'normal', 'people who turned on Viber', false, 'reports', null::text, 'public.set_my_viber_number'),
    (180, '^((📵|✅) (Gemini|The backup AI)|🤖⚠️? (Gemini|DeepSeek API) is failing|🔋 DeepSeek|Paid services$|📵 SendPulse plan)', 'normal', 'AI and paid services', false, 'alarms', null::text, 'geminiCredit.ts, geminiAlert.ts, deepseekAlert.ts, deepseekCredit.ts, serviceRules.ts, billingAlerts.ts'),
    (180, '^🔑 Auto-pay key runs out', 'normal', 'auto-pay keys that end', false, 'alarms', null::text, 'private.auto_repay_key_warn'),
    (180, '^(⚠️? 🇮🇩 USD/IDR not updated|🇮🇩 Rupiah moved)', 'normal', 'rupiah rate alarms', false, 'alarms', null::text, 'fxRates.ts'),
    (180, '^(🤖 .+: reached [0-9]+ borrowers?|📊 |🧠 )', 'normal', 'reports', false, 'reports', null::text, 'campaign-automations, signalReport.ts, aiBrainLearn.ts, uploadLessons.ts, preScreening.ts')
  ) as r(position, pattern, level, label, urgent, area, chat_key, note)
 where not exists (select 1 from public.team_post_rules t where t.pattern = r.pattern);
