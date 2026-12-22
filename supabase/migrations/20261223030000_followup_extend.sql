-- /follow-up: show the paid extension on the card (George 2026-12-22: "tell them about the extension program if they
-- need it"). The helper could not see who can still extend, or for how much.
--
-- The board now also carries "extend": {row key: {due_on, week: {days, fee, new_due_on, owed_after} | null, month}}.
-- Who is in it: people who can tap "Extend my due date" in the app right now, so nobody is promised a button they do
-- not have. The offer itself is app_private.paid_extension_offer (rules and fees live there, nothing is copied). The
-- app shows that card from 3 days before the due day (src/lib/reminderAnswers.ts inAnswerWindow), while the server
-- already allows it earlier: hence the 3 days here. Someone with two such loans gets the one due first.
-- No table and no data changes.
--
--   app_private.followup_extend(at)
--   public.my_followup_board()          as in 20261223010000, plus "extend"
--   public.admin_followup_board(text)   as in 20261223010000, plus "extend"
--
-- Needs 20261221220000_paid_extension.sql and 20261223010000_followup_stuck.sql first. Re-running 20261220030000,
-- 20261220150000, 20261221230000, 20261222230000 or 20261223010000 undoes it: run this one again after.
-- Rollback: re-run 20261223010000, then drop function app_private.followup_extend(timestamptz);

create or replace function app_private.followup_extend(p_at timestamptz default now())
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with offers as (
    select distinct on (l.borrower_user_id) l.borrower_user_id as user_id,
           app_private.paid_extension_offer(l.borrower_user_id, l.id) as o
    from public.loans l
    where l.loan_status::text = 'Lent' and l.repayment_status::text in ('Unpaid', 'Partial')
      -- The app reads the due day from its UTC date (daysToDueDay).
      and (l.due_date at time zone 'UTC')::date - (p_at at time zone 'Asia/Manila')::date between 0 and 3
      and app_private.paid_extension_on(l.borrower_user_id)
      -- The switch of the card that holds the button.
      and exists (select 1 from public.telegram_bot_settings s
                   where s.key = 'reminder_answers' and lower(btrim(s.value)) = 'on')
    order by l.borrower_user_id, l.due_date, l.id
  )
  select coalesce(jsonb_object_agg(md5(f.user_id::text || 'followup'), f.o - 'loan_id'), '{}'::jsonb)
  from offers f where f.o is not null
$$;
revoke all on function app_private.followup_extend(timestamptz) from public, anon, authenticated;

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
         'stuck', app_private.followup_stuck(),
         'extend', app_private.followup_extend());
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
                          'stuck', app_private.followup_stuck(),
                          'extend', app_private.followup_extend());
end;
$$;
revoke all on function public.admin_followup_board(text) from public, anon;
grant execute on function public.admin_followup_board(text) to authenticated;
