-- Whose betting is it (20261227030000), after the first live run:
-- 1. People whose history shows a betting name are looked at also when no check marked them: a check that failed leaves no mark.
-- 2. When a newer read finds nothing they told us, the older line leaves the team's note.
create or replace function app_private.bet_whose_people()
returns table (user_id uuid, news_at timestamptz)
language sql
stable security definer
set search_path to ''
as $function$
  with bets as (
    select r.user_id from public.proof_requests r
    where jsonb_typeof(r.bet_find -> 'names') = 'array' and jsonb_array_length(r.bet_find -> 'names') > 0
    union select b.user_id from public.borrower_statements b where cardinality(coalesce(b.bet_names, '{}'::text[])) > 0
    union select d.user_id from public.income_documents d where d.flags @> '[{"code": "gambling"}]'::jsonb
    union select p.user_id from public.pre_screenings p
    where p.user_id is not null and (coalesce(p.auto_check ->> 'flags', '') like '%🎰%'
      or case when jsonb_typeof(p.grade -> 'gambling' -> 'count') = 'number' then (p.grade -> 'gambling' ->> 'count')::numeric > 0 else false end)
    union select g.user_id from public.betting_goals g where g.matter in ('agent', 'bets', 'history')
    -- The lines of a history themselves, by our list of betting names: a check that failed leaves no mark (2026-12-27).
    union select d.user_id from (
      select s.user_id, s.extracted, s.created_at from public.document_scans s
      union all select i.user_id, i.extracted, i.created_at from public.income_documents i where i.status = 'done') d
    cross join (select '\m(' || string_agg(regexp_replace(btrim(n.name), '([^[:alnum:] ])', '\\\1', 'g'), '|') || ')\M' as names
                from public.telegram_bot_settings t
                cross join lateral jsonb_array_elements_text(case when jsonb_typeof(t.value::jsonb) = 'array' then t.value::jsonb else '[]'::jsonb end) n(name)
                where t.key = 'gambling_merchants' and btrim(n.name) <> '') g
    where d.user_id is not null and d.created_at > now() - interval '120 days' and (d.extracted -> 'transactions')::text ~* g.names
    union select w.user_id from public.bet_whose w
  )
  select u.id,
         greatest(
           (select max(m.last_seen_at) from public.messenger_contacts m where m.user_id = u.id),
           (select max(greatest(r.submitted_at, app_private.stage_ts(r.ai_ask ->> 'done_at'))) from public.proof_requests r where r.user_id = u.id),
           (select max(s.created_at) from public.document_scans s where s.user_id = u.id),
           (select max(i.created_at) from public.income_documents i where i.user_id = u.id and i.status = 'done'),
           (select max(p.graded_at) from public.pre_screenings p where p.user_id = u.id))
  from bets b
  join public.users u on u.id = b.user_id and not coalesce(u.is_test, false) and coalesce(u.market, 'PH') <> 'ID';
$function$;

create or replace function public.bet_whose_save(p_user uuid, p_facts jsonb, p_whose jsonb, p_seen text, p_read_to timestamptz, p_note text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_note uuid;
  v_line jsonb := jsonb_build_object('key', 'whose', 'text', left(btrim(p_note), 900));
begin
  perform pg_advisory_xact_lock(hashtextextended('chat_answers:' || p_user::text, 0));
  insert into public.bet_whose as w (user_id, facts, whose, seen, read_to, read_at) values (p_user, p_facts, p_whose, p_seen, p_read_to, now())
  on conflict (user_id) do update set facts = excluded.facts, whose = excluded.whose, seen = excluded.seen, read_at = now(),
    read_to = greatest(w.read_to, excluded.read_to), tries = 0, retry_at = null, updated_at = now();

  -- Nothing they told us counts any more: an older line would say something else than the page.
  if btrim(coalesce(p_note, '')) = '' then
    delete from public.team_notes t where t.user_id = p_user and t.source = 'chat' and t.done_at is null
      and jsonb_array_length(t.lines) = 1 and t.lines @> '[{"key": "whose"}]'::jsonb;
    update public.team_notes t
    set lines = (select coalesce(jsonb_agg(l.e order by l.n), '[]'::jsonb)
                 from jsonb_array_elements(t.lines) with ordinality l(e, n) where l.e ->> 'key' is distinct from 'whose')
    where t.user_id = p_user and t.source = 'chat' and t.done_at is null and t.lines @> '[{"key": "whose"}]'::jsonb;
    return;
  end if;
  if exists (select 1 from public.team_notes t cross join lateral jsonb_array_elements(t.lines) l
             where t.user_id = p_user and t.source = 'chat' and l ->> 'key' = 'whose' and l ->> 'text' = v_line ->> 'text') then return; end if;
  update public.team_notes t
  set lines = (select coalesce(jsonb_agg(case when l.e ->> 'key' = 'whose' then v_line else l.e end order by l.n), '[]'::jsonb)
               from jsonb_array_elements(t.lines) with ordinality l(e, n))
  where t.id = (select x.id from public.team_notes x where x.user_id = p_user and x.source = 'chat' and x.done_at is null
                and x.lines @> '[{"key": "whose"}]'::jsonb order by x.created_at desc limit 1)
  returning t.id into v_note;
  if v_note is not null then return; end if;
  select t.id into v_note from public.team_notes t
  where t.user_id = p_user and t.source = 'chat' and t.done_at is null and t.created_at > now() - interval '24 hours'
    and jsonb_array_length(t.lines) < 30
  order by t.created_at desc limit 1;
  if v_note is not null then
    update public.team_notes t set lines = t.lines || v_line where t.id = v_note;
  else
    insert into public.team_notes (user_id, source, lines) values (p_user, 'chat', jsonb_build_array(v_line));
  end if;
end;
$function$;
