-- Tests for 20261225213000_contact_doors.sql, 20261225213010_users_contact_columns.sql and
-- 20261225213020_repay_watch_facebook_link.sql, then 20261230023000_repay_watch_no_sendpulse_link.sql. On a throwaway local Postgres, never on a real one:
--   createdb scratch && psql -qX -d scratch -f supabase/tests/contact_doors.test.sql; dropdb scratch
-- It makes small stand-ins (the functions the migrations replace are the live ones, letter for letter), runs each
-- migration twice, then the tests. Last line: "N/N passed".
\set ON_ERROR_STOP 1
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create schema private;
create schema app_private;
create schema auth;
grant usage on schema public, auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;

create table public.users (
  id uuid primary key, username text, display_name text, email text, market text,
  wallet_address text constraint users_wallet_address_key unique,
  facebook_name text, facebook_profile_url text, facebook_page_followed_at timestamptz, messenger_psid text,
  walt_address text, walt_address_set_at timestamptz,
  viber_number text, viber_verified_at timestamptz,
  video_call_booking_uid text, video_call_starts_at timestamptz);
grant select, insert, update on public.users to authenticated, service_role;

-- 1. Call reminder texts. What the text company answers is in private.sms_answer.
create table private.sms_answer (says text);
insert into private.sms_answer values ('sent');
create table private.call_sms_numbers (user_id uuid primary key, digits text not null, source text, changes integer not null default 0, updated_at timestamptz default now());
create table private.call_sms_sends (user_id uuid, booking_uid text, starts_at timestamptz, kind text, status text, unique (booking_uid, starts_at, kind));
create table private.texts_out (digits text);
create table private.sms_switch (is_on boolean);
insert into private.sms_switch values (true);
create function private.call_sms_enabled() returns boolean language sql as $$ select is_on from private.sms_switch $$;
create function private.call_sms_mask(p text) returns text language sql as $$ select left(p, 5) || '...' $$;
create function private.call_sms_normalize(p_phone text) returns text language plpgsql immutable set search_path to '' as $function$
declare
  v_raw    text := btrim(coalesce(p_phone, ''));
  v_digits text := regexp_replace(v_raw, '[^0-9]', '', 'g');
begin
  if v_raw like '+%' and v_digits !~ '^63' then return 'non_ph'; end if;
  if v_digits ~ '^639[0-9]{9}$' then return v_digits; end if;
  if v_digits ~ '^09[0-9]{9}$' then return '63' || substr(v_digits, 2); end if;
  if v_digits ~ '^9[0-9]{9}$' then return '63' || v_digits; end if;
  return null;
end;
$function$;
create function private.call_sms_send(p_user uuid, p_kind text) returns text language plpgsql as $$
declare v text; begin
  insert into private.call_sms_sends select p_user, video_call_booking_uid, video_call_starts_at, p_kind from public.users where id = p_user
    on conflict do nothing;
  if not found then return 'already'; end if;
  select says into v from private.sms_answer;
  update private.call_sms_sends set status = v where user_id = p_user;
  if v = 'sent' then insert into private.texts_out select digits from private.call_sms_numbers where user_id = p_user; end if;
  return v;
end $$;
-- Short copy of the live private.call_sms_save: same steps, same rows cleared along the way.
create function private.call_sms_save(p_user uuid, p_phone text, p_source text) returns jsonb language plpgsql as $$
declare v_digits text := private.call_sms_normalize(p_phone); v_current private.call_sms_numbers; v_sent text;
begin
  if p_user is null then return '{"ok": false, "error": "not_signed_in"}'; end if;
  if not private.call_sms_enabled() then return '{"ok": false, "error": "off"}'; end if;
  if v_digits = 'non_ph' then return '{"ok": false, "error": "non_ph"}'; end if;
  if v_digits is null then return '{"ok": false, "error": "bad_phone"}'; end if;
  select * into v_current from private.call_sms_numbers where user_id = p_user for update;
  if found and v_current.digits <> v_digits then
    if v_current.changes >= 5 then return '{"ok": false, "error": "too_many"}'; end if;
    update private.call_sms_numbers set digits = v_digits, changes = changes + 1 where user_id = p_user;
    delete from private.call_sms_sends where user_id = p_user and kind = 'booked';
  elsif not found then
    insert into private.call_sms_numbers (user_id, digits, source) values (p_user, v_digits, p_source);
  end if;
  v_sent := private.call_sms_send(p_user, 'booked');
  if v_sent = 'rejected_network' then
    delete from private.call_sms_numbers where user_id = p_user;
    return '{"ok": false, "error": "network"}';
  end if;
  return jsonb_build_object('ok', true, 'number', private.call_sms_mask(v_digits), 'texted', v_sent in ('sent', 'already'));
