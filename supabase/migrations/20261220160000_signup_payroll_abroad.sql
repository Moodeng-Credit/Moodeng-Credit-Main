-- SIGN-UP PAYROLL PATH, part 2 (stacked on 20261220120000_signup_payroll_path; behind the same switch, which is off).
-- NOT applied by the PR that adds it: the team applies it, AFTER 20261220120000 (the guard below stops otherwise).
-- Only rows stamped rules.payroll are touched by anything here; every other row works exactly as today.
--
--   1. "Who pays you?" (card payer: here | abroad) and a client abroad's own card (card abroad: how it reaches them,
--      the client's name and the pay card's questions). A client abroad is kept in the sign-up answers ONLY: picking
--      abroad drops "How do you get paid?" and "Your pay" from the draft, "How do you get paid?" is refused while abroad
--      is picked, and intake_place is NOT changed (it only ever writes users.pay_route from a who = employer answer,
--      which a client abroad never has).
--   2. public.intake_company_pairs: the pairs the team marked "Same company" (team-only: RLS on, no policies, nothing
--      granted to the app's users), written only by public.intake_same_company (admins only, for a stamped row held with
--      "the company they typed is not the employer on the payslip"). The tap never changes that row: the team decides it
--      by hand as today. The server reads the pairs for NEW evaluations (intakeCompanyPairs.ts) and never counts a pair
--      for the row it came from. The names are kept as typed and as read; the one normaliser is the server's
--      (payroll.ts companyKey), so there is no second copy here to drift.
--   3. public.intake_payroll_counts(): the counts block on the admin pre-screening page (admins only, last 30 days).
--
-- Replaces two functions of 20261220120000 (pre_screening_intake_save, app_private.intake_full_value_ok). The guard
-- compares them with 20261220120000's own: md5 of the body together with security definer, the settings (search_path)
-- and the volatility, the same hash 20261220120000's guard uses. If 20261220120000 changes later, the "was" hashes below
-- must be worked out again from it. The guard protects only when the file runs as one transaction that stops on the
-- first error (supabase db push, the MCP's apply_migration, psql -1 -v ON_ERROR_STOP=1); plain psql -f goes on.

-- ── 0. check before replacing ─────────────────────────────────────────────────────────────────────────
do $guard$
declare
   f record;
   h text;
begin
   -- Part 1 first: without it the payroll path's own checks are not there.
   if to_regprocedure('app_private.intake_payroute_ok(jsonb)') is null or to_regprocedure('app_private.signup_payroll_path_on(uuid)') is null
      or to_regprocedure('app_private.intake_name_text(text)') is null then
      raise exception 'apply 20261220120000_signup_payroll_path first';
   end if;
   for f in
      select * from (values
         ('public.pre_screening_intake_save(text, text, jsonb)', '2f485089025c9a0fea7917aeae9ac336', '4dbd17a0205de8f4f2ea7cf6704fc479'),
         ('app_private.intake_full_value_ok(text, jsonb, text, boolean)', '4ef4aeffad4868e8da43c7468535638a', '0fb629b3f9ad042e2f74b9fd178f1b47')
      ) as t(fn, was, mine)
   loop
      select md5(p.prosrc || '|' || p.prosecdef::text || '|' || coalesce(array_to_string(p.proconfig, ','), '') || '|' || p.provolatile::text)
        into h from pg_proc p where p.oid = to_regprocedure(f.fn);
      if h is distinct from f.was and h is distinct from f.mine then
         raise exception '% is not the version of 20261220120000: apply that first, or compare before applying', f.fn
            using detail = format('Expected 20261220120000''s version (hash %s) or this file''s own (hash %s); found hash %s.', f.was, f.mine, coalesce(h, 'none'));
      end if;
   end loop;
end
$guard$;

-- ── 1. a client abroad ─────────────────────────────────────────────────────────────────────────────────
-- The client-abroad card (cards.ts validAbroad): how it reaches them, the client's name (refused like a company's), and
-- the pay card's own checks (intake_payroute_ok, given the client as the sender: never saved that way).
create or replace function app_private.intake_abroad_ok(v jsonb)
returns boolean
language plpgsql
immutable
set search_path to ''
as $function$
begin
  if not app_private.intake_keys_ok(v, array['via', 'client', 'where', 'account', 'when', 'days', 'amount']) then return false; end if;
  if coalesce(v->>'via', '') not in ('wise', 'paypal', 'payoneer', 'upwork', 'remit', 'bank') then return false; end if;
  if jsonb_typeof(v->'client') is distinct from 'string' or length(app_private.intake_name_text(v->>'client')) < 2 or length(v->>'client') > 60 then return false; end if;
  return app_private.intake_payroute_ok((v - 'via' - 'client') || jsonb_build_object('who', 'employer', 'from', v->'client'));
