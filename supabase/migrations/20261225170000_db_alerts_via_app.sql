-- Alerts the database sends itself go out through the app, with the app's own bot key.
--
-- Why: the database had its own copy of the Telegram bot key (vault TELEGRAM_API_TOKEN). The app's key was changed on
-- 2026-06-02, the copy was not, and every alert posted from SQL was refused (401) without anyone seeing it. With one
-- key there is no copy that can go stale. Nothing in the database reads the old vault entry any more.
--
--   private.telegram_outbox_add(kind, chats, text)  the one way to post from SQL: saved first, first try at once,
--                                                   tried again by telegram_outbox_flush() until Telegram says ok
--   private.telegram_outbox_try(id)                 now calls security-heartbeat {action: 'team_post'}, which posts
--   public.telegram_outbox_waiting()                alerts waiting over an hour; the daily heartbeat turns red on it
--
-- DEPLOY FIRST: security-heartbeat with the team_post action. An older version ignores the action and would run (and
-- post) a whole heartbeat for every alert.

-- chat_key may name several settings, tried in order; a plain chat id also works ("a_chat_id, b_chat_id, -123").
create or replace function private.telegram_chat(p_chats text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
   select c.chat from (
      select x.n, case when btrim(x.k) ~ '^-?[0-9]+$' then btrim(x.k)
                       else (select nullif(btrim(s.value), '') from public.telegram_bot_settings s where s.key = btrim(x.k)) end as chat
        from unnest(string_to_array(p_chats, ',')) with ordinality as x(k, n)
   ) c where c.chat is not null order by c.n limit 1
$$;

create or replace function private.telegram_outbox_try(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_row private.telegram_outbox;
   v_chat text;
   v_url text;
   v_key text;
   v_admin text;
   v_request bigint;
   v_result text;
begin
   select * into v_row from private.telegram_outbox where id = p_id and sent_at is null for update;
   if not found then return; end if;
   v_chat := private.telegram_chat(v_row.chat_key);
   select nullif(btrim(s.decrypted_secret), '') into v_url from vault.decrypted_secrets s where s.name = 'SUPABASE_PROJECT_URL' limit 1;
   select nullif(btrim(s.decrypted_secret), '') into v_key from vault.decrypted_secrets s where s.name = 'SUPABASE_SECRET_KEY' limit 1;
   select nullif(btrim(s.decrypted_secret), '') into v_admin from vault.decrypted_secrets s where s.name = 'ADMIN_API_TOKEN' limit 1;
   if v_chat is null then
      v_result := 'no chat set';
   elsif v_url is null or v_key is null or v_admin is null then
      v_result := 'no server address or key';
   else
      v_request := net.http_post(
         url := v_url || '/functions/v1/security-heartbeat',
         headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key, 'X-Admin-Token', v_admin),
         body := jsonb_build_object('action', 'team_post', 'chat_id', v_chat, 'text',
            left(v_row.body, 3900)
            || case when v_row.created_at < now() - interval '1 hour'
                    then E'\n(Sent late: this happened ' || to_char(v_row.created_at at time zone 'Asia/Bangkok', 'FMDD Mon HH24:MI') || ' Bangkok time.)'
                    else '' end),
         timeout_milliseconds := 15000);
   end if;
   update private.telegram_outbox
      set tries = tries + 1, last_try_at = now(), request_id = v_request, last_result = v_result
    where id = p_id;
end;
$$;

create or replace function private.telegram_outbox_add(p_kind text, p_chats text, p_text text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_id bigint;
begin
   -- An empty text is a bug in the caller, never a reason for the caller to fail.
   if nullif(btrim(p_text), '') is null then
      raise warning 'telegram_outbox_add: empty text (%)', p_kind;
      return null;
   end if;
   insert into private.telegram_outbox (kind, chat_key, body) values (p_kind, p_chats, p_text) returning id into v_id;
   -- If the first try can't go out now, the row stays and the 5-minute job posts it.
   begin
      perform private.telegram_outbox_try(v_id);
   exception when others then
      raise warning 'telegram_outbox_add: first try failed for %: %', v_id, sqlerrm;
   end;
   return v_id;
end;
$$;

revoke all on function private.telegram_chat(text) from public, anon, authenticated;
revoke all on function private.telegram_outbox_try(bigint) from public, anon, authenticated;
revoke all on function private.telegram_outbox_add(text, text, text) from public, anon, authenticated;

create or replace function public.telegram_outbox_waiting()
returns integer
language sql
stable
security definer
set search_path = ''
as $$ select count(*)::int from private.telegram_outbox where sent_at is null and created_at < now() - interval '1 hour' $$;
revoke all on function public.telegram_outbox_waiting() from public, anon, authenticated;
grant execute on function public.telegram_outbox_waiting() to service_role;

-- It tested the vault's copy of the key, which nothing uses now.
drop function if exists public.telegram_vault_key_check();

-- ── The seven functions that posted with the old key ────────────────────────────────────────────────────────────────
-- Taken from live on 2026-12-24. Only the posting part changed: same words, same chats, same rules about when.
-- notify_repay_watch already uses the outbox (20261225110000), so it needs no change.

CREATE OR REPLACE FUNCTION public.accept_old_loan_plan()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
   v_uid uuid := auth.uid();
   v_plan public.old_loan_plans;
   v_who text;
   v_owed numeric;
begin
   if v_uid is null then
      raise exception 'Sign in first.' using errcode = 'P0001';
   end if;
   select * into v_plan from public.old_loan_plans where user_id = v_uid and status <> 'cancelled' for update;
   if not found then
      raise exception 'This plan is no longer there.' using errcode = 'P0001';
   end if;
   if v_plan.status = 'offered' then
      perform app_private.start_old_loan_plan(v_plan.id, 'app', null);
      begin
         select owed into v_owed from public.old_loan_plans where id = v_plan.id;
         select coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), 'A borrower')
                || coalesce(' @' || nullif(btrim(u.username), ''), '') into v_who
           from public.users u where u.id = v_uid;
         perform private.telegram_outbox_add('old_loan_plan', 'loans_due_chat_id',
            '🤝 ' || v_who || ' said yes to the old loan plan. Their old loan is closed on our side: pay the vault $'
            || to_char(v_owed, 'FM999990.00') || E'.\nhttps://moodeng.app/admin/credit-line');
      exception when others then
         raise warning 'accept_old_loan_plan: the team line was not sent: %', sqlerrm;
      end;
   end if;
   return public.my_old_loan_plan();
