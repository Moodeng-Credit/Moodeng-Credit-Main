-- A little betting is a warning and a hold, not a turn-down (George, 2026-12-22: "we have users with some betting, under a
-- total of 1000 pesos it should warn us.... it should create a loan hold instead of an outright rejection").
--
-- Until now one betting line in 90 days removed the loan request (20261221100000_request_decline). Real people it hit:
-- ₱10, ₱80 and ₱100 in all.
--
--   ₱1,000 or more in all → as before: the request is turned down ('gambling').
--   under ₱1,000 in all, or no amount could be read → the request is parked with on_hold_reason 'team_check', off the
--     board. The team's card says what was bet; Admin → Requests has Approve and Remove. The borrower only sees "we're
--     checking it". The reason has a neutral name on purpose: the borrower's own app reads that column.
--
-- "In all" = the biggest total any one of their papers shows, never the sum: the same history is often sent twice. An
-- amount nobody could read never turns anyone down ("couldn't check" is not a find).
-- A person's word wins: finds from before a person approved such a request, or let them back in, no longer hold them.
--
-- SETTING telegram_bot_settings.request_decline → "gambling_hold_under": 1000 (added here; 0 = any betting turns down).
-- RELEASE ORDER: loan-request-telegram-notification first (an older one calls every unknown hold a missed call), then this.
-- ROLLBACK: set gambling_hold_under to 0, then
--   update public.loans set on_hold_since = null, on_hold_reason = null where on_hold_reason = 'team_check';
set lock_timeout = '5s';

alter table public.request_declines drop constraint if exists request_declines_mode_check;
alter table public.request_declines add constraint request_declines_mode_check check (mode in ('observe', 'on', 'hold'));
-- A hold a person decided: when, who, and their reason.
alter table public.request_declines add column if not exists approved_at timestamptz;
alter table public.request_declines add column if not exists approved_by uuid;
alter table public.request_declines add column if not exists approved_note text;

create or replace function app_private.small_bets_under()
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v numeric;
begin
  select (t.value::jsonb->>'gambling_hold_under')::numeric into v from public.telegram_bot_settings t where t.key = 'request_decline';
  return case when v is null or v < 0 then 1000 else v end;
exception when others then
  return 1000;
end;
$$;
revoke all on function app_private.small_bets_under() from public, anon, authenticated;

-- Every paper of theirs with betting in it: when, how much (null = no amount read), and whether amounts are missing.
create or replace function app_private.betting_finds(p_user uuid, p_since timestamptz)
returns table (src text, at timestamptz, php numeric, open integer, names text[])
language sql
stable
security definer
set search_path = ''
as $$
  -- The money histories (the statement step): what the rows add up to, or what was read on its photos and long PDFs.
  select 'statement', b.created_at,
         nullif(greatest(coalesce(b.bet_total_php, 0), f.php), 0),
         case when f.open > 0 then f.open::integer when greatest(coalesce(b.bet_total_php, 0), f.php) > 0 and not (b.page_capped and f.n = 0) then 0 else 1 end,
         b.bet_names
  from public.borrower_statements b
  cross join lateral (
    select coalesce(sum(case when jsonb_typeof(x->'bet'->'php') = 'number' then (x->'bet'->>'php')::numeric end), 0) as php,
           coalesce(sum(case when jsonb_typeof(x->'bet'->'open') = 'number' then (x->'bet'->>'open')::numeric end), 0) as open,
           count(*) filter (where jsonb_typeof(x->'bet') = 'object') as n
    from jsonb_array_elements(case when jsonb_typeof(b.files) = 'array' then b.files else '[]'::jsonb end) x) f
  where b.user_id = p_user and b.created_at >= p_since and cardinality(coalesce(b.bet_names, '{}'::text[])) > 0
  union all
  -- Proof of income. Not one a person approved. A flag from before 2026-12-22 has its amount only in its words.
  select 'paper', d.created_at,
         nullif(case when jsonb_typeof(f->'bet'->'php') = 'number' then (f->'bet'->>'php')::numeric
                     else replace(substring(f->>'detail' from 'PHP ([0-9][0-9,]*(?:\.[0-9]+)?) out'), ',', '')::numeric end, 0),
         case when jsonb_typeof(f->'bet'->'open') = 'number' then (f->'bet'->>'open')::numeric::integer
              when f->>'detail' ~ 'PHP [0-9][0-9,]*(\.[0-9]+)? out' then 0 else 1 end,
         '{}'::text[]
  from public.income_documents d
  cross join lateral jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
  where d.user_id = p_user and d.created_at >= p_since and f->>'code' = 'gambling'
    and not (d.decision = 'approved' and coalesce(d.decided_by, 'auto') not like 'auto%' and d.decided_by not like 'AI%')
  union all
  -- Sign-up. Not one a person passed with the find in front of them.
  select 'sign-up', p.created_at,
         nullif(case when jsonb_typeof(p.grade->'gambling'->'bet'->'php') = 'number' then (p.grade->'gambling'->'bet'->>'php')::numeric end, 0),
         case when jsonb_typeof(p.grade->'gambling'->'bet'->'open') = 'number' then (p.grade->'gambling'->'bet'->>'open')::numeric::integer else 1 end,
         '{}'::text[]
  from public.pre_screenings p
  where p.user_id = p_user and p.created_at >= p_since
    and case when jsonb_typeof(p.grade->'gambling'->'count') = 'number' then (p.grade->'gambling'->>'count')::numeric > 0 else false end
    and not (p.team_decision = 'good' and p.team_decided_by is not null
             and p.team_decided_by not like 'auto%' and p.team_decided_by not like 'AI %' and p.team_decided_by not like 'AI(%');
$$;
revoke all on function app_private.betting_finds(uuid, timestamptz) from public, anon, authenticated;

-- For the edge functions: what their papers of the last 90 days (the setting's days) show in all.
create or replace function public.betting_size(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('php', max(x.php), 'open', coalesce((array_agg(x.open order by x.php desc nulls last, x.open desc))[1], 0))
  from app_private.betting_finds(p_user, now() - make_interval(days => (select s.days from app_private.request_decline_settings() s))) x;
$$;
revoke all on function public.betting_size(uuid) from public, anon, authenticated;
grant execute on function public.betting_size(uuid) to service_role;

-- As 20261221100000, with the amount: 'gambling' only from the line up; under it (or unknown) → 'hold': true.
create or replace function app_private.request_decline_reasons(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cfg record;
  v_since timestamptz;
  v_reasons text[] := '{}';
  v_names text[];
  v_docs int;
  v_pre int;
  v_php numeric;
  v_open int;
  v_found boolean := false;
  v_hold boolean := false;
  v_word timestamptz;
  v_landing record;
begin
  select * into cfg from app_private.request_decline_settings();
  v_since := now() - make_interval(days => cfg.days);
  if p_user is null then return jsonb_build_object('skip', 'no user'); end if;
  if exists (select 1 from public.users u where u.id = p_user and (coalesce(u.is_test, false) or u.market = 'ID')) then
    return jsonb_build_object('skip', 'test or Indonesia');
  end if;
  if exists (select 1 from public.paper_passes pp where pp.user_id = p_user and pp.cancelled_at is null and pp.ends_at > now()) then
    return jsonb_build_object('skip', 'team pass');
  end if;

  if cfg.gambling then
    select count(*) > 0, max(x.php), coalesce((array_agg(x.open order by x.php desc nulls last, x.open desc))[1], 0),
           count(*) filter (where x.src = 'paper'), count(*) filter (where x.src = 'sign-up')
      into v_found, v_php, v_open, v_docs, v_pre
    from app_private.betting_finds(p_user, v_since) x;
    if v_found and coalesce(v_php, 0) < app_private.small_bets_under() then
      -- A little. A person's word on it wins: a request with it that they approved, their yes at sign-up, letting them back in.
      select greatest(
               (select max(r.approved_at) from public.request_declines r where r.user_id = p_user and r.mode = 'hold'),
               (select a.team_cleared_at from public.linked_account_alerts a where a.user_id = p_user),
               (select max(p.team_decided_at) from public.pre_screenings p
                where p.user_id = p_user and p.team_decision = 'good' and p.team_decided_by is not null
                  and p.team_decided_by not like 'auto%' and p.team_decided_by not like 'AI %' and p.team_decided_by not like 'AI(%'))
        into v_word;
      select count(*) > 0, max(x.php), coalesce((array_agg(x.open order by x.php desc nulls last, x.open desc))[1], 0),
             count(*) filter (where x.src = 'paper'), count(*) filter (where x.src = 'sign-up')
        into v_found, v_php, v_open, v_docs, v_pre
      from app_private.betting_finds(p_user, greatest(v_since, coalesce(v_word, v_since))) x;
      v_hold := v_found;
      v_since := greatest(v_since, coalesce(v_word, v_since));
    elsif v_found then
      v_reasons := array_append(v_reasons, 'gambling');
    end if;
    if v_found then
      select coalesce(array_agg(distinct n), '{}') into v_names
      from app_private.betting_finds(p_user, v_since) x cross join lateral unnest(x.names) n;
    end if;
    v_since := now() - make_interval(days => cfg.days);
  end if;

  if cfg.cash_not_landed then
    select l.status, l.checked_at, l.payday into v_landing from public.pay_landings l where l.user_id = p_user;
    if found and v_landing.status = 'not_landed' and v_landing.checked_at >= v_since
       and exists (select 1 from public.paid_in_cash_says c where c.user_id = p_user and c.said_at >= v_since)
       -- worked out before their newest history: it is worked out again with it, not a find yet
       and not exists (select 1 from public.income_documents d
                       where d.user_id = p_user and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
                         and d.created_at > v_landing.checked_at)
       -- a person accepted "paid in cash" for this paper
       and not ('papers_pay_lands' = any (coalesce(app_private.paper_link_ok(p_user), '{}'::text[]))) then
      v_reasons := array_append(v_reasons, 'cash_not_landed');
    end if;
  end if;

  return jsonb_build_object(
    'reasons', to_jsonb(v_reasons),
    'hold', v_hold,
    'facts', jsonb_strip_nulls(jsonb_build_object(
      'bet_names', case when cardinality(coalesce(v_names, '{}')) > 0 then to_jsonb(v_names[1:8]) end,
      'bet_php', case when v_found then v_php end,
      'bet_open', case when v_found then nullif(v_open, 0) end,
      'gambling_papers', case when v_found then nullif(coalesce(v_docs, 0), 0) end,
      'gambling_prescreens', case when v_found then nullif(coalesce(v_pre, 0), 0) end,
      'payday', case when 'cash_not_landed' = any(v_reasons) then v_landing.payday end)));
exception when others then
  raise warning 'request_decline_reasons(%): %', p_user, sqlerrm;
  return jsonb_build_object('skip', 'error', 'error', sqlerrm);
end;
$$;
revoke all on function app_private.request_decline_reasons(uuid) from public, anon, authenticated;

-- A little betting: park a new request, and one that comes off another hold (papers, a call) with a paper that shows it.
-- After p0 (the turn-down wins) and before the papers and proof holds, which look again when a person lets it go.
create or replace function app_private.hold_request_team_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
begin
  begin
    if new.loan_status <> 'Requested' or new.borrower_user_id is null or new.lender_user_id is not null or new.funded_at is not null
       or new.on_hold_since is not null or coalesce(new.is_test, false) then
      return new;
    end if;
    if tg_op = 'UPDATE' then
      -- team_check: a person said yes. over_cap: a person is funding it past the cap.
      if old.on_hold_since is null or old.on_hold_reason in ('team_check', 'over_cap') then return new; end if;
    end if;
    if (select s.mode from app_private.request_decline_settings() s) <> 'on' then return new; end if;
    r := app_private.request_decline_reasons(new.borrower_user_id);
    if not coalesce((r->>'hold')::boolean, false) then return new; end if;
    insert into public.request_declines (user_id, loan_id, tracking_id, amount, reasons, facts, mode)
    values (new.borrower_user_id, new.id, new.tracking_id, new.loan_amount, array['small_betting'], coalesce(r->'facts', '{}'::jsonb), 'hold');
    new.on_hold_since := now();
    new.on_hold_reason := 'team_check';
  exception when others then
    -- Never stop someone from asking for a loan because this check broke.
    raise warning 'hold_request_team_check(%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function app_private.hold_request_team_check() from public, anon, authenticated;
drop trigger if exists zz_hold_request_p1_team_check on public.loans;
create trigger zz_hold_request_p1_team_check before insert or update of on_hold_since on public.loans
  for each row execute function app_private.hold_request_team_check();

-- For the edge functions: a paper just read shows a little betting and their request is already on the board. Returns
-- {"id", "amount"} of the request it took off, or null (none on the board, or a person already said yes).
create or replace function public.hold_request_for_bets(p_user uuid, p_facts jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.loans;
begin
  if (select s.mode <> 'on' or not s.gambling from app_private.request_decline_settings() s) then return null; end if;
  if exists (select 1 from public.users u where u.id = p_user and (coalesce(u.is_test, false) or u.market = 'ID'))
     or exists (select 1 from public.paper_passes pp where pp.user_id = p_user and pp.cancelled_at is null and pp.ends_at > now()) then
    return null;
  end if;
  select * into l from public.loans x
  where x.borrower_user_id = p_user and x.loan_status = 'Requested' and x.lender_user_id is null and x.funded_at is null
    and x.on_hold_since is null and not coalesce(x.is_test, false)
  order by x.created_at desc limit 1 for update;
  if not found then return null; end if;
  insert into public.request_declines (user_id, loan_id, tracking_id, amount, reasons, facts, mode)
  values (p_user, l.id, l.tracking_id, l.loan_amount, array['small_betting'],
          jsonb_strip_nulls(coalesce(p_facts, '{}'::jsonb)) || '{"was_on_board": true}'::jsonb, 'hold');
  update public.loans set on_hold_since = now(), on_hold_reason = 'team_check' where id = l.id;
  return jsonb_build_object('id', l.id, 'amount', l.loan_amount);
end;
$$;
revoke all on function public.hold_request_for_bets(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.hold_request_for_bets(uuid, jsonb) to service_role;

-- Approve (20261218060000), with the hold above: the person's yes is written down first, so nothing holds it again for the
-- same find, then the request goes on the board (the papers and proof rules look at it as at any other).
create or replace function public.admin_request_approve(p_user uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := left(btrim(coalesce(p_reason, '')), 300);
  v_pass_given boolean := false;
  v_links int := 0;
  r record;
  v_req public.loans;
  v_checked uuid;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if char_length(v_reason) < 3 then raise exception 'a reason is needed'; end if;
  if exists (select 1 from public.users u where u.id = p_user and u.loan_access_status is distinct from 'approved') then
    raise exception 'not approved to borrow: decide on their page first';
  end if;

  select l.id into v_checked from public.loans l
  where l.borrower_user_id = p_user and l.loan_status = 'Requested' and l.on_hold_reason = 'team_check' order by l.created_at desc limit 1;
  if v_checked is not null then
    update public.request_declines d set approved_at = clock_timestamp(), approved_by = auth.uid(), approved_note = v_reason
    where d.loan_id = v_checked and d.mode = 'hold' and d.approved_at is null;
  end if;

  if app_private.papers_rule_on() and not app_private.papers_pass(p_user) and exists (
       select 1 from jsonb_array_elements(coalesce(app_private.paper_states(p_user, coalesce(
         (select l.reason from public.loans l where l.borrower_user_id = p_user and l.loan_status = 'Requested' order by l.created_at desc limit 1),
         (select d.reason from public.loan_request_drafts d where d.user_id = p_user), '')), '[]'::jsonb)) p
       where p->>'state' is distinct from 'done') then
    perform public.papers_pass_set(p_user, v_reason);
    v_pass_given := true;
  end if;

  for r in select pr.id from public.proof_requests pr where pr.user_id = p_user and pr.status in ('open', 'submitted') loop
    perform public.review_proof_request(r.id, 'ok', v_reason);
    v_links := v_links + 1;
  end loop;

  if v_checked is not null then
    update public.loans set on_hold_since = null, on_hold_reason = null
    where id = v_checked and loan_status = 'Requested' and on_hold_reason = 'team_check';
    -- Lenders are told now, unless it was on the board before it was held.
    if exists (select 1 from public.loans l where l.id = v_checked and l.on_hold_since is null)
       and not exists (select 1 from public.request_declines d where d.loan_id = v_checked and d.mode = 'hold' and d.facts ? 'was_on_board') then
      perform private.announce_loan_request(v_checked, true);
    end if;
  end if;

  perform app_private.sync_proof_holds(p_user);

  select * into v_req from public.loans l
  where l.borrower_user_id = p_user and l.loan_status = 'Requested' order by l.created_at desc limit 1;
  return jsonb_build_object(
    'ok', true,
    'pass_given', v_pass_given,
    'links_ok', v_links,
    'request', case when v_req.id is null then null else jsonb_build_object('id', v_req.id, 'hold', v_req.on_hold_reason) end
  );
end;
$$;
revoke all on function public.admin_request_approve(uuid, text) from public, anon;
grant execute on function public.admin_request_approve(uuid, text) to authenticated;

-- The pipeline's rows carry what was bet, for the one line that says why a request waits. Patched in place: the rest of
-- the function is 20261218060000's.
do $$
declare
  v_def text := pg_get_functiondef('public.admin_request_pipeline(integer)'::regprocedure);
  v_old text := '''hold'', l.on_hold_reason, ''hold_since'', l.on_hold_since),';
  v_new text := '''hold'', l.on_hold_reason, ''hold_since'', l.on_hold_since,
             ''check'', case when l.on_hold_reason = ''team_check'' then (select d.facts from public.request_declines d
                       where d.loan_id = l.id and d.mode = ''hold'' order by d.created_at desc limit 1) end),';
begin
  if position('team_check' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'admin_request_pipeline is not the version this change expects';
  end if;
  execute replace(v_def, v_old, v_new);
end $$;

-- Sign-up: an undecided proof of income with a score of 60+ passes by itself (20261216223000). Not one with a little
-- betting on it: a person looks. Only papers read from now on carry the orange flag, so nobody who passed changes.
do $$
declare
  v_def text := pg_get_functiondef('app_private.journey_income_check(uuid)'::regprocedure);
  v_new text;
begin
  if position('"severity":"orange"' in v_def) > 0 then return; end if;
  v_new := regexp_replace(v_def, 'coalesce\((d|e)\.flags, ''\[\]''::jsonb\) @> ''\[\{"code":"gambling_maybe"\}\]''::jsonb',
    '\& or coalesce(\1.flags, ''[]''::jsonb) @> ''[{"code":"gambling","severity":"orange"}]''::jsonb', 'g');
  if (length(v_new) - length(replace(v_new, '"severity":"orange"', ''))) / length('"severity":"orange"') <> 2 then
    raise exception 'journey_income_check is not the version this change expects';
  end if;
  execute v_new;
end $$;

-- Who would be stopped now, and how: read-only.
drop function if exists app_private.request_decline_dry_run();
create function app_private.request_decline_dry_run()
returns table (user_id uuid, reasons text[], facts jsonb, hold boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, array(select jsonb_array_elements_text(r.x->'reasons')), r.x->'facts', coalesce((r.x->>'hold')::boolean, false)
  from public.users u
  cross join lateral (select app_private.request_decline_reasons(u.id) as x) r
  where u.loan_access_status = 'approved'
    and (jsonb_array_length(coalesce(r.x->'reasons', '[]'::jsonb)) > 0 or coalesce((r.x->>'hold')::boolean, false));
$$;
revoke all on function app_private.request_decline_dry_run() from public, anon, authenticated;

update public.telegram_bot_settings
set value = (value::jsonb || '{"gambling_hold_under": 1000}'::jsonb)::text
where key = 'request_decline' and not (value::jsonb ? 'gambling_hold_under');
