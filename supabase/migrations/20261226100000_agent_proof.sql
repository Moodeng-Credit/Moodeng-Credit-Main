-- "I'm only an agent, that is my players' money": they show it with receipts for payments we pick from their own history
-- (George 2026-12-26). The rules are in supabase/functions/_shared/agentProof.ts and agentProofCheck.ts.
--
-- 1) agent_proof_rows / admin_agent_proof_rows: their histories and our list of betting names, to pick from and to check with.
-- 2) start_agent_proof: the checker (bettingGoalRun.ts) asks an agent who has answered every question. Once in 60 days.
-- 3) create_proof_request keeps the picked payments (items[].list) of a link made by hand.
-- 4) betting_goal_people: that link is not a new question of the team, so the answered list does not start again.
--    betting_goal_line: words for the night between the last answer and the ask.
-- Nobody is approved or turned down by any of this.
--
-- Switch: telegram_bot_settings.agent_proof = on. Off or no row = nothing is asked by itself; by hand it always works.
-- ROLLBACK: delete the setting; put create_proof_request (20261106120000) and betting_goal_people (20261226080000) back;
--   put betting_goal_line back (20261226080000); drop the functions below.

-- [{php, who, day, at}], at most 5, or null.
create or replace function app_private.clean_payment_list(p_list jsonb)
returns jsonb
language sql
immutable
set search_path to ''
as $function$
  select jsonb_agg(jsonb_build_object(
      'php', round((e ->> 'php')::numeric, 2), 'who', left(btrim(e ->> 'who'), 40), 'day', e ->> 'day',
      'at', case when e ->> 'at' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then e ->> 'at' end) order by n)
  from (
    select x.e, x.n from jsonb_array_elements(case when jsonb_typeof(p_list) = 'array' then p_list else '[]'::jsonb end) with ordinality x(e, n)
    where jsonb_typeof(x.e) = 'object' and jsonb_typeof(x.e -> 'php') = 'number' and (x.e ->> 'php')::numeric > 0
      and coalesce(x.e ->> 'day', '') ~ '^20[0-9]{2}-[01][0-9]-[0-3][0-9]$' and length(btrim(coalesce(x.e ->> 'who', ''))) > 0
    order by x.n limit 5
  ) k;
$function$;

create or replace function app_private.agent_proof_asked(p_user uuid)
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select exists (select 1 from public.proof_requests r where r.user_id = p_user and r.created_at > now() - interval '60 days'
                 and app_private.link_asks(r.items, 'agent_page'));
$function$;

create or replace function app_private.agent_proof_on()
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select coalesce((select btrim(s.value::text, '" ') = 'on' from public.telegram_bot_settings s where s.key = 'agent_proof'), false);
$function$;

-- The peso histories they sent in the last 120 days. The same one is often there twice: the code counts a payment once.
create or replace function app_private.agent_rows(p_user uuid)
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'merchants', coalesce((select case when jsonb_typeof(m.v) = 'array' then m.v end
                           from (select s.value::jsonb as v from public.telegram_bot_settings s where s.key = 'gambling_merchants') m), '[]'::jsonb),
    'docs', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'rows', d.rows) order by d.created_at desc)
      from (
        select x.id, x.created_at, x.extracted -> 'transactions' as rows
        from (
          select s.id, s.created_at, s.extracted from public.document_scans s where s.user_id = p_user
          union all
          select i.id, i.created_at, i.extracted from public.income_documents i where i.user_id = p_user and i.status = 'done'
        ) x
        where x.created_at > now() - interval '120 days' and jsonb_typeof(x.extracted -> 'transactions') = 'array'
          and jsonb_array_length(x.extracted -> 'transactions') > 0 and coalesce(nullif(x.extracted ->> 'currency', ''), 'PHP') = 'PHP'
        order by x.created_at desc limit 16
      ) d), '[]'::jsonb),
    -- may the checker ask them by itself?
    'ask', app_private.agent_proof_on() and not app_private.agent_proof_asked(p_user));
$function$;

create or replace function public.agent_proof_rows(p_user uuid)
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select app_private.agent_rows(p_user);
$function$;

create or replace function public.admin_agent_proof_rows(p_user uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only'; end if;
  return app_private.agent_rows(p_user);
end;
$function$;

-- The checker's own ask. Null = not asked: switched off, asked before, or somebody decided about them.
create or replace function public.start_agent_proof(p_user uuid, p_items jsonb)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_items jsonb;
  v_id uuid;
begin
  if not app_private.agent_proof_on() then return null; end if;
  -- two runs at once ask once
  perform pg_advisory_xact_lock(hashtextextended('agent_proof:' || p_user::text, 0));
  if app_private.agent_proof_asked(p_user) then return null; end if;
  if not exists (select 1 from public.users u where u.id = p_user and not coalesce(u.is_test, false) and coalesce(u.market, 'PH') <> 'ID'
                 and coalesce(u.loan_access_status::text, 'none') not in ('approved', 'rejected')
                 and u.blocked_for_good_at is null and u.ghosted_at is null and u.account_status::text = 'active') then return null; end if;
  if (select s.team_decision from public.pre_screenings s where s.user_id = p_user order by (s.status <> 'open') desc, s.created_at desc limit 1) is not null then
    return null;
  end if;
  select jsonb_agg(jsonb_build_object('id', i.e ->> 'id', 'kind', 'proof', 'label', left(i.e ->> 'label', 140), 'hint', left(i.e ->> 'hint', 200))
                   || coalesce((select jsonb_build_object('list', l.v) from (select app_private.clean_payment_list(i.e -> 'list') as v) l where l.v is not null), '{}'::jsonb)
                   order by i.n)
    into v_items
  from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) with ordinality i(e, n)
  where i.e ->> 'id' in ('bet_business', 'agent_payouts', 'agent_page', 'agent_account');
  if v_items is null or not app_private.link_asks(v_items, 'agent_page') then return null; end if;
  insert into public.proof_requests (user_id, items, created_by) values (p_user, v_items, 'Agent check') returning id into v_id;
  perform app_private.proof_request_call('proof_request_send', v_id);
  return v_id;