end $$;
create table app_private.flood_guard_counters (
  subject uuid, bucket text, minute_at timestamptz, minute_n integer, day_on date, day_n integer,
  dropped integer not null default 0, last_drop_at timestamptz, updated_at timestamptz default now(), primary key (subject, bucket));
create function app_private.flood_guard_take(p_subject uuid, p_bucket text, p_per_min integer, p_per_day integer) returns boolean
  language plpgsql security definer set search_path to '' as $function$
declare
  v_today date := (now() at time zone 'Asia/Manila')::date;
  c app_private.flood_guard_counters%rowtype;
  v_min integer;
  v_day integer;
  v_min_at timestamptz;
begin
  if p_subject is null or p_bucket is null then
    return true;
  end if;
  insert into app_private.flood_guard_counters (subject, bucket, minute_at, minute_n, day_on, day_n)
  values (p_subject, p_bucket, now(), 0, v_today, 0)
  on conflict (subject, bucket) do nothing;
  select * into c from app_private.flood_guard_counters where subject = p_subject and bucket = p_bucket for update;
  if c.minute_at > now() - interval '1 minute' then
    v_min := c.minute_n;
    v_min_at := c.minute_at;
  else
    v_min := 0;
    v_min_at := now();
  end if;
  v_day := case when c.day_on = v_today then c.day_n else 0 end;
  if v_min >= p_per_min or v_day >= p_per_day then
    update app_private.flood_guard_counters
       set minute_at = v_min_at, minute_n = v_min, day_on = v_today, day_n = v_day,
           dropped = dropped + 1, last_drop_at = now(), updated_at = now()
     where subject = p_subject and bucket = p_bucket;
    return false;
  end if;
  update app_private.flood_guard_counters
     set minute_at = v_min_at, minute_n = v_min + 1, day_on = v_today, day_n = v_day + 1, updated_at = now()
   where subject = p_subject and bucket = p_bucket;
  return true;
end;
$function$;
create function public.call_sms_save(p_phone text) returns jsonb language sql security definer set search_path to '' as $function$
  select private.call_sms_save(auth.uid(), p_phone, 'web');
$function$;
create function public.call_sms_save_for(p_user uuid, p_phone text) returns jsonb language sql security definer set search_path to '' as $function$
  select private.call_sms_save(p_user, p_phone, 'messenger');
$function$;
revoke all on function public.call_sms_save(text), public.call_sms_save_for(uuid, text) from public;
grant execute on function public.call_sms_save(text) to authenticated, service_role;
grant execute on function public.call_sms_save_for(uuid, text) to service_role;

-- 2. Creator application status.
create table public.creator_applications (app_number text, status text, full_name text, verified_at timestamptz, invite_token text, referral_code text, email text);
insert into public.creator_applications values
  ('MDG-2026-1001', 'approved', 'Test Creator', now(), 'token-1', 'TEST', 'Creator@example.com'),
  ('MDG-2026-1002', 'pending', 'Other Creator', now(), null, null, 'other@example.com');