end;
$function$;
comment on function app_private.intake_abroad_ok(jsonb) is
  'Sign-up payroll path, a client abroad: the card''s answer (via, client, where, account, when, days, amount). Sign-up answers only: never users.pay_route.';
revoke all on function app_private.intake_abroad_ok(jsonb) from public, anon, authenticated;

-- The full list's check (20261220120000), with "Who pays you?" and the client-abroad card.
create or replace function app_private.intake_full_value_ok(p_card text, v jsonb, p_token text, p_full boolean)
returns boolean
language plpgsql
stable
set search_path to ''
as $function$
declare
  s text := case when jsonb_typeof(v) = 'string' then v #>> '{}' end;
begin
  -- Not stamped: exactly the old check (and the new cards are not on its list).
  if not coalesce(p_full, false) then
    return coalesce(app_private.intake_value_ok(p_card, v, p_token), false);
  end if;
  if v is null or length(v::text) > 2000 then return false; end if;
  case p_card
    when 'worktime' then
      return jsonb_typeof(v) = 'object'
        and (not (v ? 'hours') or app_private.intake_int_ok(v->'hours', 1, 24))
        and coalesce(app_private.intake_value_ok('worktime', v - 'hours', p_token), false);
    when 'appdebt' then
      return jsonb_typeof(v) = 'object'
        and (not (v ? 'gscore') or app_private.intake_gscore_ok(v->'gscore'))
        and coalesce(app_private.intake_value_ok('appdebt', v - 'gscore', p_token), false);
    when 'jobstart' then
      return s in ('lt4', '4to12', 'gt12');
    when 'apphist' then
      if not app_private.intake_keys_ok(v, array['used', 'why', 'gscore']) then return false; end if;
      -- The phone's shape exactly (cards.ts apphist): "no" carries why and gscore, both null.
      if v->>'used' = 'no' then
        return v->'why' = 'null'::jsonb and v->'gscore' = 'null'::jsonb;
      end if;
      return v->>'used' = 'yes' and jsonb_typeof(v->'why') = 'string'
        and v->>'why' in ('limit', 'interest', 'no', 'late', 'options', 'rather')
        and v ? 'gscore' and app_private.intake_gscore_ok(v->'gscore');
    -- PAYROLL PATH (20261220120000).
    when 'jobkind' then
      return app_private.intake_keys_ok(v, array['v', 'company']) and v->>'v' in ('bpo', 'va', 'other')
        and jsonb_typeof(v->'company') = 'string' and length(app_private.intake_name_text(v->>'company')) >= 2 and length(v->>'company') <= 60
        and app_private.pay_route_name_ok(v->>'company') and app_private.intake_no_link(v->>'company');
    when 'payroute' then
      -- The pay card's sender is the company on the job card, word for word (case and spaces aside): the pay check
      -- looks for that company's money, never another name typed here (the phone copies it; cards.ts payCheckState).
      return app_private.intake_payroute_ok(v)
        and exists (
          select 1 from public.pre_screenings ps
          where ps.token = p_token
            and lower(app_private.intake_name_text(ps.draft_intake->'jobkind'->>'company')) <> ''
            and lower(app_private.intake_name_text(ps.draft_intake->'jobkind'->>'company')) = lower(app_private.intake_name_text(v->>'from')));
    when 'paymatch' then
      return app_private.intake_keys_ok(v, array['v', 'path']) and v->>'v' in ('ok', 'anyway')
        and jsonb_typeof(v->'path') = 'string' and length(v->>'path') <= 200 and position('..' in v->>'path') = 0
        and starts_with(v->>'path', p_token || '/intake-gcash-');
    when 'famsend' then
      if not app_private.intake_keys_ok(v, array['has', 'amount']) then return false; end if;
      if v->>'has' = 'no' then return v->'amount' = 'null'::jsonb; end if;
      return v->>'has' = 'yes' and app_private.intake_peso_ok(v->'amount');
    -- Sellers and family money on the path: where the money comes in (a saved answer there), and who sends it.
    when 'lands' then
      return s in ('gcash', 'maya', 'bank', 'cash');
    when 'famname' then
      return s is not null and length(app_private.intake_name_text(s)) >= 2 and length(s) <= 40 and app_private.pay_route_name_ok(s) and app_private.intake_no_link(s);
    -- PAYROLL PATH, part 2 (20261220160000): "Who pays you?" and a client abroad.
    when 'payer' then
      return s in ('here', 'abroad');
    when 'abroad' then
      return app_private.intake_abroad_ok(v);
    else
      return coalesce(app_private.intake_value_ok(p_card, v, p_token), false);
  end case;
