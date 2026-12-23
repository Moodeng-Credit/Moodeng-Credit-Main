-- The betting contract (George, 2026-12-23): "no more than 5% of take home pay ... make them sign it ... if they try to
-- hide gambling on their next proof of income we will reject them completely".
--
-- The signed promise of 20261223150000 has one text, for people whose customers pay them to load betting accounts. This
-- adds the second one, for betting by them or by someone who shares their account: what they told us about it, their
-- limit in pesos (5% of the take-home pay on their payslips), and what happens over the limit or when it is hidden.
-- Same link, same page, same signature; the item on the link carries the terms: {"id": "bet_promise", "terms": "limit", ...}.
--
-- A signed contract counts as "we accepted the betting up to now" (bet_ok_at): only bets after that day are new.
-- Nothing is asked of anybody by this file. app_private.bet_contract_send sends one, for a person's own words we accepted.
-- ROLLBACK: put back bet_ok_at, get_proof_request and sign_proof_promise of 20261223150000. The signed rows stay.
set lock_timeout = '5s';

alter table public.borrower_promises
  add column if not exists terms text not null default 'business' check (terms in ('business', 'limit')),
  add column if not exists said text,
  add column if not exists pay_php numeric,
  add column if not exists percent numeric,
  add column if not exists limit_php numeric;
comment on column public.borrower_promises.said is 'terms limit: what they told us about the betting, as it stands in the words they signed.';
comment on column public.borrower_promises.limit_php is 'terms limit: the most betting in a month, in pesos. Null = their take-home pay was not known.';

-- One month of take-home pay from the newest whole month of payslips we read. Null = not known, never a guess.
create or replace function app_private.take_home_php(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select x.net from (
    select (p.payslip_month->>'net')::numeric / greatest(1, coalesce((p.payslip_month->>'months')::numeric, 1)) as net, p.created_at as at
    from public.pre_screenings p
    where p.user_id = p_user and p.payslip_month->>'status' = 'full' and p.payslip_month->>'agreed' = 'true'
      and jsonb_typeof(p.payslip_month->'net') = 'number'
    union all
    select s.net, d.created_at
    from public.income_documents d
    cross join lateral (
      select sum((e->>'net_pay')::numeric) as net, count(*) as n, bool_and(jsonb_typeof(e->'net_pay') = 'number') as all_read
      from jsonb_array_elements(case when jsonb_typeof(d.extracted->'slips') = 'array' then d.extracted->'slips' else '[]'::jsonb end) e) s
    where d.user_id = p_user and d.status = 'done' and d.doc_type = 'payslip' and coalesce(d.decision, '') <> 'declined'
      and d.verdict is distinct from 'resend' and d.metrics->'pay_month'->>'status' = 'full'
      and s.all_read and s.n = (d.metrics->'pay_month'->>'count')::numeric
  ) x where x.net > 0 order by x.at desc limit 1;
$$;

-- The words. One place: the page shows them and the signature keeps them.
create or replace function app_private.bet_contract_text(p_lang text, p_item jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  fil boolean := p_lang = 'fil';
  v_said text := nullif(btrim(regexp_replace(coalesce(p_item->>'said', ''), '\s+', ' ', 'g')), '');
  v_pct text := trim_scale(coalesce((p_item->>'percent')::numeric, 5))::text;
  v_limit text := to_char((p_item->>'limit')::numeric, 'FM999,999,990');
  v_pay text := to_char((p_item->>'pay')::numeric, 'FM999,999,990');
begin
  -- FIL: native check
  if fil then
    return 'Kasunduan ko sa Moodeng Credit:' || E'\n\n'
      || '1. Totoo ang sinabi ko tungkol sa mga bayad sa sugal sa history ko.'
      || case when v_said is not null then ' Ang sinabi ko: “' || v_said || '”' else '' end || E'\n\n'
      || '2. Ang sugal sa kahit anong account na gamit ko o kahati ako, ako man o ibang tao ang naglaro, ay hindi lalampas sa '
      || case when v_limit is not null then '₱' || v_limit || ' sa isang buwan. Ito ay ' || v_pct || '% ng take-home pay ko na ₱' || v_pay || ' sa isang buwan.'
              else v_pct || '% ng take-home pay ko sa isang buwan.' end || E'\n\n'
      || '3. Hindi ko gagamitin sa sugal ang loan mula sa Moodeng.' || E'\n\n'
      || '4. Kapag hiningi ng Moodeng ang money history ko, ipapadala ko ang buong buwan, mula sa bawat account na gamit ko o kahati ako. '
      || 'Wala akong itatago, puputulin, o babaguhin, at hindi ko ililipat ang sugal sa ibang account.' || E'\n\n'
      || '5. Kapag may sugal, sasabihin ko agad. Hindi isasara ang account ko dahil lang nagsabi ako ng totoo.' || E'\n\n'
      || 'Kapag lumampas ang sugal sa limit na ito, hindi ako bibigyan ng Moodeng ng bagong loan.' || E'\n\n'
      || 'Kapag nagtago ako ng sugal, isasara ang account ko habambuhay at hindi na ako makakahiram ulit. Kailangan ko pa ring bayaran ang loan na meron ako.';
  end if;
  return 'My agreement with Moodeng Credit:' || E'\n\n'
    || '1. What I told Moodeng about the betting payments in my history is true.'
    || case when v_said is not null then ' I said: “' || v_said || '”' else '' end || E'\n\n'
    || '2. Betting from any account I use or share, by me or by anyone else, will not be more than '
    || case when v_limit is not null then '₱' || v_limit || ' a month. That is ' || v_pct || '% of my take-home pay of ₱' || v_pay || ' a month.'
            else v_pct || '% of my take-home pay a month.' end || E'\n\n'
    || '3. I will not use a Moodeng loan for betting.' || E'\n\n'
    || '4. When Moodeng asks for my money history, I will send the whole month, from every account I use or share. '
    || 'I will not hide, cut or change anything, and I will not move betting to another account.' || E'\n\n'
    || '5. If there is betting, I will say so first. My account is not closed just because I told the truth.' || E'\n\n'
    || 'If betting goes over this limit, Moodeng will not give me a new loan.' || E'\n\n'
    || 'If I hide betting, my account will be closed for good and I can never borrow again. I must still pay back any loan I have.';
end;
$$;

-- What goes on the link, with their numbers of today.
create or replace function app_private.bet_contract_item(p_user uuid, p_said text, p_percent numeric default 5)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object('id', 'bet_promise', 'kind', 'promise', 'terms', 'limit',
    'label', 'Read and sign your agreement', 'hint', 'It is about betting. Read it, then type your full name.',
    'said', nullif(left(btrim(coalesce(p_said, '')), 300), ''), 'percent', p_percent,
    'pay', round(t.pay), 'limit', floor(t.pay * p_percent / 100)))
  from (select app_private.take_home_php(p_user) as pay) t;
$$;

-- A person accepted what they said about it (Messenger, a call): send the contract. Their request waits for it like for any
-- info we ask for. Returns the link.
create or replace function app_private.bet_contract_send(p_user uuid, p_said text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('bet_gate:' || p_user::text, 0));
  select p.id into v_id from public.proof_requests p
  where p.user_id = p_user and p.status = 'open' and p.expires_at > now() and app_private.link_asks(p.items, 'bet_promise') limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.proof_requests (user_id, items, created_by, created_at, sent_at)
  values (p_user, jsonb_build_array(app_private.bet_contract_item(p_user, p_said)), 'Betting rule', clock_timestamp(), clock_timestamp())
  returning id into v_id;
  -- Held for a person because of the betting: now it is their turn, and their home screen says so.
  update public.loans l set on_hold_since = now(), on_hold_reason = 'awaiting_proof'
  where l.borrower_user_id = p_user and l.loan_status = 'Requested' and l.lender_user_id is null and l.funded_at is null and l.on_hold_reason = 'team_check';
  perform app_private.proof_request_call('proof_request_send', v_id);
  return v_id;
end;
$$;

revoke all on function app_private.take_home_php(uuid), app_private.bet_contract_text(text, jsonb), app_private.bet_contract_item(uuid, text, numeric),
  app_private.bet_contract_send(uuid, text) from public, anon, authenticated;

-- A signature is a yes too: what was there when they signed is not a new find.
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
       and app_private.link_asks(q.items, 'bet_business')),
    (select max(b.signed_at) from public.borrower_promises b where b.user_id = p_user and b.terms = 'limit'));
