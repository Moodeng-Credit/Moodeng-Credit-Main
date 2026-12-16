-- Messenger: use the Facebook id we saved at sign-up (messenger_meta_links) when the event log can't name it.
--
-- WHY. A person has two ids: SendPulse's contact id (users.messenger_psid) and Facebook's own id (PSID). Our
-- own app sends by PSID. Both lookups below only read the event log, which ties the two together once a
-- message is logged under the SendPulse contact WITH its sender. A new sign-up's first message now reaches us
-- through our own app and is logged under the PSID, so nothing ties them: our app found no PSID, sends fell
-- back to SendPulse, and Meta refuses SendPulse since our app became the Page's default (2026-12-14, error
-- #27). Seen live 2026-12-16: two automatic messages to one new sign-up never arrived, though their PSID was
-- saved in messenger_meta_links all along. The same hole the other way round filed their later messages under
-- the PSID, where nothing that looks them up by users.messenger_psid finds them.
--
-- private.messenger_meta_psid is left alone ON PURPOSE. keep_messenger_meta_link asks it whether a link row is
-- out of date; if it read the link rows itself it would always agree with them, and an old Facebook would stay
-- tied to the account. messenger_taken_by and reject_when_facebook_rejected read it too.

-- The PSID to send to: the event log first, as before; else the one saved for the account on this contact.
-- Two accounts on one contact with different saved PSIDs: null, never a guess.
create or replace function public.messenger_psid_for(p_id text)
returns text language sql stable security definer set search_path = ''
as $$
   select coalesce(
      private.messenger_meta_psid(p_id),
      (select min(l.meta_psid)
         from public.users u
         join public.messenger_meta_links l on l.user_id = u.id
        where u.messenger_psid = p_id
       having count(distinct l.meta_psid) = 1));
$$;
revoke all on function public.messenger_psid_for(text) from public, anon, authenticated;
grant execute on function public.messenger_psid_for(text) to service_role;

-- Who a Facebook PSID is to us (20261214050000). New: when the log can't name the SendPulse contact, the one on
-- the account this PSID is saved for, if there is exactly one.
create or replace function public.messenger_inbound_route(p_psid text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
   v_contact text;
   v_user uuid;
   v_test boolean;
begin
   if p_psid is null or p_psid !~ '^[0-9]{5,25}$' then
      return null;
   end if;
   v_contact := public.messenger_contact_for_psid(p_psid);
   if v_contact is null then
      select min(u.messenger_psid) into v_contact
        from public.messenger_meta_links l
        join public.users u on u.id = l.user_id
       where l.meta_psid = p_psid
         and u.messenger_psid !~ '^[0-9]{5,25}$'
      having count(distinct u.messenger_psid) = 1;
   end if;
   -- A Facebook can sit on more than one account (a team member's test accounts): it only counts as a test
   -- one when every account on it is.
   select (array_agg(u.id order by (u.messenger_verified_at is not null) desc, u.messenger_verified_at))[1],
          bool_and(coalesce(u.is_test, false))
     into v_user, v_test
     from public.users u
    where u.messenger_psid in (p_psid, v_contact)
       or exists (select 1 from public.messenger_meta_links l where l.user_id = u.id and l.meta_psid = p_psid);
   return jsonb_build_object('contact_id', coalesce(v_contact, p_psid), 'user_id', v_user, 'is_test', coalesce(v_test, false));
end;
$$;
revoke all on function public.messenger_inbound_route(text) from public, anon, authenticated;
grant execute on function public.messenger_inbound_route(text) to service_role;

-- The repay reminders through Meta: same body as live, only the PSID lookup changed to the one above.
create or replace function public.meta_reminder_claim()
returns table(id bigint, psid text, first_name text, facebook_name text, amount_text text, due_text text, kind text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
   if coalesce((select value from public.telegram_bot_settings where key = 'meta_reminders_enabled'), '') <> 'true' then
      return;
   end if;
   if extract(hour from now() at time zone 'Asia/Manila') not between 8 and 20 then return; end if;

   insert into public.messenger_reminder_sends (loan_id, user_id, due_on, kind, contact_id, status, attempts, claimed_at)
   select c.loan_id, c.user_id, c.due_on, c.kind, c.contact_id, 'failed', 0, null
     from private.messenger_reminder_candidates() c
   on conflict (loan_id, due_on, kind) do nothing;

   return query
   with c as (select * from private.messenger_reminder_candidates())
   update public.messenger_reminder_sends s
      set status = 'sending', claimed_at = now(), attempts = s.attempts + 1, contact_id = c.contact_id
     from c
    where s.loan_id = c.loan_id and s.due_on = c.due_on and s.kind = c.kind
      and ((s.status = 'failed' and s.attempts < 3) or (s.status = 'sending' and s.claimed_at < now() - interval '15 minutes'))
   returning s.id, public.messenger_psid_for(c.contact_id), c.first_name, c.facebook_name, c.amount_text, c.due_text, c.kind;
end;
$$;
revoke all on function public.meta_reminder_claim() from public, anon, authenticated;
grant execute on function public.meta_reminder_claim() to service_role;