end;
$function$;
comment on function app_private.intake_full_value_ok(text, jsonb, text, boolean) is
  'Income questions: the check for one answer. p_full (rules.full_list or rules.payroll stamped) adds hours, GScore, jobstart, apphist and the payroll path''s jobkind, payroute, paymatch, famsend, lands, famname, payer, abroad; otherwise exactly intake_value_ok.';
revoke all on function app_private.intake_full_value_ok(text, jsonb, text, boolean) from public, anon, authenticated;

-- One card, saved as they go (20261220120000), with "Who pays you?" and the client-abroad card: picking abroad drops
-- "How do you get paid?" and "Your pay"; picking here drops the client-abroad answer; each card only fits its own pick.
CREATE OR REPLACE FUNCTION public.pre_screening_intake_save(p_token text, p_card text, p_value jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.pre_screenings;
  v_draft jsonb;
  v_full boolean;
  v_payroll boolean;
  v_now jsonb;
  v_docs jsonb;
  v_read jsonb;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  -- Sign-up payroll path (20261220120000): stamped at the start only; read from the row, never from the switch now. It
  -- implies the full list.
  v_payroll := coalesce(s.intake_reads->'rules'->'payroll' = 'true'::jsonb, false);
  if s.status <> 'open' then
    -- After Send the interview can still ask for a paper. Only a card with files is taken, only until the team decides.
    -- income_files (what the team opens and the score reads) keeps everything: the new files are ADDED. The card's answer
    -- holds one set, as before Send: the new one, unless our AI could read the old one. Then it moves over only when the
    -- new one can be read too (intake_save_read).
    if not coalesce(s.intake_flow, false) or p_card is null or not (p_card = any(array['proof', 'bill', 'gcash', 'mismatch']))
       or not jsonb_path_exists(coalesce(p_value, 'null'::jsonb), '$.files[*]') or not app_private.pre_screening_takes_papers(s) then
      return jsonb_build_object('status', 'done');
    end if;
    v_full := coalesce(s.intake_reads->'rules'->'full_list' = 'true'::jsonb, false) or v_payroll;
    if not coalesce(app_private.intake_full_value_ok(p_card, p_value, s.token, v_full), false) then raise exception 'bad_value' using detail = p_card; end if;
    if exists (select 1 from jsonb_array_elements(p_value->'files') f
                where not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = f->>'path')) then
      raise exception 'file_not_found' using detail = p_card;
    end if;
    v_now := coalesce(s.intake, s.draft_intake, '{}'::jsonb);
    v_docs := case when jsonb_typeof(s.income_files) = 'array' then s.income_files else '[]'::jsonb end;
    v_docs := v_docs || coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'path', d->>'path', 'name', left(coalesce(d->>'name', ''), 200), 'mime', left(coalesce(d->>'mime', ''), 60),
               'size', greatest(coalesce((d->>'size')::bigint, 0), 0),
               'kind', case when d->>'kind' in ('bill', 'gcash', 'history') then d->>'kind' end,
               'added_at', now())) order by n)
        from jsonb_array_elements(app_private.intake_docs(jsonb_build_object('work', v_now->'work', p_card, p_value))) with ordinality t(d, n)
       where not exists (select 1 from jsonb_array_elements(v_docs) h where h->>'path' = d->>'path')), '[]'::jsonb);
    if jsonb_array_length(v_docs) > 30 then raise exception 'too_many'; end if;
    v_read := app_private.late_paper_read(v_now, s.intake_reads, p_card);
    if v_read is null or exists (select 1 from jsonb_array_elements(p_value->'files') f where f->>'path' = s.intake_reads->(case p_card when 'mismatch' then 'extra' else p_card end)->>'path') then
      v_now := v_now || jsonb_build_object(p_card, p_value);
    end if;
    if length(v_now::text) > 20000 then raise exception 'too_big'; end if;
    update public.pre_screenings
       set intake = v_now, draft_intake = coalesce(draft_intake, '{}'::jsonb) || jsonb_build_object(p_card, p_value), income_files = v_docs, draft_at = now()
     where id = s.id;
    -- Its read came before this save: now it counts.
    v_read := s.intake_reads->'late'->(case p_card when 'mismatch' then 'extra' else p_card end);
    if exists (select 1 from jsonb_array_elements(p_value->'files') f where f->>'path' = v_read->>'path') then
      perform public.intake_save_read(s.id, case p_card when 'mismatch' then 'extra' else p_card end, v_read);
    end if;
    return jsonb_build_object('status', 'saved');
  end if;
  if not s.intake_flow then return jsonb_build_object('status', 'off'); end if;
  -- Sign-up full list (20261215210000): stamped at the start only; read from the row, never from the switch now.
  v_full := coalesce(s.intake_reads->'rules'->'full_list' = 'true'::jsonb, false) or v_payroll;
  if p_card is null or not (p_card = any(array['work', 'famwho', 'famoften', 'famwhen', 'payday', 'worktime', 'sales', 'band', 'side', 'proof',
       'mismatch', 'mismatch2', 'rent', 'bills', 'billsby', 'late', 'debts', 'appdebt', 'bill', 'gcash', 'g1', 'g2', 'people', 'purpose', 'payback', 'backup'])
       or (v_full and p_card in ('jobstart', 'apphist'))
       or (v_payroll and p_card in ('jobkind', 'payroute', 'paymatch', 'famsend', 'lands', 'famname', 'payer', 'abroad'))) then
    raise exception 'bad_card';
  end if;
  if p_value is null or p_value = 'null'::jsonb then
    v_draft := coalesce(s.draft_intake, '{}'::jsonb) - p_card;
  else
    if not coalesce(app_private.intake_full_value_ok(p_card, p_value, s.token, v_full), false) then raise exception 'bad_value' using detail = p_card; end if;
    -- A client abroad (20261220160000): "How do you get paid?" and "Your pay" only for a company here, the client-abroad
    -- card only for a client abroad (sign-up answers only: never users.pay_route).
    if (p_card in ('payroute', 'paymatch') and s.draft_intake->>'payer' = 'abroad')
       or (p_card = 'abroad' and s.draft_intake->>'payer' is distinct from 'abroad') then
      raise exception 'bad_value' using detail = p_card;
    end if;
    -- "Can't add a file right now" never takes away files already on that card.
    if p_value->'skipped' = 'true'::jsonb and jsonb_path_exists(coalesce(s.draft_intake, '{}'::jsonb)->p_card, '$.files[*]') then
      return jsonb_build_object('status', 'saved');
    end if;
    v_draft := coalesce(s.draft_intake, '{}'::jsonb) || jsonb_build_object(p_card, p_value);
    if p_card = 'payer' then
      v_draft := case when p_value #>> '{}' = 'abroad' then v_draft - 'payroute' - 'paymatch' else v_draft - 'abroad' end;
    end if;
  end if;
  if length(v_draft::text) > 20000 then raise exception 'too_big'; end if;
  update public.pre_screenings set draft_intake = v_draft, draft_at = now() where id = s.id;
  return jsonb_build_object('status', 'saved');