end;
$function$;

-- The same as before (20261106120000), and a list of payments under an ask is kept.
create or replace function public.create_proof_request(
  p_user_id uuid,
  p_items jsonb,
  p_message text default null,
  p_send boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  who text;
  it jsonb;
  clean jsonb := '[]'::jsonb;
  row_id uuid;
  row_token text;
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only'; end if;
  if not exists (select 1 from public.users u where u.id = p_user_id) then raise exception 'user not found'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 10 then
    raise exception 'ask for 1 to 10 things';
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if coalesce(it->>'kind', '') not in ('proof', 'question') or length(trim(coalesce(it->>'label', ''))) = 0
       or length(coalesce(it->>'id', '')) not between 1 and 40 then
      raise exception 'each item needs an id, a kind (proof or question) and a label';
    end if;
    clean := clean || jsonb_build_array(jsonb_build_object(
      'id', it->>'id',
      'kind', it->>'kind',
      'label', left(trim(it->>'label'), 140),
      'hint', nullif(left(trim(coalesce(it->>'hint', '')), 200), '')
    ) || case when app_private.clean_payment_list(it->'list') is not null
              then jsonb_build_object('list', app_private.clean_payment_list(it->'list')) else '{}'::jsonb end);
  end loop;
  select coalesce(a.display_name, 'admin') into who from public.admin_users a where a.user_id = auth.uid() and a.active limit 1;

  insert into public.proof_requests (user_id, items, message, created_by)
  values (p_user_id, clean, nullif(left(trim(p_message), 500), ''), coalesce(who, 'admin'))
  returning id, token into row_id, row_token;

  if p_send then perform app_private.proof_request_call('proof_request_send', row_id); end if;
  return jsonb_build_object('id', row_id, 'token', row_token);
end;
$$;

revoke all on function app_private.clean_payment_list(jsonb), app_private.agent_proof_asked(uuid), app_private.agent_proof_on(),
  app_private.agent_rows(uuid), public.agent_proof_rows(uuid), public.admin_agent_proof_rows(uuid),
  public.start_agent_proof(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.agent_proof_rows(uuid), public.start_agent_proof(uuid, jsonb) to service_role;
grant execute on function public.admin_agent_proof_rows(uuid) to authenticated;

-- Everything answered at night, and the receipts are asked in the morning: the list is "open" with nothing open in it.
create or replace function app_private.betting_goal_line(b jsonb)
returns text
language sql
stable
set search_path to ''
as $function$
  select case
    when b is null then ''
    when b ->> 'state' = 'done' then ' All betting questions are answered.'
    when jsonb_array_length(coalesce(b -> 'open', '[]'::jsonb)) = 0 then ' All betting questions are answered. In the morning we ask for proof that it is players'' money.'
    else ' ' || (b ->> 'answered') || ' of ' || (b ->> 'total') || ' betting questions answered, still open: '
      || (select string_agg(o, ', ') from jsonb_array_elements_text(coalesce(b -> 'open', '[]'::jsonb)) o) || '.'
      || case when b ->> 'state' = 'open' then ' Our AI asks them on Messenger next.'
              when b ->> 'state' = 'person' and coalesce((b ->> 'rounds')::int, 0) > 0 then ' Asked ' || (b ->> 'rounds') || ' time' || case when b ->> 'rounds' = '1' then '' else 's' end || ' on Messenger, we stopped asking.'
              when b ->> 'state' = 'person' then ' Messenger is closed for us, use "Ask them".'
              else '' end
    end;
$function$;

do $patch$
declare
  v_def text := pg_get_functiondef('app_private.betting_goal_people(uuid[])'::regprocedure);
  v_old text := $a$from public.proof_requests r where r.user_id = u.id and r.created_at > now() - interval '30 days'
    order by r.created_at desc limit 1$a$;
  v_new text := $a$from public.proof_requests r where r.user_id = u.id and r.created_at > now() - interval '30 days'
      -- the receipts we ask an agent for (agentProof.ts): not a new question about the list
      and not app_private.link_asks(r.items, 'agent_page')
    order by r.created_at desc limit 1$a$;
begin
  if position('agent_page' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'betting_goal_people changed: the piece is not there once';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;
