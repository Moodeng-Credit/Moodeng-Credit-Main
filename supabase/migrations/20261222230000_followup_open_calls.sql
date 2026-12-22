-- /follow-up: "Save what happened" (2026-12-22). A call with no result saved never came back in the evening, and a
-- WhatsApp message sent right after the call hid it, because a card only knows its latest contact.
--
-- The board now also carries "open_calls": {row key: contact id} for the viewer's own calls today (Manila) that have
-- no result, unless they saved a result for that person on a later contact today. No table and no data changes.
--
--   app_private.followup_open_calls(me, at)
--   public.my_followup_board()   as in 20261221230000, plus "open_calls". The admin's read-only view does not need it.
--
-- Needs 20261221230000_followup_call_again.sql first. Re-running 20261220030000, 20261220150000 or 20261221230000
-- undoes it: run this one again after.
-- Rollback: re-run my_followup_board() from 20261221230000, then
--           drop function app_private.followup_open_calls(uuid, timestamptz);

create or replace function app_private.followup_open_calls(p_me uuid, p_at timestamptz default now())
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with mine as (
    select c.id, c.borrower_user_id as user_id, c.channel, c.result, c.created_at
    from app_private.followup_contacts c
    where c.helper_user_id = p_me and c.created_at <= p_at
      and c.created_at >= date_trunc('day', p_at at time zone 'Asia/Manila') at time zone 'Asia/Manila'
  ),
  -- Their newest call with no result.
  open_calls as (
    select distinct on (m.user_id) m.user_id, m.id
    from mine m
    where m.channel = 'call' and m.result is null
      and not exists (select 1 from mine x
                      where x.user_id = m.user_id and x.result is not null
                        and (x.created_at, x.id) > (m.created_at, m.id))
    order by m.user_id, m.created_at desc, m.id desc
  )
  select coalesce(jsonb_object_agg(md5(o.user_id::text || 'followup'), o.id), '{}'::jsonb) from open_calls o
$$;
revoke all on function app_private.followup_open_calls(uuid, timestamptz) from public, anon, authenticated;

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
         'open_calls', app_private.followup_open_calls(v_me));
end;
$$;
revoke all on function public.my_followup_board() from public, anon;
grant execute on function public.my_followup_board() to authenticated;
