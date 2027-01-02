-- How an account signs in ('google', 'phone', 'email', 'facebook', …), for the "Back to Moodeng" link the Messenger
-- bot sends after connecting somebody (support case 2027-01-03). Messenger opens that link in its own browser, where
-- they are signed out; the page led with "Continue with Facebook", and somebody whose account is with Google got a
-- new, empty account from it. The link now says how they sign in (?how=google) and the page leads with that.
-- Read only, for the server only. Rollback: drop function public.account_sign_in_method(uuid); the link goes without.
create or replace function public.account_sign_in_method(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.method from app_private.dup_method(p_user) m limit 1;
$$;

revoke all on function public.account_sign_in_method(uuid) from public, anon, authenticated;
grant execute on function public.account_sign_in_method(uuid) to service_role;
