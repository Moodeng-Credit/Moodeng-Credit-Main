-- Betting in a history that came back on a proof link (Emma + George, 2026-12-22): a borrower's GCash PDF with ten betting
-- lines was only "the AI is worried": no post named it, their page said "None found", and the rule for betting never ran.
--
-- proof_requests.bet_find: what the line check found in the files (_shared/proofBets.ts writes it, admins read it; no
-- borrower function returns it). app_private.betting_finds reads it like every other paper, so a new loan request meets
-- the same rule: 1,000 pesos or more = turned down, less or not read = waits for a person.
-- hold_request_for_bets also takes the request of someone who gets no new loans off the board, with the right reason.
--
-- RELEASE ORDER: this first, then kyc-cross-check. ROLLBACK: betting_finds and hold_request_for_bets from
-- 20261223100000_small_betting_hold.sql; the column can stay.
set lock_timeout = '5s';

alter table public.proof_requests add column if not exists bet_find jsonb;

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
             and p.team_decided_by not like 'auto%' and p.team_decided_by not like 'AI %' and p.team_decided_by not like 'AI(%')
  union all
  -- A history on a proof link (_shared/proofBets.ts; "counts" = a money history of their own with a name from our list).
  -- Not one a person said ok to after it was found ("Papers pass" is not a look at the file), and not from before a
  -- person let them back in.
  select 'proof link', (q.bet_find->>'at')::timestamptz,
         nullif(case when jsonb_typeof(q.bet_find->'php') = 'number' then (q.bet_find->>'php')::numeric end, 0),
         case when jsonb_typeof(q.bet_find->'open') = 'number' then (q.bet_find->>'open')::numeric::integer else 1 end,
         array(select n->>'name' from jsonb_array_elements(case when jsonb_typeof(q.bet_find->'names') = 'array' then q.bet_find->'names' else '[]'::jsonb end) n)
  from public.proof_requests q
  where q.user_id = p_user and q.bet_find->>'counts' = 'true' and (q.bet_find->>'at')::timestamptz >= p_since
    and not coalesce(q.review = 'ok' and coalesce(q.reviewed_by, '') <> 'Papers pass' and q.reviewed_at > (q.bet_find->>'at')::timestamptz, false)
    and not exists (select 1 from public.linked_account_alerts c where c.user_id = p_user and c.team_cleared_at > (q.bet_find->>'at')::timestamptz);
$$;
revoke all on function app_private.betting_finds(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.hold_request_for_bets(p_user uuid, p_facts jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.loans;
  v_reason text := case when coalesce((p_facts->>'bet_php')::numeric, 0) >= app_private.small_bets_under() then 'gambling' else 'small_betting' end;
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
  values (p_user, l.id, l.tracking_id, l.loan_amount, array[v_reason],
          jsonb_strip_nulls(coalesce(p_facts, '{}'::jsonb)) || '{"was_on_board": true}'::jsonb, 'hold');
  update public.loans set on_hold_since = now(), on_hold_reason = 'team_check' where id = l.id;
  return jsonb_build_object('id', l.id, 'amount', l.loan_amount);
end;
$$;
revoke all on function public.hold_request_for_bets(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.hold_request_for_bets(uuid, jsonb) to service_role;