create function public.creator_application_status(p_number text, p_email text) returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object(
    'app_number', a.app_number, 'status', a.status, 'first_name', split_part(a.full_name, ' ', 1),
    'submitted_at', a.verified_at,
    'partner_link', case when a.status = 'approved' and a.invite_token is not null
                         then 'https://moodeng.app/partner/' || a.invite_token end,
    'code', case when a.status = 'approved' then a.referral_code end
  )
  from public.creator_applications a
  where a.app_number = upper(btrim(coalesce(p_number, '')))
    and lower(a.email) = lower(btrim(coalesce(p_email, '')))
    and a.status <> 'unverified'
$function$;
revoke all on function public.creator_application_status(text, text) from public;
grant execute on function public.creator_application_status(text, text) to anon, authenticated, service_role;

-- 3. Viber.
create table public.viber_inbox (id bigint generated always as identity, user_id uuid, phone text not null, body text not null, received_at timestamptz not null default now());
create table private.team_posts (body text);
create function private.viber_relay_token_ok(p text) returns boolean language sql as $$ select p = 'test-token' $$;
create function private.viber_team_post(p_text text) returns boolean language sql as $$ insert into private.team_posts values (p_text); select true $$;
create function public.viber_relay_inbound(p_token text, p_phone text, p_body text) returns void language plpgsql security definer set search_path to 'public' as $function$
DECLARE
  v_phone TEXT := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_body TEXT := left(trim(COALESCE(p_body, '')), 2000);
  v_uid UUID;
  v_name TEXT;
BEGIN
  IF NOT private.viber_relay_token_ok(p_token) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF v_phone = '' OR v_body = '' THEN
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM public.viber_inbox WHERE phone = v_phone AND body = v_body AND received_at > now() - interval '10 minutes') THEN
    RETURN;
  END IF;

  SELECT id, COALESCE(NULLIF(trim(username), ''), email) INTO v_uid, v_name
  FROM public.users WHERE viber_number = v_phone ORDER BY viber_verified_at DESC NULLS LAST LIMIT 1;

  INSERT INTO public.viber_inbox (user_id, phone, body) VALUES (v_uid, v_phone, v_body);
  PERFORM private.viber_team_post(
    '💬 Viber from ' || COALESCE(v_name, 'unknown borrower') || ' (+' || v_phone || '):' || E'\n' || v_body
      || E'\n\n' || 'Reply in Viber on the Mac emulator, or on Messenger.');
END;
$function$;
revoke all on function public.viber_relay_inbound(text, text, text) from public;
grant execute on function public.viber_relay_inbound(text, text, text) to anon, authenticated, service_role;

-- 4 + 5. The two functions that save the links, as live.
create function public.save_my_facebook_profile(p_url text, p_followed boolean) returns void language plpgsql security definer set search_path to 'public' as $function$
declare v_url text := trim(coalesce(p_url, ''));
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if v_url !~* '^(https?://)?([a-z0-9-]+\.)?(facebook\.com|fb\.com|fb\.me)/[^\s]{2,}$' then
    raise exception 'facebook_profile_invalid';
  end if;
  if v_url !~* '^https?://' then v_url := 'https://' || v_url; end if;
  if not coalesce(p_followed, false) then raise exception 'facebook_follow_required'; end if;
  update public.users
     set facebook_profile_url = left(v_url, 300),
         facebook_page_followed_at = coalesce(facebook_page_followed_at, now())
   where id = auth.uid();
end;
$function$;
create function public.save_my_walt_address(p_address text) returns void language plpgsql security definer set search_path to 'public' as $function$
declare
  v_addr text := trim(coalesce(p_address, ''));
  v_wallet text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if v_addr !~ '^0x[0-9a-fA-F]{40}$' then raise exception 'walt_address_invalid'; end if;
  if not exists (select 1 from public.users where id = auth.uid() and market = 'ID') then
    raise exception 'walt_address_id_track_only';
  end if;
  select wallet_address into v_wallet from public.users where id = auth.uid();
  if lower(v_addr) = lower(coalesce(v_wallet, '')) then raise exception 'walt_address_is_moodeng_wallet'; end if;
  if lower(v_addr) = '0x0000000000000000000000000000000000000000' then raise exception 'walt_address_invalid'; end if;
  -- One Walt address per person: a second account pointing at the same wallet is a fraud signal.
  if exists (select 1 from public.users u where lower(u.walt_address) = lower(v_addr) and u.id <> auth.uid()) then
    raise exception 'walt_address_in_use';
  end if;
  update public.users set walt_address = v_addr, walt_address_set_at = now() where id = auth.uid();
