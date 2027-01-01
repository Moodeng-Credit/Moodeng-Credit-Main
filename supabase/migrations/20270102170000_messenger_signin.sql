-- A sign-in link on Messenger, for an account whose only way in is a text code (George, 2027-01-01).
--
-- Text codes are ending: a lost or changed number locks the person out, and the texts cost money for
-- people who never borrow. A signed-in person adds Facebook with one tap (the "Add Facebook to keep your
-- account" card). A SIGNED-OUT one cannot get in to do that. This is their way in:
--
--   1. On the sign-in screen they type their number and tap "Get a link on Messenger".
--   2. They send any message to our Page from the Messenger they connected to that account. Meta lets us
--      write only within 24 hours of a person's last message, so their "hi" is what lets the link go out.
--      (Someone who wrote in the last 24 hours gets the link at once.)
--   3. We reply with a link. It works once, for 10 minutes. Whoever opens it is in that account.
--
-- The proof is the Messenger: the link goes only to the Messenger that was confirmed on that exact account
-- (users.messenger_verified_at). The number they type only picks the account; it proves nothing.
--
-- The screen says the same for every number, so nobody can find out whether a number has an account.
-- Every ask is a row here, with the number kept only as the salted hash the text-code log already uses.
--
-- Switch: telegram_bot_settings.messenger_signin = off | test | on. Starts off. test = test accounts only.
-- Code: supabase/functions/_shared/messengerSignin.ts (forgot-password asks and opens, sendpulse-events replies).

insert into public.telegram_bot_settings (key, value)
values ('messenger_signin', 'off')
on conflict (key) do nothing;

create table if not exists app_private.messenger_signin_requests (
   id uuid primary key default gen_random_uuid(),
   created_at timestamptz not null default now(),
   -- private.sms_phone_hash of the number typed; never the number.
   phone_hash text not null,
   user_id uuid references auth.users (id) on delete cascade,
   -- Meta's id of the Messenger confirmed on that account, at the time of the ask.
   psid text,
   -- waiting: their message gets the link until waits_until. sent: the link is in their chat.
   -- used: the link was opened. send_failed: Meta refused the message. no_match / limit: nothing was started.
   state text not null check (state in ('waiting', 'sent', 'used', 'send_failed', 'no_match', 'limit')),
   -- For us only: why nothing was started, or what went wrong.
   reason text,
   waits_until timestamptz,
   -- sha256 of the secret in the link. The secret itself is never stored.
   token_hash text unique,
   link_sent_at timestamptz,
   link_expires_at timestamptz,
   used_at timestamptz
);

comment on table app_private.messenger_signin_requests is 'Every ask for a sign-in link on Messenger (phone-only accounts), and the one-time link made for it. Service role only.';

alter table app_private.messenger_signin_requests enable row level security;
revoke all on table app_private.messenger_signin_requests from public, anon, authenticated;

create index if not exists messenger_signin_requests_waiting_idx on app_private.messenger_signin_requests (psid) where state = 'waiting';
create index if not exists messenger_signin_requests_number_idx on app_private.messenger_signin_requests (phone_hash, created_at desc);
create index if not exists messenger_signin_requests_sent_idx on app_private.messenger_signin_requests (link_sent_at) where link_sent_at is not null;
create index if not exists messenger_signin_requests_created_idx on app_private.messenger_signin_requests (created_at);

-- The switch as stored (plain or JSON-quoted). Anything unknown is off.
create or replace function app_private.messenger_signin_mode()
returns text
language sql
stable
security definer
set search_path = ''
as $$
   select case when v in ('test', 'on') then v else 'off' end
     from (select lower(btrim(replace(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'messenger_signin'), ''), '"', ''))) as v) x
$$;

revoke all on function app_private.messenger_signin_mode() from public, anon, authenticated;

-- For the sign-in screen: show "Get a link on Messenger" or not. True only when it is on for everyone.
create or replace function public.get_messenger_signin_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
   select app_private.messenger_signin_mode() = 'on'
$$;

