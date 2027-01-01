-- Half a month of payslips (George, 2026-12-30: "people get paid half half usually, but you need to ask them beforehand").
--
-- A) paper_slips_full: a payslip sent on a link keeps counting after the app itself asked again (paper_link_scans_days, 20261230220000).
--    After a person's "ask again" it stays out, as today.
-- B) The row "Payslips for the whole month" says how they are paid ("paid") and which payslips to send ("want"), so the app can ask for
--    both halves before they send one. It only tells the app what to say: what counts as enough is not changed.
--    There is no month on the calendar in the rule (payslipMonth.ts payMonth, paper_slips_full): the newest payslips, one right after
--    the other, until they cover 27 days. So "want" is the newest two halves, or the newest month, whose payslips must be out by now,
--    and next to a payslip we hold it goes by that payslip's own days, as the words after a send do (payslipMonth.ts halfAskOf).
--    Not sure = no key.
--
-- Nothing is sent. The live functions keep their text, with only the pieces below; it stops when one is not there. Safe to run again.
-- ROLLBACK: paper_link_scans for paper_link_scans_days in paper_slips_full, take payslip_ask out of paper_states and "paid", "want" out of
-- still_needed, drop payslip_ask, payslips_held, how_paid and half_month_away.

-- Half a month after (1) or before (-1) a day: the 26th and the 11th, the 16th and the 1st. As halfAway in payslipMonth.ts.
create or replace function app_private.half_month_away(p_day date, p_dir int)
returns date
language sql
immutable
set search_path = ''
as $$
  select m.first + (least(case when m.d > 15 then m.d - 15 else m.d + 15 end, extract(day from m.first + interval '1 month' - interval '1 day')::int) - 1)
    from (select x.d, (date_trunc('month', p_day::timestamp) + make_interval(months => case when p_dir < 0 and x.d <= 15 then -1 when p_dir > 0 and x.d > 15 then 1 else 0 end))::date as first
            from (select extract(day from p_day)::int as d) x) m;
$$;