end;
$function$;

-- 6. The "X repaid" post.
create table public.telegram_bot_settings (key text primary key, value text);
create table private.telegram_outbox (id bigint generated always as identity, kind text, chat_key text, body text);
create function private.telegram_outbox_try(p_id bigint) returns void language sql as $$ $$;
create table public.loans (id uuid default gen_random_uuid(), borrower_user_id uuid, repaid_amount numeric, total_repayment_amount numeric);
create function public.notify_repay_watch() returns trigger language plpgsql security definer set search_path to '' as $function$
declare
   v_watch jsonb;
   v_note text;
   v_user record;
   v_link text;
   v_text text;
   v_id bigint;
begin
   begin
      select nullif(trim(value), '')::jsonb into v_watch
      from public.telegram_bot_settings where key = 'repay_watch';
      if v_watch is null or jsonb_typeof(v_watch) <> 'object' or not (v_watch ? new.borrower_user_id::text) then
         return new;
      end if;
      v_note := v_watch ->> new.borrower_user_id::text;

      select u.display_name, u.username, u.facebook_name, u.facebook_profile_url, u.messenger_psid
        into v_user
        from public.users u where u.id = new.borrower_user_id;

      v_link := coalesce(
         nullif(trim(v_user.facebook_profile_url), ''),
         case when nullif(trim(v_user.messenger_psid), '') is not null
              then 'https://login.sendpulse.com/chatbots/chats?contact_id=' || trim(v_user.messenger_psid) || '&channel=messenger'
         end);

      v_text := '🚨 ' || coalesce(nullif(v_user.display_name, ''), nullif(v_user.facebook_name, ''), 'Borrower')
         || coalesce(' (@' || nullif(v_user.username, '') || ')', '')
         || ' repaid $' || trim(to_char(coalesce(new.repaid_amount, new.total_repayment_amount, 0), 'FM999990.00')) || '.'
         || coalesce(E'\n' || nullif(trim(v_note), ''), '')
         || case when v_link is not null
                 then E'\n👤 Facebook: ' || coalesce(nullif(v_user.facebook_name, ''), 'profile') || ' — ' || v_link
                 else '' end;

      insert into private.telegram_outbox (kind, chat_key, body)
      values ('repay_watch', 'team_group_chat_id', v_text)
      returning id into v_id;

      -- One-shot: off the list in the same step, so a second Paid update can't post twice.
      update public.telegram_bot_settings
         set value = (v_watch - new.borrower_user_id::text)::text
       where key = 'repay_watch';

      -- The first try goes out now. If it can't, the row stays and the 5-minute job posts it.
      begin
         perform private.telegram_outbox_try(v_id);
      exception when others then
         raise warning 'notify_repay_watch: first try failed for loan %: %', new.id, sqlerrm;
      end;
   exception when others then
      raise warning 'notify_repay_watch failed for loan %: %', new.id, sqlerrm;
   end;
   return new;
end;
$function$;
revoke all on function public.notify_repay_watch() from public;
grant execute on function public.notify_repay_watch() to service_role;
create trigger repay_watch after insert on public.loans for each row execute function public.notify_repay_watch();

create temp table results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
create temp table rights_before as
  select p.oid::regprocedure::text as f, p.proacl::text, p.proconfig::text, p.prosecdef, p.provolatile from pg_proc p
   where p.proname in ('call_sms_save', 'call_sms_save_for', 'creator_application_status', 'viber_relay_inbound', 'notify_repay_watch', 'save_my_facebook_profile') and p.pronamespace = 'public'::regnamespace;

