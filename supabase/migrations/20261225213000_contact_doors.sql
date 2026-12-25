-- Three doors that take a phone number or an email from the person calling:
--  1. Call reminder texts (public.call_sms_save from the app, public.call_sms_save_for from Messenger): at most 3 tries a
--     minute and 6 a day per person, counted in app_private.flood_guard_counters. Only a real Philippine number counts as
--     a try, a typing mistake does not. After that the answer is 'too_many', which both screens already know.
--  2. public.creator_application_status: the partner link is only in the approval email. The key stays, always empty.
--  3. public.viber_relay_inbound: a number saved on more than one account is filed without a person, and the team post
--     says on how many accounts it is.
-- Grants and settings of the functions stay as they are. Safe to run again. No row changes.
--
-- ROLLBACK:
--   public.call_sms_save and public.call_sms_save_for from 20261111220000_call_sms_reminders.sql; then
--   private.call_sms_save_counted is not used any more. For 2: 'partner_link' again
--   case when a.status = 'approved' and a.invite_token is not null then 'https://moodeng.app/partner/' || a.invite_token end.
--   For 3: pick the account with
--   select id, coalesce(nullif(trim(username), ''), email) into v_uid, v_name from public.users
--    where viber_number = v_phone order by viber_verified_at desc nulls last limit 1.
set lock_timeout = '3s';

-- Stop if a live function is not the one this file was written from (first value) or the one it makes (second value).
do $guard$
declare
  r record;
begin
  for r in select * from (values
      ('public.call_sms_save(text)', '3d2568074f61e65113abe07014f455e2', 'fc94960ac375b6da74af8646fa93c995'),
      ('public.call_sms_save_for(uuid, text)', 'a2806ac83bf5b264eeeab764bc692a23', '42294afd1a6a5f8473d51fef0a800e71'),
      ('public.creator_application_status(text, text)', '3ce15ee5e4b04968911afc2e0ba30aeb', '5a1e9a2e981b7cba9a42a1de7d270b8a'),
      ('public.viber_relay_inbound(text, text, text)', '065aa6231de148e8b2e174c841a3aca3', '77972d2590fad4f0838f9909065d7fe7')
    ) as t(f, was, now_is)
  loop
    if (select md5(p.prosrc) from pg_proc p where p.oid = r.f::regprocedure) not in (r.was, r.now_is) then
      raise exception '% is not the one we know', r.f;
    end if;
  end loop;
end;
$guard$;

create or replace function private.call_sms_save_counted(p_user uuid, p_phone text, p_source text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if private.call_sms_enabled() and private.call_sms_normalize(p_phone) ~ '^63' then
    if not app_private.flood_guard_take(p_user, 'call_sms_save', 3, 6) then
      return jsonb_build_object('ok', false, 'error', 'too_many');
    end if;
  end if;
  return private.call_sms_save(p_user, p_phone, p_source);
end;
$function$;
revoke all on function private.call_sms_save_counted(uuid, text, text) from public, anon, authenticated, service_role;

create or replace function public.call_sms_save(p_phone text)
returns jsonb
language sql
security definer
set search_path to ''
as $function$
  select private.call_sms_save_counted(auth.uid(), p_phone, 'web');
$function$;

create or replace function public.call_sms_save_for(p_user uuid, p_phone text)
returns jsonb
language sql
security definer
set search_path to ''
as $function$
  select private.call_sms_save_counted(p_user, p_phone, 'messenger');
$function$;

create or replace function public.creator_application_status(p_number text, p_email text)
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'app_number', a.app_number, 'status', a.status, 'first_name', split_part(a.full_name, ' ', 1),
    'submitted_at', a.verified_at,
    'partner_link', null,  -- in the approval email only
    'code', case when a.status = 'approved' then a.referral_code end
  )
  from public.creator_applications a
  where a.app_number = upper(btrim(coalesce(p_number, '')))
    and lower(a.email) = lower(btrim(coalesce(p_email, '')))
    and a.status <> 'unverified'
$function$;

create or replace function public.viber_relay_inbound(p_token text, p_phone text, p_body text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
  v_phone TEXT := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_body TEXT := left(trim(COALESCE(p_body, '')), 2000);
  v_uid UUID;
  v_name TEXT;
  v_accounts INTEGER;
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

  -- A person is named only when exactly one account has this number.
  SELECT count(*) INTO v_accounts FROM public.users WHERE viber_number = v_phone;
  IF v_accounts = 1 THEN
    SELECT id, COALESCE(NULLIF(trim(username), ''), email) INTO v_uid, v_name
    FROM public.users WHERE viber_number = v_phone;
  END IF;

  INSERT INTO public.viber_inbox (user_id, phone, body) VALUES (v_uid, v_phone, v_body);
  PERFORM private.viber_team_post(
    '💬 Viber from ' || COALESCE(v_name, 'unknown borrower') || ' (+' || v_phone
      || CASE WHEN v_accounts > 1 THEN ', saved on ' || v_accounts || ' accounts' ELSE '' END || '):' || E'\n' || v_body
      || E'\n\n' || 'Reply in Viber on the Mac emulator, or on Messenger.');
END;
$function$;

reset lock_timeout;
