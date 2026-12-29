-- public.notify_repay_watch (the "X repaid" post for people on the watch list): no more SendPulse link.
--
-- Before: the Facebook line ended with a link to the person's chat in SendPulse. SendPulse's Messenger bot was removed on
-- 2026-12-29, so that link is dead. The Page inbox has no address for one person's chat that we can build from what we store.
-- Now: the line gives their Facebook name and says to search it in the Page inbox, in the same words as every other team
-- post (facebookLine in supabase/functions/_shared/teamFacebook.ts). A profile saved on the account is still shown, by the
-- same rule as before: only facebook.com, fb.com, fb.me, m.me or messenger.com, and always as https.
-- The rest of the function is the live one. Its rights stay as they are. Safe to run again. No row changes.
--
-- ROLLBACK: public.notify_repay_watch from 20261225213020_repay_watch_facebook_link.sql (its first check has to let this
-- version through).
set lock_timeout = '3s';

-- Stop if the live function is not the one this file was written from (first value) or the one it makes (second value).
do $guard$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.notify_repay_watch()'::regprocedure)
     not in ('7b0d6064d03e2122ba6c3bd68da902f6', 'cfde224fb78ab503ccd1e9732da9d18c') then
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
   v_name text;
   v_profile text;
   v_linked boolean;
   v_facebook text;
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

      -- The same line as facebookLine in supabase/functions/_shared/teamFacebook.ts. Their saved profile only when it
      -- goes to Facebook or Messenger; anything else counts as no profile.
      v_name := nullif(trim(v_user.facebook_name), '');
      v_linked := nullif(trim(v_user.messenger_psid), '') is not null;
      v_profile := case when trim(v_user.facebook_profile_url) ~* '^https?://([a-z0-9-]+\.)*(facebook\.com|fb\.com|fb\.me|m\.me|messenger\.com)([/?#][^[:space:]]*)?$'
                        then regexp_replace(trim(v_user.facebook_profile_url), '^http://', 'https://', 'i') end;
      v_facebook := case when v_name is not null or v_profile is not null or v_linked
         then '👤 Facebook: ' || coalesce(v_name, 'name not saved') || ' — ' || case
            when v_profile is not null then v_profile
            when not v_linked then 'no Messenger chat yet'
            when v_name is not null then 'search this name in the Page inbox'
            else 'find them in the Page inbox by their own name' end
         end;

      v_text := '🚨 ' || coalesce(nullif(v_user.display_name, ''), nullif(v_user.facebook_name, ''), 'Borrower')
         || coalesce(' (@' || nullif(v_user.username, '') || ')', '')
         || ' repaid $' || trim(to_char(coalesce(new.repaid_amount, new.total_repayment_amount, 0), 'FM999990.00')) || '.'
         || coalesce(E'\n' || nullif(trim(v_note), ''), '')
         || coalesce(E'\n' || v_facebook, '');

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