\i supabase/migrations/20261225213000_contact_doors.sql
\i supabase/migrations/20261225213000_contact_doors.sql
\i supabase/migrations/20261225213010_users_contact_columns.sql
\i supabase/migrations/20261225213010_users_contact_columns.sql
\i supabase/migrations/20261225213020_repay_watch_facebook_link.sql
\i supabase/migrations/20261225213020_repay_watch_facebook_link.sql

select pg_temp.check('rights and settings as before: ' || b.f,
    (p.proacl::text, p.proconfig::text, p.prosecdef, p.provolatile) is not distinct from (b.proacl, b.proconfig, b.prosecdef, b.provolatile), p.proacl::text)
  from rights_before b join pg_proc p on p.oid = b.f::regprocedure;
select pg_temp.check('relay: ' || r || ' can call it', has_function_privilege(r, 'public.viber_relay_inbound(text, text, text)', 'execute'))
  from unnest(array['anon', 'authenticated', 'service_role']) r;
select pg_temp.check('counted save: not for ' || r, not has_function_privilege(r, 'private.call_sms_save_counted(uuid, text, text)', 'execute'))
  from unnest(array['anon', 'authenticated', 'service_role']) r;

-- People.
create function pg_temp.id(n integer) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.users (id, username, email, video_call_booking_uid, video_call_starts_at)
  select pg_temp.id(n), 'test' || n, 'test' || n || '@example.com', 'call-' || n, now() + interval '1 day' from generate_series(1, 9) n;
-- Run one statement as a signed-in person (login token and role both set), give back its value or the error.
create function pg_temp.as_person(n integer, q text) returns text language plpgsql as $$
declare v text; c text;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', pg_temp.id(n))::text, true);
  set local role authenticated;
  begin
    execute q into v;
  exception when others then
    get stacked diagnostics c = returned_sqlstate;
    v := c || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
-- The minute counter starts again, the day counter stays.
create function pg_temp.next_minute() returns void language sql as $$ update app_private.flood_guard_counters set minute_at = now() - interval '2 minutes' $$;

begin;
-- 1. Texts.
select pg_temp.check('texts: a typing mistake says so', (pg_temp.as_person(1, $q$select public.call_sms_save('0917')$q$))::jsonb ->> 'error' = 'bad_phone'
    and (pg_temp.as_person(1, $q$select public.call_sms_save('+14155550100')$q$))::jsonb ->> 'error' = 'non_ph');
select pg_temp.check('texts: nothing counted for it', not exists (select 1 from app_private.flood_guard_counters));
select pg_temp.check('texts: first number is saved and texted', v ->> 'ok' = 'true' and v ->> 'texted' = 'true', v::text)
  from (select pg_temp.as_person(1, $q$select public.call_sms_save('09170000001')$q$)::jsonb v) x;
select pg_temp.check('texts: another number too', (pg_temp.as_person(1, $q$select public.call_sms_save('09170000002')$q$))::jsonb ->> 'ok' = 'true');
update private.sms_answer set says = 'rejected_network';
select pg_temp.check('texts: a network we do not reach says so', v ->> 'error' = 'network', v::text)
  from (select pg_temp.as_person(1, $q$select public.call_sms_save('09180000003')$q$)::jsonb v) x;
update private.sms_answer set says = 'sent';
select pg_temp.check('texts: the fourth in a minute waits', (pg_temp.as_person(1, $q$select public.call_sms_save('09170000004')$q$))::jsonb ->> 'error' = 'too_many');
select pg_temp.next_minute() \g /dev/null
select pg_temp.check('texts: a minute later number ' || n || ' goes through', (pg_temp.as_person(1, format($q$select public.call_sms_save('0917000001%s')$q$, n)))::jsonb ->> 'ok' = 'true')
  from generate_series(4, 6) n;
