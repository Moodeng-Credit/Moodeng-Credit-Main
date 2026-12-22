-- Betting after we said yes once: show us it is a business, then sign for it (George, 2026-12-23).
--   "after we approve the first gambling related loan ... it was more than 500 pesos, show us evidence that people were
--    sending her money for it" ... "make her sign a contract where she swears she is not gambling herself ... for anyone
--    on the 2nd loan where we catch gambling above 500 pesos and they have proof and which we approve, they have to type
--    in their name".
--
-- Who: a person accepted their betting before (Approve on a request held for it, a proof link with it said ok, or let back
-- in after it with a loan behind them). For them only bets made AFTER that day count, so the same history sent again is
-- not a new find (app_private.bet_seen reads the days).
--   over ₱500 new      → their request waits (awaiting_proof, like any info we ask for) on a link that asks for proof that
--                        people sent them the money. No automatic no. A person looks at it.
--   that proof is ok   → a second link: a short promise, signed with their full name. The request waits until it is signed.
--   ₱500 or less, or the amount not read → waits for a person, as before.
-- Everyone else: the rules of 20261221100000 and 20261223100000 as they were.
--
-- When it is asked: when they ask for a loan, or at once if a request of theirs is on the board when the bets are found.
-- Never without a request. The reminders, the 24 hours and "Fund anyway" are the ones every link has (proof guard).
--
-- SETTING telegram_bot_settings.request_decline → "gambling_proof_over": 500. Missing or null = off (this migration does
-- not add it). RELEASE ORDER: this, the site, the functions, then the setting.
-- ROLLBACK: take gambling_proof_over out of the setting; everything is as before. public.borrower_promises stays.
set lock_timeout = '5s';

alter table public.borrower_statements add column if not exists bet_by_day jsonb;
comment on column public.borrower_statements.bet_by_day is 'Pesos bet per day, [{"d": "2026-12-09", "php": 200}]: tells new bets from ones a person accepted.';

create table if not exists public.borrower_promises (
  id uuid primary key default gen_random_uuid(),
  -- The record stays when the account goes.
  user_id uuid references public.users(id) on delete set null,
  kind text not null default 'betting' check (kind in ('betting')),
  -- The proof a person accepted (for_link) and the link it was signed on.
  for_link uuid unique,
  signed_on uuid,
  loan_id uuid,
  loan_amount numeric,
  signed_name text not null check (length(btrim(signed_name)) between 3 and 120),
  id_name text,
  lang text not null check (lang in ('en', 'fil')),
  -- The exact words they signed.
  body text not null,
  signed_at timestamptz not null default clock_timestamp()
);
create index if not exists borrower_promises_user_idx on public.borrower_promises (user_id);
alter table public.borrower_promises enable row level security;
revoke all on public.borrower_promises from public, anon, authenticated;
grant select on public.borrower_promises to authenticated;
drop policy if exists borrower_promises_admin_read on public.borrower_promises;
create policy borrower_promises_admin_read on public.borrower_promises for select to authenticated using (private.current_user_is_admin());

-- The words. One place: the page shows them and the signature keeps them.
create or replace function app_private.bet_promise_text(p_lang text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- FIL: native check
  select case when p_lang = 'fil' then
'Nangangako ako sa Moodeng Credit na:
1. Hindi ako nagsusugal.
2. Para sa mga customer ko ang mga bayad sa betting at game sites sa history ko. Sila ang nagpadala ng pera para dito.
3. Totoo ang proof na ipinadala ko.
4. Hindi ko gagamitin sa sugal ang loan mula sa Moodeng.

Kapag nalaman ng Moodeng na hindi ito totoo, isasara ang account ko habambuhay at hindi na ako makakahiram ulit. Kailangan ko pa ring bayaran ang loan na meron ako.'
  else
'I swear to Moodeng Credit that:
1. I do not gamble.
2. The payments to betting and game sites in my history were for my customers. They sent me the money for it.
3. The proof I sent is real.
4. I will not use a Moodeng loan for gambling.

If Moodeng finds out this is not true, my account will be closed for good and I can never borrow again. I must still pay back any loan I have.'
  end;
$$;

-- The line in pesos, or null = this rule is off (also when the proof guard is off: nothing would hold or remind).
create or replace function app_private.gambling_proof_over()
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s jsonb;
begin
  select t.value::jsonb into s from public.telegram_bot_settings t where t.key = 'request_decline';
  if lower(coalesce(s->>'mode', 'off')) <> 'on' or not coalesce((s->>'gambling')::boolean, true)
     or jsonb_typeof(s->'gambling_proof_over') is distinct from 'number' or (s->>'gambling_proof_over')::numeric < 0
     or not (select g.is_on from app_private.proof_guard_settings() g) then
    return null;
  end if;
  return (s->>'gambling_proof_over')::numeric;
exception when others then
  return null;
end;
$$;

create or replace function app_private.link_asks(p_items jsonb, p_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) i where i->>'id' = p_id);
$$;

