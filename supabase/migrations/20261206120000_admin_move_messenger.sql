-- Admin "Move Messenger" (George 2026-12-06): a borrower lost their Facebook (restricted) and now writes to the
-- Page from a new one. The team moves the account's Messenger link to the new thread from /admin/user/:id,
-- instead of SQL by hand. Borrowers can't do this themselves: a self-serve switch would be the easy way to put
-- someone else's Facebook on an approved account.
--
-- admin_messenger_move_candidates(user) lists recent Page threads that belong to nobody yet (no account has
-- them as messenger_psid, messenger_contacts.user_id is null), newest first, with their last message.
-- admin_move_messenger(user, contact) points users.messenger_psid (what reminders, bot replies and inbound
-- lookups use) at the new thread, links the contact + its logged messages to the account, takes the new
-- Facebook name, and writes admin_audit_logs 'messenger_moved'. The old thread stays linked to the account
-- so its history keeps showing.
--
-- Only for accounts that already connected Messenger once (messenger_verified_at set): connecting for the first
-- time still goes through the Facebook step (profile check, one-Messenger-per-account rule).
-- A thread another account already has is refused, so reject_when_facebook_rejected / messenger_one_account
-- never fire from here.

create or replace function public.admin_messenger_move_candidates(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(row_to_json(t)::jsonb order by t.last_seen_at desc)
      from (
        select c.contact_id, c.facebook_name, c.first_seen_at, c.last_seen_at, c.message_count,
               (select left(coalesce(e.payload->>'last_message',
                                     e.payload #>> '{info,message,channel_data,message,text}'), 140)
                  from public.messenger_contact_events e
                 where e.contact_id = c.contact_id and e.kind = 'message'
                 order by e.occurred_at desc
                 limit 1) as last_text
          from public.messenger_contacts c
         where c.user_id is null
           and c.last_seen_at > now() - interval '30 days'
           and not exists (select 1 from public.users u where u.messenger_psid = c.contact_id)
         order by c.last_seen_at desc
         limit 40
      ) t
  ), '[]'::jsonb);
end;
$function$;
revoke all on function public.admin_messenger_move_candidates(uuid) from public, anon;
grant execute on function public.admin_messenger_move_candidates(uuid) to authenticated;

create or replace function public.admin_move_messenger(p_user uuid, p_contact text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user public.users%rowtype;
  v_contact public.messenger_contacts%rowtype;
  v_events integer;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;

  select * into v_user from public.users where id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'No account with this id.');
  end if;
  if v_user.messenger_verified_at is null then
    return jsonb_build_object('ok', false, 'error', 'They never connected Messenger. They need to do the Facebook step first.');
  end if;

  select * into v_contact from public.messenger_contacts where contact_id = btrim(coalesce(p_contact, '')) for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'That Messenger thread is not in our list.');
  end if;
  if v_contact.contact_id = v_user.messenger_psid then
    return jsonb_build_object('ok', false, 'error', 'This account already uses that thread.');
  end if;
  if v_contact.user_id is not null and v_contact.user_id <> p_user then
    return jsonb_build_object('ok', false, 'error', 'That thread is linked to another account.');
  end if;
  if exists (select 1 from public.users u where u.messenger_psid = v_contact.contact_id and u.id <> p_user) then
    return jsonb_build_object('ok', false, 'error', 'Another account already uses that thread.');
  end if;

  update public.users
     set messenger_psid = v_contact.contact_id,
         facebook_name = coalesce(nullif(btrim(v_contact.facebook_name), ''), facebook_name)
   where id = p_user;

  update public.messenger_contacts
     set user_id = p_user, linked_at = now()
   where contact_id = v_contact.contact_id;

  update public.messenger_contact_events
     set user_id = p_user
   where contact_id = v_contact.contact_id and user_id is null;
  get diagnostics v_events = row_count;

  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_id, target_user_id, metadata)
  values (auth.uid(), 'messenger_moved', 'users', p_user, p_user, jsonb_build_object(
    'from_contact', v_user.messenger_psid,
    'from_name', v_user.facebook_name,
    'to_contact', v_contact.contact_id,
    'to_name', v_contact.facebook_name,
    'messages_claimed', v_events));

  return jsonb_build_object('ok', true, 'facebook_name', v_contact.facebook_name, 'messages_claimed', v_events);
end;
$function$;
revoke all on function public.admin_move_messenger(uuid, text) from public, anon;
grant execute on function public.admin_move_messenger(uuid, text) to authenticated;