select pg_temp.next_minute() \g /dev/null
select pg_temp.check('texts: the seventh in a day is refused', (pg_temp.as_person(1, $q$select public.call_sms_save('09170000007')$q$))::jsonb ->> 'error' = 'too_many');
select pg_temp.check('texts: Messenger counts with the app', public.call_sms_save_for(pg_temp.id(1), '09170000008') ->> 'error' = 'too_many');
select pg_temp.check('texts: somebody else is not held up', public.call_sms_save_for(pg_temp.id(2), '09170000008') ->> 'ok' = 'true');
select pg_temp.check('texts: not signed in stays not signed in', public.call_sms_save('09170000009') ->> 'error' = 'not_signed_in');
update private.sms_switch set is_on = false;
select pg_temp.check('texts: switched off stays off', public.call_sms_save_for(pg_temp.id(1), '09170000008') ->> 'error' = 'off');

-- 2. Creator status.
select pg_temp.check('creator: approved shows the code, no link', v ->> 'status' = 'approved' and v ->> 'code' = 'TEST' and v ? 'partner_link' and v ->> 'partner_link' is null and v::text !~ 'token-1', v::text)
  from public.creator_application_status('mdg-2026-1001', 'creator@example.com') v;
select pg_temp.check('creator: pending as before', v ->> 'status' = 'pending' and v ->> 'first_name' = 'Other', v::text) from public.creator_application_status('MDG-2026-1002', 'other@example.com') v;
select pg_temp.check('creator: wrong email finds nothing', public.creator_application_status('MDG-2026-1001', 'other@example.com') is null);

-- 3. Viber.
update public.users set viber_number = '639170000011', viber_verified_at = now() where id in (pg_temp.id(1), pg_temp.id(2));
update public.users set viber_number = '639170000012', viber_verified_at = now() where id = pg_temp.id(3);
select public.viber_relay_inbound('test-token', '+63 917 000 0012', 'one') \g /dev/null
select public.viber_relay_inbound('test-token', '639170000011', 'two') \g /dev/null
select public.viber_relay_inbound('test-token', '639170000013', 'none') \g /dev/null
select pg_temp.check('viber: one account is named', (select user_id from public.viber_inbox where body = 'one') = pg_temp.id(3)
    and exists (select 1 from private.team_posts where body like '💬 Viber from test3 (+639170000012):%one%'));
select pg_temp.check('viber: two accounts, no person', (select user_id is null from public.viber_inbox where body = 'two')
    and exists (select 1 from private.team_posts where body like '💬 Viber from unknown borrower (+639170000011, saved on 2 accounts):%two%'));
select pg_temp.check('viber: no account as before', (select user_id is null from public.viber_inbox where body = 'none')
    and exists (select 1 from private.team_posts where body like '💬 Viber from unknown borrower (+639170000013):%none%'));

-- 4. Wallets.
create function pg_temp.wallet(n integer, a text) returns text language sql as $$
  select pg_temp.as_person(n, format('update public.users set wallet_address = %L where id = %L returning wallet_address', a, pg_temp.id(n))) $$;
select pg_temp.check('wallet: first save', pg_temp.wallet(1, '0xAbC0000000000000000000000000000000000001') like '0xAbC%');
select pg_temp.check('wallet: same letters on another account refused, the page knows the error', v like '23505 %users_wallet_address_key%', v)
  from pg_temp.wallet(2, '0xAbC0000000000000000000000000000000000001') v;
select pg_temp.check('wallet: other letter case refused too, the page knows the error', v like '23505 %users_wallet_address_key%', v)
  from pg_temp.wallet(2, '0xabc0000000000000000000000000000000000001') v;
select pg_temp.check('wallet: own address again in another case', pg_temp.wallet(1, '0xabc0000000000000000000000000000000000001') like '0xabc%');
select pg_temp.check('wallet: change to a new one', pg_temp.wallet(1, '0xdef0000000000000000000000000000000000001') like '0xdef%');
select pg_temp.check('wallet: the old one is free again', pg_temp.wallet(2, '0xAbC0000000000000000000000000000000000001') like '0xAbC%');
select pg_temp.check('wallet: many accounts without one', pg_temp.wallet(1, null) is null and pg_temp.wallet(2, null) is null);

