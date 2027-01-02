-- Somebody writes "Hi, please send my sign-in link" (the message the sign-in page prepares for them), but no link is waiting for
-- their Messenger: the link is only for accounts whose one way in is a phone number. Until now they got "George or Emma will reply"
-- and waited (two people on 2027-01-02). The bot now tells them how they get in (_shared/messengerSigninAsk.ts), and asks here:
--   link = a link is on its way to this Messenger, or went out this minute (the same message made it): say nothing more.
--   ways = how the account that is connected to this Messenger signs in: facebook, google, apple, email, phone ... No account = [].
-- Read only. The server calls it; the answer about an account only ever goes to the Messenger connected to that account.
create or replace function public.messenger_signin_ways(p_user uuid, p_psid text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
   select jsonb_build_object(
      'link', exists (
         select 1
           from app_private.messenger_signin_requests r
          where (r.psid = p_psid or r.user_id = p_user)
            and ((r.state = 'waiting' and r.waits_until > now()) or r.link_sent_at > now() - interval '1 minute')),
      'ways', coalesce((
         select jsonb_agg(distinct i.provider)
           from auth.identities i
          where i.user_id = p_user
            -- The placeholder address of a phone account is no way in for a person.
            and not (i.provider = 'email' and coalesce(i.identity_data ->> 'email', '') ~* '^phone_[0-9a-f]{32}@moodeng\.app$')), '[]'::jsonb))
$$;

revoke all on function public.messenger_signin_ways(uuid, text) from public, anon, authenticated;
grant execute on function public.messenger_signin_ways(uuid, text) to service_role;
