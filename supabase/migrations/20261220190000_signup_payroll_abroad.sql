-- SIGN-UP PAYROLL PATH, part 2 (stacked on 20261220180000_signup_payroll_path; behind the same switch, which is off).
-- NOT applied by the PR that adds it: the team applies it, AFTER 20261220180000 (the guard below stops otherwise).
-- Only rows stamped rules.payroll are touched by anything here; every other row works exactly as today.
--
--   1. "Who pays you?" (card payer: here | abroad) and a client abroad's own card (card abroad: how it reaches them,
--      the client's name and the pay card's questions). A client abroad is kept in the sign-up answers ONLY: picking
--      abroad drops "How do you get paid?" and "Your pay" from the draft, "How do you get paid?" is refused while abroad
--      is picked, and intake_place is NOT changed (it only ever writes users.pay_route from a who = employer answer,
--      which a client abroad never has).
--   2. public.intake_company_pairs: the pairs the team marked "Same company" (team-only: RLS on, no policies, nothing
--      granted to the app's users), written only by public.intake_same_company (admins only, for a stamped row held with
--      "the company they typed is not the employer on the payslip"; the two names that flag compared). The tap never
--      changes that row: the team decides it by hand as today. The server uses a pair only for sign-ups STARTED after it
--      was made (made_at < pre_screenings.created_at: intakeCompanyPairs.ts), never once removed
--      (public.intake_company_pair_remove). The names are kept as written; the one normaliser for matching is the
--      server's (payroll.ts companyKey).
--   3. public.intake_payroll_counts(): the counts block on the admin pre-screening page (admins only, last 30 days).
--
-- Replaces two functions of 20261220180000 (pre_screening_intake_save, app_private.intake_full_value_ok). The guard
-- compares them with 20261220180000's own: md5 of the body together with security definer, the settings (search_path)
-- and the volatility, the same hash 20261220180000's guard uses. If 20261220180000 changes later, the "was" hashes below
-- must be worked out again from it. The guard protects only when the file runs as one transaction that stops on the
-- first error (supabase db push, the MCP's apply_migration, psql -1 -v ON_ERROR_STOP=1); plain psql -f goes on.
--
-- NEEDS AN ICU DATABASE (review P9): the name checks below read letters of any script as [[:alpha:]], which holds only
-- with the ICU locale provider (the live database: ICU, en-US, Postgres 17.6, checked 2026-12-20). On a database with
-- the libc or C provider, [[:alpha:]] is ASCII only and "Zé" or "株式会社" would be refused as a name: the guard below
-- stops with "this file needs a database with the ICU locale provider" before anything is changed.
--
-- APPLYING SAFELY (review round Q6): the locks this file takes on tables that exist. public.pre_screenings, which every
-- sign-up writes to: SHARE ROW EXCLUSIVE, once, for the foreign key of the new table intake_company_pairs (section 2;
-- blocks writes, not reads; a second run skips it: the table is there). The new table itself: nobody else uses it yet.
-- Functions take no table lock. Behind a long open write on pre_screenings the file would wait, and every sign-up would
-- queue behind it. So it sets lock_timeout = '3s' for its session first (reset at its end): if the table is held, it
-- stops after 3 s with "canceling statement due to lock timeout" instead of queueing. Run as one transaction nothing is
-- changed then; run statement by statement, it stops part way (section 1 in, the table and section 3 not). Either way:
-- run it again once the table is free (every step is re-runnable; the guard accepts this file's own versions).

set lock_timeout = '3s';

-- ── 0. check before replacing ─────────────────────────────────────────────────────────────────────────
do $guard$
declare
   f record;
   h text;
begin
   -- Review P9: the name checks need the ICU locale provider (see the top of this file).
   if (select datlocprovider from pg_database where datname = current_database()) is distinct from 'i' then
      raise exception 'this file needs a database with the ICU locale provider (the live one is ICU, en-US): stopped before changing anything'
         using detail = format('This database''s locale provider is %s.', (select datlocprovider from pg_database where datname = current_database()));
   end if;
   -- Part 1 first: without it the payroll path's own checks are not there.
   if to_regprocedure('app_private.intake_payroute_ok(jsonb)') is null or to_regprocedure('app_private.signup_payroll_path_on(uuid)') is null
      or to_regprocedure('app_private.intake_name_text(text)') is null or to_regprocedure('app_private.intake_route_key(jsonb)') is null
      or to_regprocedure('public.intake_pay_put(uuid, text, text, jsonb, boolean)') is null then
      raise exception 'apply 20261220180000_signup_payroll_path first';
   end if;
   for f in
      select * from (values
         ('public.pre_screening_intake_save(text, text, jsonb)', '6d343109227e09d45ec9c48e4408f712', 'fd5a1d8aeffe3c498972850397428397'),
         ('app_private.intake_full_value_ok(text, jsonb, text, boolean)', '281b7e864cd2844912220e0391927ffb', 'ad6f822ec285fe05e6a9bca6dc6f408a')
      ) as t(fn, was, mine)
   loop
      select md5(p.prosrc || '|' || p.prosecdef::text || '|' || coalesce(array_to_string(p.proconfig, ','), '') || '|' || p.provolatile::text)
        into h from pg_proc p where p.oid = to_regprocedure(f.fn);
      if h is distinct from f.was and h is distinct from f.mine then
         raise exception '% is not the version of 20261220180000: apply that first, or compare before applying', f.fn
            using detail = format('Expected 20261220180000''s version (hash %s) or this file''s own (hash %s); found hash %s.', f.was, f.mine, coalesce(h, 'none'));
      end if;
   end loop;
end
$guard$;

-- ── 1. a client abroad ─────────────────────────────────────────────────────────────────────────────────
-- Review P9: characters that show nothing (soft hyphen, zero-width spaces and joiners, bidi marks, the byte-order mark)
-- and control characters taken out, line and tab breaks (NEL included) made a space, before anything else. The twin of
-- payroll.ts plainChars: the same two lists (the phone's also lists U+0000, which a Postgres text never holds).
create or replace function app_private.intake_plain_chars(p text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select regexp_replace(
           regexp_replace(coalesce(p, ''), '[\u0001-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f\u00ad\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]', '', 'g'),
           '[\u0009\u000a\u000b\u000c\u000d\u0085\u2028\u2029]', ' ', 'g');
$function$;
comment on function app_private.intake_plain_chars(text) is
  'Sign-up payroll path: invisible and control characters out, breaks to a space. Twin of payroll.ts plainChars.';
revoke all on function app_private.intake_plain_chars(text) from public, anon, authenticated;

-- The words of a typed company or client name (review B1, P5, P9), the twin of payroll.ts companyTokens: invisible
-- characters out first (intake_plain_chars), accents taken out (the same COMBINING marks), lower case, one or two
-- letters joined by "&" or "-" kept as one word WITH their joiner and without the spaces around it ("J & T" = "J&T",
-- "S - R" = "S-R", never "S&R"), longer words joined by "-" kept whole ("7-Eleven"), anything that is not a letter, a
-- digit, "&" or "-" a space, "&" and "-" at a word's ends dropped, words of 2+ characters. Letters of any script count
-- ([[:alpha:]] with the database's ICU locale = \p{L}; [[:digit:]] = \p{Nd}: this file stops on a database that is not
-- ICU). "A" has none.
create or replace function app_private.intake_company_tokens(p text)
returns text[]
language sql
immutable
set search_path to ''
as $function$
  select coalesce(array_agg(w order by n), '{}'::text[])
    from (
      select regexp_replace(t.w, '^[-&]+|[-&]+$', '', 'g') w, t.n
        from regexp_split_to_table(
               regexp_replace(
                 regexp_replace(
                   regexp_replace(lower(regexp_replace(normalize(app_private.intake_plain_chars(p), NFKD), '[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f\u3099\u309a]', '', 'g')),
                     '[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f\u3099\u309a]', '', 'g'),
                   '(^|[^[:alpha:][:digit:]])([[:alpha:]]{1,2})[[:space:]]*([-&])[[:space:]]*([[:alpha:]]{1,2})(?=$|[^[:alpha:][:digit:]])', '\1\2\3\4', 'g'),
                 '[^[:alpha:][:digit:]&-]+', ' ', 'g'),
               ' ') with ordinality as t(w, n)
    ) x
   where length(x.w) >= 2;
$function$;
comment on function app_private.intake_company_tokens(text) is
  'Sign-up payroll path: the words of a typed company or client name. Twin of payroll.ts companyTokens.';
revoke all on function app_private.intake_company_tokens(text) from public, anon, authenticated;

-- A company name as a key (review B6), the twin of payroll.ts companyKey: its words without the legal endings, joined by
-- a space ("Northwind Contact Co." → "northwind contact"). The pairs the team marked "Same company" are matched by it.
create or replace function app_private.intake_company_key(p text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select coalesce(string_agg(w, ' ' order by n), '')
    from unnest(app_private.intake_company_tokens(p)) with ordinality as t(w, n)
   where not (w = any (array[
      'co','company','corp','corporation','cos','gmbh','inc','incorporated','limited','llc','llp','ltd','opc','plc','pte','pty','sa'
   ]::text[]));
$function$;
comment on function app_private.intake_company_key(text) is
  'Sign-up payroll path: a company name as the "Same company" pairs match it. Twin of payroll.ts companyKey.';
revoke all on function app_private.intake_company_key(text) from public, anon, authenticated;

-- A name with at least one word of its own: its words (intake_company_tokens), minus the generic list. For the
-- TEAM's decisions only: a "Same company" pair of such names is refused (review A9). Never used to refuse what a
-- borrower types (that is intake_name_left_ok below). The phone's twin is payroll.ts hasOwnWord; this list is its
-- GENERIC_WORDS exactly (a test keeps them the same). "Global Services", "N. Contact Co." have none.
create or replace function app_private.intake_own_word_ok(p text)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select exists (
    select 1
      from unnest(app_private.intake_company_tokens(p)) w
     where not (w = any (array[
      'agency','alabang','and','asia','asian','at','bacolod','baguio','bgc','bpo','business','businesses','call','calls','care','cavite','cebu','center','centers','centre','centres','city','clark','co','company','consultancy','consultants','consulting','contact','contacts','corp','corporate','corporation','cos','customer','davao','de','development','digital','enterprise','enterprises','filipino','for','global','gmbh','group','groups','holding','holdings','iloilo','inc','incorporated','industries','industry','international','intl','laguna','limited','llc','llp','ltd','makati','management','mandaluyong','manila','manpower','marketing','metro','muntinlupa','national','network','networks','ng','of','office','offices','opc','operations','ortigas','outsource','outsourcing','pacific','paranaque','partner','partners','pasay','pasig','ph','phil','philippine','philippines','phils','pilipinas','plc','pte','pty','quezon','resource','resources','sa','service','services','shared','solution','solutions','staffing','support','system','systems','taguig','tech','technologies','technology','the','trading','venture','ventures','world','worldwide'
       ]::text[])));
$function$;
comment on function app_private.intake_own_word_ok(text) is
  'Sign-up payroll path, team decisions only: a name has a word of its own (not only legal endings, common company words, cities). Twin of payroll.ts hasOwnWord.';
revoke all on function app_private.intake_own_word_ok(text) from public, anon, authenticated;

-- The company (job card) or client (client abroad) typed is a name (review A8, corrected): something is left once legal
-- forms, the country, punctuation and single letters are taken out. Refused only "Inc", "Co.", "LLC", "Phils",
-- "Philippines Inc", "A"; "Cebu Pacific", "Global Services", "Customer Care Asia", "A/B Trading" are names, and so are
-- short names joined by "&" or "-" and names in any script ("J&T", "P&G", "E&E Corp", "株式会社", "Zé", review B1). The phone's
-- twin is payroll.ts hasNameLeft; this list is its LEGAL_FORM_WORDS exactly (a test keeps them the same).
create or replace function app_private.intake_name_left_ok(p text)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select exists (
    select 1
      from unnest(app_private.intake_company_tokens(p)) w
     where not (w = any (array[
      'co','company','corp','corporation','cos','gmbh','inc','incorporated','limited','llc','llp','ltd','opc','ph','phil','philippine','philippines','phils','plc','pte','pty','sa'
       ]::text[]))
       -- A word made only of legal forms joined by "-" or "&" ("Corp-Inc") is a legal form too.
       and not (select bool_and(x = any (array[
      'co','company','corp','corporation','cos','gmbh','inc','incorporated','limited','llc','llp','ltd','opc','ph','phil','philippine','philippines','phils','plc','pte','pty','sa'
       ]::text[])) from regexp_split_to_table(w, '[-&]') x));
$function$;
comment on function app_private.intake_name_left_ok(text) is
  'Sign-up payroll path: a typed company or client name is more than a legal form ("Inc", "Co.", "Philippines Inc"). Twin of payroll.ts hasNameLeft.';
revoke all on function app_private.intake_name_left_ok(text) from public, anon, authenticated;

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
  -- A name, not only a legal form (review A8, corrected): never only "Inc" or "Philippines Inc".
  if not app_private.intake_name_left_ok(v->>'client') then return false; end if;
  return app_private.intake_payroute_ok((v - 'via' - 'client') || jsonb_build_object('who', 'employer', 'from', v->'client'));
end;
$function$;
comment on function app_private.intake_abroad_ok(jsonb) is
  'Sign-up payroll path, a client abroad: the card''s answer (via, client, where, account, when, days, amount). Sign-up answers only: never users.pay_route.';
revoke all on function app_private.intake_abroad_ok(jsonb) from public, anon, authenticated;

-- The full list's check (20261220180000), with "Who pays you?" and the client-abroad card.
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
    -- PAYROLL PATH (20261220180000).
    when 'jobkind' then
      return app_private.intake_keys_ok(v, array['v', 'company']) and v->>'v' in ('bpo', 'va', 'other')
        and jsonb_typeof(v->'company') = 'string' and length(app_private.intake_name_text(v->>'company')) >= 2 and length(v->>'company') <= 60
        and app_private.pay_route_name_ok(v->>'company') and app_private.intake_no_link(v->>'company')
        and app_private.intake_name_left_ok(v->>'company');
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
    -- PAYROLL PATH, part 2 (20261220190000): "Who pays you?" and a client abroad.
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

-- One card, saved as they go (20261220180000), with "Who pays you?" and the client-abroad card: picking abroad drops
-- "How do you get paid?" and "Your pay"; picking here (or clearing the answer) drops the client-abroad answer; changing
-- it drops the history and "Your pay" (asked again); each card only fits its own pick.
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
  v_drop boolean := false;
  v_follow jsonb;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  -- Sign-up payroll path (20261220180000): stamped at the start only; read from the row, never from the switch now. It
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
    -- No "Who pays you?" answer = a company here (cards.ts isAbroad): the client-abroad answer goes too (review A7).
    if p_card = 'payer' then v_draft := v_draft - 'abroad'; end if;
  else
    if not coalesce(app_private.intake_full_value_ok(p_card, p_value, s.token, v_full), false) then raise exception 'bad_value' using detail = p_card; end if;
    -- A client abroad (20261220190000): "How do you get paid?" and "Your pay" only for a company here, the client-abroad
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
    -- Review P7 (as 20261220180000): a changed pay answer, or another company on the job card, drops the history, "Your
    -- pay", the history's read and its private pay check in this save, on a payroll row only; the phone's compare
    -- (IntakeFlow.tsx, payrollRouteKey = app_private.intake_route_key, both answers whole).
    if v_payroll and p_card in ('payroute', 'jobkind') and app_private.intake_payroute_ok(s.draft_intake->'payroute') then
      v_follow := case when p_card = 'payroute' then p_value
                       else (s.draft_intake->'payroute') || jsonb_build_object('from', app_private.intake_js_trim(p_value->>'company')) end;
      v_drop := coalesce(app_private.intake_payroute_ok(v_follow)
                and app_private.intake_route_key(s.draft_intake->'payroute') is distinct from app_private.intake_route_key(v_follow), false);
    end if;
    if v_drop then
      v_draft := v_draft - 'gcash' - 'paymatch';
    end if;
  end if;
  -- "Who pays you?" changed (no answer = a company here): the history and "Your pay" go, so the history card is asked
  -- again and the next one is checked for the answer they give now, as a changed pay answer does (review A3).
  -- Review B2: the dropped history's read and its private pay check go in the same save (the team card, the proof gaps,
  -- the placement and the limit ceiling read intake_reads.gcash as it is).
  if p_card = 'payer' and coalesce(s.draft_intake->>'payer', 'here') is distinct from coalesce(v_draft->>'payer', 'here') then
    v_draft := v_draft - 'gcash' - 'paymatch';
    v_drop := v_payroll;
  end if;
  if length(v_draft::text) > 20000 then raise exception 'too_big'; end if;
  update public.pre_screenings
     set draft_intake = v_draft, draft_at = now(),
         intake_reads = case when v_drop then intake_reads - 'gcash' else intake_reads end,
         intake_pay = case when v_drop then intake_pay - 'gcash' else intake_pay end
   where id = s.id;
  -- Review R12: the flood guard's trigger can skip the update (0 rows). On a payroll row that is said ('busy': the phone
  -- tries again), never "saved"; every other row gets exactly the old reply.
  if not found and v_payroll then return jsonb_build_object('status', 'busy'); end if;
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
  made_at timestamptz not null default now(),
  -- "Remove" on the admin page (review A4): the row stays, and a removed pair is never used.
  removed_at timestamptz,
  removed_by uuid,
  removed_by_name text
);
comment on table public.intake_company_pairs is
  'Sign-up payroll path: two company names the team said are one company ("Same company", admin pre-screening page). Team only: read by the server only for sign-ups started after the pair was made (never the row it came from, never once removed).';
alter table public.intake_company_pairs enable row level security;
revoke all on table public.intake_company_pairs from public, anon, authenticated;
grant select, insert on table public.intake_company_pairs to service_role;

-- "Same company" (admins only): a stamped row held with "the company they typed is not the employer on the payslip".
-- The two names are the ones that flag compared: the saved result's company and payslip employer (worked out by the
-- server from the read of the file on the card, or the grader's read: review A4), never a raw read. Names with no word
-- of their own are refused (review A9: "N. Contact Co." is only "contact"). Saves the pair with who and when; never
-- changes the row (it stays held: the team decides it by hand). Tapped again after Remove: made again, as new.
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
  v_old record;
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
  v_said := btrim(s.intake_result->'payroll'->>'company');
  v_seen := btrim(s.intake_result->'payroll'->>'employer');
  if coalesce(v_said, '') = '' or coalesce(v_seen, '') = '' then raise exception 'no names to pair'; end if;
  if not app_private.intake_own_word_ok(v_said) or not app_private.intake_own_word_ok(v_seen) then
    raise exception 'These names are too general to pair' using detail = format('%s / %s', left(v_said, 80), left(v_seen, 80));
  end if;
  -- Review B6: these two names are already one company for a live pair (by the key the rules match on, either way
  -- round, from any row): nothing new; the reply names the pair as it is stored.
  select c.said, c.seen into v_old from public.intake_company_pairs c
   where c.removed_at is null
     and ((app_private.intake_company_key(c.said) = app_private.intake_company_key(v_said) and app_private.intake_company_key(c.seen) = app_private.intake_company_key(v_seen))
       or (app_private.intake_company_key(c.said) = app_private.intake_company_key(v_seen) and app_private.intake_company_key(c.seen) = app_private.intake_company_key(v_said)))
   order by c.made_at, c.id
   limit 1;
  if found then return jsonb_build_object('status', 'already', 'said', v_old.said, 'seen', v_old.seen); end if;
  select coalesce(nullif(u.display_name, ''), '@' || u.username, 'admin') into v_who from public.users u where u.id = auth.uid();
  insert into public.intake_company_pairs as c (said, seen, source_id, made_by, made_by_name)
  values (left(v_said, 200), left(v_seen, 200), s.id, auth.uid(), coalesce(v_who, 'admin'))
  on conflict (source_id) do update
    set said = excluded.said, seen = excluded.seen, made_by = excluded.made_by, made_by_name = excluded.made_by_name,
        made_at = now(), removed_at = null, removed_by = null, removed_by_name = null
    where c.removed_at is not null
  returning id into v_new;
  if v_new is null then
    -- This row's own pair is live with other names (cannot happen: the names come from the row): the stored names.
    select c.said, c.seen into v_old from public.intake_company_pairs c where c.source_id = s.id;
    return jsonb_build_object('status', 'already', 'said', v_old.said, 'seen', v_old.seen);
  end if;
  return jsonb_build_object('status', 'saved', 'said', left(v_said, 200), 'seen', left(v_seen, 200));
end;
$function$;
comment on function public.intake_same_company(uuid) is
  'Admins only: "Same company" on a payroll-path row held for another employer on the payslip (the saved result''s two names). Saves the pair for sign-ups started later; never changes this row.';
revoke all on function public.intake_same_company(uuid) from public, anon;
grant execute on function public.intake_same_company(uuid) to authenticated;

-- "Company pairs" on the admin page (admins only): the pairs in use, newest first.
create or replace function public.intake_company_pairs_list()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'said', c.said, 'seen', c.seen, 'made_by_name', c.made_by_name, 'made_at', c.made_at, 'source_id', c.source_id)
                     order by c.made_at desc, c.id desc)
      from (select * from public.intake_company_pairs where removed_at is null order by made_at desc, id desc limit 200) c
  ), '[]'::jsonb);
