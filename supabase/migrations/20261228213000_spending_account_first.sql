-- No call until we have seen a month of the account they SPEND from (George, 2026-12-28: two calls in one morning were with
-- people whose bank list was clean and whose wallet nobody had seen. "Build it").
--
-- What we saw is worked out after every read by _shared/spendingAccount.ts and saved here, one row a person. What it means is
-- ONE rule, app_private.spending_state: the automatic yes, the offer of a call to quiet people, the checklist, the Telegram
-- card and the admin buttons all read that one. It is about our papers, not about the person: it turns nobody down, and
-- nothing in it is ever said to a borrower. A person of the team can still say yes to a call; the button says what is missing.
-- Switch: telegram_bot_settings.spending_first = 'on'. Anything else, or no row = off, everything as before.
--
-- And a second thing found the same day: betting PAID on a photo that was set aside ("wrong document") was counted by nobody.

-- ── 1 ── What we saw, and the one rule
create table if not exists public.spending_seen (
  user_id uuid primary key references public.users (id) on delete cascade,
  seen boolean not null,
  why text,
  words text not null default '',
  app text,
  days integer not null default 0,
  out_php numeric not null default 0,
  unseen_php numeric not null default 0,
  unseen_to text[] not null default '{}',
  checked_at timestamptz not null
);
comment on table public.spending_seen is 'Have we seen a month of the account they spend from? Written by _shared/spendingAccount.ts after a read. Read it through app_private.spending_state.';
alter table public.spending_seen enable row level security;
revoke all on public.spending_seen from public, anon, authenticated;
grant all on public.spending_seen to service_role;

create or replace function app_private.spending_first_on() returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.telegram_bot_settings t where t.key = 'spending_first' and lower(btrim(t.value)) = 'on');
$$;

/* When the newest money history of theirs was read. */
create or replace function app_private.newest_history_at(p_user uuid) returns timestamptz
language sql stable security definer set search_path to '' as $$
  select greatest(
    (select max(s.created_at) from public.document_scans s
      where s.user_id = p_user and s.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and s.created_at > now() - interval '120 days'),
    (select max(coalesce(d.analyzed_at, d.created_at)) from public.income_documents d
      where d.user_id = p_user and d.status = 'done' and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and d.created_at > now() - interval '120 days'));
$$;

/*
 * The one rule. {"state": "seen" | "missing" | "checking", "words": for the team}.
 * checking = a paper came in that is not read or not looked at yet: neither yes nor no.
 */