-- What they said about their payday last: their exact days (the loan form), or the sign-up card, or the interview when the card was
-- not answered. "calendar" = the answer goes with halves from the 1st and the 16th, or with months from the 1st.
create or replace function app_private.how_paid(p_user uuid, out answered boolean, out paid text, out calendar boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with said as (
    select u.payday_days_at as at, null::text as word, u.payday_days::int[] as days from public.users u
     where u.id = p_user and cardinality(coalesce(u.payday_days, '{}')) between 1 and 2
    union all
    select coalesce(p.sent_at, p.created_at), w.word, null from public.pre_screenings p
     cross join lateral (select coalesce(p.intake ->> 'payday', p.draft_intake ->> 'payday',
        (select i.state -> 'facts' -> 'payday' ->> 'value' from public.intake_interviews i
          where i.pre_screening_id = p.id and i.state -> 'facts' -> 'payday' ->> 'status' = 'said' limit 1)) as word) w
     where p.user_id = p_user and w.word is not null
  ), last as (select * from said s order by s.at desc nulls last limit 1),
  d as (select l.*, (select min(x) from unnest(l.days) x) as a, (select max(x) from unnest(l.days) x) as z, cardinality(l.days) as n from last l)
  select true,
         case when d.n = 2 or d.word = 'd1530' then 'twice' when d.n = 1 or d.word = 'end' then 'month' when d.word = 'week' then 'week' when d.word = 'day' then 'day' end,
         coalesce(d.word in ('d1530', 'end') or (d.n = 2 and d.a between 14 and 16 and d.z >= 28) or (d.n = 1 and (d.a <= 10 or d.a >= 25)), false)
    from d
  union all select false, null, false where not exists (select 1 from last);
$$;

-- Every payslip of theirs that we hold, whatever door it came by: the papers paper_slips_full counts, and the sign-up's.
create or replace function app_private.payslips_held(p_user uuid)
returns table (day_from date, day_to date, frequency text, sent timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with docs as (
    select s.s_extracted as x, s.s_created as at from app_private.paper_link_scans_days(p_user) s where s.s_type = 'payslip'
    union all
    select i.extracted, i.created_at from public.income_documents i
     where i.user_id = p_user and i.status = 'done' and i.doc_type = 'payslip' and i.created_at >= now() - interval '90 days'
       and coalesce(i.decision, '') <> 'declined' and i.verdict is distinct from 'resend'
       and coalesce(i.extracted->>'readable', 'true') <> 'false'
       and not app_private.paper_held(i.doc_checks, i.decision, i.decided_by)
    union all
    select jsonb_build_object('slips', p.payslip_month -> 'slips'), coalesce(p.sent_at, p.created_at) from public.pre_screenings p
     where p.user_id = p_user and p.created_at >= now() - interval '90 days' and p.payslip_month ->> 'agreed' = 'true'
       and p.team_decision is distinct from 'not_fit' and p.team_rejected_at is null
  )
  select app_private.evidence_try_date(sl ->> 'period_start'), app_private.evidence_try_date(sl ->> 'period_end'), sl ->> 'frequency', d.at
    from docs d
   cross join lateral jsonb_array_elements(case when jsonb_typeof(d.x -> 'slips') = 'array' and jsonb_array_length(d.x -> 'slips') > 0 then d.x -> 'slips'
                                                when d.x ? 'period_end' or d.x ? 'payslip' then jsonb_build_array(d.x) else '[]'::jsonb end) sl
   where jsonb_typeof(sl) = 'object';
$$;

-- {"paid": "twice" | "month" | "week" | "day", "want": [{"from", "to", "have": true}, …]}, the newest first. Fixed words and dates only.
-- Any problem = {}: the row then says what it says today.
create or replace function app_private.payslip_ask(p_user uuid, p_done boolean default false, p_today date default (now() at time zone 'Asia/Manila')::date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  h record;
  n record;
  v_paid text;
  v_len int;
  v_a date; v_b date;     -- the newer payslip to send
  v_c date; v_d date;     -- the one right before it
  v_first date := date_trunc('month', p_today::timestamp)::date;
  v_out date := p_today - 10;   -- a payslip is out ten days after its last day (payslipMonth.ts PAID_WITHIN)
  v_undated boolean;
  out jsonb := '{}'::jsonb;
begin
  select * into h from app_private.how_paid(p_user);
  select s.*, s.day_to - s.day_from + 1 as len into n from app_private.payslips_held(p_user) s
   where s.day_from < s.day_to and s.day_to <= p_today + 31 order by s.day_to desc, s.day_from desc limit 1;
  v_len := n.len;
  v_paid := h.paid;
  if not h.answered then
    v_paid := case when v_len between 13 and 16 then 'twice' when v_len between 27 and 31 then 'month' when v_len between 6 and 8 then 'week' end;
    -- no two days on it, but it prints how often
    if v_len is null then
      select case s.frequency when 'semi_monthly' then 'twice' when 'biweekly' then 'twice' when 'monthly' then 'month' when 'weekly' then 'week' end into v_paid
        from app_private.payslips_held(p_user) s order by s.sent desc limit 1;
    end if;
  end if;
  if v_paid is null then return out; end if;
  out := jsonb_build_object('paid', v_paid);
  if p_done or v_paid not in ('twice', 'month') then return out; end if;

  -- One we hold without its days: we can't say which one is missing.
  select coalesce(bool_or(s.day_from is null or s.day_to is null), false) into v_undated from app_private.payslips_held(p_user) s where s.sent > now() - interval '45 days';
  if v_undated then return out; end if;

  if v_len is not null and n.day_to >= p_today - 45 then
    -- Next to the newest one we hold: the half after it when that is out, else the half before it.
    if v_paid <> 'twice' or v_len not between 13 and 16 then return out; end if;
    v_a := n.day_to + 1;
    v_b := case when v_len = 14 then n.day_to + 14 else app_private.half_month_away(v_a, 1) - 1 end;
    v_c := n.day_from; v_d := n.day_to;
    if v_b > v_out then
      v_a := n.day_from; v_b := n.day_to;
      v_d := n.day_from - 1;
      v_c := case when v_len = 14 then n.day_from - 14 else app_private.half_month_away(n.day_from, -1) end;
    end if;
  elsif not h.answered or not h.calendar or (v_len is not null and extract(day from n.day_from) not in (1, 16)) then
    -- Their payslips may run from another day (the 11th to the 25th): not named.
    return out;
  elsif v_paid = 'month' then
    v_b := case when v_first - 1 <= v_out then v_first - 1 else (v_first - interval '1 month')::date - 1 end;
    v_a := date_trunc('month', v_b::timestamp)::date;
  else
    v_b := case when v_first + 14 <= v_out then v_first + 14 when v_first - 1 <= v_out then v_first - 1 else (v_first - interval '1 month')::date + 14 end;
    v_a := case when extract(day from v_b) = 15 then v_b - 14 else date_trunc('month', v_b::timestamp)::date + 15 end;
    v_d := v_a - 1;
    v_c := app_private.half_month_away(v_a, -1);
  end if;

  select out || case when bool_or(not w.held) and not bool_or(w.crossed) then jsonb_build_object('want',
           jsonb_agg(jsonb_build_object('from', w.a, 'to', w.z) || case when w.held then '{"have": true}'::jsonb else '{}'::jsonb end order by w.a desc)) else '{}'::jsonb end
    into out
    from (select x.a, x.z, exists (select 1 from app_private.payslips_held(p_user) s where s.day_from = x.a and s.day_to = x.z) as held,
                 -- another payslip of theirs runs over these days: they are not paid in these halves
                 exists (select 1 from app_private.payslips_held(p_user) s where s.day_from <= x.z and s.day_to >= x.a and (s.day_from, s.day_to) is distinct from (x.a, x.z)) as crossed
            from (values (v_a, v_b), (v_c, v_d)) x(a, z) where x.a is not null) w;
  return out;
exception when others then
  raise warning 'payslip_ask(%): %', p_user, sqlstate;
  return '{}'::jsonb;
end;
$$;

revoke all on function app_private.half_month_away(date, int), app_private.how_paid(uuid), app_private.payslips_held(uuid), app_private.payslip_ask(uuid, boolean, date)
  from public, anon, authenticated;

do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('app_private.paper_slips_full(uuid)', 'app_private.paper_link_scans(p_user)', 'app_private.paper_link_scans_days(p_user)', 2),
      ('app_private.paper_states(uuid,text)', $o$then 'offer' else v_none end)));$o$,
       $n$then 'offer' else v_none end))
      -- 20261230230000: how they are paid and which payslips to send, for the words before they send any
      || case when x->>'id' = 'papers_payslips' and x->>'label' = 'Payslips for the whole month' then app_private.payslip_ask(p_user, v_state = 'done') else '{}'::jsonb end);$n$, 1),
      ('app_private.still_needed(uuid)', $o$'saw', x -> 'saw')$o$, $n$'saw', x -> 'saw', 'paid', x -> 'paid', 'want', x -> 'want')$n$, 1)
    ) t(fn, old, new, n)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> r.n * length(r.old) then raise exception '% does not have the expected text % time(s)', r.fn, r.n; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;
