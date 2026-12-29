-- No yes for a call while we have not seen the account they spend from (George, 2026-12-29: "build both", the stricter rule).
-- 20261228213000 made the automatic yes wait; a person of the team could still press yes after a question. People hold their
-- GCash back until the call, so now the yes itself is locked, on the admin pages here and on Telegram in
-- _shared/preScreeningDecision.ts. What we saw is still ONE rule, app_private.spending_state.
--
-- An exception is made by the people in telegram_bot_settings.spending_exception_by (user ids, with commas). No row or an
-- empty one = nobody. Everything here follows the switch spending_first: off = as before.

create or replace function app_private.may_skip_spending(p_admin uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select p_admin is not null and exists (
    select 1 from public.telegram_bot_settings t
     where t.key = 'spending_exception_by' and p_admin::text = any (string_to_array(lower(regexp_replace(t.value, '\s', '', 'g')), ',')));
$$;
revoke all on function app_private.may_skip_spending(uuid) from public, anon, authenticated;

/* May I say yes to a call without it? For the admin buttons. */
create or replace function public.may_skip_spending() returns boolean
language sql stable security definer set search_path to '' as $$
  select private.current_user_is_admin() and app_private.may_skip_spending((select auth.uid()));
$$;
revoke all on function public.may_skip_spending() from public, anon;
grant execute on function public.may_skip_spending() to authenticated, service_role;

/* As before, but "let go on without papers" counts here only from somebody who may make the exception. */
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.spending_state(uuid)'::regprocedure);
  v_new text;
begin
  if position('may_skip_spending' in v_def) > 0 then return; end if;
  v_new := replace(v_def, 'p.cancelled_at is null and p.ends_at > now())', 'p.cancelled_at is null and p.ends_at > now() and app_private.may_skip_spending(p.given_by))');
  if v_new = v_def then raise exception 'spending_state changed: the pass is not there'; end if;
  execute v_new;
end;
$patch$;

/* The yes from the admin pages. */
do $patch$
declare
  v_def text := pg_get_functiondef('public.decide_pre_screening(uuid, text, text)'::regprocedure);
  v_new text;
begin
  if position('spending_state' in v_def) > 0 then return; end if;
  v_new := replace(v_def, $a$  if p_decision not in ('good', 'not_fit') then raise exception 'bad decision'; end if;$a$,
    $b$  if p_decision not in ('good', 'not_fit') then raise exception 'bad decision'; end if;
  -- 20261229190000_spending_account_lock.sql: not before we have seen the account they spend from.
  if p_decision = 'good' and app_private.spending_first_on() and not app_private.may_skip_spending(auth.uid())
     and exists (select 1 from public.pre_screenings p
                  where p.id = p_id and p.user_id is not null and p.team_decision is distinct from 'good'
                    and app_private.spending_state(p.user_id) ->> 'state' is distinct from 'seen') then
    raise exception 'spending account not seen' using errcode = 'P0001', hint = 'spending_locked';
  end if;$b$);
  if v_new = v_def then raise exception 'decide_pre_screening changed: the check is not there'; end if;
  execute v_new;
end;
$patch$;

/*
 * The stricter reading of the histories is in _shared/spendingAccount.ts. Who counted as seen before it and cannot borrow yet
 * is looked at once more (spending-sweep-15min, 5 a run). So: upload the functions first, then run this.
 */
update public.spending_seen s set checked_at = '2000-01-01'
  from public.users u
 where u.id = s.user_id and s.seen and u.loan_access_status::text = 'none' and app_private.newest_history_at(s.user_id) > now() - interval '55 days';