create or replace function app_private.spending_state(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  r public.spending_seen;
  v_newest timestamptz := app_private.newest_history_at(p_user);
begin
  select * into r from public.spending_seen x where x.user_id = p_user;
  if found and r.seen and r.checked_at >= coalesce(v_newest, '-infinity') then
    return jsonb_build_object('state', 'seen', 'words', r.words);
  end if;
  -- The team let them go on without papers.
  if exists (select 1 from public.paper_passes p where p.user_id = p_user and p.cancelled_at is null and p.ends_at > now()) then
    return jsonb_build_object('state', 'seen', 'words', 'let go on without it');
  end if;
  if exists (select 1 from public.income_documents d where d.user_id = p_user and d.status in ('pending', 'processing') and d.created_at > now() - interval '2 days') then
    return jsonb_build_object('state', 'checking', 'words', 'a paper they sent is not read yet');
  end if;
  if v_newest is null then
    return jsonb_build_object('state', 'missing', 'words', 'no money history is here yet');
  end if;
  if r.user_id is null or r.checked_at < v_newest then
    return jsonb_build_object('state', 'checking', 'words', 'their newest money history is not looked at yet');
  end if;
  return jsonb_build_object('state', 'missing', 'words', r.words);
end;
$$;

/* For the edge functions and the admin pages. Nothing comes back while the switch is off. */
create or replace function public.spending_states(p_users uuid[]) returns table (user_id uuid, state text, words text)
language plpgsql stable security definer set search_path to '' as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if not app_private.spending_first_on() then return; end if;
  return query
    select x.id, s.j ->> 'state', s.j ->> 'words'
      from (select distinct unnest(p_users[1:300]) as id) x cross join lateral (select app_private.spending_state(x.id) as j) s
     where x.id is not null;
end;
$$;
revoke all on function public.spending_states(uuid[]) from public, anon;
grant execute on function public.spending_states(uuid[]) to authenticated, service_role;

/* Who has a history we have not looked at this way yet, the newest first (payLanding.ts spendingSweep). */
create or replace function public.spending_due(p_limit integer default 5) returns table (user_id uuid)
language sql stable security definer set search_path to '' as $$
  select n.user_id
    from (select h.user_id, max(h.at) as at
            from (select s.user_id, s.created_at as at from public.document_scans s
                   where s.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and s.created_at > now() - interval '60 days' and s.user_id is not null
                  union all
                  select d.user_id, coalesce(d.analyzed_at, d.created_at) from public.income_documents d
                   where d.status = 'done' and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and d.created_at > now() - interval '60 days') h
           group by h.user_id) n
    join public.users u on u.id = n.user_id
    left join public.spending_seen r on r.user_id = n.user_id
   where u.loan_access_status::text = 'none' and coalesce(u.market, 'PH') = 'PH' and (r.user_id is null or r.checked_at < n.at)
   order by n.at desc
   limit greatest(1, least(coalesce(p_limit, 5), 20));
$$;
revoke all on function public.spending_due(integer) from public, anon, authenticated;
grant execute on function public.spending_due(integer) to service_role;

create or replace function app_private.spending_sweep() returns void
language plpgsql security definer set search_path to '' as $$
begin
  if exists (select 1 from public.spending_due(1)) then
    perform app_private.pre_screening_call('{"spending_sweep": true}'::jsonb);
  end if;
end;
$$;

-- ── 2 ── Betting paid on a photo that was set aside counts
/* Names on our list on a photo that was set aside, when a payment to them was read there too. A name alone says nothing. */
create or replace function app_private.aside_bet_names(p_files jsonb) returns text[]
language sql immutable set search_path to '' as $$
  select coalesce(array_agg(distinct n.v order by n.v), '{}'::text[])
    from jsonb_array_elements(case when jsonb_typeof(p_files) = 'array' then p_files else '[]'::jsonb end) f
    cross join lateral jsonb_array_elements_text(case when jsonb_typeof(f -> 'gambling' -> 'names') = 'array' then f -> 'gambling' -> 'names' else '[]'::jsonb end) n(v)
   where f ->> 'problem' in ('wrong_doc', 'unreadable')
     and case when jsonb_typeof(f -> 'bet' -> 'php') = 'number' then (f -> 'bet' ->> 'php')::numeric > 0 else false end;
$$;

do $patch$
declare
  v_def text;
  v_new text;
  v_fn text;
  c_none constant text := $a$cardinality(coalesce(b.bet_names, '{}'::text[])) > 0$a$;
begin
  foreach v_fn in array array['app_private.betting_finds(uuid, timestamptz)', 'app_private.bet_seen(uuid, timestamptz, timestamptz)', 'app_private.bet_seen_month(uuid, timestamptz, timestamptz)'] loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    continue when position('aside_bet_names' in v_def) > 0;
    v_new := replace(v_def, 'and ' || c_none, 'and (' || c_none || ' or cardinality(app_private.aside_bet_names(b.files)) > 0)');
    if v_new = v_def then raise exception '% changed: the names are not there', v_fn; end if;
    v_def := v_new;
    v_new := regexp_replace(v_def, $a$(\n\s+)b\.bet_names( as names)?(\n\s+from public\.borrower_statements b)$a$,
      $b$\1case when cardinality(coalesce(b.bet_names, '{}'::text[])) > 0 then b.bet_names else app_private.aside_bet_names(b.files) end\2\3$b$);
    if v_new = v_def then raise exception '% changed: the list of names is not there', v_fn; end if;
    execute v_new;
  end loop;
end;
$patch$;

-- ── 3 ── The offer of a call to quiet people
do $patch$
declare
  v_def text := pg_get_functiondef('public.quiet_call_ready(uuid[], boolean)'::regprocedure);
  v_new text;
begin
  if position('spending_state' in v_def) > 0 then return; end if;
  v_new := replace(v_def, '    user_id := v_id;',
    '    -- No call before we have seen the account they spend from (20261228213000_spending_account_first.sql).' || chr(10)
    || $b$    continue when app_private.spending_first_on() and app_private.spending_state(v_id) ->> 'state' is distinct from 'seen';$b$ || chr(10) || '    user_id := v_id;');
  if v_new = v_def then raise exception 'quiet_call_ready changed: the piece is not there'; end if;
  execute v_new;
end;
$patch$;

-- ── 4 ── The checklist: one more line. "All clean" (clean_for_loan) wants every line done, so it asks for this too.
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.person_checklist(uuid)'::regprocedure);
  v_new text;
begin
  if position('spending_state' in v_def) > 0 then return; end if;
  v_new := replace(v_def, $a$'pay', 'history', 'betting', 'loans', 'bills', 'other'];$a$, $b$'pay', 'history', 'spending', 'betting', 'loans', 'bills', 'other'];$b$);
  if v_new = v_def then raise exception 'person_checklist changed: the keys are not there'; end if;
  v_def := v_new;
  v_new := replace(v_def, $a$'Money history', 'Betting',$a$, $b$'Money history', 'Account they spend from', 'Betting',$b$);
  if v_new = v_def then raise exception 'person_checklist changed: the labels are not there'; end if;
  v_def := v_new;
  v_new := replace(v_def, $a$    elsif k = 'betting' then$a$, $b$    elsif k = 'spending' then
      -- Only before their yes: somebody who can borrow already had it.
      continue when v_access is not distinct from 'approved' or not app_private.spending_first_on();
      if not v_history_done and not v_part then v_state := 'later'; v_parts := array['we can tell once their money history is here'];
      else
        v_parts := array[app_private.spending_state(p_user) ->> 'words'];
        v_state := case app_private.spending_state(p_user) ->> 'state' when 'seen' then 'done' when 'checking' then 'checking' else 'missing' end;
      end if;
    elsif k = 'betting' then$b$);
  if v_new = v_def then raise exception 'person_checklist changed: the betting line is not there'; end if;
  execute v_new;
end;
$patch$;

-- ── 5 ── The switch and the run
-- Off until the reads of the people who wait now are looked at.
insert into public.telegram_bot_settings (key, value) values ('spending_first', 'off') on conflict (key) do nothing;

-- On the shared connection (docs/SCHEDULED_JOBS.md).
select cron.schedule('spending-sweep-15min', '11,26,41,56 * * * *', 'select app_private.spending_sweep()');
insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
values ('spending-sweep-15min', 15, 11, null, '11,26,41,56 * * * *', 60)
on conflict (jobname) do nothing;
select private.cron_fold('spending-sweep-15min');