end;
$function$;
comment on function public.intake_company_pairs_list() is 'Admins only: the "Same company" pairs in use (not removed), newest first, at most 200.';
revoke all on function public.intake_company_pairs_list() from public, anon;
grant execute on function public.intake_company_pairs_list() to authenticated;

-- "Remove" (admins only): the pair stays with who and when, and is never used again.
create or replace function public.intake_company_pair_remove(p_pair bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_who text;
  p record;
  v_ids jsonb;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into p from public.intake_company_pairs where id = p_pair and removed_at is null;
  if p.id is null then return jsonb_build_object('status', 'not_found'); end if;
  select coalesce(nullif(u.display_name, ''), '@' || u.username, 'admin') into v_who from public.users u where u.id = auth.uid();
  -- Review B6: every live pair of the same two names (the key the rules match on, either way round) goes with it, so
  -- the two names are really no longer one company.
  with gone as (
    update public.intake_company_pairs c
       set removed_at = now(), removed_by = auth.uid(), removed_by_name = coalesce(v_who, 'admin')
     where c.removed_at is null
       and (c.id = p.id
         or (app_private.intake_company_key(c.said) = app_private.intake_company_key(p.said) and app_private.intake_company_key(c.seen) = app_private.intake_company_key(p.seen))
         or (app_private.intake_company_key(c.said) = app_private.intake_company_key(p.seen) and app_private.intake_company_key(c.seen) = app_private.intake_company_key(p.said)))
    returning c.id)
  select coalesce(jsonb_agg(id order by id), '[]'::jsonb) into v_ids from gone;
  return jsonb_build_object('status', 'removed', 'ids', v_ids);
end;
$function$;
comment on function public.intake_company_pair_remove(bigint) is 'Admins only: takes a "Same company" pair out of use, with every live pair of the same two names (the rows stay, with who and when).';
revoke all on function public.intake_company_pair_remove(bigint) from public, anon;
grant execute on function public.intake_company_pair_remove(bigint) to authenticated;

-- ── 3. counts for the team ──────────────────────────────────────────────────────────────────────────────
-- Admins only, last 30 days, stamped rows whose saved result has a payroll part (a job; sellers and family money are
-- not counted: review A2). found = the pay was found (by name or by the payslip) and no PAY hold (paycheck, paymatch)
-- stands, whatever else holds the row (betting, a late bill…); a row held for another employer on the payslip is
-- waiting, not found. waiting = a pay hold, each row once, by its first reason in this order: client abroad, another
-- employer on the payslip, pay not as they said, cash, no history, wrong or short history, changed answer, anything
-- else (other). Holds that are not about the pay are not counted as waiting.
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
           coalesce(p.intake_result->'holds' ?| array['paycheck', 'paymatch'], false) as pay_hold,
           coalesce(p.intake_result->'flags' ? 'Pay check: the company they typed is not the employer on the payslip', false) as employer_off
      from public.pre_screenings p
     where coalesce(p.intake_flow, false)
       and p.intake_reads->'rules'->'payroll' = 'true'::jsonb
       and jsonb_typeof(p.intake_result->'payroll') = 'object'
       and p.created_at > now() - interval '30 days'
  ), b as (
    select r.*,
           case when not r.pay_hold then null
                when r.why = 'abroad' then 'abroad'
                when r.employer_off then 'employer'
                when r.why in ('mismatch', 'not_found', 'from_self', 'unnamed_off', 'ai_no', 'missed', 'from_person') then 'not_as_said'
                when r.why = 'cash' then 'cash'
                when r.why = 'no_upload' then 'no_history'
                when r.why in ('no_history', 'not_read', 'ends_early') then 'short_history'
                when r.why = 'stale' then 'changed'
                else 'other' end as reason
      from r
  )
  select jsonb_build_object(
           'signups', count(*),
           'found', count(*) filter (where not pay_hold and why in ('matched', 'by_payslip')),
           'found_name', count(*) filter (where not pay_hold and why = 'matched'),
           'found_payslip', count(*) filter (where not pay_hold and why = 'by_payslip'),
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
  'Admins only: the payroll path in the last 30 days (sign-ups with a job, pay found by name or by payslip, waiting for a person on the pay by first reason).';
revoke all on function public.intake_payroll_counts() from public, anon;
grant execute on function public.intake_payroll_counts() to authenticated;

reset lock_timeout;
