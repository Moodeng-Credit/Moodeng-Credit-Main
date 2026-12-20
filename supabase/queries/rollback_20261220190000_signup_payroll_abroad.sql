-- ROLLBACK of 20261220190000_signup_payroll_abroad (PR #2411), back to exactly 20261220180000 (PR #2400). Not a migration.
-- Generated from the two migrations (the two functions copied verbatim from 20261220180000); supabase/tests/signup_payroll_abroad.sh runs it on
-- a fresh database and checks the result (review P10). Re-running 20261220180000 itself does NOT work for this: its own
-- guard stops ("was changed since this file was written"), because 20261220190000 replaced two of its functions.
--
-- Before: turn signup_payroll_path off, and put the site and the edge functions of #2400 back (the #2411 site calls
-- intake_payroll_counts and intake_company_pairs_list, which this file drops; the #2400 site does not).
-- The team's "Same company" pairs are DROPPED with their table: export public.intake_company_pairs first if they are wanted.
-- Rows that answered "Who pays you?" keep payer / abroad in their saved answers; #2400 does not read them (no card).
--
-- How: run it whole, as one transaction that stops on the first error: psql -1 -v ON_ERROR_STOP=1 -f <this file>, or
-- paste it whole into the SQL editor. It stops before changing anything if the two functions are not 20261220190000's
-- own (or already 20261220180000's: then it only drops what is left).
-- After: both functions hash as 20261220180000's guard expects ("mine"), so 20261220180000 can be run again over it.

do $guard$
declare
   f record;
   h text;
begin
   for f in
      select * from (values
         ('public.pre_screening_intake_save(text, text, jsonb)', 'fd5a1d8aeffe3c498972850397428397', '6d343109227e09d45ec9c48e4408f712'),
         ('app_private.intake_full_value_ok(text, jsonb, text, boolean)', 'ad6f822ec285fe05e6a9bca6dc6f408a', '281b7e864cd2844912220e0391927ffb')
      ) as t(fn, part2, part1)
   loop
      select md5(p.prosrc || '|' || p.prosecdef::text || '|' || coalesce(array_to_string(p.proconfig, ','), '') || '|' || p.provolatile::text)
        into h from pg_proc p where p.oid = to_regprocedure(f.fn);
      if h is distinct from f.part2 and h is distinct from f.part1 then
         raise exception '% is neither 20261220190000''s version nor 20261220180000''s: compare before rolling back', f.fn
            using detail = format('Expected %s (20261220190000) or %s (20261220180000); found %s.', f.part2, f.part1, coalesce(h, 'none'));
      end if;
   end loop;
end
$guard$;

-- 20261220180000's own definitions, verbatim.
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

-- What 20261220190000 added (functions first, then the table).
drop function if exists public.intake_same_company(uuid);
drop function if exists public.intake_company_pairs_list();
drop function if exists public.intake_company_pair_remove(bigint);
drop function if exists public.intake_payroll_counts();
drop function if exists app_private.intake_abroad_ok(jsonb);
drop function if exists app_private.intake_own_word_ok(text);
drop function if exists app_private.intake_name_left_ok(text);
drop function if exists app_private.intake_company_key(text);
drop function if exists app_private.intake_company_tokens(text);
drop function if exists app_private.intake_plain_chars(text);
drop table if exists public.intake_company_pairs;