-- What was bet after the day a person said yes. Days we know are split; an amount with no day counts as new. No yes = all.
create or replace function app_private.bet_php_after(p_php numeric, p_days jsonb, p_ok timestamptz)
returns numeric
language sql
stable
set search_path = ''
as $$
  select case when p_ok is null or jsonb_typeof(p_days) is distinct from 'array' then coalesce(p_php, 0)
    else (select coalesce(sum(x.php) filter (where x.d > (p_ok at time zone 'Asia/Manila')::date), 0)
                 -- Under a peso is rounding.
                 + case when coalesce(p_php, 0) - coalesce(sum(x.php), 0) >= 1 then p_php - coalesce(sum(x.php), 0) else 0 end
          from (select (e->>'d')::date as d, (e->>'php')::numeric as php from jsonb_array_elements(p_days) e
                where e->>'d' ~ '^\d{4}-\d{2}-\d{2}$' and jsonb_typeof(e->'php') = 'number') x) end;
$$;

-- app_private.betting_finds, but only papers that came in after p_ok, and in them only the bets after it. A link a person
-- said ok to still counts here: only the proof of the business (bet_business) answers for new betting.
create or replace function app_private.bet_seen(p_user uuid, p_since timestamptz, p_ok timestamptz)
returns table (src text, at timestamptz, php numeric, open integer, names text[])
language sql
stable
security definer
set search_path = ''
as $$
  select k.src, k.at, k.php, k.open, k.names
  from (
    select 'statement'::text as src, b.created_at as at,
           -- The rows' own days, or what was read on the photos and long PDFs, whichever is more.
           greatest(app_private.bet_php_after(b.bet_total_php, b.bet_by_day, p_ok), f.fresh) as php,
           case when f.open > 0 then f.open::integer when greatest(coalesce(b.bet_total_php, 0), f.php) > 0 and not (b.page_capped and f.n = 0) then 0 else 1 end as open,
           b.bet_names as names
    from public.borrower_statements b
    cross join lateral (
      select coalesce(sum(case when jsonb_typeof(x->'bet'->'php') = 'number' then (x->'bet'->>'php')::numeric end), 0) as php,
             coalesce(sum(case when jsonb_typeof(x->'bet'->'php') = 'number' then app_private.bet_php_after((x->'bet'->>'php')::numeric, x->'bet'->'days', p_ok) end), 0) as fresh,
             coalesce(sum(case when jsonb_typeof(x->'bet'->'open') = 'number' then (x->'bet'->>'open')::numeric end), 0) as open,
             count(*) filter (where jsonb_typeof(x->'bet') = 'object') as n
      from jsonb_array_elements(case when jsonb_typeof(b.files) = 'array' then b.files else '[]'::jsonb end) x) f
    where b.user_id = p_user and b.created_at >= p_since and cardinality(coalesce(b.bet_names, '{}'::text[])) > 0
    union all
    select f.src, f.at, coalesce(f.php, 0), f.open, f.names from app_private.betting_finds(p_user, p_since) f where f.src = 'sign-up'
    union all
    select 'paper', d.created_at,
           app_private.bet_php_after(case when jsonb_typeof(f->'bet'->'php') = 'number' then (f->'bet'->>'php')::numeric
             else replace(substring(f->>'detail' from 'PHP ([0-9][0-9,]*(?:\.[0-9]+)?) out'), ',', '')::numeric end, f->'bet'->'days', p_ok),
           case when jsonb_typeof(f->'bet'->'open') = 'number' then (f->'bet'->>'open')::numeric::integer
                when f->>'detail' ~ 'PHP [0-9][0-9,]*(\.[0-9]+)? out' then 0 else 1 end,
           '{}'::text[]
    from public.income_documents d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
    where d.user_id = p_user and d.created_at >= p_since and f->>'code' = 'gambling'
      and not (d.decision = 'approved' and coalesce(d.decided_by, 'auto') not like 'auto%' and d.decided_by not like 'AI%')
    union all
    select 'proof link', (q.bet_find->>'at')::timestamptz,
           app_private.bet_php_after(case when jsonb_typeof(q.bet_find->'php') = 'number' then (q.bet_find->>'php')::numeric end, q.bet_find->'days', p_ok),
           case when jsonb_typeof(q.bet_find->'open') = 'number' then (q.bet_find->>'open')::numeric::integer else 1 end,
           array(select n->>'name' from jsonb_array_elements(case when jsonb_typeof(q.bet_find->'names') = 'array' then q.bet_find->'names' else '[]'::jsonb end) n)
    from public.proof_requests q
    where q.user_id = p_user and q.bet_find->>'counts' = 'true' and (q.bet_find->>'at')::timestamptz >= p_since
  ) k
  where (p_ok is null or k.at > p_ok) and (k.php > 0 or k.open > 0);
