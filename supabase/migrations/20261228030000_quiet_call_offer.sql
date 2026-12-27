-- A call for people who sent most of their papers and then stop answering (George and his co-founder, 2026-12-28: "if people
-- have submitted most of the documents and have not replied within 12 hours, we push them with an offer of a call. When they
-- do the call, we tell them what documents they should submit that remain").
--
-- Part of the check on quiet applications (20261227160000). It is a yes for a CALL only, never for a loan: the papers are
-- still needed after it, and the loan has its own checks.
--
-- 1. public.quiet_call_ready(users)   who may get it, with the papers still missing. Only before our yes or no, with the
--                                     interview sent, a pay paper or a money history here, and one or two papers missing.
--                                     Anything a person must look at first (who they are, their job, betting, their loans,
--                                     weak answers, a hold for one home) = not by itself: the team decides, as before.
-- 2. public.quiet_call_claim          one message per person, like quiet_claim, and the yes for a call in the same step:
--                                     without it the booking page refuses them.
-- 3. public.quiet_call_sent           which way it went. The booking reminder (bookCallNudge.ts) then waits a day.
-- When, the words and the sending: _shared/quietCheck.ts and quietCheckRun.ts.
--
-- Switch: telegram_bot_settings.quiet_call_offer = 'on'. No row = off, and this file does not turn it on.
-- ROLLBACK: drop function public.quiet_call_sent(uuid, text[]); drop function public.quiet_call_claim(uuid, timestamptz, text, text);
--   drop function public.quiet_call_ready(uuid[], boolean); delete from public.telegram_bot_settings where key = 'quiet_call_offer';

alter table public.quiet_steps drop constraint if exists quiet_steps_kind_check;
alter table public.quiet_steps add constraint quiet_steps_kind_check check (kind in ('ask', 'call', 'warn', 'pause', 'lost'));

-- p_look = a dry look, also while the switch is off.
create or replace function public.quiet_call_ready(p_users uuid[], p_look boolean default false)
returns table (user_id uuid, pre_screening_id uuid, missing text[])
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  v_id uuid;
  s public.pre_screenings;
  c jsonb;
begin
  if not coalesce(p_look, false) and not exists (select 1 from public.telegram_bot_settings t where t.key = 'quiet_call_offer' and t.value = 'on') then return; end if;
  foreach v_id in array coalesce(p_users, '{}'::uuid[]) loop
    -- Their newest one that was sent, as the booking page reads it.
    select * into s from public.pre_screenings p where p.user_id = v_id order by (p.status <> 'open') desc, p.created_at desc limit 1;
    continue when not found or s.status = 'open' or s.graded_at is null or s.team_decision is not null;
    continue when not exists (select 1 from public.users u where u.id = v_id and u.loan_access_status::text = 'none' and u.prescreen_path
                                and u.blocked_for_good_at is null and coalesce(u.market, 'PH') = 'PH');
    continue when exists (select 1 from public.linked_account_alerts a where a.user_id = v_id and a.hold_at is not null and a.hold_released_at is null);
    continue when exists (select 1 from public.quiet_steps q where q.user_id = v_id and q.kind = 'call' and (q.ways is null or cardinality(q.ways) > 0));
    c := app_private.person_checklist(v_id);
    continue when c is null or coalesce(jsonb_array_length(c -> 'missing'), 0) not between 1 and 2;
    -- One of the two that show their money is here.
    continue when not exists (select 1 from jsonb_array_elements(c -> 'lines') l where l ->> 'key' in ('pay', 'history') and l ->> 'state' = 'done');
    -- A person looks first.
    continue when exists (select 1 from jsonb_array_elements(c -> 'lines') l where l ->> 'state' = 'person');
    user_id := v_id;
    pre_screening_id := s.id;
    missing := array(select jsonb_array_elements_text(c -> 'missing'));
    return next;
  end loop;
end;
$function$;
revoke all on function public.quiet_call_ready(uuid[], boolean) from public, anon, authenticated;
grant execute on function public.quiet_call_ready(uuid[], boolean) to service_role;
comment on function public.quiet_call_ready(uuid[], boolean) is 'Most papers are in and nothing needs a person first: may be offered a call when quiet. Service role only.';

create or replace function public.quiet_call_claim(p_user uuid, p_act timestamptz, p_step text, p_body text)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  r record;
  v_id uuid;
begin
  if coalesce((select auth.role()), '') <> 'service_role' then raise exception 'Service role only' using errcode = '42501'; end if;
  if not exists (select 1 from public.telegram_bot_settings t where t.key = 'quiet_call_offer' and t.value = 'on') then return null; end if;
  -- The lock of quiet_claim, taken first: what is read here still holds when it is written.
  perform pg_advisory_xact_lock(hashtextextended('person_update:' || p_user::text, 0));
  select * into r from public.quiet_call_ready(array[p_user]);
  if not found then return null; end if;
  v_id := public.quiet_claim(p_user, 'call', p_act, p_step, p_body, null);
  if v_id is null then return null; end if;
  -- "auto": the checklist and the loan checks never read it as a person's yes.
  update public.pre_screenings p
     set team_decision = 'good', team_decided_by = 'auto: call offered, papers still missing', team_decided_at = now()
   where p.id = r.pre_screening_id and p.team_decision is null;
  -- Somebody of the team decided in this very moment: nothing goes out, and nothing is written.
  if not found then raise exception 'decided meanwhile' using errcode = '40001'; end if;
  return v_id;
end;
$function$;
revoke all on function public.quiet_call_claim(uuid, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.quiet_call_claim(uuid, timestamptz, text, text) to service_role;

create or replace function public.quiet_call_sent(p_id uuid, p_ways text[])
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.quiet_sent(p_id, p_ways);
  -- It counts as the first booking reminder, so the next one is a day away. It reached nobody = the reminders go on as usual.
  if cardinality(p_ways) > 0 then
    update public.pre_screenings p set book_nudges = 1, book_nudged_at = now()
      from public.quiet_steps q
     where q.id = p_id and q.kind = 'call' and p.user_id = q.user_id and p.team_decision = 'good'
       and p.team_decided_by = 'auto: call offered, papers still missing' and coalesce(p.book_nudges, 0) = 0;
  end if;
end;
$function$;
revoke all on function public.quiet_call_sent(uuid, text[]) from public, anon, authenticated;
grant execute on function public.quiet_call_sent(uuid, text[]) to service_role;
