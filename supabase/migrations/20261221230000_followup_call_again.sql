-- /follow-up: "Call again this evening" (George 2026-12-21: two calls a day, morning and evening, for 3 days).
--
-- The board now also carries "call_again": the row keys of people whose call was missed earlier today and who should
-- get one more call at 5 to 7 PM (Manila). No table and no data changes; pay is not touched.
--
--   app_private.followup_call_again(helper, at)   helper null = a missed call by anyone (the admin's own page)
--     on the list:  "No answer" today on a contact made before 3 PM, on Overdue or Due soon
--     off the list: a call since 3 PM today by anyone (that was the second call); anyone got an answer today
--                   (will pay, can't pay, talked) or found a wrong number; or no answer on more than 3 days
--                   since they last answered (last 14 days): she then hands them to the team.
--   public.my_followup_board(), public.admin_followup_board(text)   as in 20261220150000, plus "call_again".
--
-- Needs 20261220150000_followup_contract.sql first. Run alone, stop here. Re-running 20261220030000 or
-- 20261220150000 undoes it: run this one again after.
-- Rollback: re-run the two functions from 20261220150000_followup_contract.sql, then
--           drop function app_private.followup_call_again(uuid, timestamptz);

create or replace function app_private.followup_call_again(p_helper uuid, p_at timestamptz default now())
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with recent as (
    select c.borrower_user_id as user_id, c.helper_user_id, c.channel, c.list, c.result, c.created_at,
           (c.created_at at time zone 'Asia/Manila') as local_at,
           (c.created_at at time zone 'Asia/Manila')::date = (p_at at time zone 'Asia/Manila')::date as today
    from app_private.followup_contacts c
    where c.created_at > p_at - interval '14 days' and c.created_at <= p_at
  ),
  missed as (
    select distinct r.user_id
    from recent r
    where r.today and r.result = 'no_answer' and r.list in ('overdue', 'soon')
      and r.local_at::time < time '15:00'
      and (p_helper is null or r.helper_user_id = p_helper)
  )
  select coalesce(jsonb_agg(md5(m.user_id::text || 'followup') order by m.user_id), '[]'::jsonb)
  from missed m
  where not exists (
      select 1 from recent r
      where r.user_id = m.user_id and r.today
        and (r.result in ('will_pay', 'cant_pay', 'talked', 'wrong_number')
             or (r.local_at::time >= time '15:00' and (r.channel = 'call' or r.result = 'no_answer'))))
    and (
      select count(distinct r.local_at::date) from recent r
      where r.user_id = m.user_id and r.result = 'no_answer'
        and r.created_at > coalesce((select max(a.created_at) from recent a
                                     where a.user_id = m.user_id and a.result in ('will_pay', 'cant_pay', 'talked')),
                                    '-infinity'::timestamptz)
    ) <= 3
$$;
revoke all on function app_private.followup_call_again(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.my_followup_board()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_contract jsonb;
begin
  if v_me is null
     or not (exists (select 1 from app_private.followup_helpers h where h.user_id = v_me)
             or app_private.is_moodeng_admin()) then
    return jsonb_build_object('allowed', false);
  end if;
  v_contract := app_private.followup_contract_for(v_me);
  if (v_contract->>'enabled')::boolean and not (v_contract->>'signed')::boolean then
    return jsonb_build_object('allowed', true, 'contract_needed', true, 'contract', v_contract);
  end if;
  -- An admin with no helper row sees everyone's contacts on this page, so a missed call by anyone counts.
  return app_private.followup_board_for(v_me)
    || jsonb_build_object('allowed', true, 'contract', v_contract,
         'call_again', app_private.followup_call_again(
           case when exists (select 1 from app_private.followup_helpers h where h.user_id = v_me) then v_me end));
end;
$$;
revoke all on function public.my_followup_board() from public, anon;
grant execute on function public.my_followup_board() to authenticated;

create or replace function public.admin_followup_board(p_who text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_who text := lower(trim(both from ltrim(trim(coalesce(p_who, '')), '@')));
  v_id uuid;
  v_username text;
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if v_who ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id, username into v_id, v_username from public.users where id = v_who::uuid;
  else
    select id, username into v_id, v_username from public.users where lower(username) = v_who order by created_at limit 1;
  end if;
  if v_id is null then
    raise exception 'No user found for %', p_who using errcode = 'P0002';
  end if;
  if not exists (select 1 from app_private.followup_helpers h where h.user_id = v_id) then
    raise exception '% is not a follow-up helper', p_who using errcode = 'P0002';
  end if;
  return app_private.followup_board_for(v_id)
    || jsonb_build_object('allowed', true, 'viewing', coalesce(nullif(trim(v_username), ''), v_who),
                          'contract', app_private.followup_contract_for(v_id),
                          'call_again', app_private.followup_call_again(v_id));
end;
$$;
revoke all on function public.admin_followup_board(text) from public, anon;
grant execute on function public.admin_followup_board(text) to authenticated;