$$;

-- When a person last accepted their betting; null = never. A link with betting on it said ok counts as the first yes only:
-- after that, only the proof of the business does.
create or replace function app_private.bet_ok_at(p_user uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    (select max(r.approved_at) from public.request_declines r
     where r.user_id = p_user and r.mode = 'hold' and r.reasons && array['gambling', 'small_betting']::text[]),
    (select a.team_cleared_at from public.linked_account_alerts a
     where a.user_id = p_user
       and exists (select 1 from public.loans f where f.borrower_user_id = p_user and f.funded_at is not null)
       and exists (select 1 from app_private.bet_seen(p_user, '-infinity', null) s where s.at < a.team_cleared_at)),
    (select min(q.reviewed_at) from public.proof_requests q
     where q.user_id = p_user and q.review = 'ok' and coalesce(q.reviewed_by, '') not like 'Papers %'
       and q.bet_find->>'counts' = 'true' and q.reviewed_at > (q.bet_find->>'at')::timestamptz),
    (select max(q.reviewed_at) from public.proof_requests q
     where q.user_id = p_user and q.review = 'ok' and coalesce(q.reviewed_by, '') not like 'Papers %'
       and app_private.link_asks(q.items, 'bet_business')));
$$;

-- Where they stand. null = this rule is not about them. stage: proof (over the line, nobody looked yet) | promise (proof
-- accepted, not signed) | small (a little, or not read) | none. p_bet = a paper being read right now, not saved yet.
create or replace function app_private.bet_gate_state(p_user uuid, p_bet jsonb default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_over numeric := app_private.gambling_proof_over();
  v_ok timestamptz;
  v_since timestamptz;
  v_php numeric;
  v_open int;
  v_names text[];
  v_found boolean;
  v_link uuid;
  v_out jsonb;
begin
  if v_over is null or p_user is null then return null; end if;
  if exists (select 1 from public.users u where u.id = p_user
             and (coalesce(u.is_test, false) or u.market = 'ID' or u.loan_access_status::text = 'rejected')) then return null; end if;
  v_ok := app_private.bet_ok_at(p_user);
  if v_ok is null then return null; end if;
  select now() - make_interval(days => s.days) into v_since from app_private.request_decline_settings() s;
  with seen as (
    select x.php, x.open, x.names from app_private.bet_seen(p_user, v_since, v_ok) x
    union all
    select app_private.bet_php_after(b.php, p_bet->'days', v_ok), b.open, '{}'::text[]
    from (select case when jsonb_typeof(p_bet->'php') = 'number' then (p_bet->>'php')::numeric else 0 end as php,
                 case when jsonb_typeof(p_bet->'open') = 'number' then (p_bet->>'open')::numeric::int else 0 end as open) b
    where p_bet is not null and (app_private.bet_php_after(b.php, p_bet->'days', v_ok) > 0 or b.open > 0))
  select count(*) > 0, max(s.php), coalesce(max(s.open), 0),
         (select coalesce(array_agg(distinct n), '{}') from seen y cross join lateral unnest(y.names) n)
    into v_found, v_php, v_open, v_names
  from seen s;
  v_out := jsonb_build_object('php', coalesce(v_php, 0), 'open', v_open, 'names', to_jsonb(v_names[1:4]), 'over', v_over);
  if v_php > v_over then return v_out || '{"stage": "proof"}'::jsonb; end if;
  select q.id into v_link from public.proof_requests q
  where q.user_id = p_user and q.review = 'ok' and coalesce(q.reviewed_by, '') not like 'Papers %' and app_private.link_asks(q.items, 'bet_business')
  order by q.reviewed_at desc limit 1;
  if v_link is not null and not exists (select 1 from public.borrower_promises p where p.for_link = v_link) then
    return v_out || jsonb_build_object('stage', 'promise', 'for', v_link);
  end if;
  return v_out || jsonb_build_object('stage', case when v_found then 'small' else 'none' end);
end;
$$;

-- Must this request wait for their proof or their signature? If so the link is out (made, or the old one brought back) and
-- it is their newest, which is what holds a request (proof_hold_needed).
create or replace function app_private.bet_gate(p_user uuid, p_loan uuid, p_bet jsonb default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  st jsonb;
  v_stage text;
  v_item jsonb;
  n public.proof_requests;
  t public.proof_requests;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('bet_gate:' || p_user::text, 0));
  st := app_private.bet_gate_state(p_user, p_bet);
  v_stage := st->>'stage';
  if v_stage is null or v_stage not in ('proof', 'promise') then return false; end if;
  if app_private.loan_funded_anyway(p_user, p_loan) or exists (select 1 from public.loan_cap_overrides o where o.loan_id = p_loan) then return false; end if;
  v_item := case v_stage
    when 'proof' then jsonb_build_object('id', 'bet_business', 'kind', 'proof', 'label', 'Proof that people sent you the money',
      'hint', 'We saw ' || case when jsonb_array_length(st->'names') > 0
                                then 'payments to ' || (select string_agg(x, ', ') from jsonb_array_elements_text(st->'names') x) else 'payments to betting sites' end
              || ' in your history. If they were for your customers, show us that they sent you the money: GCash receipts or your chats with them.')
    else jsonb_build_object('id', 'bet_promise', 'kind', 'promise', 'label', 'Sign your promise', 'hint', 'Read it, then type your full name.') end;
  select * into n from public.proof_requests p where p.user_id = p_user
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  select * into t from public.proof_requests p
  where p.user_id = p_user and p.status in ('open', 'submitted') and app_private.link_asks(p.items, v_item->>'id')
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  if t.id is not null and t.id = n.id and app_private.proof_link_holds(t, p_user) then return true; end if;
  -- We may be inside the update that puts this very request back on the board: the link we make must not start a second
  -- pass over the same row (sync_proof_holds stops on this mark), or both are undone and the request stays stuck.
  perform set_config('moodeng.bet_gate', 'on', true);
  if t.id is not null then
    update public.proof_requests p set sent_at = clock_timestamp(), expires_at = greatest(p.expires_at, now() + interval '7 days') where p.id = t.id;
    if t.status = 'open' then perform app_private.proof_request_call('proof_request_send', t.id); end if;
    perform set_config('moodeng.bet_gate', '', true);
    return true;
  end if;
  insert into public.proof_requests (user_id, items, created_by, next_to, created_at)
  values (p_user, jsonb_build_array(v_item), 'Betting rule', case when n.status = 'submitted' then n.id end, clock_timestamp())
  returning id into v_id;
  perform app_private.proof_request_call('proof_request_send', v_id);
  perform set_config('moodeng.bet_gate', '', true);
  return true;
end;
$$;

-- After "turned down" and "a person looks", before the papers: one thing is asked at a time.
create or replace function app_private.hold_request_bet_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if new.loan_status <> 'Requested' or new.borrower_user_id is null or new.lender_user_id is not null or new.funded_at is not null
       or new.on_hold_since is not null or coalesce(new.is_test, false) or new.market is not distinct from 'ID' then
      return new;
    end if;
    -- over_cap: a person is funding it past the cap.
    if tg_op = 'UPDATE' and (old.on_hold_since is null or old.on_hold_reason is not distinct from 'over_cap') then return new; end if;
    if app_private.bet_gate(new.borrower_user_id, new.id) then
      new.on_hold_since := now();
      new.on_hold_reason := 'awaiting_proof';
    end if;
  exception when others then
    -- Never stop someone from asking for a loan because this check broke.
    raise warning 'hold_request_bet_gate(%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists zz_hold_request_p2_bet_gate on public.loans;
create trigger zz_hold_request_p2_bet_gate before insert or update of on_hold_since on public.loans
  for each row execute function app_private.hold_request_bet_gate();

-- Betting was found just now (_shared/incomeDocGambling.ts). null = this rule is not about them, the usual one runs.
-- A request on the board is taken off and they are asked at once; one that already waits is asked when it comes loose.
create or replace function public.betting_proof_ask(p_user uuid, p_bet jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  st jsonb := app_private.bet_gate_state(p_user, p_bet);
  l public.loans;
  v_asked boolean := false;
begin
  if st is null then return null; end if;
  if st->>'stage' = 'proof' then
    select * into l from public.loans x
    where x.borrower_user_id = p_user and x.loan_status = 'Requested' and x.lender_user_id is null and x.funded_at is null
      and not coalesce(x.is_test, false) and x.on_hold_reason is distinct from 'not_sent'
    order by x.created_at desc limit 1;
    if l.id is not null and l.on_hold_since is null then
      v_asked := app_private.bet_gate(p_user, l.id, p_bet);
      perform app_private.sync_proof_holds(p_user);
    end if;
  end if;
  return st || jsonb_build_object('asked', v_asked, 'request', case when l.id is not null then jsonb_build_object('id', l.id, 'amount', l.loan_amount) end);
end;
$$;

create or replace function app_private.name_words(p text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct w), '{}') from regexp_split_to_table(
    regexp_replace(translate(lower(coalesce(p, '')), 'áàâäãåéèêëíìîïóòôöõúùûüñçÁÀÂÄÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÑÇ', 'aaaaaaeeeeiiiiooooouuuuncaaaaaaeeeeiiiiooooouuuunc'), '[^a-z]+', ' ', 'g'), ' ') w
  where length(w) >= 2;
$$;

-- They type their name under the promise. The name has to be theirs: two words of the name on their ID.
create or replace function public.sign_proof_promise(p_token text, p_name text, p_lang text default 'en')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.proof_requests;
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 120);
  v_lang text := case when p_lang = 'fil' then 'fil' else 'en' end;
  v_typed text[] := app_private.name_words(p_name);
  v_id_name text;
  v_id text[];
  v_for uuid;
  l public.loans;
  v_rest jsonb;