-- 5. Saved links.
update public.users set market = 'ID' where id = pg_temp.id(4);
select pg_temp.as_person(4, $q$select public.save_my_facebook_profile('facebook.com/test.four', true)$q$) \g /dev/null
select pg_temp.as_person(4, $q$select public.save_my_walt_address('0x0000000000000000000000000000000000000abc')$q$) \g /dev/null
select pg_temp.check('links: the two functions save', facebook_profile_url = 'https://facebook.com/test.four' and walt_address = '0x0000000000000000000000000000000000000abc',
    concat_ws(' ', facebook_profile_url, walt_address)) from public.users where id = pg_temp.id(4);
select pg_temp.check('links: a direct write keeps both, the rest of it is saved', v = 'https://facebook.com/test.four 0x0000000000000000000000000000000000000abc New Name', v)
  from pg_temp.as_person(4, format($q$update public.users set facebook_profile_url = 'https://example.com', walt_address = null, display_name = 'New Name'
    where id = %L returning concat_ws(' ', facebook_profile_url, walt_address, display_name)$q$, pg_temp.id(4))) v;
select pg_temp.check('links: a profile another account has is refused: ' || u, v like '%facebook_profile_in_use%', v)
  from unnest(array['https://facebook.com/test.four', 'https://Facebook.com/Test.Four/', 'facebook.com/test.four']) u,
    pg_temp.as_person(6, format('select public.save_my_facebook_profile(%L, true)', u)) v;
select pg_temp.check('links: nothing was saved for them', facebook_profile_url is null) from public.users where id = pg_temp.id(6);
select pg_temp.check('links: your own again is fine', pg_temp.as_person(4, $q$select public.save_my_facebook_profile('https://facebook.com/test.four', true)$q$) = '');
select pg_temp.check('links: another profile is fine', pg_temp.as_person(6, $q$select public.save_my_facebook_profile('https://facebook.com/test.six', true)$q$) = '');
select pg_temp.check('links: a direct write in an insert ... on conflict keeps both', v = 'https://facebook.com/test.four', v)
  from pg_temp.as_person(4, format($q$insert into public.users (id, facebook_profile_url) values (%L, 'https://example.com')
    on conflict (id) do update set facebook_profile_url = excluded.facebook_profile_url returning facebook_profile_url$q$, pg_temp.id(4))) v;
set local role service_role;
update public.users set walt_address = '0x0000000000000000000000000000000000000def', facebook_profile_url = null where id = '00000000-0000-0000-0000-000000000004';
reset role;
select pg_temp.check('links: our server still saves', walt_address like '%def' and facebook_profile_url is null) from public.users where id = pg_temp.id(4);

-- 6. The Facebook line.
create function pg_temp.line(p_url text, p_psid text default 'chat-1') returns text language plpgsql as $$
declare v text; begin
  update public.users set facebook_profile_url = p_url, messenger_psid = p_psid, facebook_name = 'Test Five' where id = pg_temp.id(5);
  insert into public.telegram_bot_settings values ('repay_watch', jsonb_build_object(pg_temp.id(5), 'a note')::text) on conflict (key) do update set value = excluded.value;
  insert into public.loans (borrower_user_id, repaid_amount) values (pg_temp.id(5), 12);
  select body into v from private.telegram_outbox order by id desc limit 1;
  return coalesce(split_part(v, 'Facebook: Test Five — ', 2), 'no post');
end $$;
select pg_temp.check('line: kept ' || u, pg_temp.line(u) = u, pg_temp.line(u)) from unnest(array[
  'https://facebook.com/test.five', 'https://www.facebook.com/profile.php?id=1000', 'https://m.me/test.five', 'https://fb.me/test', 'https://WWW.Facebook.com/Test']) u;
