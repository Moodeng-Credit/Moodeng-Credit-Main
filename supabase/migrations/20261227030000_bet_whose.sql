-- Whose betting is it (George 2026-12-26: "figure out the difference between gambling addiction and someone who is a
-- gambling agent... or someone claims it's their partner"). The rules are in supabase/functions/_shared/betWhose.ts, run by
-- messenger-stuck-alerts with { bet_whose: true }, and right before the betting posts go out.
--
-- 1) public.bet_whose: one row per person with betting in their papers or answers. Only admins can read it.
-- 2) bet_whose_due / bet_whose_load / bet_whose_save / bet_whose_failed: for the server only.
-- 3) A job every 5 minutes that calls the function only when somebody with betting wrote or sent something new. Also
--    somebody we said no to: people explain afterwards.
-- Nobody is approved, turned down, held or written to by any of this.
--
-- Switch: telegram_bot_settings.bet_whose_since = the time to start from (nothing older starts a read). No row, or a value
-- that is not a time = off, in the posts too.
-- ROLLBACK: select cron.unschedule('bet-whose-5min'); delete the setting; drop the functions below and public.bet_whose.

create table if not exists public.bet_whose (
  user_id uuid primary key references public.users (id) on delete cascade,
  -- what the history shows, counted by code (betWhose.ts BetFacts)
  facts jsonb,
  -- what it looks like, their words, what does not fit, what would settle it (betWhose.ts Whose)
  whose jsonb,
  -- the facts and words it was read from: the same = not read again
  seen text,
  -- everything they wrote or sent up to here was looked at
  read_to timestamptz,
  read_at timestamptz,
  tries integer not null default 0,
  retry_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.bet_whose enable row level security;
revoke all on public.bet_whose from public, anon, authenticated;
grant select, insert, update, delete on public.bet_whose to service_role;
grant select on public.bet_whose to authenticated;
drop policy if exists "admins read bet whose" on public.bet_whose;
create policy "admins read bet whose" on public.bet_whose
  for select to authenticated using ((select app_private.is_moodeng_admin()));

create or replace function app_private.bet_whose_since()
returns timestamptz
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  return (select btrim(s.value::text, '" ')::timestamptz from public.telegram_bot_settings s where s.key = 'bet_whose_since');
exception when others then
  return null;
end;
$function$;

-- Everybody with betting in a paper or in their answers, with the last thing that is new from them.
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

create or replace function public.bet_whose_due(p_limit integer default 4)
returns table (user_id uuid, news_at timestamptz)
language sql
stable security definer
set search_path to ''
as $function$
  select p.user_id, p.news_at
  from (select app_private.bet_whose_since() as since) o
  join app_private.bet_whose_people() p on o.since is not null and p.news_at > o.since
  left join public.bet_whose w on w.user_id = p.user_id
  where (w.read_to is null or p.news_at > w.read_to)
    -- People write in several short messages, and send several papers: wait until they stop.
    and p.news_at < now() - interval '4 minutes'
    and (w.retry_at is null or w.retry_at <= now())
  order by p.news_at
  limit greatest(1, least(coalesce(p_limit, 4), 10));
$function$;

-- What is read for one person: is it switched on, our list of betting names, their peso histories of the last 120 days (a
-- receipt has one or two lines: not a history), their chat, and what was said last time.
create or replace function public.bet_whose_load(p_user uuid)
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'on', app_private.bet_whose_since() is not null,
    'merchants', coalesce((select case when jsonb_typeof(m.v) = 'array' then m.v end
                           from (select s.value::jsonb as v from public.telegram_bot_settings s where s.key = 'gambling_merchants') m), '[]'::jsonb),
    'contact', (select c.contact_id::text from public.messenger_contacts c join public.users u on u.id = c.user_id
                where c.user_id = p_user order by (c.contact_id::text = u.messenger_psid) desc nulls last, c.last_seen_at desc nulls last limit 1),
    -- From the ID check, else as they typed it: a history in another person's name is left out.
    'name', coalesce(
      (select k.full_name from public.kyc_identities k where k.user_id = p_user and btrim(coalesce(k.full_name, '')) <> ''
       order by k.session_created_at desc nulls last limit 1),
      (select p.name from public.pre_screenings p where p.user_id = p_user and btrim(coalesce(p.name, '')) <> ''
       order by p.created_at desc limit 1)),
    'news_at', (select p.news_at from app_private.bet_whose_people() p where p.user_id = p_user),
    'before', (select jsonb_build_object('whose', w.whose, 'seen', w.seen) from public.bet_whose w where w.user_id = p_user),
    'docs', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'type', d.doc_type, 'holder', d.holder, 'rows', d.rows) order by d.created_at desc)
      from (
        select x.id, x.created_at, x.doc_type, x.extracted ->> 'holder_name' as holder, x.extracted -> 'transactions' as rows
        from (
          select s.id, s.created_at, s.doc_type, s.extracted from public.document_scans s where s.user_id = p_user
          union all
          select i.id, i.created_at, i.doc_type, i.extracted from public.income_documents i where i.user_id = p_user and i.status = 'done'
        ) x
        where x.created_at > now() - interval '120 days'
          and case when jsonb_typeof(x.extracted -> 'transactions') = 'array' then jsonb_array_length(x.extracted -> 'transactions') >= 3 else false end
          and coalesce(nullif(x.extracted ->> 'currency', ''), 'PHP') = 'PHP'
        order by x.created_at desc limit 16
      ) d), '[]'::jsonb));
$function$;

-- p_note = one line for the note with their Messenger answers; null = they have not told us anything. It is there once:
-- a newer read takes its place, and one the team ticked off comes back only when it says something else.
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

  if btrim(coalesce(p_note, '')) = '' then return; end if;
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

-- The chat or the AI could not be read: later again, 6 times, then only when there is something new.
create or replace function public.bet_whose_failed(p_user uuid, p_news timestamptz)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  insert into public.bet_whose as w (user_id, tries, retry_at) values (p_user, 1, now() + interval '10 minutes')
  on conflict (user_id) do update set tries = w.tries + 1, retry_at = now() + (w.tries + 1) * interval '10 minutes', updated_at = now();
  update public.bet_whose w set tries = 0, retry_at = null, read_to = greatest(w.read_to, p_news), updated_at = now()
  where w.user_id = p_user and w.tries >= 6;
end;
$function$;

revoke all on function app_private.bet_whose_since(), app_private.bet_whose_people(), public.bet_whose_due(integer), public.bet_whose_load(uuid),
  public.bet_whose_save(uuid, jsonb, jsonb, text, timestamptz, text), public.bet_whose_failed(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.bet_whose_due(integer), public.bet_whose_load(uuid),
  public.bet_whose_save(uuid, jsonb, jsonb, text, timestamptz, text), public.bet_whose_failed(uuid, timestamptz) to service_role;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('bet-whose-5min', '2-59/5 * * * *', $job$
  select net.http_post(timeout_milliseconds := 10000,
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/messenger-stuck-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)
    ),
    body := '{"bet_whose": true, "start": true}'::jsonb
  )
  where exists (select 1 from public.bet_whose_due(1))
  $job$);
  end if;
end;
$cron$;
