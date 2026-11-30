-- Data privacy consent at the very start of an application (team request, 2026-12-01). The app collects an ID,
-- proof of income, 30 days of bank or e-wallet history and short videos; before the first question of registration
-- (/sign-up, /screen, /screen/CODE, /partner/TOKEN), or before an existing account's next data step, the borrower
-- ticks ONE box ("I agree to Moodeng Credit processing my data and personal information as described in the Privacy
-- Notice.") and taps "Let's start". This file records that tick.
--
-- Switch telegram_bot_settings 'privacy_consent' = off (default) | test | on (+ privacy_consent_test_user_ids).
-- Off = today's flow: the card is never shown and accept answers {ok:false, reason:'off'}. Test = only the listed
-- signed-in accounts (an anonymous visitor is never in a list, so sees nothing). Indonesia is not excluded: the notice
-- is about data, not loans.
-- Notice version: telegram_bot_settings 'privacy_notice_version' (default '2026-12-01'). A new version asks again.
--
-- public.privacy_consents: one row per (account, version) or (anonymous start token, version). method = 'tick'
-- (explicit tick box; the only method). An anonymous start (before the account exists) sends a random token the
-- browser keeps; once that browser is signed in, privacy_consent_state(token) links the row to the account.
-- RLS on, no grants: only these functions (SECURITY DEFINER, search_path '') read or write it.
-- Rate caps: app_private.flood_guard_take (20261130170500): 5 a minute / 30 a day per account or token, and all
-- anonymous accepts together 120 a minute / 5,000 a day.
-- Admin: public.admin_privacy_consent(p_user) = the latest row (version, date, where, method).
--
-- Safe to run twice. ROLLBACK: drop the four functions and the table; delete the three settings.
-- Tests: supabase/tests/privacy_consent.test.sql.

insert into public.telegram_bot_settings (key, value) values
  ('privacy_consent', 'off'), ('privacy_consent_test_user_ids', ''), ('privacy_notice_version', '2026-12-01')
on conflict (key) do nothing;

create table if not exists public.privacy_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete cascade,
  anon_token uuid,
  notice_version text not null check (char_length(notice_version) between 1 and 40),
  accepted_at timestamptz not null default clock_timestamp(),   -- the real moment (several ticks in one transaction stay in order)
  locale text check (locale is null or locale in ('en', 'fil', 'id', 'th', 'vi')),
  shown_where text not null check (shown_where in ('signup', 'screen', 'screen_code', 'partner', 'prescreen', 'statement', 'loan_request')),
  method text not null default 'tick' check (method = 'tick'),
  linked_at timestamptz,
  constraint privacy_consents_owner check (user_id is not null or anon_token is not null)
);
create unique index if not exists privacy_consents_user_version on public.privacy_consents (user_id, notice_version) where user_id is not null;
create unique index if not exists privacy_consents_token_version on public.privacy_consents (anon_token, notice_version) where user_id is null;
create index if not exists privacy_consents_token on public.privacy_consents (anon_token) where anon_token is not null;
alter table public.privacy_consents enable row level security;
revoke all on public.privacy_consents from public, anon, authenticated;

create or replace function app_private.privacy_setting(p_key text)
returns text language sql stable security definer set search_path to '' as $function$
  select lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = p_key), '')));
$function$;

create or replace function app_private.privacy_notice_version()
returns text language sql stable security definer set search_path to '' as $function$
  select coalesce(nullif(btrim((select s.value from public.telegram_bot_settings s where s.key = 'privacy_notice_version')), ''), '2026-12-01');
$function$;

