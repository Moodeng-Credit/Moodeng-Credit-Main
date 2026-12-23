-- The loan form explains the two months (George, 2026-12-23: "make sure the ui is good for it, clearly explains it").
--
-- 1. my_papers_for also says which days we have seen, so the form can name the days still missing ("Now add 23 Oct to
--    22 Nov") and draw them; and whether an amount over the line would need more from them, so the amount field can say it
--    before they fill in the rest.
-- 2. A send takes 10 files, not 6: two months of GCash is more than 6 screenshots, and the loan form dropped the rest
--    without a word. Each photo is read by itself, so more photos read the same way.
-- Which days count, and when two months are done, is not changed: history_days_together counts the same list.
-- Undo: my_papers_for and history_days_together from 20261223200000, "between 1 and 6" in submit_income_document,
-- drop history_days_list and history_two_months_seen.

-- Every day shown, per kind of history: the 62 days up to the newest day shown (`until`), all files together.
create or replace function app_private.history_days_list(p_user uuid) returns table(kind text, until date, day date)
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
  ends as (select s.kind, case when max(s.day_to) >= date_trunc('month', max(s.sent))::date - 1 then max(s.day_to) else max(s.sent) end as day from shown s group by s.kind)
  select distinct s.kind, e.day, g.day
  from shown s join ends e on e.kind = s.kind
  cross join lateral (select t::date as day from generate_series(greatest(s.day_from, e.day - 61, current_date - 119)::timestamp, least(s.day_to, e.day)::timestamp, interval '1 day') t) g
  where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(s.unseen) = 'array' then s.unseen else '[]'::jsonb end) u
                    where jsonb_typeof(u) = 'object'
                      and g.day between app_private.evidence_try_date(u->>'from') and app_private.evidence_try_date(u->>'to'));
$$;

create or replace function app_private.history_days_together(p_user uuid) returns integer
language sql stable security definer set search_path to '' as $$
  select coalesce(max(n), 0)::int from (select count(*) as n from app_private.history_days_list(p_user) group by kind) x;
$$;

-- What we have of the two months, in the kind of history that shows the most days: {"from", "to", "seen": [{"from","to"}]}.
-- Null = no day seen yet. Dates only.
create or replace function app_private.history_two_months_seen(p_user uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  with l as materialized (select * from app_private.history_days_list(p_user)),
  best as (select l.kind, l.until from l group by l.kind, l.until order by count(*) desc, l.until desc, l.kind limit 1),
  runs as (select min(x.day) as a, max(x.day) as z
           from (select l.day, l.day - (row_number() over (order by l.day))::int as run from l join best b on b.kind = l.kind) x group by x.run)
  select jsonb_build_object('from', b.until - 61, 'to', b.until,
                            'seen', (select jsonb_agg(jsonb_build_object('from', r.a, 'to', r.z) order by r.a) from runs r))
  from best b;
$$;

create or replace function public.my_papers_for(p_reason text, p_amount numeric) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  v_out jsonb;
  v_uid uuid := auth.uid();
  v_over numeric;
  v_seen jsonb;
begin
  perform set_config('moodeng.ask_usd', coalesce(p_amount::text, ''), true);
  v_out := public.my_papers(p_reason);
  -- Extra words for the screen only: a failure here never takes the list away.
  begin
    if v_uid is not null and jsonb_typeof(v_out->'papers') = 'array' then
      if app_private.history_two_months(v_uid) then
        v_seen := app_private.history_two_months_seen(v_uid);
        if v_seen is not null then
          v_out := jsonb_set(v_out, '{papers}', (
            select jsonb_agg(case when p->>'id' = 'papers_history' and p->>'state' is distinct from 'done'
                                  then p || jsonb_build_object('window', v_seen) else p end order by i)
            from jsonb_array_elements(v_out->'papers') with ordinality t(p, i)));
        end if;
      end if;
      select r.over_usd into v_over from app_private.history_two_months_rule() r where r.from_at is not null;
      if v_over is not null and exists (select 1 from jsonb_array_elements(v_out->'papers') p where p->>'id' = 'papers_history') then
        perform set_config('moodeng.ask_usd', (v_over + 1)::text, true);
        v_out := v_out || jsonb_build_object('two_months', jsonb_build_object('over', v_over, 'have', app_private.papers_history_ok(v_uid)));
      end if;
    end if;
  exception when others then
    raise warning 'my_papers_for: %', sqlerrm;
  end;
  perform set_config('moodeng.ask_usd', '', true);
  return v_out;
end;
$$;

revoke all on function app_private.history_days_list(uuid) from public, anon, authenticated;
revoke all on function app_private.history_days_together(uuid) from public, anon, authenticated;
revoke all on function app_private.history_two_months_seen(uuid) from public, anon, authenticated;
revoke all on function public.my_papers_for(text, numeric) from public, anon;
grant execute on function public.my_papers_for(text, numeric) to authenticated, service_role;

do $do$
declare
  v_def text := pg_get_functiondef('public.submit_income_document(jsonb,text,numeric,numeric)'::regprocedure);
  v_old text := $o$jsonb_array_length(p_files) not between 1 and 6 then
    raise exception 'send 1 to 6 files';$o$;
  v_new text := $n$jsonb_array_length(p_files) not between 1 and 10 then
    raise exception 'send 1 to 10 files';$n$;
begin
  if position(v_new in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'submit_income_document does not have the expected text'; end if;
  execute replace(v_def, v_old, v_new);
end $do$;
