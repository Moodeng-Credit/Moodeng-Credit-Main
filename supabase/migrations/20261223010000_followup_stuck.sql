-- /follow-up: hand people over after 3 days of no answer (George 2026-12-21: two calls a day for 3 days, then he
-- takes over, then one call a week).
--
-- The board now also carries "stuck": {row key: days with no answer}. Who is in it: "No answer" saved on 3 or more
-- Manila days (anyone's contacts, last 30 days) since they last answered (will pay, can't pay, talked), the newest one
-- less than 7 days ago. After 7 days they leave it, so the helper calls once more. No table and no data changes.
--
--   app_private.followup_stuck(at)
--   public.my_followup_board()          as in 20261222230000, plus "stuck"
--   public.admin_followup_board(text)   as in 20261221230000, plus "stuck"
--
-- Needs 20261222230000_followup_open_calls.sql first. Re-running 20261220030000, 20261220150000, 20261221230000 or
-- 20261222230000 undoes it: run this one again after.
-- Rollback: re-run my_followup_board() from 20261222230000 and admin_followup_board() from 20261221230000, then
--           drop function app_private.followup_stuck(timestamptz);

create or replace function app_private.followup_stuck(p_at timestamptz default now())
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with recent as (
    select c.borrower_user_id as user_id, c.result, c.created_at
    from app_private.followup_contacts c
    where c.created_at > p_at - interval '30 days' and c.created_at <= p_at and c.result is not null
  ),
  answered as (
    select r.user_id, max(r.created_at) as at from recent r
    where r.result in ('will_pay', 'cant_pay', 'talked') group by r.user_id
  ),
  missed as (
    select r.user_id, count(distinct (r.created_at at time zone 'Asia/Manila')::date) as days, max(r.created_at) as last_at
    from recent r
    left join answered a on a.user_id = r.user_id
    where r.result = 'no_answer' and (a.at is null or r.created_at > a.at)
    group by r.user_id
  )
  select coalesce(jsonb_object_agg(md5(m.user_id::text || 'followup'), m.days), '{}'::jsonb)
  from missed m
  where m.days >= 3 and m.last_at > p_at - interval '7 days'
$$;
revoke all on function app_private.followup_stuck(timestamptz) from public, anon, authenticated;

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
           case when exists (select 1 from app_private.followup_helpers h where h.user_id = v_me) then v_me end),
         'open_calls', app_private.followup_open_calls(v_me),
         'stuck', app_private.followup_stuck());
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
                          'call_again', app_private.followup_call_again(v_id),
                          'stuck', app_private.followup_stuck());
end;
$$;
revoke all on function public.admin_followup_board(text) from public, anon;
grant execute on function public.admin_followup_board(text) to authenticated;