end;
$function$;

CREATE OR REPLACE FUNCTION private.auto_repay_key_warn(p_send boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
   v_lines text[] := '{}';
   r record;
begin
   if coalesce(lower(btrim((select value from public.telegram_bot_settings where key = 'auto_repay'))), 'off') not in ('test', 'on') then
      return 0;
   end if;
   for r in
      with k as (
         select distinct on (g.loan_id) g.loan_id, g.valid_until
           from public.auto_repay_grants g
          where g.status = 'active' and g.valid_until > now()
          order by g.loan_id, g.valid_until desc
      )
      select l.id, l.due_date, k.valid_until as key_ends,
             round(l.total_repayment_amount - coalesce(l.repaid_amount, 0), 2) as owed,
             case when k.valid_until <= now() + interval '2 days' then 'last_days' else 'found' end as stage,
             coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), left(u.id::text, 8))
               || coalesce(' @' || nullif(btrim(u.username), ''), '') as who
        from public.loans l
        join k on k.loan_id = l.id
        join public.users u on u.id = l.borrower_user_id
       where l.funded_at is not null and l.repaid_at is null and l.refunded_at is null and l.offplatform_settled_at is null
         and l.on_hold_since is null
         and l.total_repayment_amount - coalesce(l.repaid_amount, 0) > 0
         and private.auto_repay_on_for(l.borrower_user_id)
         and k.valid_until < private.auto_repay_key_needed_until(l.due_date)
       order by k.valid_until
   loop
      insert into private.auto_repay_key_warnings (loan_id, key_ends, stage)
      values (r.id, r.key_ends, r.stage)
      on conflict do nothing;
      if found then
         v_lines := v_lines || ('• ' || r.who || ': $' || trim(to_char(r.owed, 'FM999990.00')) || ' left'
            || case when r.due_date is null then ''
                    when r.due_date::date < (now() at time zone 'Asia/Manila')::date then ', was due ' || to_char(r.due_date, 'FMDD Mon')
                    else ', due ' || to_char(r.due_date, 'FMDD Mon') end
            || ', key ends ' || to_char(r.key_ends at time zone 'Asia/Manila', 'FMDD Mon')
            || case when r.stage = 'last_days' then ' ⚠️' else '' end);
      end if;
   end loop;

   if cardinality(v_lines) = 0 or not p_send then
      return cardinality(v_lines);
   end if;
   perform private.telegram_outbox_add('auto_repay_key', 'auto_repay_chat_id, cashout_alert_chat_id, -5512581390',
      '🔑 Auto-pay key runs out before they pay (' || cardinality(v_lines) || E'):\n'
         || array_to_string(v_lines, E'\n')
         || E'\nAfter that day auto-pay can''t take their payment. It renews by itself when they open Moodeng once: ask them to.');
   return cardinality(v_lines);