revoke all on function public.get_messenger_signin_on() from public;
grant execute on function public.get_messenger_signin_on() to anon, authenticated, service_role;

-- An account whose only way in is a text code: every sign-in identity is the phone, or the placeholder
-- email this feature itself puts on the account at its first Messenger sign-in (phone_<id>@moodeng.app).
create or replace function app_private.is_phone_only_account(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
   select exists (select 1 from auth.identities i where i.user_id = p_user and i.provider = 'phone')
      and not exists (
         select 1
           from auth.identities i
          where i.user_id = p_user
            and i.provider <> 'phone'
            and not (i.provider = 'email' and coalesce(i.identity_data ->> 'email', '') ~* '^phone_[0-9a-f]{32}@moodeng\.app$'))
$$;

revoke all on function app_private.is_phone_only_account(uuid) from public, anon, authenticated;

-- Step 1: somebody typed a number and asked for a link. Returns what the server needs to go on; the
-- server tells the browser the same thing whatever this says.
--   { matched: false, reason }                                         nothing started
--   { matched: true, request_id, user_id, psid, open_now, again }     open_now: they wrote to us in the
--                                                                      last 24 hours, the link can go at once
create or replace function public.messenger_signin_ask(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_mode text := app_private.messenger_signin_mode();
   v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
   v_hash text;
   v_user uuid;
   v_profile record;
   v_contact jsonb;
   v_psid text;
   v_seen timestamptz;
   v_stopped timestamptz;
   v_open boolean;
   v_reason text;
   v_row app_private.messenger_signin_requests;
   -- Limits. One link is one message to a person, so they are low.
   c_wait constant interval := interval '10 minutes';
   c_per_number_day constant int := 3;
   c_between_links constant interval := interval '2 minutes';
   c_links_day constant int := 50;
   c_asks_hour constant int := 300;
begin
   if v_mode = 'off' then
      return jsonb_build_object('matched', false, 'reason', 'off');
   end if;
   -- However it was typed (0917…, 917…, +63 917…, 0063 917…), the number as the account has it: 639XXXXXXXXX.
   v_digits := case
      when v_digits ~ '^09[0-9]{9}$' then '63' || substr(v_digits, 2)
      when v_digits ~ '^9[0-9]{9}$' then '63' || v_digits
      when v_digits ~ '^00639[0-9]{9}$' then substr(v_digits, 3)
      else v_digits
   end;
   if v_digits !~ '^639[0-9]{9}$' then
      return jsonb_build_object('matched', false, 'reason', 'bad_number');
   end if;
   v_hash := private.sms_phone_hash(v_digits);
   if v_hash is null then
      return jsonb_build_object('matched', false, 'reason', 'no_salt');
   end if;
   -- A flood of asks: stop writing rows, start nothing.
   if (select count(*) from app_private.messenger_signin_requests r where r.created_at > now() - interval '1 hour') >= c_asks_hour then
      return jsonb_build_object('matched', false, 'reason', 'busy');
   end if;

   perform pg_advisory_xact_lock(hashtext('messenger_signin:' || v_hash));

   select a.id into v_user from auth.users a where a.phone = v_digits and a.deleted_at is null and a.banned_until is null limit 1;
   if v_user is null then
      v_reason := 'no_account';
   elsif not app_private.is_phone_only_account(v_user) then
      v_reason := 'not_phone_only';
   else
      select u.messenger_psid, u.messenger_verified_at, coalesce(u.is_test, false) as is_test, u.ghosted_at
        into v_profile
        from public.users u
       where u.id = v_user;
      if not found or v_profile.messenger_psid is null or v_profile.messenger_verified_at is null then
         v_reason := 'no_messenger';
      elsif v_profile.ghosted_at is not null then
         v_reason := 'ghosted';
      elsif v_mode = 'test' and not v_profile.is_test then
         v_reason := 'not_test';
      else
         v_contact := public.messenger_own_contact(v_profile.messenger_psid);
         v_psid := nullif(v_contact ->> 'psid', '');
         if v_psid is null then
            v_reason := 'no_messenger';
         elsif coalesce((v_contact ->> 'ghosted')::boolean, false) then
            v_reason := 'ghosted';
         end if;
      end if;
   end if;

   if v_reason is not null then
      insert into app_private.messenger_signin_requests (phone_hash, user_id, state, reason) values (v_hash, v_user, 'no_match', v_reason);
      return jsonb_build_object('matched', false, 'reason', v_reason);
   end if;

   v_seen := nullif(v_contact ->> 'last_seen_at', '')::timestamptz;
   v_stopped := nullif(v_contact ->> 'stopped_at', '')::timestamptz;
   -- An hour short of Meta's 24, and never to someone who told us to stop and has not written since.
   v_open := v_seen is not null and v_seen > now() - interval '23 hours' and (v_stopped is null or v_seen > v_stopped);

   -- Asked again while the first ask still waits: the same ask, no second row.
   select * into v_row
     from app_private.messenger_signin_requests r
    where r.phone_hash = v_hash and r.state = 'waiting' and r.waits_until > now()
    order by r.created_at desc
    limit 1;
   if found then
      return jsonb_build_object('matched', true, 'request_id', v_row.id, 'user_id', v_row.user_id, 'psid', v_row.psid, 'open_now', v_open, 'again', true);
   end if;

   if (select count(*) from app_private.messenger_signin_requests r where r.phone_hash = v_hash and r.link_sent_at > now() - interval '24 hours') >= c_per_number_day then
      v_reason := 'number_day';
   elsif exists (select 1 from app_private.messenger_signin_requests r where r.phone_hash = v_hash and r.link_sent_at > now() - c_between_links) then
      v_reason := 'too_soon';
   elsif (select count(*) from app_private.messenger_signin_requests r where r.link_sent_at > now() - interval '24 hours') >= c_links_day then
      v_reason := 'all_day';
   end if;
   if v_reason is not null then
      insert into app_private.messenger_signin_requests (phone_hash, user_id, psid, state, reason) values (v_hash, v_user, v_psid, 'limit', v_reason);
      return jsonb_build_object('matched', false, 'reason', v_reason);
   end if;

   insert into app_private.messenger_signin_requests (phone_hash, user_id, psid, state, waits_until)
   values (v_hash, v_user, v_psid, 'waiting', now() + c_wait)
   returning * into v_row;
   return jsonb_build_object('matched', true, 'request_id', v_row.id, 'user_id', v_user, 'psid', v_psid, 'open_now', v_open, 'again', false);
end;
$$;

revoke all on function public.messenger_signin_ask(text) from public, anon, authenticated;
grant execute on function public.messenger_signin_ask(text) to service_role;

-- Step 2: a message came in from this Messenger. Is somebody waiting for a link there?
create or replace function public.messenger_signin_waiting(p_psid text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
   select jsonb_build_object('request_id', r.id, 'user_id', r.user_id)
     from app_private.messenger_signin_requests r
    where app_private.messenger_signin_mode() <> 'off'
      and p_psid ~ '^[0-9]{5,25}$'
      and r.psid = p_psid
      and r.state = 'waiting'
      and r.waits_until > now()
    order by r.created_at desc
    limit 1
$$;

revoke all on function public.messenger_signin_waiting(text) from public, anon, authenticated;
grant execute on function public.messenger_signin_waiting(text) to service_role;

-- Step 3a: take the ask and put the link's hash on it, BEFORE the message goes out (so two messages in
-- the same second make one link). False = somebody else took it, it ran out, or the day's links are used up.
create or replace function public.messenger_signin_link(p_request uuid, p_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_id uuid;
begin
   if app_private.messenger_signin_mode() = 'off' or coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then
      return false;
   end if;
   if (select count(*) from app_private.messenger_signin_requests r where r.link_sent_at > now() - interval '24 hours') >= 50 then
      return false;
   end if;
   update app_private.messenger_signin_requests r
      set state = 'sent', token_hash = p_token_hash, link_sent_at = now(), link_expires_at = now() + interval '10 minutes'
    where r.id = p_request and r.state = 'waiting' and r.waits_until > now()
   returning r.id into v_id;
   return v_id is not null;
end;
$$;

revoke all on function public.messenger_signin_link(uuid, text) from public, anon, authenticated;
grant execute on function public.messenger_signin_link(uuid, text) to service_role;

-- Step 3b: did the message go out? Yes = one line for the team. No = the link is dead, they can ask again.
create or replace function public.messenger_signin_sent(p_request uuid, p_ok boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_row app_private.messenger_signin_requests;
   v_test boolean;
begin
   select * into v_row from app_private.messenger_signin_requests r where r.id = p_request and r.state = 'sent' and r.used_at is null;
   if not found then
      return;
   end if;
   if not coalesce(p_ok, false) then
      update app_private.messenger_signin_requests r
         set state = 'send_failed', token_hash = null, link_sent_at = null, link_expires_at = null, reason = left(coalesce(p_note, 'send failed'), 300)
       where r.id = p_request;
      return;
   end if;
   select coalesce(u.is_test, false) into v_test from public.users u where u.id = v_row.user_id;
   begin
      perform private.telegram_outbox_add(
         'signin_link',
         'prescreen_chat_id, team_group_chat_id',
         case when coalesce(v_test, false) then '🧪 ' else '' end
            || '🔑 ' || coalesce(app_private.team_post_name(v_row.user_id), 'Someone')
            || ' got a sign-in link on Messenger. They could not get a text code. It works once, for 10 minutes.'
            || E'\nhttps://moodeng.app/admin/user/' || v_row.user_id::text);
   exception when others then
      raise warning 'messenger_signin_sent: team line failed: %', sqlerrm;
   end;
end;
$$;

revoke all on function public.messenger_signin_sent(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.messenger_signin_sent(uuid, boolean, text) to service_role;

-- Step 4: the link was opened. One use: the row is taken here, and only then is the person signed in.
--   { ok: true, request_id, user_id }   |   { ok: false, reason: 'used' | 'expired' | 'unknown' | 'off' }
create or replace function public.messenger_signin_open(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_row app_private.messenger_signin_requests;
begin
   if app_private.messenger_signin_mode() = 'off' then
      return jsonb_build_object('ok', false, 'reason', 'off');
   end if;
   if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then
      return jsonb_build_object('ok', false, 'reason', 'unknown');
   end if;
   update app_private.messenger_signin_requests r
      set state = 'used', used_at = now()
    where r.token_hash = p_token_hash and r.state = 'sent' and r.used_at is null and r.link_expires_at > now()
   returning * into v_row;
   if found then
      return jsonb_build_object('ok', true, 'request_id', v_row.id, 'user_id', v_row.user_id);
   end if;
   select * into v_row from app_private.messenger_signin_requests r where r.token_hash = p_token_hash;
   if not found then
      return jsonb_build_object('ok', false, 'reason', 'unknown');
   end if;
   return jsonb_build_object('ok', false, 'reason', case when v_row.used_at is not null then 'used' else 'expired' end);
end;
$$;

revoke all on function public.messenger_signin_open(text) from public, anon, authenticated;
grant execute on function public.messenger_signin_open(text) to service_role;

-- The sign-in itself failed after the link was taken: written down, so we can see it. The link stays used.
create or replace function public.messenger_signin_failed(p_request uuid, p_note text)
returns void
language sql
security definer
set search_path = ''
as $$
   update app_private.messenger_signin_requests r
      set reason = left(coalesce(p_note, 'sign-in failed'), 300)
    where r.id = p_request and r.state = 'used'
$$;

revoke all on function public.messenger_signin_failed(uuid, text) from public, anon, authenticated;
grant execute on function public.messenger_signin_failed(uuid, text) to service_role;

-- The team line: normal, in the pipeline area, next to the other lines about people's accounts.
insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 120, '^(🧪 )?🔑 .+ got a sign-in link on Messenger', 'normal', 'sign-in link on Messenger', false, true, 'pipeline', 'messengerSignin.ts'
 where not exists (select 1 from public.team_post_rules r where r.note = 'messengerSignin.ts');
