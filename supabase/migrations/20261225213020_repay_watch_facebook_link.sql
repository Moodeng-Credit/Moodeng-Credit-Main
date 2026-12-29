-- public.notify_repay_watch (the "X repaid" post for people on the watch list): the Facebook line shows the link saved on
-- the account only when it goes to facebook.com, fb.com, fb.me, m.me or messenger.com, and always as https. Anything
-- else: our Messenger chat with them, as for people with no saved link. The rest of the function is the live one.
-- Safe to run again. No row changes.
--
-- ROLLBACK: public.notify_repay_watch from 20261225110000_telegram_outbox.sql.
set lock_timeout = '3s';

-- Stop if the live function is not the one this file was written from (first value) or the one it makes (second value).
do $guard$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_repay_watch()'::regprocedure)
     not in ('66a34b7a17f1df231746cb17fa420c31', '7b0d6064d03e2122ba6c3bd68da902f6') then
    raise exception 'public.notify_repay_watch is not the one we know';
  end if;
end;
$guard$;

create or replace function public.notify_repay_watch()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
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

      -- Their saved link only when it goes to Facebook or Messenger; else our own chat with them.
      v_link := coalesce(
         case when trim(v_user.facebook_profile_url) ~* '^https?://([a-z0-9-]+\.)*(facebook\.com|fb\.com|fb\.me|m\.me|messenger\.com)([/?#][^[:space:]]*)?$'
              then regexp_replace(trim(v_user.facebook_profile_url), '^http://', 'https://', 'i') end,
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

reset lock_timeout;