-- Is the consent card on for this caller? (null user = an anonymous visitor: only when the switch is 'on'.)
create or replace function app_private.privacy_consent_on(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := app_private.privacy_setting('privacy_consent');
begin
  if v = 'on' then
    return true;
  end if;
  if v = 'test' and p_user is not null then
    return lower(p_user::text) = any (string_to_array(lower(regexp_replace(app_private.privacy_setting('privacy_consent_test_user_ids'), '\s', '', 'g')), ','));
  end if;
  return false;
exception when others then
  return false;
end;
$function$;

-- {ok, on, version, needed, accepted_at}. Signed in with a token: that browser's anonymous ticks become the account's.
create or replace function public.privacy_consent_state(p_token uuid default null)
returns jsonb language plpgsql volatile security definer set search_path to '' as $function$
declare
  v_uid uuid := auth.uid();
  v_on boolean := app_private.privacy_consent_on(v_uid);
  v_ver text := app_private.privacy_notice_version();
  v_at timestamptz;
begin
  if v_uid is not null and p_token is not null then
    -- Link (once): rows of this token for versions the account has not ticked yet; the rest stay as they are.
    update public.privacy_consents c set user_id = v_uid, linked_at = now()
     where c.user_id is null and c.anon_token = p_token
       and not exists (select 1 from public.privacy_consents x where x.user_id = v_uid and x.notice_version = c.notice_version);
  end if;
  if v_uid is not null then
    select c.accepted_at into v_at from public.privacy_consents c where c.user_id = v_uid and c.notice_version = v_ver;
  elsif p_token is not null then
    select c.accepted_at into v_at from public.privacy_consents c where c.user_id is null and c.anon_token = p_token and c.notice_version = v_ver;
  end if;
  return jsonb_build_object('ok', true, 'on', v_on, 'version', v_ver, 'needed', v_on and v_at is null, 'accepted_at', v_at);
end;
$function$;

-- The tick. {ok:true, version, accepted_at} | {ok:false, reason: off | old_version | bad_where | no_token | too_fast}.
create or replace function public.privacy_consent_accept(p_version text, p_where text, p_token uuid default null, p_locale text default null)
returns jsonb language plpgsql volatile security definer set search_path to '' as $function$
declare
  v_uid uuid := auth.uid();
  v_ver text := app_private.privacy_notice_version();
  v_locale text := case when p_locale in ('en', 'fil', 'id', 'th', 'vi') then p_locale end;
  v_at timestamptz;
begin
  if not app_private.privacy_consent_on(v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  if p_version is distinct from v_ver then
    return jsonb_build_object('ok', false, 'reason', 'old_version', 'version', v_ver);
  end if;
  if p_where is null or p_where not in ('signup', 'screen', 'screen_code', 'partner', 'prescreen', 'statement', 'loan_request') then
    return jsonb_build_object('ok', false, 'reason', 'bad_where');
  end if;
  if v_uid is not null then
    select c.accepted_at into v_at from public.privacy_consents c where c.user_id = v_uid and c.notice_version = v_ver;
    if v_at is not null then
      return jsonb_build_object('ok', true, 'version', v_ver, 'accepted_at', v_at);
    end if;
    if not app_private.flood_guard_take(v_uid, 'privacy_consent', 5, 30) then
      return jsonb_build_object('ok', false, 'reason', 'too_fast');
    end if;
    insert into public.privacy_consents (user_id, anon_token, notice_version, locale, shown_where, method)
    values (v_uid, p_token, v_ver, v_locale, p_where, 'tick')
    on conflict (user_id, notice_version) where user_id is not null do nothing;
    select c.accepted_at into v_at from public.privacy_consents c where c.user_id = v_uid and c.notice_version = v_ver;
  else
    if p_token is null then
      return jsonb_build_object('ok', false, 'reason', 'no_token');
    end if;
    select c.accepted_at into v_at from public.privacy_consents c where c.user_id is null and c.anon_token = p_token and c.notice_version = v_ver;
    if v_at is not null then
      return jsonb_build_object('ok', true, 'version', v_ver, 'accepted_at', v_at);
    end if;
    if not app_private.flood_guard_take(p_token, 'privacy_consent', 5, 30)
       or not app_private.flood_guard_take('00000000-0000-0000-0000-00000c0a5e17'::uuid, 'privacy_consent_anon', 120, 5000) then
      return jsonb_build_object('ok', false, 'reason', 'too_fast');
    end if;
    insert into public.privacy_consents (anon_token, notice_version, locale, shown_where, method)
    values (p_token, v_ver, v_locale, p_where, 'tick')
    on conflict (anon_token, notice_version) where user_id is null do nothing;
    select c.accepted_at into v_at from public.privacy_consents c where c.user_id is null and c.anon_token = p_token and c.notice_version = v_ver;
  end if;
  return jsonb_build_object('ok', true, 'version', v_ver, 'accepted_at', v_at);
end;
$function$;

-- The team's one line on /admin/user/:id: the latest tick (or null).
create or replace function public.admin_privacy_consent(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return (select jsonb_build_object('version', c.notice_version, 'accepted_at', c.accepted_at, 'where', c.shown_where, 'method', c.method,
                                    'current', c.notice_version = app_private.privacy_notice_version())
          from public.privacy_consents c where c.user_id = p_user order by c.accepted_at desc limit 1);
end;
$function$;

revoke all on function app_private.privacy_setting(text) from public, anon, authenticated;
revoke all on function app_private.privacy_notice_version() from public, anon, authenticated;
revoke all on function app_private.privacy_consent_on(uuid) from public, anon, authenticated;
revoke all on function public.privacy_consent_state(uuid) from public;
revoke all on function public.privacy_consent_accept(text, text, uuid, text) from public;
revoke all on function public.admin_privacy_consent(uuid) from public, anon;
grant execute on function public.privacy_consent_state(uuid) to anon, authenticated;
grant execute on function public.privacy_consent_accept(text, text, uuid, text) to anon, authenticated;
grant execute on function public.admin_privacy_consent(uuid) to authenticated;
