-- Over $20: two months of GCash or bank history. $20 or less: one month (George, 2026-12-23: "bring it down to anything over 20").
--
-- Two months were only asked at $60 (income_doc_tiers), where payslips count too. Now the history itself is two months for
-- everybody over $20. The $60 rule stays as it is; a two-month history answers it.
--   What:  56 of the 62 days up to the newest day shown, in one kind of history. Several files count together (a month
--          each is fine), and so do the last two full monthly statements.
--   Signed a betting limit (20261223190000): from the same app and sent after their last loan, as before.
--   Setting: history_two_months = {"over": 20, "from": "<time>"}. Requests made before "from" are not asked again.
--   The amount: of their open request, or what is typed on the loan form (my_papers_for).
-- Undo: delete the setting. To take it out: the functions as they were before this file, drop the four new ones.

create or replace function app_private.history_two_months_rule(out over_usd numeric, out from_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
begin
  select (s.value::jsonb->>'over')::numeric, (s.value::jsonb->>'from')::timestamptz into over_usd, from_at
  from public.telegram_bot_settings s where s.key = 'history_two_months';
exception when others then
  raise warning 'history_two_months: %', sqlerrm;
  over_usd := null; from_at := null;
end;
$$;

create or replace function app_private.history_two_months(p_user uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce((select greatest(nullif(current_setting('moodeng.ask_usd', true), '')::numeric,
                           (select max(l.loan_amount) from public.loans l
                            where l.borrower_user_id = p_user and l.loan_status = 'Requested' and l.lender_user_id is null and l.funded_at is null
                              and not coalesce(l.is_test, false) and l.created_at > now() - interval '7 days' and l.created_at >= r.from_at)) > r.over_usd
                   from app_private.history_two_months_rule() r where r.from_at is not null), false);
$$;

-- Days shown, all files of one kind together: the 62 days up to the newest day shown. A history that ends before the end of
-- last month is too old: then the days are counted back from the day it was sent.
create or replace function app_private.history_days_together(p_user uuid) returns integer
language sql stable security definer set search_path to '' as $$
  with k as (select greatest(now() - interval '90 days', app_private.bet_fresh_since(p_user)) as since, app_private.bet_app(p_user) || '_history' as app),
  files as (
    select d.doc_type as kind, s.day_from, s.day_to, s.unseen, (d.created_at at time zone 'Asia/Manila')::date as sent
    from k, public.income_documents d cross join lateral app_private.paper_shown(d.extracted) s
    where d.user_id = p_user and d.status = 'done' and d.created_at >= k.since
      and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
      and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
      and coalesce(d.extracted->>'readable', 'true') <> 'false'
      and not app_private.paper_held(d.doc_checks, d.decision, d.decided_by)
    union all
    select c.s_type, s.day_from, s.day_to, s.unseen, (c.s_created at time zone 'Asia/Manila')::date
    from k, app_private.paper_link_scans(p_user) c cross join lateral app_private.paper_shown(c.s_extracted) s
    where c.s_created >= k.since and c.s_type in ('gcash_history', 'maya_history', 'bank_statement')
    union all
    select case when b.source_app in ('gcash', 'maya') then b.source_app || '_history' else 'bank_statement' end,
           b.date_from, b.date_to, to_jsonb(b)->'gaps'->'need', (b.submitted_at at time zone 'Asia/Manila')::date
    from k, public.borrower_statements b
    where b.user_id = p_user and b.status in ('complete', 'partial') and b.submitted_at >= k.since and coalesce(b.days_covered, 0) >= 28
      and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(to_jsonb(b)->'files') = 'array' then to_jsonb(b)->'files' else '[]'::jsonb end) f
                      where jsonb_typeof(f) = 'object' and app_private.paper_file_held(f->>'path'))),
  shown as (select f.kind, f.day_from, least(coalesce(f.day_to, f.sent), f.sent) as day_to, f.unseen, f.sent
            from files f, k where f.day_from is not null and (k.app is null or f.kind = k.app)),
  ends as (select s.kind, case when max(s.day_to) >= date_trunc('month', max(s.sent))::date - 1 then max(s.day_to) else max(s.sent) end as day from shown s group by s.kind),
  days as (
    select s.kind, count(distinct g.day)::int as n
    from shown s join ends e on e.kind = s.kind
    cross join lateral (select t::date as day from generate_series(greatest(s.day_from, e.day - 61, current_date - 119)::timestamp, least(s.day_to, e.day)::timestamp, interval '1 day') t) g
    where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(s.unseen) = 'array' then s.unseen else '[]'::jsonb end) u
                      where jsonb_typeof(u) = 'object'
                        and g.day between app_private.evidence_try_date(u->>'from') and app_private.evidence_try_date(u->>'to'))
    group by s.kind)
  select coalesce(max(n), 0) from days;
$$;

