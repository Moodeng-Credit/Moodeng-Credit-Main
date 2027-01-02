-- A guest account's Messenger moves to the person's real account (support case 2027-01-02).
-- Somebody signs up with only an email inside Facebook's or Threads' browser (a guest account), connects Messenger,
-- then has to go to Chrome (the camera is blocked in that browser) and taps "Continue with Google". Google makes a new
-- account for the same email. Connecting Messenger there was refused (one Messenger = one account, 20261202200000)
-- with "sign in to the other account instead", but nobody can sign in to that guest any more: its email now belongs to
-- the new account (guest_awaiting_email, 20261114120000). A dead end.
--
--   * messenger_guest_yield(user, guest): sendpulse-messenger-verify asks it when a Messenger is taken. The guest gives
--     its Messenger up only when BOTH proofs are there: the new account's CONFIRMED email is the email typed on the
--     guest, and the code came from the Messenger the guest holds (only the server calls this, with that pair). And
--     only when the guest holds nothing but a started interview: no loan, papers, sent interview, call or yes.
--     Messages and photos sent so far go along. Saved as duplicate_account_events 'messenger_moved'.
--   * messenger_taken_record: a guest that CAN still be signed in to with its email (nobody else has that email) is
--     now named as "the one with your email"; it used to get the general reply, which links back into the stuck account.
-- Everything else stays refused as before. No account is deleted, merged or signed out.
-- Rollback: drop function public.messenger_guest_yield(uuid, uuid); the server then refuses as before.

alter table public.duplicate_account_events drop constraint if exists duplicate_account_events_kind_check;
alter table public.duplicate_account_events
  add constraint duplicate_account_events_kind_check check (kind in ('shown', 'not_me', 'merged', 'messenger_refused', 'messenger_moved'));

create or replace function public.messenger_guest_yield(p_user uuid, p_guest uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is null or p_guest is null or p_user = p_guest then return false; end if;
  perform 1 from public.users u where u.id = p_guest for update;

  if not exists (
    select 1
      from auth.users g
      join public.users gu on gu.id = g.id
      join auth.users r on r.id = p_user
     where g.id = p_guest
       and g.is_anonymous
       and not coalesce(r.is_anonymous, false)
       and r.email_confirmed_at is not null
       and lower(r.email) = lower(coalesce(nullif(g.email_change, ''), g.raw_user_meta_data ->> 'guest_email'))
       and coalesce(gu.loan_access_status::text, 'none') = 'none'
       and gu.video_call_starts_at is null
  ) then return false; end if;
  if not app_private.dup_ok(p_user) or not app_private.dup_ok(p_guest) then return false; end if;
  if exists (select 1 from public.loans l where p_guest in (l.borrower_user_id, l.lender_user_id))
     or exists (select 1 from public.income_documents d where d.user_id = p_guest)
     or exists (select 1 from public.pre_screenings p where p.user_id = p_guest and p.status <> 'open')
  then return false; end if;

  update public.users set messenger_psid = null, messenger_verified_at = null where id = p_guest;
  update public.messenger_contact_events set user_id = p_user where user_id = p_guest;
  update public.messenger_attachments set user_id = p_user where user_id = p_guest;
  insert into public.duplicate_account_events (user_id, other_user_id, kind, via)
  values (p_user, p_guest, 'messenger_moved', array['same email', 'same Messenger'])
  on conflict (user_id, other_user_id, kind) do nothing;
  return true;
end;
$$;

revoke all on function public.messenger_guest_yield(uuid, uuid) from public, anon, authenticated;
grant execute on function public.messenger_guest_yield(uuid, uuid) to service_role;

-- Same as 20261221150000, plus: a guest still waiting on its own email is named as the one with their email.
create or replace function public.messenger_taken_record(p_user uuid, p_other uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
begin
  if p_user is null or p_other is null or p_user = p_other then
    return jsonb_build_object('method', null, 'phone_last4', null);
  end if;
  insert into public.duplicate_account_events (user_id, other_user_id, kind, via)
  values (p_user, p_other, 'messenger_refused', array['same Messenger'])
  on conflict (user_id, other_user_id, kind) do nothing;
  if exists (select 1 from public.users u where u.id = p_other and u.email ~* '^guest_[^@]+@moodeng\.app$') then
    return jsonb_build_object(
      'method', case when exists (select 1 from auth.users g where g.id = p_other and public.guest_awaiting_email(g.email_change)) then 'email' end,
      'phone_last4', null);
  end if;
  select * into m from app_private.dup_method(p_other) limit 1;
  return jsonb_build_object('method', m.method, 'phone_last4', m.phone_last4);
end;
$$;
