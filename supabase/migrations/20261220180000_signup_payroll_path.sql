-- SIGN-UP: THE PAYROLL PATH (George 2026-12-20: "focus on higher tier users ... BPO, virtual assistants, call center
-- workers"), behind the switch signup_payroll_path. NOT applied by the PR that adds it: the team applies it.
--
-- What it does, only for a pre-screening that was STAMPED at its start (people mid-way and old rows are unchanged):
--   1. app_private.signup_payroll_path_on(uid): telegram_bot_settings key 'signup_payroll_path'. 'on' = everyone; a JSON
--      list of user ids = only those (test accounts). Missing, anything else, or unreadable = off. Same reader as
--      app_private.signup_full_list_on (20261215210000).
--   2. A BEFORE INSERT trigger on public.pre_screenings stamps {"rules": {"payroll": true}} into intake_reads of a new
--      income-questions row (intake_flow), next to rules.full_list, exactly like that one. The phone and the server
--      read it from the row (src/lib/intake/cards.ts payrollPath). The pay cards are for people with a job; people who
--      sell and people on family money get where the money comes in, its history and a bill (cards.ts onMoneyIn). It
--      implies the full list (cards.ts fullList), so a stamped row also takes the full list's answers.
--   3. The answers the path adds, accepted only on a stamped row (app_private.intake_full_value_ok, redefined from
--      20261215210000 with four more cards; an unstamped row gets exactly the old check):
--        jobkind   {v: 'bpo' | 'va' | 'other', company: 2–60 characters, a real name (app_private.pay_route_name_ok)}
--        payroute  "How do you get paid?": save_pay_route's checks (20261216130000), who = 'employer', from = a real
--                  name; "was" only absent or null (never taken from the phone). The company, the sender, the bank
--                  and famname refuse real links (app_private.intake_no_link; "OnlineJobs.ph" is a name)
--        paymatch  {v: 'ok' | 'anyway', path: this link's history file}
--        famsend   {has: 'no', amount: null} | {has: 'yes', amount: 1–9,999,999}
--        lands     'gcash' | 'maya' | 'bank' | 'cash' (sellers, family money: a saved answer on this path only)
--        famname   the first name of who sends family money: 2–40 characters, a real name (pay_route_name_ok)
--   4. public.pre_screening_intake_save: the live version (20261217020000) with the payroll cards on its list for a
--      stamped row, and the full list's cards (jobstart, apphist) for a payroll row too. On a payroll row only (review
--      P7): a changed pay answer, or another company on the job card, drops the history, "Your pay", intake_reads.gcash
--      and intake_pay.gcash in the same save (the phone's compare: app_private.intake_route_key = cards.ts
--      payrollRouteKey). Nothing else changes.
--   5. public.intake_place: the version of 20261129200000 (the newest) with three more profile fields, each written
--      ONLY when the person has none yet: users.pay_route (+ pay_route_at, payday_days and paid_in_cash_says, exactly
--      as save_pay_route writes them, with its switch and Indonesia rule; never `was`), users.profession (the kind of
--      job ONLY: "Call center / BPO" or "Virtual assistant"; profession is lender-visible, the company never is). Money sent to family is
--      NOT written into users.pay_answers: that answer is all-or-nothing (gross, net, loans, …; save_pay_answers), and a
--      partial one would be refused by its own readers. The team reads it from the sign-up answers.
--   6. private.loan_checkin_for_team (the scorecard's copy of the sign-up answers) also passes jobkind, payroute,
--      famsend, lands and famname. Only the team reads it.
--   8. public.pre_screenings.intake_pay (new column) and its three service-role writers: the history's pay check and the
--      payslip's paper check, kept out of intake_reads, which the borrower's own start functions return (review R5).
--
-- Idempotent: create or replace, drop trigger if exists, settings row only if missing (off).
--
-- APPLYING SAFELY (review round Q6): the locks this file takes on tables. public.pre_screenings, which every sign-up
-- reads and writes: SHARE ROW EXCLUSIVE for the trigger's drop/create (section 2; blocks writes, not reads) and ACCESS
-- EXCLUSIVE for the new column intake_pay (section 8; blocks reads too). public.telegram_bot_settings: ROW EXCLUSIVE for
-- the settings row (insert only if missing). Functions take no table lock. Each is quick, but behind a long open
-- transaction on pre_screenings it would wait, and every sign-up would queue behind it. So the file sets
-- lock_timeout = '3s' for its session first (reset at its end): if the table is held, it stops after 3 s with "canceling
-- statement due to lock timeout" instead of queueing. Run as one transaction (supabase db push, or psql -1
-- -v ON_ERROR_STOP=1) nothing is changed then; run statement by statement, it stops part way. Either way: run it again
-- once the table is free (every step is re-runnable, and the guard below accepts this file's own versions).

set lock_timeout = '3s';

-- ── 0. check before replacing ─────────────────────────────────────────────────────────────────────────
-- This file replaces four functions that already exist. Each must still be the version this file was built from (the
-- newest earlier migration; checked on the live project 2026-12-20) or this file's own version (a second run). Anything
-- else means someone changed it since: stop, and compare before applying. A function that does not exist yet has
-- nothing to lose (a fresh database). What is compared (review P13): md5 of the body (pg_proc.prosrc, the text between
-- the dollar quotes), whether it is security definer, its settings (search_path …) and its volatility, together.
do $guard$
declare
   f record;
   h text;
begin
   for f in
      select * from (values
         ('public.pre_screening_intake_save(text, text, jsonb)', '687808b586aedd8274099fc07a20a805', '6d343109227e09d45ec9c48e4408f712', '20261217020000_sign_up_uploads'),
         ('app_private.intake_full_value_ok(text, jsonb, text, boolean)', '085634981e24755e916c9c61863a9889', '281b7e864cd2844912220e0391927ffb', '20261215210000_signup_missing_questions'),
         ('public.intake_place(uuid, jsonb, jsonb)', '7f2ed0272a883dd59f97ef21a978a2f3', 'a659abed9ab89089a3a7d31fb1d59ba9', '20261129200000_income_intake'),
         ('private.loan_checkin_for_team(uuid)', '1152be447c833bef7e7f44eaf2fd4038', '87ad59399f03dde9659a50a493c680fb', '20261215205000_returning_card')
      ) as t(fn, was, mine, came_from)
   loop
      if to_regprocedure(f.fn) is null then continue; end if;
      select md5(p.prosrc || '|' || p.prosecdef::text || '|' || coalesce(array_to_string(p.proconfig, ','), '') || '|' || p.provolatile::text)
        into h from pg_proc p where p.oid = to_regprocedure(f.fn);
      if h is distinct from f.was and h is distinct from f.mine then
         raise exception '% was changed since this file was written: compare before applying', f.fn
            using detail = format('Expected the version of %s (hash %s) or this file''s own (hash %s); found %s.', f.came_from, f.was, f.mine, h);
      end if;
   end loop;
end
$guard$;

-- ── 1. the switch ──────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.signup_payroll_path_on(p_uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  raw text;
  ids jsonb;
begin
  select value into raw from public.telegram_bot_settings where key = 'signup_payroll_path';
  if raw is null then return false; end if;
  if btrim(raw) = 'on' then return true; end if;
  -- A list of user ids (test accounts). Anything that is not a JSON list is off.
  begin
    ids := raw::jsonb;
  exception when others then
    return false;
  end;
  return p_uid is not null and jsonb_typeof(ids) = 'array' and ids ? p_uid::text;
end;
$function$;
comment on function app_private.signup_payroll_path_on(uuid) is
  'Sign-up payroll path switch (telegram_bot_settings signup_payroll_path): on = everyone, a JSON list of user ids = those only, anything else = off.';
revoke all on function app_private.signup_payroll_path_on(uuid) from public, anon, authenticated;

-- ── 2. stamped once, at the start ──────────────────────────────────────────────────────────────────────
create or replace function app_private.pre_screenings_stamp_payroll()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  begin
    if coalesce(new.intake_flow, false) and app_private.signup_payroll_path_on(new.user_id) then
      new.intake_reads := coalesce(new.intake_reads, '{}'::jsonb)
        || jsonb_build_object('rules', coalesce(new.intake_reads->'rules', '{}'::jsonb) || '{"payroll": true}'::jsonb);
    end if;
  exception when others then
    -- Never stop a sign-up over this: the row just gets the cards as before.
    null;
  end;
  return new;
end;
$function$;
comment on function app_private.pre_screenings_stamp_payroll() is
  'Stamps rules.payroll into a new income-questions pre-screening while signup_payroll_path is on (decided once, at the start, like rules.full_list).';
revoke all on function app_private.pre_screenings_stamp_payroll() from public, anon, authenticated;

drop trigger if exists pre_screenings_stamp_payroll on public.pre_screenings;
create trigger pre_screenings_stamp_payroll
  before insert on public.pre_screenings
  for each row execute function app_private.pre_screenings_stamp_payroll();

-- ── 3. the answers the path adds ───────────────────────────────────────────────────────────────────────
-- Typed names, one rule with the phone (review P9; src/lib/intake/payroll.ts nameText and hasLinkText, the pattern copied
-- character for character and checked by a test): any space (tab, line break, no-break space, the thin, wide and
-- zero-width ones) is one plain space, the ends trimmed; then a real link is refused: "://", a markdown link "](",
-- "www.", a "/" right after a domain ("shop.ph/abc") or a link shortener (t.me, bit.ly, wa.me, m.me, fb.me, tinyurl.com,
-- goo.gl, cutt.ly). Company names with a dot are names: "OnlineJobs.ph", "Booking.com", "J.CO Donuts".
create or replace function app_private.intake_name_text(p text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select regexp_replace(regexp_replace(coalesce(p, ''), '[\t\n\v\f\r \u00a0\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]+', ' ', 'g'), '^ | $', '', 'g');
$function$;
revoke all on function app_private.intake_name_text(text) from public, anon, authenticated;

-- Review P7: the pay answer's key, exactly as the phone's payrollRouteKey (src/lib/intake/cards.ts) writes it: where |
-- account | when | days joined by "+" | amount | the sender with the ends trimmed (JavaScript's trim) in lower case. A save
-- that changes it drops the history's read and its pay check (pre_screening_intake_save). Shared cases:
-- supabase/tests/fixtures/route_change_cases.json (phone and database).
create or replace function app_private.intake_js_trim(p text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select regexp_replace(coalesce(p, ''), '^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$', '', 'g');
$function$;
revoke all on function app_private.intake_js_trim(text) from public, anon, authenticated;

create or replace function app_private.intake_key_text(p text)
returns text
language sql
immutable
set search_path to ''
as $function$
  select lower(app_private.intake_js_trim(p));
$function$;
revoke all on function app_private.intake_key_text(text) from public, anon, authenticated;

create or replace function app_private.intake_route_key(v jsonb)
returns text
language sql
immutable
set search_path to ''
as $function$
  select concat_ws('|',
    coalesce(v->>'where', ''),
    coalesce(v->>'account', ''),
    coalesce(v->>'when', ''),
    coalesce((select string_agg(d.x, '+' order by d.n)
                from jsonb_array_elements_text(case when jsonb_typeof(v->'days') = 'array' then v->'days' else '[]'::jsonb end) with ordinality d(x, n)), ''),
    coalesce(case when jsonb_typeof(v->'amount') = 'number' then trim_scale((v->>'amount')::numeric)::text else v->>'amount' end, ''),
    app_private.intake_key_text(v->>'from'));
$function$;
revoke all on function app_private.intake_route_key(jsonb) from public, anon, authenticated;

create or replace function app_private.intake_no_link(p text)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select lower(app_private.intake_name_text(p)) !~ '(://|\]\(|www\.|[a-z0-9-]\.[a-z]{2,}/|(^|[^a-z0-9.-])(t\.me|bit\.ly|wa\.me|m\.me|fb\.me|tinyurl\.com|goo\.gl|cutt\.ly)($|[^a-z0-9-]))';
$function$;
revoke all on function app_private.intake_no_link(text) from public, anon, authenticated;

-- "How do you get paid?" on the sign-up (the phone's src/lib/intake/payroll.ts validPayRoute, who = employer). `was` is
-- never taken from the phone (absent or null only).
create or replace function app_private.intake_payroute_ok(v jsonb)
returns boolean
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_when text := v->>'when';
  v_want int;
  n numeric;
begin
  if not app_private.intake_keys_ok(v, array['where', 'account', 'when', 'days', 'amount', 'who', 'from', 'was']) then return false; end if;
  if coalesce(v->>'where', '') not in ('gcash', 'maya', 'bank', 'cash') or coalesce(v_when, '') not in ('once', 'twice', 'weekly', 'changes')
     or v->>'who' is distinct from 'employer' or jsonb_typeof(v->'amount') is distinct from 'number' or jsonb_typeof(v->'days') is distinct from 'array' then
    return false;
  end if;
  n := (v->>'amount')::numeric;
  if n <> trunc(n) or n < 1 or n > 2000000 then return false; end if;
  if v->>'where' = 'bank' then
    if jsonb_typeof(v->'account') is distinct from 'string' or length(btrim(v->>'account')) not between 2 and 40 or v->>'account' !~ '[[:alpha:]]{2}'
       or lower(btrim(v->>'account')) in ('ok', 'okay', 'none', 'wala', 'bank', 'other', 'iba', 'na', 'n/a')
       or not app_private.intake_no_link(v->>'account') then
      return false;
    end if;
  elsif v ? 'account' and v->'account' <> 'null'::jsonb then
    return false;
  end if;
  if jsonb_typeof(v->'from') is distinct from 'string' or not app_private.pay_route_name_ok(v->>'from') or not app_private.intake_no_link(v->>'from') then
    return false;
  end if;
  if v ? 'was' and v->'was' <> 'null'::jsonb then return false; end if;
  if exists (select 1 from jsonb_array_elements(v->'days') d where jsonb_typeof(d) <> 'number' or (d #>> '{}') !~ '^\d{1,2}$' or (d #>> '{}')::int not between 1 and 31) then
    return false;
  end if;
  v_want := case v_when when 'once' then 1 when 'twice' then 2 else 0 end;
  return jsonb_array_length(v->'days') = v_want
     and (select count(distinct (d #>> '{}')::int) from jsonb_array_elements(v->'days') d) = v_want;
end;
$function$;
revoke all on function app_private.intake_payroute_ok(jsonb) from public, anon, authenticated;

-- The full list's check (20261215210000, the only definition), with the payroll path's four cards. p_full is true for a
-- row stamped with rules.full_list or rules.payroll; the payroll cards only reach here from a payroll row (the save's list).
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
    else
      return coalesce(app_private.intake_value_ok(p_card, v, p_token), false);
  end case;
end;
$function$;
comment on function app_private.intake_full_value_ok(text, jsonb, text, boolean) is
  'Income questions: the check for one answer. p_full (rules.full_list or rules.payroll stamped) adds hours, GScore, jobstart, apphist and the payroll path''s jobkind, payroute, paymatch, famsend; otherwise exactly intake_value_ok.';
revoke all on function app_private.intake_full_value_ok(text, jsonb, text, boolean) from public, anon, authenticated;

-- ── 4. one card, saved as they go (the live version, 20261217020000, with the payroll cards) ───────────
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
       or (v_payroll and p_card in ('jobkind', 'payroute', 'paymatch', 'famsend', 'lands', 'famname'))) then
    raise exception 'bad_card';
  end if;
  if p_value is null or p_value = 'null'::jsonb then
    v_draft := coalesce(s.draft_intake, '{}'::jsonb) - p_card;
  else
    if not coalesce(app_private.intake_full_value_ok(p_card, p_value, s.token, v_full), false) then raise exception 'bad_value' using detail = p_card; end if;
    -- "Can't add a file right now" never takes away files already on that card.
    if p_value->'skipped' = 'true'::jsonb and jsonb_path_exists(coalesce(s.draft_intake, '{}'::jsonb)->p_card, '$.files[*]') then
      return jsonb_build_object('status', 'saved');
    end if;
    v_draft := coalesce(s.draft_intake, '{}'::jsonb) || jsonb_build_object(p_card, p_value);
    -- Review P7: a changed pay answer (account, days, amount, sender) or another company on the job card (the pay card's
    -- sender follows it on the phone) drops the history, "Your pay", the history's read and its private pay check in THIS
    -- save, on a payroll row only: the team card, the proof gaps, the interview, the placement and the limit ceiling read
    -- intake_reads.gcash as it is. The phone clears the same on the same compare (IntakeFlow.tsx, payrollRouteKey).
    -- Exactly the phone's compare: both answers whole (validPayRoute = intake_payroute_ok); on the job card, the pay
    -- answer with the company as its sender, followed only when that is a whole answer too.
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

-- ── 5. the profile the answers fill (20261129200000, with three more fields, each only when empty) ─────
create or replace function public.intake_place(p_id uuid, p_result jsonb, p_profile jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s public.pre_screenings;
  v_set jsonb := '{}'::jsonb;
  v_skipped text[] := '{}';
  k text;
  v jsonb;
  v_days smallint[];
  v_route jsonb;
  v_account text;
  v_from text;
begin
  if jsonb_typeof(p_result) <> 'object' or coalesce(p_result->>'outcome', '') not in ('result', 'held', 'not_yet') or length(p_result::text) > 20000 then
    raise exception 'bad_result';
  end if;
  select * into s from public.pre_screenings where id = p_id for update;
  if s.id is null or not s.intake_flow then
    return jsonb_build_object('ok', false, 'reason', 'not an income-questions pre-screening');
  end if;
  update public.pre_screenings set intake_result = p_result || jsonb_build_object('at', now()) where id = s.id;
  if s.user_id is null or jsonb_typeof(p_profile) <> 'object' then
    return jsonb_build_object('ok', true, 'wrote', '[]'::jsonb);
  end if;
  for k, v in select * from jsonb_each(p_profile) loop
    if (k = 'monthly_income' and v #>> '{}' in ('under_10k', '10_14k', '14_20k', '20_25k', '25k_plus'))
       or (k = 'income_type' and v #>> '{}' in ('full-time', 'part-time', 'freelance', 'none'))
       or (k = 'payday_type' and v #>> '{}' in ('end-of-month', 'mid-month', 'irregular'))
       or (k in ('payday_start', 'payday_end') and (v = 'null'::jsonb or (jsonb_typeof(v) = 'number' and (v #>> '{}') ~ '^\d{1,2}$' and (v #>> '{}')::int between 1 and 31)))
       or (k = 'monthly_expenses' and v #>> '{}' in ('under_50', '50_150', '150_300', '300_plus'))
       or (k = 'other_income' and jsonb_typeof(v) = 'string' and length(v #>> '{}') between 1 and 200)
       -- PAYROLL PATH (20261220180000): only from a payroll row, and the same checks as the card.
       or (k = 'pay_route' and coalesce(s.intake_reads->'rules'->'payroll' = 'true'::jsonb, false) and app_private.intake_payroute_ok(v))
       -- The kind of job ONLY: users.profession reaches lenders (public_user_profiles), the company never does.
       or (k = 'profession' and coalesce(s.intake_reads->'rules'->'payroll' = 'true'::jsonb, false)
           and v #>> '{}' in ('Call center / BPO', 'Virtual assistant')) then
      v_set := v_set || jsonb_build_object(k, v);
    else
      v_skipped := v_skipped || k;
    end if;
  end loop;
  update public.users u set
    monthly_income = case when v_set ? 'monthly_income' then v_set->>'monthly_income' else u.monthly_income end,
    income_type = case when v_set ? 'income_type' then v_set->>'income_type' else u.income_type end,
    payday_type = case when v_set ? 'payday_type' then v_set->>'payday_type' else u.payday_type end,
    payday_start = case when v_set ? 'payday_start' then (v_set->>'payday_start')::int else u.payday_start end,
    payday_end = case when v_set ? 'payday_end' then (v_set->>'payday_end')::int else u.payday_end end,
    monthly_expenses = case when v_set ? 'monthly_expenses' then v_set->>'monthly_expenses' else u.monthly_expenses end,
    other_income = case when v_set ? 'other_income' then v_set->>'other_income' else u.other_income end,
    profession = case when v_set ? 'profession' and nullif(btrim(coalesce(u.profession, '')), '') is null then btrim(v_set->>'profession') else u.profession end
  where u.id = s.user_id;
  -- "How do you get paid?" from sign-up, written exactly as save_pay_route (20261216130000, the live definition) writes
  -- it: the same switch and Indonesia rule, the same cleaned object (spaces collapsed, days sorted, no `was`), the
  -- payday the due date follows, and "paid in cash" on its own row. Only when they never answered it (the loan form then
  -- does not ask again: pay_route_state shows the card only while pay_route_at is null).
  if v_set ? 'pay_route' and (not app_private.pay_route_card_on()
                              or exists (select 1 from public.users u where u.id = s.user_id and u.market = 'ID')) then
    v_set := v_set - 'pay_route';
    v_skipped := v_skipped || 'pay_route (card off or Indonesia)'::text;
  end if;
  if v_set ? 'pay_route' then
    v_route := v_set->'pay_route';
    v_account := case when v_route->>'where' = 'bank'
                      then nullif(btrim(regexp_replace(coalesce(v_route->>'account', ''), '\s+', ' ', 'g')), '') end;
    v_from := nullif(btrim(regexp_replace(coalesce(v_route->>'from', ''), '\s+', ' ', 'g')), '');
    select coalesce(array_agg(distinct (d #>> '{}')::smallint order by (d #>> '{}')::smallint), '{}') into v_days
      from jsonb_array_elements(v_route->'days') d;
    update public.users u set
      pay_route = jsonb_build_object('where', v_route->>'where', 'account', v_account, 'when', v_route->>'when', 'days', to_jsonb(v_days),
                                     'amount', (v_route->>'amount')::int, 'who', v_route->>'who', 'from', v_from),
      pay_route_at = now(),
      payday_days = v_days,
      payday_days_at = now()
    where u.id = s.user_id and u.pay_route is null and u.pay_route_at is null;
    if not found then
      v_set := v_set - 'pay_route';
      v_skipped := v_skipped || 'pay_route (already answered)'::text;
    elsif v_route->>'where' = 'cash' then
      insert into public.paid_in_cash_says (user_id, said_at) values (s.user_id, now())
      on conflict (user_id) do update set said_at = excluded.said_at;
    else
      delete from public.paid_in_cash_says where user_id = s.user_id;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'wrote', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_object_keys(v_set) x),
                            'skipped', to_jsonb(v_skipped));
end;
$function$;

revoke all on function public.intake_place(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.intake_place(uuid, jsonb, jsonb) to service_role;

-- ── 6. the team's copy of the sign-up answers (20261215205000, the only definition) with the payroll path's job,
--       pay card and money to family. Team only (admin scorecard); the keys are only ever in a payroll row's answers.
CREATE OR REPLACE FUNCTION private.loan_checkin_for_team(p_user uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH s AS (
    SELECT p.created_at AS at, (
        SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each(p.intake) e
         WHERE e.key IN ('work', 'worktime', 'jobstart', 'side', 'rent', 'bills', 'billsby', 'debts', 'apphist', 'appdebt',
                         'payback', 'backup', 'band', 'payday', 'purpose', 'jobkind', 'payroute', 'famsend', 'lands', 'famname')) AS answers
      FROM public.pre_screenings p
     WHERE p.user_id = p_user AND jsonb_typeof(p.intake) = 'object' ORDER BY p.created_at DESC LIMIT 1),
  c AS (
    SELECT c.created_at AS at, c.same, c.answers
      FROM public.loan_checkins c WHERE c.user_id = p_user ORDER BY c.created_at DESC LIMIT 1)
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM c) THEN (
      SELECT jsonb_build_object('from', 'loan', 'at', c.at, 'same', c.same, 'answers', c.answers,
                                'sign_up', (SELECT s.answers FROM s), 'sign_up_at', (SELECT s.at FROM s)) FROM c)
    WHEN EXISTS (SELECT 1 FROM s) THEN (
      SELECT jsonb_build_object('from', 'sign_up', 'at', s.at, 'same', false, 'answers', s.answers,
                                'sign_up', s.answers, 'sign_up_at', s.at) FROM s)
  END;
$$;
REVOKE ALL ON FUNCTION private.loan_checkin_for_team(uuid) FROM PUBLIC, anon, authenticated;

-- ── 7. the switch row (off until the team turns it on; never overwritten) ──────────────────────────────
insert into public.telegram_bot_settings (key, value)
values ('signup_payroll_path', 'off')
on conflict (key) do nothing;

-- ── 8. the pay check, kept where no borrower can fetch it (review R5), and saved narrowly (P4 / P5 / P6 / R7) ─
-- The anon start functions return intake_reads whole to the borrower's own page (pre_screening_start_base: 'reads';
-- pre_screening_interview_start: 'reads'). So the history's pay check (its lines, which part failed, the AI's notes) and
-- the payslip's paper check are kept in their own column, which no borrower-callable function returns, and which only
-- the functions below write (service role). Shape, per row:
--   {"gcash": {"path", "files_key", "check": <PayrollCheck>}, "proof": {"path", "slip_check": {ok, why}}, "asked": true}
-- intake_reads keeps only what the phone shows: the history read's pay_view (the "Your pay" card's view, whether the AI
-- chat is skipped, and the answers it was worked out with) and pay_key (its files). The server puts the two together by
-- path and files (payPrivate.ts withPayPrivate); a part for another read is never used.
-- Rows off the path never get anything here: every write needs the row stamped with rules.payroll.
alter table public.pre_screenings add column if not exists intake_pay jsonb;
comment on column public.pre_screenings.intake_pay is
  'SIGN-UP PAYROLL PATH (review R5): the history''s pay check and the payslip''s paper check, for the server and the team only (never returned by a borrower-callable function). Written by intake_pay_put / intake_pay_ai_save / intake_pay_unnamed_save.';

-- One card's part, after its read is saved: only while that card still holds the read with that first file.
-- p_asked: the view saved with it is the one "add the history that shows …" ask, kept on the row for good (review R10).
create or replace function public.intake_pay_put(p_id uuid, p_card text, p_path text, p_value jsonb, p_asked boolean default false)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s record;
begin
  if p_card not in ('gcash', 'proof') or p_path is null
     or (p_value is not null and (jsonb_typeof(p_value) <> 'object' or p_value->>'path' is distinct from p_path))
     or length(coalesce(p_value, 'null'::jsonb)::text) > 60000 then
    raise exception 'bad_pay';
  end if;
  select id, intake_reads, intake_pay into s from public.pre_screenings where id = p_id for update;
  if s.id is null or not coalesce(s.intake_reads->'rules'->'payroll' = 'true'::jsonb, false)
     or s.intake_reads->p_card->>'path' is distinct from p_path then
    return false;
  end if;
  update public.pre_screenings
     set intake_pay = (coalesce(intake_pay, '{}'::jsonb) - p_card)
                   || case when p_value is null then '{}'::jsonb else jsonb_build_object(p_card, p_value) end
                   || case when p_asked then '{"asked": true}'::jsonb else '{}'::jsonb end
   where id = p_id;
  return found;
end;
$function$;
revoke all on function public.intake_pay_put(uuid, text, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.intake_pay_put(uuid, text, text, jsonb, boolean) to service_role;

-- The history read's pay_view: only what the phone shows (checked here, so nothing else rides along).
create or replace function app_private.intake_pay_view_ok(v jsonb)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select v is null or jsonb_typeof(v) = 'null' or (
    jsonb_typeof(v) = 'object'
    and (select count(*) from jsonb_object_keys(v) k where k not in ('route', 'files', 'proof', 'view', 'day', 'skip')) = 0
    and (v->'day' is null or jsonb_typeof(v->'day') = 'null' or (v->>'day') ~ '^\d{4}-\d{2}-\d{2}$')
    and jsonb_typeof(v->'route') = 'string' and jsonb_typeof(v->'files') = 'string' and jsonb_typeof(v->'proof') = 'string'
    and jsonb_typeof(v->'skip') = 'boolean'
    and (jsonb_typeof(v->'view') = 'null' or v->>'view' in ('found', 'not_seen', 'ask_period', 'neutral'))
    and length(v::text) <= 400);
$function$;

-- Sets the history read's pay_view next to its private check (same read only). Inside the saves below.
create or replace function app_private.intake_pay_set_view(p_reads jsonb, p_path text, p_view jsonb)
returns jsonb
language sql
immutable
set search_path to ''
as $function$
  select case
    when p_reads->'gcash'->>'path' is distinct from p_path then p_reads
    when p_view is null or jsonb_typeof(p_view) = 'null' then p_reads #- '{gcash,pay_view}'
    else jsonb_set(p_reads, '{gcash,pay_view}', p_view) end;
$function$;

-- public.intake_save_read REPLACES a read and deletes the borrower's answers about it (borrower_evidence income:sender:…,
-- income:cash_in:…, debts:deduction:…): fine for a new paper, wrong for an AI answer arriving 6–40 s later while they
-- answer those very questions. These two touch ONLY the unnamed-pay part of the history's private check and its
-- pay_view, delete nothing, and are for the server only (service role).
--
-- The AI's late answer: compare-and-set on its key (cards.ts payAiKey: the history's files, the lines, the payslip's
-- files, pay date and paper check, the pay answer). Saved only while the check still waits for THAT question.
create or replace function public.intake_pay_ai_save(p_id uuid, p_key text, p_ai jsonb, p_view jsonb default null, p_asked boolean default false)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s record;
  v_check jsonb;
begin
  if p_key is null or length(p_key) > 600 or jsonb_typeof(p_ai) <> 'object' or length(p_ai::text) > 1000
     or p_ai->>'key' is distinct from p_key
     or coalesce(p_ai->>'verdict', '') not in ('salary', 'not_salary', 'unsure', 'failed')
     or not app_private.intake_pay_view_ok(p_view) then
    raise exception 'bad_ai';
  end if;
  select id, intake_reads, intake_pay into s from public.pre_screenings where id = p_id for update;
  v_check := s.intake_pay->'gcash'->'check';
  if v_check is null or jsonb_typeof(v_check->'unnamed') <> 'object'
     or v_check->'unnamed'->'ai'->>'key' is distinct from p_key or v_check->'unnamed'->'ai'->>'verdict' <> 'wait' then
    return false;
  end if;
  v_check := jsonb_set(v_check - 'by', '{unnamed,ai}', p_ai)
          || case when p_ai->>'verdict' = 'salary' then '{"by": "payslip"}'::jsonb else '{}'::jsonb end;
  update public.pre_screenings
     set intake_pay = jsonb_set(intake_pay, '{gcash,check}', v_check)
                   || case when p_asked then '{"asked": true}'::jsonb else '{}'::jsonb end,
         intake_reads = app_private.intake_pay_set_view(intake_reads, s.intake_pay->'gcash'->>'path', p_view)
   where id = p_id;
  return found;
end;
$function$;
revoke all on function public.intake_pay_ai_save(uuid, text, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.intake_pay_ai_save(uuid, text, jsonb, jsonb, boolean) to service_role;

-- The unnamed-pay part again (a payslip read after the history; the grade's own ask, review R8): compare-and-set on the
-- check it was worked out from (review R7): the same history files, the same pay answer and the same unnamed part as
-- before, and the card still holding that history. "by" follows the verdict (only 'salary' counts).
create or replace function public.intake_pay_unnamed_save(
  p_id uuid, p_files_key text, p_route text, p_was jsonb, p_unnamed jsonb, p_view jsonb default null, p_asked boolean default false)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s record;
  v_check jsonb;
begin
  if p_route is null or (p_unnamed is not null and jsonb_typeof(p_unnamed) not in ('object', 'null'))
     or length(coalesce(p_unnamed, 'null'::jsonb)::text) > 4000 or not app_private.intake_pay_view_ok(p_view) then
    raise exception 'bad_unnamed';
  end if;
  select id, intake_reads, intake_pay into s from public.pre_screenings where id = p_id for update;
  v_check := s.intake_pay->'gcash'->'check';
  if v_check is null or v_check->>'route' is distinct from p_route
     or v_check->>'files_key' is distinct from p_files_key
     or coalesce(v_check->'unnamed', 'null'::jsonb) is distinct from coalesce(p_was, 'null'::jsonb)
     or s.intake_reads->'gcash'->>'path' is distinct from s.intake_pay->'gcash'->>'path' then
    return false;
  end if;
  v_check := v_check - 'by' - 'unnamed'
          || case when jsonb_typeof(p_unnamed) = 'object' then jsonb_build_object('unnamed', p_unnamed) else '{}'::jsonb end
          || case when p_unnamed->'ai'->>'verdict' = 'salary' then '{"by": "payslip"}'::jsonb else '{}'::jsonb end;
  update public.pre_screenings
     set intake_pay = jsonb_set(intake_pay, '{gcash,check}', v_check)
                   || case when p_asked then '{"asked": true}'::jsonb else '{}'::jsonb end,
         intake_reads = app_private.intake_pay_set_view(intake_reads, s.intake_pay->'gcash'->>'path', p_view)
   where id = p_id;
  return found;
end;
$function$;
revoke all on function public.intake_pay_unnamed_save(uuid, text, text, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.intake_pay_unnamed_save(uuid, text, text, jsonb, jsonb, jsonb, boolean) to service_role;

reset lock_timeout;
