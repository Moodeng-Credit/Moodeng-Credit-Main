-- "How often are you paid?" on the payslips card (#2980): her tap is saved, so it is asked once on any phone (George, 2026-12-31).
--
-- 1) users.paid_often, paid_often_at. Columns of their own: save_pay_answers writes the whole of users.pay_answers each time and would
--    wipe it. Not payday_days either: that is their exact days, and dates of a loan are worked out from it. A tap decides no date.
-- 2) save_paid_often: their own answer only. "Not right? Change it" calls it again.
-- 3) how_paid: one more answer about their pay. The newest one wins, as before. "tap" = this one did.
-- 4) payslip_ask: "paid_tap" on the row then, so the card can offer to change it. Not when they tapped once a month and we hold a
--    payslip of half a month: the row then says what it says after the same answer at sign-up.
--
-- Nothing is sent. The live functions keep their text, with only the pieces below; it stops when one is not there. Safe to run again.
-- ROLLBACK: how_paid from 20261230230000 (drop it first), take paid_tap out of payslip_ask and still_needed, drop save_paid_often, then
-- the two columns.

set lock_timeout = '3s';
alter table public.users
  add column if not exists paid_often text check (paid_often in ('twice', 'month', 'week', 'day')),
  add column if not exists paid_often_at timestamptz;
comment on column public.users.paid_often is 'How often they are paid, tapped on the payslips card of the loan form (save_paid_often). Only for which payslips we ask: never for a date.';
comment on column public.users.paid_often_at is 'When they tapped it.';

create or replace function public.save_paid_often(p_paid text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if p_paid is null or p_paid not in ('twice', 'month', 'week', 'day') then
    return jsonb_build_object('ok', false, 'paid', (select u.paid_often from public.users u where u.id = v_uid));
  end if;
  update public.users u set paid_often = p_paid, paid_often_at = now() where u.id = v_uid;
  return jsonb_build_object('ok', found, 'paid', case when found then p_paid end);
end;
$$;
revoke all on function public.save_paid_often(text) from public, anon;
grant execute on function public.save_paid_often(text) to authenticated;

-- As 20261230230000, with the tap. One more value comes out of it, so it has to be made anew.
drop function if exists app_private.how_paid(uuid);
create function app_private.how_paid(p_user uuid, out answered boolean, out paid text, out calendar boolean, out tap boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with said as (
    select u.payday_days_at as at, null::text as word, u.payday_days::int[] as days, null::text as tapped from public.users u
     where u.id = p_user and cardinality(coalesce(u.payday_days, '{}')) between 1 and 2
    union all
    select coalesce(p.sent_at, p.created_at), w.word, null, null from public.pre_screenings p
     cross join lateral (select coalesce(p.intake ->> 'payday', p.draft_intake ->> 'payday',
        (select i.state -> 'facts' -> 'payday' ->> 'value' from public.intake_interviews i
          where i.pre_screening_id = p.id and i.state -> 'facts' -> 'payday' ->> 'status' = 'said' limit 1)) as word) w
     where p.user_id = p_user and w.word is not null
    union all
    select u.paid_often_at, null, null, u.paid_often from public.users u where u.id = p_user and u.paid_often is not null
  ), last as (select * from said s order by s.at desc nulls last limit 1),
  d as (select l.*, (select min(x) from unnest(l.days) x) as a, (select max(x) from unnest(l.days) x) as z, cardinality(l.days) as n from last l)
  select true,
         case when d.tapped is not null then d.tapped
              when d.n = 2 or d.word = 'd1530' then 'twice' when d.n = 1 or d.word = 'end' then 'month' when d.word = 'week' then 'week' when d.word = 'day' then 'day' end,
         coalesce(d.word in ('d1530', 'end') or (d.n = 2 and d.a between 14 and 16 and d.z >= 28) or (d.n = 1 and (d.a <= 10 or d.a >= 25)), false),
         d.tapped is not null
    from d
  union all select false, null, false, false where not exists (select 1 from last);
$$;
revoke all on function app_private.how_paid(uuid) from public, anon, authenticated;

do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('app_private.payslip_ask(uuid,boolean,date)', $o$  out := jsonb_build_object('paid', v_paid);
$o$, $n$  out := jsonb_build_object('paid', v_paid);
  -- 20261231020000: their tap on the card, which they can change there
  if h.tap and not (v_paid = 'month' and coalesce(v_len between 13 and 16, false)) then out := out || jsonb_build_object('paid_tap', true); end if;
$n$),
      ('app_private.still_needed(uuid)', $o$'want', x -> 'want')$o$, $n$'want', x -> 'want', 'paid_tap', x -> 'paid_tap')$n$)
    ) t(fn, old, new)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception '% does not have the expected text once', r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;