begin
  if p_token is null or length(p_token) < 20 then raise exception 'link not found'; end if;
  select * into r from public.proof_requests where token = p_token for update;
  if not found then raise exception 'link not found'; end if;
  if r.status <> 'open' or r.expires_at <= now() or not app_private.link_asks(r.items, 'bet_promise') then raise exception 'link closed'; end if;
  if cardinality(v_typed) < 2 then raise exception 'full name needed'; end if;
  select k.full_name into v_id_name from public.kyc_identities k
  where k.user_id = r.user_id and k.session_status ilike 'approved' and k.full_name is not null order by k.session_created_at desc limit 1;
  v_id := app_private.name_words(v_id_name);
  if cardinality(v_id) >= 2 and (select count(*) from unnest(v_typed) w where w = any (v_id)) < 2 then raise exception 'not the name on the ID'; end if;

  select q.id into v_for from public.proof_requests q
  where q.user_id = r.user_id and q.review = 'ok' and coalesce(q.reviewed_by, '') not like 'Papers %' and app_private.link_asks(q.items, 'bet_business')
  order by q.reviewed_at desc limit 1;
  select * into l from public.loans x where x.borrower_user_id = r.user_id and x.loan_status = 'Requested' and x.funded_at is null order by x.created_at desc limit 1;
  insert into public.borrower_promises (user_id, for_link, signed_on, loan_id, loan_amount, signed_name, id_name, lang, body)
  values (r.user_id, v_for, r.id, l.id, l.loan_amount, v_name, v_id_name, v_lang, app_private.bet_promise_text(v_lang))
  on conflict (for_link) do nothing;

  -- Anything else asked on the same link stays open.
  select coalesce(jsonb_agg(i order by o), '[]'::jsonb) into v_rest from jsonb_array_elements(r.items) with ordinality a(i, o) where i->>'id' <> 'bet_promise';
  if jsonb_array_length(v_rest) > 0 then
    update public.proof_requests set items = v_rest where id = r.id;
    return jsonb_build_object('ok', true, 'more', true);
  end if;
  update public.proof_requests
  set answers = answers || jsonb_build_object('bet_promise', jsonb_build_object('text', 'Signed by ' || v_name)),
      submitted_at = now(), submit_count = submit_count + 1,
      status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = 'Signed by them'
  where id = r.id;
  return jsonb_build_object('ok', true, 'more', false);
