-- "Not BPI? Change it" (George 2026-12-17). The "How do you get paid?" card shows once. Someone who named the wrong account
-- was asked for that account's history on the loan form and had no way to say it is another one.
--
--   public.change_pay_account(where, account)   another account for the same pay: GCash, Maya or a bank by name
--
-- Only while that account's history is being asked for. The day, the amount and the sender stay as they said them.
--   users.pay_route.was   the account they named first, for the team ("into GCash (first said BPI)")
-- The new account is asked for until a check of it is saved (check-loan-input pay_route_check, right after this): if that
-- check never comes, the row must not disappear and let the request out. Nothing here approves, rejects or changes a limit.

create or replace function public.change_pay_account(p_where text, p_account text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_account text := nullif(btrim(regexp_replace(coalesce(p_account, ''), '\s+', ' ', 'g')), '');
  v_now timestamptz := clock_timestamp();
  v_route jsonb;
  v_at timestamptz;
  v_old text;
  v_new text;
  v_was text;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_where is null or p_where not in ('gcash', 'maya', 'bank') then raise exception 'bad answer' using errcode = '22023'; end if;
  if p_where = 'bank' then
    if v_account is null or length(v_account) not between 2 and 40 or v_account !~ '[[:alpha:]]{2}' then raise exception 'bad answer' using errcode = '22023'; end if;
  else
    v_account := null;
  end if;
  if not app_private.pay_route_card_on() then return jsonb_build_object('ok', false, 'reason', 'off'); end if;

  select u.pay_route, u.pay_route_at into v_route, v_at from public.users u
  where u.id = v_uid and u.market is distinct from 'ID' for update;
  -- Only while we ask for that account's history: an answer that was checked stays as it was said.
  if v_route is null or not exists (select 1 from public.pay_route_checks c
                                    where c.user_id = v_uid and c.status = 'no_history' and c.route_at is not distinct from v_at) then
    return jsonb_build_object('ok', false, 'reason', 'not_needed');
  end if;
  v_old := app_private.pay_route_account(v_uid);
  v_new := case p_where when 'gcash' then 'GCash' when 'maya' then 'Maya' else v_account end;
  if lower(v_new) is not distinct from lower(v_old) then return jsonb_build_object('ok', false, 'reason', 'same'); end if;
  v_was := coalesce(v_route ->> 'was', v_old);

  update public.users
     set pay_route = (v_route - 'was') || jsonb_build_object('where', p_where, 'account', v_account)
                     || case when v_was is null or lower(v_was) = lower(v_new) then '{}'::jsonb else jsonb_build_object('was', v_was) end,
         pay_route_at = v_now
   where id = v_uid;
  update public.pay_route_checks
     set route_at = v_now, detail = 'No ' || v_new || ' history that shows their pay yet.'
   where user_id = v_uid;
  -- "I'm paid in cash", said before, is no longer what they say.
  delete from public.paid_in_cash_says where user_id = v_uid;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.change_pay_account(text, text) from public, anon;
grant execute on function public.change_pay_account(text, text) to authenticated;