$$;

-- The two functions that show and keep the words, patched in place. A piece that is not found once stops the migration.
do $do$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      (1, 'public.get_proof_request(text)',
       E'''promise'', jsonb_build_object(''en'', app_private.bet_promise_text(''en''), ''fil'', app_private.bet_promise_text(''fil'')))',
       E'''promise'', (select case when i->>''terms'' = ''limit''\n'
       || E'        then jsonb_build_object(''terms'', ''limit'', ''en'', app_private.bet_contract_text(''en'', i), ''fil'', app_private.bet_contract_text(''fil'', i))\n'
       || E'        else jsonb_build_object(''en'', app_private.bet_promise_text(''en''), ''fil'', app_private.bet_promise_text(''fil'')) end\n'
       || E'      from jsonb_array_elements(r.items) i where i->>''id'' = ''bet_promise'' limit 1))'),
      (2, 'public.sign_proof_promise(text,text,text)', E'  v_rest jsonb;\nbegin', E'  v_rest jsonb;\n  v_item jsonb;\nbegin'),
      (3, 'public.sign_proof_promise(text,text,text)',
       E'  select * into l from public.loans x where',
       E'  select i into v_item from jsonb_array_elements(r.items) i where i->>''id'' = ''bet_promise'' limit 1;\n'
       || E'  if v_item->>''terms'' = ''limit'' then v_for := null; end if;\n'
       || E'  select * into l from public.loans x where'),
      (4, 'public.sign_proof_promise(text,text,text)',
       E'(user_id, for_link, signed_on, loan_id, loan_amount, signed_name, id_name, lang, body)',
       E'(user_id, for_link, signed_on, loan_id, loan_amount, signed_name, id_name, lang, body, terms, said, pay_php, percent, limit_php)'),
      (5, 'public.sign_proof_promise(text,text,text)',
       E'v_lang, app_private.bet_promise_text(v_lang))',
       E'v_lang,\n    case when v_item->>''terms'' = ''limit'' then app_private.bet_contract_text(v_lang, v_item) else app_private.bet_promise_text(v_lang) end,\n'
       || E'    coalesce(v_item->>''terms'', ''business''), v_item->>''said'', (v_item->>''pay'')::numeric, (v_item->>''percent'')::numeric, (v_item->>''limit'')::numeric)')
    ) t(n, fn, old, new) order by n
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception 'step %: % does not have the expected text once', r.n, r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end;
$do$;