-- The loan form's list for the amount they typed.
create or replace function public.my_papers_for(p_reason text, p_amount numeric) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  v_out jsonb;
begin
  perform set_config('moodeng.ask_usd', coalesce(p_amount::text, ''), true);
  v_out := public.my_papers(p_reason);
  perform set_config('moodeng.ask_usd', '', true);
  return v_out;
end;
$$;

revoke all on function app_private.history_two_months_rule() from public, anon, authenticated;
revoke all on function app_private.history_two_months(uuid) from public, anon, authenticated;
revoke all on function app_private.history_days_together(uuid) from public, anon, authenticated;
revoke all on function public.my_papers_for(text, numeric) from public, anon;
grant execute on function public.my_papers_for(text, numeric) to authenticated, service_role;

do $do$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      -- A sign-up read has no dates, only how many days it shows.
      (1, 'app_private.papers_history_ok(uuid)', $o$begin
  return exists ($o$, $n$begin
  if app_private.history_two_months(p_user) then
    return app_private.history_days_together(p_user) >= 56
      or exists (select 1 from public.pre_screenings p
                 cross join lateral (select app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'gcash') as read) r
                 where p.user_id = p_user and p.created_at >= greatest(now() - interval '60 days', v_since) and r.read is not null
                   and app_private.evidence_read_days(r.read) >= 56 and not app_private.paper_file_held(r.read->>'path'));
  end if;
  return exists ($n$),
      (2, 'app_private.papers_check(uuid,text)', $o$'id', 'papers_history', 'label', 'One month of GCash or bank history',
    'hint', case app_private.bet_app(p_user) when 'gcash' then 'From the same GCash as last time: all of the last 30 days, with the dates showing'
                                             when 'maya' then 'From the same Maya as last time: all of the last 30 days, with the dates showing'
                                             else 'The last 30 days, or last month’s full statement, with the dates showing' end,$o$, $n$'id', 'papers_history',
    'label', case when app_private.history_two_months(p_user) then 'Two months of GCash or bank history' else 'One month of GCash or bank history' end,
    'from', case when app_private.history_two_months(p_user) then (now() at time zone 'Asia/Manila')::date - 61 end,
    'hint', case
      when app_private.history_two_months(p_user) then coalesce(
        'From the same ' || case app_private.bet_app(p_user) when 'gcash' then 'GCash' when 'maya' then 'Maya' end || ' as last time, from '
          || to_char((now() at time zone 'Asia/Manila')::date - 61, 'FMDD Mon') || ' to today',
        'From ' || to_char((now() at time zone 'Asia/Manila')::date - 61, 'FMDD Mon') || ' to today, or the last two months’ full statements')
      when app_private.bet_app(p_user) = 'gcash' then 'From the same GCash as last time: all of the last 30 days, with the dates showing'
      when app_private.bet_app(p_user) = 'maya' then 'From the same Maya as last time: all of the last 30 days, with the dates showing'
      else 'The last 30 days, or last month’s full statement, with the dates showing' end,$n$),
      (3, 'app_private.paper_states(uuid,text)', $o$          v_code := case when coalesce(v_days, 0) >= 28 then 'old_history' else 'short_history' end;$o$,
          $n$          v_code := case when coalesce(v_days, 0) >= 28 then 'old_history' else 'short_history' end;
          if app_private.history_two_months(p_user) then v_code := 'short_history'; v_days := app_private.history_days_together(p_user); end if;$n$),
      (4, 'app_private.paper_link_state(uuid,text,boolean)', $o$        if v_span is not null then
$o$, $n$        if v_span is not null and app_private.history_two_months(p_user) then
          return jsonb_build_object('state', 'not_enough', 'code', 'short_history', 'days', app_private.history_days_together(p_user), 'sent', f.sent);
        end if;
        if v_span is not null then
$n$),
      -- The request itself is not in the table yet when it is being made.
      (5, 'app_private.papers_recheck(loans)', $o$  perform set_config('moodeng.papers_recheck', p_loan.borrower_user_id::text, true);$o$,
          $n$  perform set_config('moodeng.papers_recheck', p_loan.borrower_user_id::text, true);
  perform set_config('moodeng.ask_usd', case when p_loan.created_at >= (select t.from_at from app_private.history_two_months_rule() t) then p_loan.loan_amount::text else '' end, true);$n$),
      (6, 'app_private.papers_recheck(loans)', $o$  perform set_config('moodeng.papers_recheck', '', true);$o$,
          $n$  perform set_config('moodeng.papers_recheck', '', true);
  perform set_config('moodeng.ask_usd', '', true);$n$),
      (7, 'public.admin_rules_map(uuid[])', $o$'proof_required', 'papers_rule',$o$, $n$'proof_required', 'papers_rule', 'history_two_months',$n$)
    ) t(n, fn, old, new) order by n
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception 'step %: % does not have the expected text once', r.n, r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $do$;
