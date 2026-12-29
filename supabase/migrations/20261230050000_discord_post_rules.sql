-- Which Discord posts ring and which only sit in the channel.
--
-- The rules table and the function that reads it (public.team_post_rules, public.team_post_plan) come from
-- 20261230040000_team_post_plan.sql; _shared/discord.ts postDiscord asks it before every new post. This file only adds
-- the Discord rules: 'discord' = every Discord channel, 'discord:KYC' = the one behind DISCORD_KYC_WEBHOOK_URL.
-- fyi = posted without a sound, act = needs a person. Nothing here is 'log' (= not posted).
-- Patterns are plain pieces of the headline, with no special signs, so they mean the same as a regular expression.
-- Positions are below zero: these come before the general rules and can't clash with their numbers.
-- Safe without the table (it does nothing) and safe to run twice.

do $rules$
begin
   if to_regclass('public.team_post_rules') is null then
      raise notice 'team_post_rules is not there yet: no Discord rules added';
      return;
   end if;

   insert into public.team_post_rules (position, pattern, level, label, chat_key, urgent, active, note)
   select v.position, v.pattern, v.level, v.label, v.chat_key, v.urgent, true, v.note
     from (values
        (-200, '🔴',                          'act', 'Security: critical',        'discord:SECURITY', true,  'securityAlerts.ts, severity critical'),
        (-190, '🆘',                          'act', 'Someone asks for help',     'discord',          false, 'messengerSupport.ts'),
        (-180, 'Proof needs your decision',   'act', 'A paper waits for a yes or no', 'discord:KYC',  false, 'incomePost.ts'),
        (-170, 'Facebook not confirmed',      'act', 'Facebook not confirmed',    'discord:KYC',      false, 'messengerStuckAlert.ts'),
        (-100, 'ℹ️',                          'fyi', 'Security: for information', 'discord:SECURITY', false, 'securityAlerts.ts, severity info'),
        (-90,  'confirmed they''ll attend',   'fyi', 'Will come to the call',     'discord:BOOKINGS', false, 'callConfirm.ts'),
        (-80,  'Matched by name',             'fyi', 'Facebook matched by itself', 'discord:KYC',     false, 'sendpulse-events'),
        (-70,  'Matched by timing',           'fyi', 'Facebook matched by itself', 'discord:KYC',     false, 'sendpulse-events'),
        (-60,  'Weekly social recap',         'fyi', 'Weekly report',             'discord:SOCIAL',   false, 'social-weekly-recap'),
        (-50,  'Onboarding friction',         'fyi', 'Report every few days',     'discord:KYC',      false, 'admin-ux-metrics'),
        (-40,  'FX today',                    'fyi', 'Daily report',              'discord:KYC',      false, 'fx-daily'),
        (-30,  'Coming due in the next',      'fyi', 'Daily report',              'discord:REQUESTS', false, 'teamLoanFeed.ts'),
        -- These two do not go through postDiscord today; they are silent in their own code (below, and record-session-ip).
        (-20,  '🔐 Login',                    'fyi', 'Login',                     'discord:LOGIN',    false, 'record-session-ip'),
        (-10,  '👤 New user',                 'fyi', 'New user',                  'discord',          false, 'private.notify_new_user')
     ) as v(position, pattern, level, label, chat_key, urgent, note)
    where not exists (
       select 1 from public.team_post_rules r where r.pattern = v.pattern and r.chat_key = v.chat_key
    );
end
$rules$;

-- "New user" without a sound (flag 4096), except when the name overlaps a banned account: that one needs a look.
-- Copied from live on 2026-12-30; the 'flags' line is the only change.
CREATE OR REPLACE FUNCTION private.notify_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  webhook text := (select decrypted_secret from vault.decrypted_secrets where name = 'DISCORD_NEW_USERS_WEBHOOK_URL' limit 1);
  display text := coalesce(nullif(trim(new.display_name), ''), nullif(trim(new.username), ''), 'Someone');
  fields jsonb := jsonb_build_array(jsonb_build_object('name', 'Email', 'value', coalesce(nullif(trim(new.email), ''), '—'), 'inline', true));
  haystack text;
  banned_hits text;
begin
  if webhook is null then
    return new;
  end if;
  if nullif(trim(new.telegram_username), '') is not null then
    fields := fields || jsonb_build_object('name', 'Telegram', 'value', '@' || ltrim(trim(new.telegram_username), '@'), 'inline', true);
  end if;
  if new.username is not null and new.username <> display then
    fields := fields || jsonb_build_object('name', 'Username', 'value', new.username, 'inline', true);
  end if;

  -- How they signed up (phone code, Google, Facebook, email…) — the team asked for it on every alert.
  begin
    fields := fields || jsonb_build_object('name', 'Signed up with', 'value', coalesce(app_private.signup_method(new.id), 'unknown'), 'inline', true);
  exception when others then
    null;
  end;

  begin
    haystack := regexp_replace(
      lower(concat(new.username, ' ', new.display_name, ' ', split_part(coalesce(new.email, ''), '@', 1), ' ', new.telegram_username)),
      '[^a-z]', '', 'g'
    );
    with name_words as (
      select b.id, b.username, b.account_status, t.word
        from public.users b
        cross join lateral regexp_split_to_table(
          lower(concat_ws(' ', b.display_name, b.telegram_username,
            (select string_agg(k.full_name, ' ') from public.kyc_identities k where k.user_id = b.id))),
          '[^a-z]+'
        ) as t(word)
       where length(t.word) >= 6 and b.id <> new.id
    )
    select string_agg(distinct w.word || ' → ' || w.username, ', ')
      into banned_hits
      from name_words w
     where w.account_status = 'banned'
       and not exists (select 1 from name_words a where a.word = w.word and a.account_status <> 'banned')
       and position(w.word in haystack) > 0;
  exception when others then
    banned_hits := null;
  end;

  if banned_hits is not null then
    fields := fields || jsonb_build_object('name', '🟠 Name overlaps a banned account — check before approving', 'value', left(banned_hits, 1000), 'inline', false);
  end if;

  perform net.http_post(
    url := webhook,
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object(
      'flags', case when banned_hits is not null then 0 else 4096 end, -- 4096 = no notification
      'embeds', jsonb_build_array(jsonb_build_object(
      'title', case when banned_hits is not null then '⚠️ New user — name overlaps a banned account' else '👤 New user' end,
      'description', '**' || display || '** just joined.',
      'color', case when banned_hits is not null then 15105570 else 5763719 end,
      'fields', fields,
      'timestamp', coalesce(new.created_at, now())
    )))
  );
  return new;
end;
$function$;