end;
$$;

revoke all on function app_private.bet_promise_text(text), app_private.gambling_proof_over(), app_private.link_asks(jsonb, text),
  app_private.bet_php_after(numeric, jsonb, timestamptz), app_private.bet_seen(uuid, timestamptz, timestamptz), app_private.bet_ok_at(uuid),
  app_private.bet_gate_state(uuid, jsonb), app_private.bet_gate(uuid, uuid, jsonb), app_private.hold_request_bet_gate(),
  app_private.name_words(text) from public, anon, authenticated;
revoke all on function public.betting_proof_ask(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.betting_proof_ask(uuid, jsonb) to service_role;
revoke all on function public.sign_proof_promise(text, text, text) from public;
grant execute on function public.sign_proof_promise(text, text, text) to anon, authenticated;

-- ---- Functions that were there: the live text of 2026-12-23 with the lines this rule needs -----------------------------

-- Betting a person accepted before: only new bets count, and over the line they are asked, not turned down.
CREATE OR REPLACE FUNCTION app_private.request_decline_reasons(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_gate jsonb;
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

  if cfg.gambling then v_gate := app_private.bet_gate_state(p_user); end if;
  if v_gate is not null then
    -- proof / promise: hold_request_bet_gate asks them. A little: a person looks, as for everyone.
    if v_gate->>'stage' = 'small' then
      v_found := true;
      v_hold := true;
      v_php := nullif((v_gate->>'php')::numeric, 0);
      v_open := (v_gate->>'open')::int;
      select coalesce(array_agg(x), '{}') into v_names from jsonb_array_elements_text(v_gate->'names') x;
    end if;
  elsif cfg.gambling then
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
$function$;

-- Keeps what was bet on each day.
CREATE OR REPLACE FUNCTION public.statement_save_read(p_id uuid, p_files jsonb, p_summary jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row public.borrower_statements;
  v_problems text[];
begin
  if jsonb_typeof(p_files) <> 'array' or jsonb_typeof(p_summary) <> 'object' or length(p_summary::text) > 8000 or length(p_files::text) > 8000 then
    raise exception 'bad_read' using errcode = '22023';
  end if;
  select * into v_row from public.borrower_statements s where s.id = p_id for update;
  if v_row.id is null or v_row.status <> 'open' then
    return false;
  end if;
  select coalesce(array_agg(distinct x), '{}') into v_problems
    from (select unnest(v_row.problems) x
          union select jsonb_array_elements_text(coalesce(p_summary->'problems', '[]'::jsonb))) p
   where x in ('wrong_doc', 'unreadable', 'blank', 'other_name', 'locked', 'old', 'picker_blocked', 'no_screenshot', 'password_failed', 'upload_failed');
  update public.borrower_statements s set
    -- A file read again (a locked one, once its password is given) replaces its first entry.
    files = (select coalesce(jsonb_agg(f), '[]'::jsonb) from (
               select f from jsonb_array_elements(s.files) f
                where not exists (select 1 from jsonb_array_elements(p_files) n where n->>'path' = f->>'path')
               union all select f from jsonb_array_elements(p_files) f limit 20) z),
    -- Only files that count: read or attached, not locked / failed / the wrong document / unreadable.
    files_count = least(20, (select count(*) from (
               select f from jsonb_array_elements(s.files) f
                where not exists (select 1 from jsonb_array_elements(p_files) n where n->>'path' = f->>'path')
               union all select f from jsonb_array_elements(p_files) f) z
             where coalesce(z.f->>'problem', '') not in ('locked', 'upload_failed', 'wrong_doc', 'unreadable'))),
    income_in_php = coalesce((p_summary->>'income_in_php')::integer, s.income_in_php),
    date_from = coalesce((p_summary->>'date_from')::date, s.date_from),
    date_to = coalesce((p_summary->>'date_to')::date, s.date_to),
    days_covered = coalesce((p_summary->>'days_covered')::smallint, s.days_covered),
    gaps = coalesce(p_summary->'gaps', s.gaps),
    bet_total_php = coalesce((p_summary->>'bet_total_php')::integer, s.bet_total_php),
    bet_days = coalesce((p_summary->>'bet_days')::smallint, s.bet_days),
    bet_names = coalesce((select array_agg(left(x, 40)) from (select jsonb_array_elements_text(p_summary->'bet_names') x limit 8) n), s.bet_names),
    bet_by_day = case when jsonb_typeof(p_summary->'bet_by_day') = 'array' then p_summary->'bet_by_day' else s.bet_by_day end,
    bet_hold = coalesce((p_summary->>'bet_hold')::boolean, s.bet_hold),
    lender_out_php = coalesce((p_summary->>'lender_out_php')::integer, s.lender_out_php),
    lender_names = coalesce((select array_agg(left(x, 40)) from (select jsonb_array_elements_text(p_summary->'lender_names') x limit 8) n), s.lender_names),
    holder_match = case when s.holder_match = false or (p_summary->>'holder_match')::boolean = false then false
                        else coalesce((p_summary->>'holder_match')::boolean, s.holder_match) end,
    unlock = case when p_summary->>'unlock' = 'typed' or s.unlock = 'typed' then 'typed'
                  when p_summary->>'unlock' = 'standard' or s.unlock = 'standard' then 'standard'
                  when p_summary->>'unlock' = 'failed' or s.unlock = 'failed' then 'failed' else null end,
    unlock_surname_match = case when s.unlock_surname_match = false or (p_summary->>'unlock_surname_match')::boolean = false then false
                                else coalesce((p_summary->>'unlock_surname_match')::boolean, s.unlock_surname_match) end,
    page_capped = s.page_capped or coalesce((p_summary->>'page_capped')::boolean, false),
    source_app = coalesce(s.source_app, case when p_summary->>'source_app' ~ '^[a-z0-9_]{2,20}$' then p_summary->>'source_app' end),
    route = coalesce(s.route, case when p_summary->>'route' in ('file', 'screenshots', 'photo', 'website', 'messenger', 'alternative') then p_summary->>'route' end),
    problems = v_problems,
    first_try_days_covered = coalesce(s.first_try_days_covered, (p_summary->>'days_covered')::smallint)
  where s.id = p_id;
  return true;
end;
$function$;

-- The page gets the words of the promise.
CREATE OR REPLACE FUNCTION public.get_proof_request(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.proof_requests;
  first_name text;
begin
  if p_token is null or length(p_token) < 20 then return null; end if;
  select * into r from public.proof_requests where token = p_token;
  if not found then return null; end if;
  if r.opened_at is null then
    update public.proof_requests set opened_at = now() where id = r.id;
  end if;
  select split_part(trim(coalesce(u.display_name, '')), ' ', 1) into first_name
  from public.users u where u.id = r.user_id;
  -- An initial ("G.") reads oddly in "Hi G.!" — leave the name out then.
  if length(regexp_replace(coalesce(first_name, ''), '[^[:alpha:]]', '', 'g')) < 2 then first_name := null; end if;

  return jsonb_build_object(
    'first_name', nullif(first_name, ''),
    'message', r.message,
    'items', r.items,
    'stage', case
      when r.status = 'open' and r.expires_at <= now() then 'expired'
      when r.status = 'open' then 'open'
      when r.status = 'submitted' then 'submitted'
      else 'done' end,
    'ask_again', case when r.status = 'open' and r.review = 'ask_again' then r.review_note end,
    'answers', r.answers,
    'file_counts', (
      select coalesce(jsonb_object_agg(item, n), '{}'::jsonb)
      from (select f->>'item' as item, count(*) as n from jsonb_array_elements(r.files) f group by 1) c
    ),
    'submitted_at', r.submitted_at
  ) || case when r.created_by = 'Papers rule' then jsonb_build_object(
    'papers_rule', true,
    'on_file', (select coalesce(jsonb_agg(x->'label' order by o), '[]'::jsonb)
                from jsonb_array_elements(case when jsonb_typeof(r.papers) = 'array' then r.papers else '[]'::jsonb end) with ordinality t(x, o)
                where x->>'done' = 'true'))
  else '{}'::jsonb end || case when r.created_by = 'Betting rule' then '{"request_waits": true}'::jsonb else '{}'::jsonb end
  || case when r.status = 'open' and app_private.link_asks(r.items, 'bet_promise') then jsonb_build_object(
    'promise', jsonb_build_object('en', app_private.bet_promise_text('en'), 'fil', app_private.bet_promise_text('fil')))
  else '{}'::jsonb end;
end;
$function$;

-- Nobody can say "looks good" to a promise that is not signed.
CREATE OR REPLACE FUNCTION public.review_proof_request(p_id uuid, p_review text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  who text;
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only'; end if;
  if p_review not in ('ok', 'ask_again') then raise exception 'ok or ask_again'; end if;
  if p_review = 'ask_again' and length(trim(coalesce(p_note, ''))) = 0 then raise exception 'say what is still missing'; end if;
  if exists (select 1 from public.proof_requests p where p.id = p_id and app_private.link_asks(p.items, 'bet_promise')) then
    raise exception 'they have to sign this one themselves';
  end if;
  select coalesce(a.display_name, 'admin') into who from public.admin_users a where a.user_id = auth.uid() and a.active limit 1;

  update public.proof_requests
  set review = p_review,
      review_note = case when p_review = 'ask_again' then left(trim(p_note), 500) else nullif(left(trim(coalesce(p_note, '')), 500), '') end,
      reviewed_at = now(),
      reviewed_by = coalesce(who, 'admin'),
      status = case when p_review = 'ask_again' then 'open' else 'reviewed' end,
      expires_at = case when p_review = 'ask_again' then greatest(expires_at, now() + interval '7 days') else expires_at end
  where id = p_id;
  if not found then raise exception 'not found'; end if;

  if p_review = 'ask_again' then perform app_private.proof_request_call('proof_request_send', p_id); end if;
end;
$function$;

-- Approve says yes to their proof; the promise is still theirs to sign.
CREATE OR REPLACE FUNCTION public.admin_request_approve(p_user uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  for r in select pr.id from public.proof_requests pr where pr.user_id = p_user and pr.status in ('open', 'submitted')
             and not app_private.link_asks(pr.items, 'bet_promise') loop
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
$function$;

-- The text for people without an email fits the person too.
CREATE OR REPLACE FUNCTION private.approved_sms(p_user uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_digits   text;
  v_key      text;
  v_sender   text;
  v_response extensions.http_response;
  v_words    text;
  v_request  numeric;
begin
  if not private.call_sms_enabled() then return 'off'; end if;

  v_digits := coalesce(private.call_sms_digits(p_user),
                       private.call_sms_normalize((select whatsapp_number from public.users where id = p_user)));
  if v_digits is null then return 'no_number'; end if;

  select nullif(btrim(decrypted_secret), '') into v_key from vault.decrypted_secrets where name = 'UNISMS_SECRET_KEY' limit 1;
  select nullif(btrim(decrypted_secret), '') into v_sender from vault.decrypted_secrets where name = 'UNISMS_SENDER_ID' limit 1;
  if v_key is null or v_sender is null then return 'failed'; end if;

  select l.loan_amount into v_request from public.loans l
  where l.borrower_user_id = p_user and l.loan_status = 'Requested' and l.funded_at is null and l.on_hold_reason is distinct from 'not_sent'
    and l.created_at > now() - interval '7 days' order by l.created_at desc limit 1;
  v_words := case
    when v_request > 0 then 'We have your $' || trim_scale(v_request) || ' loan request. You don''t need to make a new one.'
    when exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.loan_status = 'Lent' and l.refunded_at is null)
      then 'Welcome back! Open the Moodeng app to see your next loan.'
    else 'Open the Moodeng app and tap Borrow to ask for your first loan. The last step is a quick ID check.' end;

  begin
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '1500');
    v_response := extensions.http((
      'POST',
      'https://unismsapi.com/api/sms',
      array[extensions.http_header('Authorization',
        'Basic ' || replace(encode(convert_to(v_key || ':', 'UTF8'), 'base64'), E'\n', ''))],
      'application/json',
      jsonb_build_object('recipient', '+' || v_digits,
        'content', 'Moodeng Credit: you''re approved! ' || v_words,
        'sender_id', v_sender)::text
    )::extensions.http_request);
  exception when others then
    return 'unconfirmed';
  end;

  return case
    when v_response.status between 200 and 299 then 'sent'
    when v_response.status = 422 and v_response.content ~* 'smart|tnt|sun' then 'rejected_network'
    else 'failed' end;
exception when others then
  return 'failed';
end;
$function$;

-- Not from inside bet_gate: it runs while one of these rows is being changed.
CREATE OR REPLACE FUNCTION app_private.sync_proof_holds(p_user uuid DEFAULT NULL::uuid)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  l public.loans;
  needed boolean;
  rejected boolean;
  starts timestamptz;
  missed boolean;
  back uuid[] := '{}';
begin
  if current_setting('moodeng.bet_gate', true) = 'on' then return back; end if;
  for l in
    select * from public.loans x
    where x.loan_status = 'Requested' and x.lender_user_id is null and x.funded_at is null
      and (p_user is null or x.borrower_user_id = p_user)
      and (x.on_hold_since is null or x.on_hold_reason = 'awaiting_proof')
  loop
    if l.on_hold_reason = 'awaiting_proof' then
      begin
        perform app_private.papers_recheck(l);
      exception when others then
        raise warning 'sync_proof_holds(%): %', l.id, sqlerrm;
      end;
      -- Closing a link above runs this again for them (proof_request_syncs_holds): it may be back on the board already.
      select * into l from public.loans x where x.id = l.id and x.loan_status = 'Requested' and x.on_hold_reason = 'awaiting_proof';
      if not found then continue; end if;
    end if;
    needed := app_private.proof_hold_needed(l);
    if needed and l.on_hold_since is null then
      update public.loans set on_hold_since = now(), on_hold_reason = 'awaiting_proof' where id = l.id and on_hold_since is null;
    elsif not needed and l.on_hold_reason = 'awaiting_proof' then
      select coalesce(u.loan_access_status::text, '') = 'rejected', u.video_call_starts_at into rejected, starts
      from public.users u where u.id = l.borrower_user_id;
      if rejected then continue; end if;                           -- turned down: never back on the board
      -- A missed call is its own hold (same rule as hold_requests_on_call_change): parking for info may have covered it.
      select v.kind = 'no_show' and v.recorded_at > coalesce(
               (select max(f.funded_at) from public.loans f where f.borrower_user_id = l.borrower_user_id), '-infinity'::timestamptz)
        into missed
      from public.video_call_no_shows v
      where v.user_id = l.borrower_user_id and v.active order by v.recorded_at desc limit 1;
      if not coalesce(missed, false) then
        update public.loans set on_hold_since = null, on_hold_reason = null where id = l.id and on_hold_reason = 'awaiting_proof';
        back := back || l.id;
      elsif starts > now() then                                    -- they booked again: shown, and held if they cancel
        update public.loans set on_hold_since = null, on_hold_reason = 'rebooked' where id = l.id and on_hold_reason = 'awaiting_proof';
        back := back || l.id;
      else
        update public.loans set on_hold_since = now(), on_hold_reason = 'no_show' where id = l.id and on_hold_reason = 'awaiting_proof';
      end if;
    end if;
  end loop;
  return back;
end;
$function$;