select pg_temp.check('line: http becomes https', pg_temp.line('http://facebook.com/test.five') = 'https://facebook.com/test.five');
select pg_temp.check('line: our chat instead of ' || coalesce(quote_literal(u), 'nothing'), v = 'https://login.sendpulse.com/chatbots/chats?contact_id=chat-1&channel=messenger', v)
  from unnest(array[null, '', 'https://example.com', 'https://facebook.com.example.com/x', 'https://example.com/facebook.com', 'https://facebook.com@example.com/x',
    'https://notfacebook.com/x', 'https://facebook.com:x@example.com', E'https://facebook.com/x\nhttps://example.com', 'https://facebook.com/x example.com', 'javascript:alert(1)']) u, pg_temp.line(u) v;
select pg_temp.line('https://example.com', null) \g /dev/null
select pg_temp.check('line: no link and no chat, no line', body like '🚨 % repaid $12.00.%a note', body) from (select body from private.telegram_outbox order by id desc limit 1) x;

-- 7. The Facebook line without SendPulse (20261230023000_repay_watch_no_sendpulse_link.sql).
\i supabase/migrations/20261230023000_repay_watch_no_sendpulse_link.sql
\i supabase/migrations/20261230023000_repay_watch_no_sendpulse_link.sql
select pg_temp.check('no SendPulse: rights and settings as before',
    (p.proacl::text, p.proconfig::text, p.prosecdef, p.provolatile) is not distinct from (b.proacl, b.proconfig, b.prosecdef, b.provolatile), p.proacl::text)
  from rights_before b join pg_proc p on p.oid = b.f::regprocedure where p.proname = 'notify_repay_watch';
create function pg_temp.alert(p_name text, p_url text, p_psid text) returns text language plpgsql as $$
declare v text; begin
  update public.users set facebook_name = p_name, facebook_profile_url = p_url, messenger_psid = p_psid where id = pg_temp.id(5);
  insert into public.telegram_bot_settings values ('repay_watch', jsonb_build_object(pg_temp.id(5), 'a note')::text) on conflict (key) do update set value = excluded.value;
  insert into public.loans (borrower_user_id, repaid_amount) values (pg_temp.id(5), 12);
  select body into v from private.telegram_outbox order by id desc limit 1;
  return split_part(v, 'a note', 2);
end $$;
select pg_temp.check('no SendPulse: ' || t.what, v = t.want, v)
  from (values
    ('name and chat', ' Test Five ', null, 'chat-1', E'\n👤 Facebook: Test Five — search this name in the Page inbox'),
    ('chat, no name', ' ', null, 'chat-1', E'\n👤 Facebook: name not saved — find them in the Page inbox by their own name'),
    ('name, no chat', 'Test Five', '', ' ', E'\n👤 Facebook: Test Five — no Messenger chat yet'),
    ('profile and name', 'Test Five', 'http://facebook.com/test.five', 'chat-1', E'\n👤 Facebook: Test Five — https://facebook.com/test.five'),
    ('only a profile', null, 'https://facebook.com/test.five', null, E'\n👤 Facebook: name not saved — https://facebook.com/test.five'),
    ('a link that is not Facebook is not shown', 'Test Five', 'https://example.com', 'chat-1', E'\n👤 Facebook: Test Five — search this name in the Page inbox'),
    ('nothing known, no line', null, null, null, '')
  ) t(what, name, url, psid, want), pg_temp.alert(t.name, t.url, t.psid) v;
commit;

-- A live function we do not know stops the file.
create or replace function public.notify_repay_watch() returns trigger language plpgsql as $$ begin return new; end $$;
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK 0
begin;
\o /dev/null
\i supabase/migrations/20261225213020_repay_watch_facebook_link.sql
\o
rollback;
\set ON_ERROR_STOP 1
select pg_temp.check('an unknown live function is left alone', (select prosrc from pg_proc where oid = 'public.notify_repay_watch()'::regprocedure) = ' begin return new; end ');

\pset tuples_only on
select 'FAILED: ' || name || coalesce(' -- ' || detail, '') from results where not ok order by n;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