end;
$function$;

CREATE OR REPLACE FUNCTION private.call_queue_post(p_text text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.telegram_outbox_add('call_queue', 'loans_due_chat_id, team_group_chat_id', p_text);
  return true;
exception when others then
  raise warning 'call_queue_post: %', sqlerrm;
  return false;
end;
$function$;

CREATE OR REPLACE FUNCTION private.check_auth_send_volume(p_dry_run boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_threshold constant int := 20;
  v_limit constant int := 30;
  v_quiet constant interval := interval '2 hours';
  v_emails int;
  v_texts int;
  v_kind text;
  v_count int;
  v_msg text;
  v_sent text[] := '{}';
begin
  select
    count(*) filter (
      where coalesce(email, '') <> ''
        and greatest(
          coalesce(confirmation_sent_at, 'epoch'),
          coalesce(recovery_sent_at, 'epoch'),
          coalesce(email_change_sent_at, 'epoch'),
          coalesce(reauthentication_sent_at, 'epoch')
        ) > now() - interval '1 hour'
    ),
    count(*) filter (
      where coalesce(phone, '') <> ''
        and greatest(
          coalesce(confirmation_sent_at, 'epoch'),
          coalesce(recovery_sent_at, 'epoch'),
          coalesce(phone_change_sent_at, 'epoch'),
          coalesce(reauthentication_sent_at, 'epoch')
        ) > now() - interval '1 hour'
    )
  into v_emails, v_texts
  from auth.users;

  if p_dry_run then
    return jsonb_build_object('emails_last_hour', v_emails, 'texts_last_hour', v_texts, 'threshold', v_threshold);
  end if;

  foreach v_kind in array array['emails', 'texts'] loop
    v_count := case v_kind when 'emails' then v_emails else v_texts end;
    continue when v_count < v_threshold;
    continue when exists (
      select 1 from private.auth_send_volume_alerts a
      where a.kind = v_kind and a.last_alert_at > now() - v_quiet
    );

    v_msg := format(
      E'⚠️ Moodeng sign-ups are busy: about %s sign-in %s went out in the last hour. Supabase allows %s per hour for the whole app; past that, new sign-ups and code logins fail until the hour resets.\n\nRaise it: Supabase → Authentication → Rate Limits.',
      v_count,
      case v_kind when 'emails' then 'emails' else 'texts' end,
      v_limit
    );

    perform private.telegram_outbox_add('auth_send_volume', 'team_group_chat_id', v_msg);

    insert into private.auth_send_volume_alerts (kind, last_alert_at)
    values (v_kind, now())
    on conflict (kind) do update set last_alert_at = excluded.last_alert_at;

    v_sent := v_sent || v_kind;
  end loop;

  return jsonb_build_object('emails_last_hour', v_emails, 'texts_last_hour', v_texts, 'alerted', v_sent);
end;
$function$;

CREATE OR REPLACE FUNCTION private.check_phone_signups()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_first  record;
  v_shared record;
  v_msgs   text[] := '{}';
  v_msg    text;
begin
  if not exists (select 1 from private.auth_send_volume_alerts where kind = 'first_phone_signup') then
    select u.id, u.created_at, w.wallet_address
      into v_first
      from auth.users u
      left join public.users w on w.id = u.id
     where coalesce(u.phone, '') <> '' and coalesce(u.email, '') = ''
     order by u.created_at
     limit 1;
    if v_first.id is not null then
      v_msgs := v_msgs || format(
        E'📱 First phone (SMS code) sign-up on Moodeng.\nAccount %s · wallet: %s\nPlease check it can create and use its Instant Wallet.',
        v_first.id, coalesce(v_first.wallet_address, 'not created yet'));
      insert into private.auth_send_volume_alerts (kind, last_alert_at) values ('first_phone_signup', now())
      on conflict (kind) do nothing;
    end if;
  end if;

  for v_shared in
    select lower(w.wallet_address) as addr, count(*) as accounts
      from public.users w
     where coalesce(w.wallet_address, '') <> ''
     group by lower(w.wallet_address)
    having count(*) > 1
       and bool_or(exists (
             select 1 from auth.users u
              where u.id = w.id and coalesce(u.phone, '') <> '' and coalesce(u.email, '') = ''))
  loop
    continue when exists (select 1 from private.auth_send_volume_alerts where kind = 'shared_wallet:' || v_shared.addr);
    v_msgs := v_msgs || format(
      E'🚨 %s Moodeng accounts share wallet %s, and at least one signed up by phone. Openfort may be merging phone accounts. Stop phone sign-ups (Vercel VITE_SMS_LOGIN_ENABLED) and check.',
      v_shared.accounts, v_shared.addr);
    insert into private.auth_send_volume_alerts (kind, last_alert_at) values ('shared_wallet:' || v_shared.addr, now())
    on conflict (kind) do nothing;
  end loop;

  foreach v_msg in array v_msgs loop
    perform private.telegram_outbox_add('phone_signup', 'team_group_chat_id', v_msg);
  end loop;

  return jsonb_build_object('alerts', coalesce(array_length(v_msgs, 1), 0));
end;
$function$;

CREATE OR REPLACE FUNCTION private.sms_alert(p_kind text, p_message text, p_window interval DEFAULT '01:00:00'::interval)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_webhook text;
  v_sent    boolean := false;
begin
  if exists (select 1 from private.sms_alerts where kind = p_kind and created_at > now() - p_window) then
    return;
  end if;

  select decrypted_secret into v_webhook from vault.decrypted_secrets where name = 'DISCORD_SMS_ALERTS_WEBHOOK_URL' limit 1;
  if nullif(trim(v_webhook), '') is not null then
    perform net.http_post(
      url := trim(v_webhook),
      body := jsonb_build_object('content', left('📵 SMS codes (Semaphore): ' || p_message, 1900)),
      headers := jsonb_build_object('Content-Type', 'application/json'));
    v_sent := true;
  else
    perform private.telegram_outbox_add('sms', 'team_group_chat_id', '📵 SMS codes (Semaphore): ' || p_message);
    v_sent := true;
  end if;

  insert into private.sms_alerts (kind, message, delivered) values (p_kind, p_message, v_sent);
end;
$function$;

CREATE OR REPLACE FUNCTION private.viber_team_post(p_text text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.telegram_outbox_add('team_line', 'team_group_chat_id', p_text);
  RETURN true;
END;
$function$;
