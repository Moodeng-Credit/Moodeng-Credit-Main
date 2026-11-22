-- One-off: kill the derivable passwords left by the old Telegram / LINE login edge functions.
--
-- The old telegram-login fn set every Telegram user's password to `tg_<telegram id>_<bot id>`
-- (the bot id is public), and line-login used `line_<line id>_<channel secret prefix>`.
-- After the fixed fns are deployed nobody signs in with these passwords any more, so this
-- replaces them with random ones nobody knows and revokes existing sessions (in case anyone
-- already used an old password). Affected users get signed out once and log back in with
-- Telegram / LINE as usual.
--
-- ORDER MATTERS: deploy the fixed telegram-login + line-login fns FIRST. The old fns reset the
-- password back to the derivable one on the next login.
--
-- Run step 1, check the counts, then run step 2 (Supabase SQL editor or MCP execute_sql on
-- project qplmmxynzxzkfxtayoqr).

-- Step 1: preview (read-only). As of 2026-10-16: 10 synthetic_telegram (31 sessions),
-- 2 synthetic_line (2 sessions), 0 real-email accounts. A real-email account here would lose any password it set itself
-- (it can use "Forgot password"); check before running step 2 if that count is not 0.
select
  case
    when au.email ilike 'telegram\_%@moodeng.%' then 'synthetic_telegram'
    when au.email ilike 'line\_%@moodeng.%' then 'synthetic_line'
    else 'real_email_linked_to_telegram_or_line'
  end as bucket,
  count(distinct au.id) as users,
  count(s.id) as sessions_to_revoke
from auth.users au
left join public.users pu on pu.id = au.id
left join auth.sessions s on s.user_id = au.id
where au.email ilike 'telegram\_%@moodeng.%'
   or au.email ilike 'line\_%@moodeng.%'
   or pu.telegram_id is not null
   or pu.line_id is not null
group by 1
order by 1;

-- Step 2: rotate + sign out.
begin;

create temp table rotate_targets on commit drop as
select au.id
from auth.users au
left join public.users pu on pu.id = au.id
where au.email ilike 'telegram\_%@moodeng.%'
   or au.email ilike 'line\_%@moodeng.%'
   or pu.telegram_id is not null
   or pu.line_id is not null;

-- A fresh random 64-hex password per user, bcrypt-hashed like GoTrue's own; never stored anywhere.
update auth.users
set encrypted_password = extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf')),
    updated_at = now()
where id in (select id from rotate_targets);

-- Deleting the session cascades to its refresh tokens, so any existing login stops refreshing
-- (access tokens already issued expire within the JWT expiry, 1h by default).
delete from auth.sessions
where user_id in (select id from rotate_targets);

select count(*) as rotated from rotate_targets;

commit;
