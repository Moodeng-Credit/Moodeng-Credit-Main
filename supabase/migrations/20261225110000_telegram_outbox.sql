-- A repay watch alert is kept until Telegram says it arrived, and a dead bot key can be seen.
--
-- Why: the bot key saved in the vault (TELEGRAM_API_TOKEN) was refused by Telegram (401) and nobody noticed. pg_net
-- posts later, on its own, so the function that asked for the post never hears that it failed. notify_repay_watch took
-- the person off the list and then posted, so a refused post lost that alert for good.
--
--   private.telegram_outbox          one row per alert, with the text; sent_at is set only on Telegram's own "ok"
--   private.telegram_outbox_try(id)  posts one row (pg_net) and remembers the request
--   private.telegram_outbox_flush()  every 5 minutes: reads the answers, posts again what did not arrive
--                                    (3 tries, then once an hour until it goes through; sent rows go after 30 days)
--   public.telegram_vault_key_check() asks Telegram if the vault's key works. Never returns the key. Read once a day by
--                                    security-heartbeat, which posts with the app's own key.
--
-- An answer that never came back is posted again: an alert seen twice is better than one never seen.

create table if not exists private.telegram_outbox (
   id bigint generated always as identity primary key,
   kind text not null,
   -- The telegram_bot_settings key that holds the chat, read at each try: a chat id that changed is picked up.
   chat_key text not null,
   body text not null,
   created_at timestamptz not null default now(),
   tries int not null default 0,
   request_id bigint,
   last_try_at timestamptz,
   last_result text,
   sent_at timestamptz
);
create index if not exists telegram_outbox_waiting on private.telegram_outbox (id) where sent_at is null;
alter table private.telegram_outbox enable row level security;
revoke all on table private.telegram_outbox from public, anon, authenticated;

create or replace function private.telegram_outbox_try(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_row private.telegram_outbox;
   v_chat text;
   v_token text;
   v_request bigint;
   v_result text;
begin
   select * into v_row from private.telegram_outbox where id = p_id and sent_at is null for update;
   if not found then return; end if;
   select nullif(btrim(s.value), '') into v_chat from public.telegram_bot_settings s where s.key = v_row.chat_key;
   v_token := nullif(btrim(public.get_telegram_api_token()), '');
   if v_chat is null then
      v_result := 'no chat set';
   elsif v_token is null then
      v_result := 'no bot key';
   else
      v_request := net.http_post(
         url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
         headers := jsonb_build_object('Content-Type', 'application/json'),
         body := jsonb_build_object('chat_id', v_chat, 'disable_web_page_preview', true, 'text',
            left(v_row.body, 3900)
            || case when v_row.created_at < now() - interval '1 hour'
                    then E'\n(Sent late: this happened ' || to_char(v_row.created_at at time zone 'Asia/Bangkok', 'FMDD Mon HH24:MI') || ' Bangkok time.)'
                    else '' end),
         timeout_milliseconds := 10000);
   end if;
   update private.telegram_outbox
      set tries = tries + 1, last_try_at = now(), request_id = v_request, last_result = v_result
    where id = p_id;
end;
$$;

create or replace function private.telegram_outbox_flush()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
   r private.telegram_outbox;
   v_status int;
   v_content text;
   v_error text;
   v_sent int := 0;
   v_again int := 0;
begin
   for r in select * from private.telegram_outbox where sent_at is null order by id limit 50 for update skip locked loop
      if r.request_id is not null then
         select a.status_code, a.content, a.error_msg into v_status, v_content, v_error
           from net._http_response a where a.id = r.request_id;
         if found then
            if v_status = 200 and v_content ~ '"ok"\s*:\s*true' then
               update private.telegram_outbox set sent_at = now(), last_result = 'ok' where id = r.id;
               v_sent := v_sent + 1;
               continue;
            end if;
            update private.telegram_outbox
               set last_result = coalesce(v_status::text || ' ' || coalesce(substring(v_content from '"description"\s*:\s*"([^"]{0,150})'), ''),
                                          'no answer')
             where id = r.id;
         elsif r.last_try_at > now() - interval '2 minutes' then
            continue; -- still on its way
         else
            update private.telegram_outbox set last_result = 'answer not found' where id = r.id;
         end if;
      end if;
      -- 3 tries close together, then one an hour (55 minutes, so a 5-minute tick never skips the hour).
      if r.tries >= 3 and r.last_try_at > now() - interval '55 minutes' then
         continue;
      end if;
      perform private.telegram_outbox_try(r.id);
      v_again := v_again + 1;
   end loop;
   delete from private.telegram_outbox where sent_at < now() - interval '30 days';
   return jsonb_build_object('sent', v_sent, 'tried', v_again);
end;
$$;

revoke all on function private.telegram_outbox_try(bigint) from public, anon, authenticated;
revoke all on function private.telegram_outbox_flush() from public, anon, authenticated;

-- Same alert as before (20261127160000). Changed: it is saved in the outbox, and only then the person leaves the list.
create or replace function public.notify_repay_watch()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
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
$$;
revoke all on function public.notify_repay_watch() from public, anon, authenticated;

-- {"key": "works" | "refused" | "missing" | "unknown", "waiting": n}
--   refused = Telegram answered 401 or 404 (it uses both for a bad key); unknown = no clear answer, says nothing about
--   the key; waiting = outbox alerts that have not arrived for over an hour.
create or replace function public.telegram_vault_key_check()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_token text := nullif(btrim(public.get_telegram_api_token()), '');
   v_status int;
   v_key text;
   v_waiting int;
begin
   select count(*)::int into v_waiting
     from private.telegram_outbox where sent_at is null and created_at < now() - interval '1 hour';
   if v_token is null then
      return jsonb_build_object('key', 'missing', 'waiting', v_waiting);
   end if;
   begin
      perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '5000');
      select a.status into v_status from extensions.http_get('https://api.telegram.org/bot' || v_token || '/getMe') a;
      perform extensions.http_reset_curlopt();
   exception when others then
      -- The error text is dropped on purpose: it could carry the address, and the key is in the address.
      perform extensions.http_reset_curlopt();
      v_status := null;
   end;
   v_key := case when v_status = 200 then 'works' when v_status in (401, 404) then 'refused' else 'unknown' end;
   return jsonb_build_object('key', v_key, 'waiting', v_waiting);
end;
$$;
revoke all on function public.telegram_vault_key_check() from public, anon, authenticated;
grant execute on function public.telegram_vault_key_check() to service_role;

do $$
begin
   perform cron.unschedule('telegram-outbox-5min');
exception when others then null;
end $$;
select cron.schedule('telegram-outbox-5min', '3-59/5 * * * *', $$select private.telegram_outbox_flush()$$);