end;
$function$;

revoke all on function public.pre_screening_intake_save(text, text, jsonb) from public;
grant execute on function public.pre_screening_intake_save(text, text, jsonb) to anon, authenticated, service_role;

-- ── 2. company pairs the team approved ──────────────────────────────────────────────────────────────────
create table if not exists public.intake_company_pairs (
  id bigint generated always as identity primary key,
  -- As typed on the job card, and as the payslip's employer was read (the server compares them by payroll.ts companyKey).
  said text not null check (length(said) between 1 and 200),
  seen text not null check (length(seen) between 1 and 200),
  -- The pre-screening it was tapped on: that row is never re-decided by it (the team decides it by hand).
  source_id uuid unique references public.pre_screenings(id) on delete set null,
  made_by uuid,
  made_by_name text,
  made_at timestamptz not null default now()
);
comment on table public.intake_company_pairs is
  'Sign-up payroll path: two company names the team said are one company ("Same company", admin pre-screening page). Team only: read by the server for new evaluations, never for the row it came from.';
alter table public.intake_company_pairs enable row level security;
revoke all on table public.intake_company_pairs from public, anon, authenticated;
grant select, insert on table public.intake_company_pairs to service_role;

-- "Same company" (admins only): a stamped row held with "the company they typed is not the employer on the payslip".
-- Saves the pair with who and when; never changes the row (it stays held: the team decides it by hand).
create or replace function public.intake_same_company(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s public.pre_screenings;
  v_said text;
  v_seen text;
  v_who text;
  v_new bigint;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into s from public.pre_screenings where id = p_id;
  if s.id is null then raise exception 'not found'; end if;
  if not coalesce(s.intake_flow, false) or not coalesce(s.intake_reads->'rules'->'payroll' = 'true'::jsonb, false) then
    raise exception 'not a payroll-path row';
  end if;
  if not coalesce(s.intake_result->'flags' ? 'Pay check: the company they typed is not the employer on the payslip', false) then
    raise exception 'not held for another employer on the payslip';
  end if;
  v_said := btrim(coalesce(s.intake, s.draft_intake)->'jobkind'->>'company');
  v_seen := btrim(s.intake_reads->'proof'->>'employer');
  if coalesce(v_said, '') = '' or coalesce(v_seen, '') = '' then raise exception 'no names to pair'; end if;
  select coalesce(nullif(u.display_name, ''), '@' || u.username, 'admin') into v_who from public.users u where u.id = auth.uid();
  insert into public.intake_company_pairs (said, seen, source_id, made_by, made_by_name)
  values (left(v_said, 200), left(v_seen, 200), s.id, auth.uid(), coalesce(v_who, 'admin'))
  on conflict (source_id) do nothing
  returning id into v_new;
  return jsonb_build_object('status', case when v_new is null then 'already' else 'saved' end, 'said', v_said, 'seen', v_seen);
end;
$function$;
comment on function public.intake_same_company(uuid) is
  'Admins only: "Same company" on a payroll-path row held for another employer on the payslip. Saves the pair for new evaluations; never changes this row.';
revoke all on function public.intake_same_company(uuid) from public, anon;
grant execute on function public.intake_same_company(uuid) to authenticated;

-- ── 3. counts for the team ──────────────────────────────────────────────────────────────────────────────
-- Admins only, last 30 days, stamped rows with a saved result. found = the pay was found (by name or by the payslip)
-- and nothing holds the row for it (a row held for another employer on the payslip is waiting, not found).
-- waiting = held for a person, each row once, by its first reason in this order: client abroad, another employer on the
-- payslip, pay not as they said, cash, no history, wrong or short history, changed answer, anything else (other).
create or replace function public.intake_payroll_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_out jsonb;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  with r as (
    select p.intake_result->'payroll'->>'why' as why,
           p.intake_result->>'outcome' as outcome,
           coalesce(p.intake_result->'flags' ? 'Pay check: the company they typed is not the employer on the payslip', false) as employer_off
      from public.pre_screenings p
     where coalesce(p.intake_flow, false)
       and p.intake_reads->'rules'->'payroll' = 'true'::jsonb
       and p.intake_result is not null
       and p.created_at > now() - interval '30 days'
  ), b as (
    select r.*,
           case when r.outcome is distinct from 'held' then null
                when r.why = 'abroad' then 'abroad'
                when r.employer_off then 'employer'
                when r.why in ('mismatch', 'not_found', 'from_self', 'unnamed_off', 'ai_no') then 'not_as_said'
                when r.why = 'cash' then 'cash'
                when r.why = 'no_upload' then 'no_history'
                when r.why in ('no_history', 'not_read') then 'short_history'
                when r.why = 'stale' then 'changed'
                else 'other' end as reason
      from r
  )
  select jsonb_build_object(
           'signups', count(*),
           'found', count(*) filter (where reason is null and why in ('matched', 'by_payslip')),
           'found_name', count(*) filter (where reason is null and why = 'matched'),
           'found_payslip', count(*) filter (where reason is null and why = 'by_payslip'),
           'waiting', count(*) filter (where reason is not null),
           'reasons', jsonb_build_object(
             'not_as_said', count(*) filter (where reason = 'not_as_said'),
             'cash', count(*) filter (where reason = 'cash'),
             'no_history', count(*) filter (where reason = 'no_history'),
             'short_history', count(*) filter (where reason = 'short_history'),
             'changed', count(*) filter (where reason = 'changed'),
             'employer', count(*) filter (where reason = 'employer'),
             'abroad', count(*) filter (where reason = 'abroad'),
             'other', count(*) filter (where reason = 'other')))
    into v_out
    from b;
  return v_out;
end;
$function$;
comment on function public.intake_payroll_counts() is
  'Admins only: the payroll path in the last 30 days (sign-ups, pay found by name or by payslip, waiting for a person by first reason).';
revoke all on function public.intake_payroll_counts() from public, anon;
grant execute on function public.intake_payroll_counts() to authenticated;
