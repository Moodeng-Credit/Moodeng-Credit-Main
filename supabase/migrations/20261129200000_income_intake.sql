-- Income questions ("intake") inside pre-screening (docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md
-- section 3). Behind a switch that is OFF: prescreen_config.intake = true in public.telegram_bot_settings
-- (same JSON as v2 / v2_money). Builds on 20261129100000_ladder_five_groups.sql (apply that first).
--
-- WHAT THIS CHANGES
--   1. public.pre_screenings: intake (final answers by card id), draft_intake (saved as they go),
--      intake_reads (the AI read of each upload), intake_result (the server's evaluateIntake output),
--      intake_at (when they were sent), intake_flow (this row asks the income questions; decided once by
--      pre_screening_start so a switch flipped mid-flow never strands a row). income_files[] items may now
--      carry `kind` (bill / gcash / history); a missing kind is proof of income, as before.
--   2. pre_screening_start: with the switch on, signed in, and the page sending p_caps 'intake', the typed
--      borrowed / purpose / grow questions are left out, the row is stamped, and the reply also carries
--      intake, proof:false, draft_intake and intake_reads. With the switch off nothing in the reply or the
--      row changes (the extra keys are only added for stamped rows).
--   3. pre_screening_intake_save(p_token, p_card, p_value): one card's answer, whitelisted by card id and
--      checked for shape and size, merged into draft_intake. Same token rule and grants as
--      pre_screening_save. Only stamped rows take it.
--   4. pre_screening_submit: for stamped rows, copies draft_intake into intake, takes the upload list from
--      the cards (never the phone's), and — only when the answers say "Not yet" (student, nothing, an
--      allowance, irregular help from relatives) — drops questions they never reached (the medical one)
--      instead of stopping the send. Everything else is the live function unchanged.
--   5. Service-role only: intake_save_read (the AI read of one upload), intake_place (the server's result +
--      the profile answers it writes through: monthly_income, income_type, payday_*, other_income,
--      monthly_expenses).
--   6. At approval (users.loan_access_status -> 'approved', from any path):
--      (a) for someone the income questions placed in tier 1 (proven income under P10,000, the harsh check;
--      spec 1d addendum): a person just approved them, so the "tier 1 pass" is recorded
--      (public.tier1_passes, source 'intake') and they are treated as tier 2;
--      (b) the start amount, for EVERYONE who has never had a funded loan, whether or not the income
--      questions placed them (owner, 2026-11-30): app_private.apply_group_start sets $10 for tier 2 (a tier
--      1 pass included); tiers 3 to 5 keep the default $15. Before, a tier 2 borrower approved while the
--      income questions were switched off started at $15. ONLY ONCE THE LADDER GATE IS OPEN (fix round
--      2026-11-30, review: app_private.ladder_mark_functions_deployed, DEPLOY_NOTES G1): while it is closed
--      limit_ceiling answers staging's ceiling with no tier, so apply_group_start changes nothing and an
--      approval keeps staging's $15.
--      The trigger never breaks an approval: whatever goes wrong inside it is only a warning.
--   6b. app_private.limit_intake_evidence(user): what the income questions PROVED (the server's own read of
--      the proof, intake_result.shownPhp), for the ladder (app_private.limit_ceiling reads it as AI-read
--      evidence: the lower of said and shown, at most tier 4, 90 days). Replaces the do-nothing version the
--      ladder file creates. The band edges are the five tiers' (2026-11-30): u10 / b10 / b14 / b20 / b25,
--      profile answers under_10k / 10_14k / 14_20k / 20_25k / 25k_plus.
--   7. Admin only: admin_income_checks(p_status, p_limit), admin_income_check(p_id) for the Income check page.
--   8. The 30-day statement from EVERY applicant (spec "3.11 update", 2026-11-30), behind its own switch
--      prescreen_config.history_all (missing / false = off; true = everyone; a JSON list of user ids = only
--      those test accounts). Decided once per pre-screening at its start, like intake_flow, and stamped into
--      intake_reads as {"rules": {"history30": true}} (the reads travel with the answers on the phone and on
--      the server, so both show the same cards). Stamped: the 30-day bank / e-wallet history card is asked in
--      every band (not only the lowest), unless the income proof itself is a 30-day history that shows the
--      income (one upload serves as both). Not stamped: the cards are exactly as before.
--
-- Safe to run more than once. No existing row is rewritten (new columns have defaults or are null).
-- DDL on pre_screenings / users gives up after 5 seconds if it cannot get its lock (error 55P03, nothing
-- changed): run it again.
--
-- ROLLBACK (nothing here is destructive)
--   a. Switch off: prescreen_config.intake = false (or remove the key). New rows go the old way at once.
--   b. Restore pre_screening_start / pre_screening_save from 20261128093000 and pre_screening_submit from
--      20261128190000; drop the trigger zz_intake_group_start on public.users.
--   c. Optional: drop the new functions and columns. Leaving them is harmless.
--
-- Tests: supabase/tests/income_intake.test.sql.

-- ── 1. columns + the approval trigger (DDL under a 5 s lock timeout) ───────────────────────────────────
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;
  alter table public.pre_screenings
    add column if not exists intake jsonb,
    add column if not exists draft_intake jsonb not null default '{}'::jsonb,
    add column if not exists intake_reads jsonb,
    add column if not exists intake_result jsonb,
    add column if not exists intake_at timestamptz,
    add column if not exists intake_flow boolean not null default false;
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;

comment on column public.pre_screenings.intake is 'Income questions: final answers by card id (src/lib/intake/cards.ts), copied from draft_intake at send.';
comment on column public.pre_screenings.draft_intake is 'Income questions saved as they go (pre_screening_intake_save).';
comment on column public.pre_screenings.intake_reads is 'Income questions: the AI read of each upload ({proof|bill|gcash: read}), each tied to its file path.';
comment on column public.pre_screenings.intake_result is 'Income questions: the server''s evaluateIntake output (tier, group, holds, flags, call lines, outcome).';
comment on column public.pre_screenings.intake_flow is 'This pre-screening asks the income questions (decided once by pre_screening_start while prescreen_config.intake was on).';

-- ── 2. small helpers ────────────────────────────────────────────────────────────────────────────────────
create or replace function app_private.intake_on()
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  cfg jsonb;
begin
  begin
    cfg := (select value from public.telegram_bot_settings where key = 'prescreen_config')::jsonb;
  exception when others then
    return false;
  end;
  return coalesce(cfg->'intake' = 'true'::jsonb, false);
end;
$function$;

-- The 30-day statement from every applicant (section 8): prescreen_config.history_all = true (everyone) or a
-- list of user ids (test accounts). Anything else, or no readable config, is off.
create or replace function app_private.intake_history_all(p_uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  cfg jsonb;
begin
  begin
    cfg := (select value from public.telegram_bot_settings where key = 'prescreen_config')::jsonb;
  exception when others then
    return false;
  end;
  if cfg->'history_all' = 'true'::jsonb then return true; end if;
  return p_uid is not null and jsonb_typeof(cfg->'history_all') = 'array' and (cfg->'history_all') ? p_uid::text;
end;
$function$;
revoke all on function app_private.intake_history_all(uuid) from public, anon, authenticated;

-- The typed questions the income cards replace.
create or replace function app_private.intake_replaces()
returns text[]
language sql
immutable
set search_path to ''
as $function$ select array['borrowed', 'purpose', 'grow'] $function$;

-- Same stop rule as notYetReason in src/lib/intake/cards.ts.
create or replace function app_private.intake_not_yet(p jsonb)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select coalesce(
    p->>'work' in ('student', 'none')
    or (p->>'work' = 'family' and p->>'famwho' = 'parents')
    or (p->>'work' = 'family' and p->>'famwho' = 'relatives' and p->>'famoften' = 'changes'), false)
$function$;

-- The upload list for the send: the files on the proof / bill / GCash cards (and the other account sent on
-- the "help us understand" card), with their kind.
create or replace function app_private.intake_docs(p jsonb)
returns jsonb
language sql
immutable
set search_path to ''
as $function$
  select coalesce(jsonb_agg(f || jsonb_build_object('kind', k.kind) order by k.n, f.ord), '[]'::jsonb)
  from (values
    ('proof', case when p->>'work' = 'family' then 'history' else 'proof' end, 1),
    ('bill', 'bill', 2),
    ('gcash', 'gcash', 3),
    -- spec 3.8: the other account sent on the "help us understand" card is proof too
    ('mismatch', case when p->>'work' = 'family' then 'history' else 'proof' end, 4)) as k(card, kind, n)
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(p->k.card->'files') = 'array' then p->k.card->'files' else '[]'::jsonb end) with ordinality as f(f, ord)
$function$;

-- A whole number of pesos in a box (1 .. 9,999,999).
create or replace function app_private.intake_peso_ok(v jsonb)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select coalesce(jsonb_typeof(v) = 'number' and (v::text)::numeric = round((v::text)::numeric)
                  and (v::text)::numeric between 1 and 9999999, false)
$function$;

-- Only these keys on an object answer.
create or replace function app_private.intake_keys_ok(v jsonb, p_keys text[])
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select jsonb_typeof(v) = 'object' and not exists (select 1 from jsonb_object_keys(v) k where not (k = any(p_keys)))
$function$;

-- A short typed answer ("Who?", "What for?").
create or replace function app_private.intake_text_ok(v jsonb)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select coalesce(jsonb_typeof(v) = 'string' and length(btrim(v #>> '{}')) between 1 and 60, false)
$function$;

-- One card's answer: the card id is whitelisted and the value has that card's shape (same cards and
-- options as src/lib/intake/cards.ts). Upload paths must be this link's own intake files.
create or replace function app_private.intake_value_ok(p_card text, v jsonb, p_token text)
returns boolean
language plpgsql
immutable
set search_path to ''
as $function$
declare
  s text := case when jsonb_typeof(v) = 'string' then v #>> '{}' end;
  f jsonb;
  n integer;
  max_files integer;
begin
  if v is null or length(v::text) > 2000 then
    return false;
  end if;
  case p_card
    when 'work' then return s in ('job', 'sell', 'family', 'student', 'none');
    when 'famwho' then return s in ('children', 'partner', 'parents', 'relatives');
    when 'famoften' then return s in ('month', 'weeks', 'changes');
    when 'famwhen' then return s in ('start', 'd15', 'end', 'changes');
    when 'payday' then return s in ('d1530', 'end', 'week', 'day', 'changes');
    when 'band' then return s in ('u10', 'b10', 'b14', 'b20', 'b25');
    when 'g1' then return s in ('low', 'mid', 'high');
    when 'g2' then return s in ('no', 'some', 'often');
    when 'people' then return s in ('me', 'few', 'many');
    when 'payback' then return s in ('payday', 'side', 'family', 'unsure');
    when 'backup' then return s in ('wait', 'family', 'app', 'pawn', 'dunno');
    when 'worktime' then
      return app_private.intake_keys_ok(v, array['type', 'days']) and v->>'type' in ('full', 'part', 'call')
        and jsonb_typeof(v->'days') = 'number' and (v->>'days') in ('1', '2', '3', '4', '5', '6', '7');
    when 'side' then
      if not app_private.intake_keys_ok(v, array['has', 'from', 'amount']) then return false; end if;
      if v->>'has' = 'no' then return true; end if;
      return v->>'has' = 'yes' and jsonb_typeof(v->'from') = 'array' and jsonb_array_length(v->'from') between 1 and 4
        and not exists (select 1 from jsonb_array_elements(v->'from') x where not (x #>> '{}' in ('sell', 'ride', 'family', 'other')) or jsonb_typeof(x) <> 'string')
        and app_private.intake_peso_ok(v->'amount');
    when 'rent' then
      return app_private.intake_keys_ok(v, array['mode', 'amount'])
        and (v->>'mode' = 'none' or (v->>'mode' in ('pay', 'share') and app_private.intake_peso_ok(v->'amount')));
    when 'bills' then
      return app_private.intake_keys_ok(v, array['none', 'amount'])
        and (v->'none' = 'true'::jsonb or (v->'none' = 'false'::jsonb and app_private.intake_peso_ok(v->'amount')));
    when 'billsby' then
      return app_private.intake_keys_ok(v, array['who', 'other'])
        and v->>'who' in ('family', 'partner', 'rent', 'employer', 'other')
        and (v->>'who' <> 'other' or app_private.intake_text_ok(v->'other'))
        and (v->'other' is null or jsonb_typeof(v->'other') = 'string' and length(v->>'other') <= 60);
    when 'late' then
      return app_private.intake_keys_ok(v, array['v', 'amount'])
        and (v->>'v' = 'no' or (v->>'v' in ('little', 'more2') and app_private.intake_peso_ok(v->'amount')));
    when 'debts' then
      if not app_private.intake_keys_ok(v, array['has', 'who', 'monthly', 'late']) then return false; end if;
      if v->>'has' = 'no' then return true; end if;
      return v->>'has' = 'yes' and jsonb_typeof(v->'who') = 'array' and jsonb_array_length(v->'who') between 1 and 5
        and not exists (select 1 from jsonb_array_elements(v->'who') x where jsonb_typeof(x) <> 'string' or not (x #>> '{}' in ('app', 'bank', 'p56', 'family', 'store')))
        and app_private.intake_peso_ok(v->'monthly') and v->>'late' in ('no', 'yes');
    -- spec 3.8: sellers' sales (recorded only), and the "help us understand" card(s).
    when 'sales' then return app_private.intake_peso_ok(v);
    when 'mismatch', 'mismatch2' then
      if not app_private.intake_keys_ok(v, array['v', 'kept', 'files']) then return false; end if;
      if v->>'v' = 'sales' then return app_private.intake_peso_ok(v->'kept') and v->'files' is null; end if;
      if v->>'v' = 'other_account' and p_card = 'mismatch' then
        return v->'kept' is null and coalesce(app_private.intake_value_ok('extra', jsonb_build_object('files', v->'files'), p_token), false);
      end if;
      return v->>'v' in ('proof_right', 'cash') and v->'files' is null and (v->'kept' is null or v->'kept' = 'null'::jsonb);
    when 'appdebt' then
      return app_private.intake_keys_ok(v, array['total', 'why']) and app_private.intake_peso_ok(v->'total')
        -- 'options' / 'lower': the "Why add Moodeng?" card for people who said ₱20,000+ (spec 3.7).
        and v->>'why' in ('limit', 'interest', 'no', 'late', 'rather', 'options', 'lower');
    when 'purpose' then
      return app_private.intake_keys_ok(v, array['v', 'forWho', 'other'])
        and v->>'v' in ('bills', 'food', 'transport', 'school', 'stock', 'health', 'loan', 'other')
        and (v->>'v' <> 'health' or v->>'forWho' in ('me', 'family'))
        and (v->>'v' <> 'other' or app_private.intake_text_ok(v->'other'))
        and (v->'other' is null or jsonb_typeof(v->'other') = 'string' and length(v->>'other') <= 60)
        and (v->'forWho' is null or jsonb_typeof(v->'forWho') in ('string', 'null'));
    when 'proof', 'bill', 'gcash', 'extra' then
      max_files := case p_card when 'proof' then 3 when 'bill' then 1 else 2 end;
      if not app_private.intake_keys_ok(v, array['files', 'skipped']) or jsonb_typeof(v->'files') <> 'array' then return false; end if;
      n := jsonb_array_length(v->'files');
      -- "Can't add a file right now": no files, skipped true (no read, so a person checks).
      if v->'skipped' = 'true'::jsonb then return n = 0; end if;
      if v->'skipped' is not null and v->'skipped' <> 'false'::jsonb then return false; end if;
      if n < 1 or n > max_files then return false; end if;
      for f in select * from jsonb_array_elements(v->'files') loop
        if not app_private.intake_keys_ok(f, array['path', 'name', 'mime', 'size'])
           or jsonb_typeof(f->'path') <> 'string'
           or f->>'path' not like p_token || '/intake-' || p_card || '-%'
           or length(f->>'path') > 200 or f->>'path' like '%..%'
           or coalesce(f->>'mime', '') not in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
           or length(coalesce(f->>'name', '')) > 200
           or (f->'size' is not null and (jsonb_typeof(f->'size') <> 'number' or (f->>'size')::numeric not between 0 and 10485760)) then
          return false;
        end if;
      end loop;
      return true;
    else
      return false;
  end case;
end;
$function$;

revoke all on function app_private.intake_on() from public, anon, authenticated;
revoke all on function app_private.intake_value_ok(text, jsonb, text) from public, anon, authenticated;
revoke all on function app_private.intake_docs(jsonb) from public, anon, authenticated;
revoke all on function app_private.intake_not_yet(jsonb) from public, anon, authenticated;

-- ── 3. one card, saved as they go ───────────────────────────────────────────────────────────────────────
-- p_value null (or JSON null) clears that card. A whole draft is at most 20,000 characters.
create or replace function public.pre_screening_intake_save(p_token text, p_card text, p_value jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s public.pre_screenings;
  v_draft jsonb;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  if s.status <> 'open' then return jsonb_build_object('status', 'done'); end if;
  if not s.intake_flow then return jsonb_build_object('status', 'off'); end if;
  if p_card is null or not (p_card = any(array['work', 'famwho', 'famoften', 'famwhen', 'payday', 'worktime', 'sales', 'band', 'side', 'proof',
       'mismatch', 'mismatch2', 'rent', 'bills', 'billsby', 'late', 'debts', 'appdebt', 'bill', 'gcash', 'g1', 'g2', 'people', 'purpose', 'payback', 'backup'])) then
    raise exception 'bad_card';
  end if;
  if p_value is null or p_value = 'null'::jsonb then
    v_draft := coalesce(s.draft_intake, '{}'::jsonb) - p_card;
  else
    if not coalesce(app_private.intake_value_ok(p_card, p_value, s.token), false) then raise exception 'bad_value' using detail = p_card; end if;
    v_draft := coalesce(s.draft_intake, '{}'::jsonb) || jsonb_build_object(p_card, p_value);
  end if;
  if length(v_draft::text) > 20000 then raise exception 'too_big'; end if;
  update public.pre_screenings set draft_intake = v_draft, draft_at = now() where id = s.id;
  return jsonb_build_object('status', 'saved');
end;
$function$;

revoke all on function public.pre_screening_intake_save(text, text, jsonb) from public;
grant execute on function public.pre_screening_intake_save(text, text, jsonb) to anon, authenticated, service_role;

-- ── 4. start + submit (the live functions with the income-question lines added) ────────────────────────
create or replace function public.pre_screening_start(p_name text default null::text, p_ref text default null::text, p_browser text default null::text, p_caps text[] default null::text[])
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  cfg jsonb;
  qs jsonb;
  vids jsonb;
  ask_proof boolean;
  uid uuid := auth.uid();
  mine public.pre_screenings;
  clean_name text := nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 80), '');
  clean_ref text := nullif(left(regexp_replace(coalesce(p_ref, ''), '[^A-Za-z0-9._-]', '', 'g'), 40), '');
  caller_ip text := nullif(btrim(split_part(coalesce(
      current_setting('request.headers', true)::jsonb ->> 'cf-connecting-ip',
      current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ''), ',', 1)), '');
  daily_max integer;
  new_row public.pre_screenings;
  -- Income questions (20261129200000): decided once here and stamped on the row (intake_flow).
  intake boolean := false;
begin
  if coalesce((select value from public.telegram_bot_settings where key = 'prescreen'), 'off') <> 'on' then
    return jsonb_build_object('status', 'closed');
  end if;
  begin
    cfg := (select value from public.telegram_bot_settings where key = 'prescreen_config')::jsonb;
  exception when others then
    cfg := null;
  end;
  qs := coalesce(cfg->'questions', '[]'::jsonb);
  if jsonb_typeof(qs) <> 'array' or jsonb_array_length(qs) = 0 then
    return jsonb_build_object('status', 'closed');
  end if;
  -- v2: job (+ the follow-ups the AI adds after it) and medical, after the usual questions.
  if uid is not null and 'v2' = any(coalesce(p_caps, '{}'::text[]))
     and coalesce((cfg->>'v2')::boolean, false) and jsonb_typeof(cfg->'v2_questions') = 'array' then
    qs := qs || (cfg->'v2_questions');
  end if;
  -- Income questions: signed in, the page says it can show them, and prescreen_config.intake is true.
  -- The income cards replace the typed borrowed / purpose / grow questions (and the proof stage).
  if uid is not null and 'intake' = any(coalesce(p_caps, '{}'::text[])) and app_private.intake_on() then
    intake := true;
    qs := coalesce((select jsonb_agg(x order by n) from jsonb_array_elements(qs) with ordinality t(x, n)
                     where not (x->>'id' = any(app_private.intake_replaces()))), '[]'::jsonb);
  end if;
  vids := coalesce(app_private.pre_screening_videos(cfg), '[]'::jsonb);
  ask_proof := coalesce((cfg->>'proof')::boolean, true);

  if uid is not null and exists (select 1 from public.pre_screenings where user_id = uid and status <> 'open') then
    return jsonb_build_object('status', 'sent');
  end if;

  if clean_name is null then
    return jsonb_build_object('status', 'ready', 'video', vids->0->>'id', 'videos', vids, 'proof', ask_proof,
                              'questions', app_private.pre_screening_public_questions(qs),
                              'v2', jsonb_path_exists(qs, '$[*] ? (@.kind == "job")'))
           || case when intake then jsonb_build_object('intake', true, 'proof', false) else '{}'::jsonb end;
  end if;
  if length(clean_name) < 2 then raise exception 'bad_name'; end if;

  if uid is not null then
    select * into mine from public.pre_screenings
     where user_id = uid and status = 'open' and created_at > now() - interval '20 hours'
     order by created_at desc limit 1;
    if mine.id is not null then
      -- Picking up where they left off (another phone, a cleared page): the answers saved so far that
      -- still match their question, the proof files, and how many videos they watched.
      return jsonb_build_object('status', 'open', 'token', mine.token, 'video', vids->0->>'id', 'videos', vids, 'proof', ask_proof,
                                'questions', app_private.pre_screening_public_questions(mine.questions),
                                'v2', jsonb_path_exists(mine.questions, '$[*] ? (@.kind == "job")'),
                                'draft', coalesce((select jsonb_agg(e.value - '_text') from jsonb_each(mine.draft_answers) e
                                                    where exists (select 1 from jsonb_array_elements(mine.questions) x
                                                                   where x->>'id' = e.key and x->>'text' is not distinct from e.value->>'_text')), '[]'::jsonb),
                                'draft_docs', mine.draft_docs,
                                'draft_videos', mine.draft_videos)
             || case when mine.intake_flow then jsonb_build_object('intake', true, 'proof', false,
                  'draft_intake', mine.draft_intake, 'intake_reads', coalesce(mine.intake_reads, '{}'::jsonb)) else '{}'::jsonb end;
    end if;
  end if;

  if uid is null then
    daily_max := coalesce(nullif((select value from public.telegram_bot_settings where key = 'prescreen_daily_max'), '')::integer, 40);
    if (select count(*) from public.pre_screenings where created_at > now() - interval '1 day' and user_id is null) >= daily_max then
      return jsonb_build_object('status', 'busy');
    end if;
    if caller_ip is not null
       and (select count(*) from public.pre_screenings where ip = caller_ip and created_at > now() - interval '1 day') >= 10 then
      return jsonb_build_object('status', 'busy');
    end if;
  end if;

  insert into public.pre_screenings (name, ref_code, video_id, questions, ip, browser, user_id, claimed_at, intake_flow, intake_reads)
  values (clean_name, clean_ref, (select string_agg(v->>'id', ',') from jsonb_array_elements(vids) v), qs, caller_ip,
          nullif(left(btrim(coalesce(p_browser, '')), 80), ''), uid, case when uid is not null then now() end, intake,
          -- Section 8: the 30-day statement rule, decided once here (the cards read it from the reads).
          case when intake and app_private.intake_history_all(uid) then '{"rules": {"history30": true}}'::jsonb end)
  returning * into new_row;

  return jsonb_build_object('status', 'open', 'token', new_row.token, 'video', vids->0->>'id', 'videos', vids, 'proof', ask_proof,
                            'questions', app_private.pre_screening_public_questions(new_row.questions),
                            'v2', jsonb_path_exists(new_row.questions, '$[*] ? (@.kind == "job")'))
         || case when intake then jsonb_build_object('intake', true, 'proof', false, 'draft_intake', '{}'::jsonb,
                                                     'intake_reads', coalesce(new_row.intake_reads, '{}'::jsonb))
                 else '{}'::jsonb end;
end;
$function$;

create or replace function public.pre_screening_submit(p_token text, p_watched boolean, p_files jsonb, p_docs jsonb default '[]'::jsonb, p_videos integer default null::integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  s public.pre_screenings;
  q jsonb;
  f jsonb;
  d jsonb;
  saved jsonb;
  clean jsonb := '[]'::jsonb;
  docs jsonb := '[]'::jsonb;
  in_docs jsonb;
  dropped text[] := '{}';
  path text;
  kind text;
  uploaded timestamptz;
  asked timestamptz;
  extra jsonb;
  selfie text;
  -- Income questions: "Not yet" ends before the medical question, so its unanswered questions are dropped.
  v_notyet boolean;
  watched_n integer;
  video_n integer;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  if s.status <> 'open' then return jsonb_build_object('status', 'done'); end if;
  if jsonb_typeof(p_files) <> 'array' then raise exception 'bad_files'; end if;
  -- No files from the phone (a new phone, a lost page): the ones saved as they went.
  in_docs := coalesce(p_docs, '[]'::jsonb);
  if jsonb_typeof(in_docs) = 'array' and jsonb_array_length(in_docs) = 0 and jsonb_typeof(s.draft_docs) = 'array' then
    in_docs := s.draft_docs;
  end if;
  -- Income questions: the uploads are the ones saved on the cards (proof / bill / GCash), never the phone's list.
  v_notyet := s.intake_flow and app_private.intake_not_yet(s.draft_intake);
  if s.intake_flow then
    in_docs := app_private.intake_docs(s.draft_intake);
  end if;
  if jsonb_typeof(in_docs) <> 'array' or jsonb_array_length(in_docs) > 6 then
    raise exception 'bad_docs' using detail = 'proof';
  end if;

  for q in select * from jsonb_array_elements(s.questions) loop
    select x into f from jsonb_array_elements(p_files) x where x->>'q' = q->>'id' limit 1;
    -- Not on the phone: the answer saved as they went, if it answered this same question.
    if f is null then
      saved := s.draft_answers->(q->>'id');
      if saved is not null and saved->>'_text' is not distinct from q->>'text' then
        f := saved - '_text';
      end if;
    end if;
    kind := coalesce(q->>'kind', 'video');
    extra := '{}'::jsonb;

    if kind = 'photo' then
      if f is null or (f->>'photo' is null and coalesce((f->>'skip')::boolean, false) is not true) then
        if v_notyet then dropped := dropped || (q->>'id'); f := null; continue; end if;
        raise exception 'missing_answer' using detail = 'q:' || (q->>'id');
      end if;
      path := f->>'photo';
      uploaded := null;
      asked := null;
      if path is not null then
        if path not like s.token || '/%' then raise exception 'file_not_found' using detail = 'q:' || (q->>'id'); end if;
        select o.created_at into uploaded from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path;
        if uploaded is null then raise exception 'file_not_found' using detail = 'q:' || (q->>'id'); end if;
        select max(t.v::timestamptz) into asked
          from jsonb_array_elements_text(coalesce(s.asks->(q->>'id'), '[]'::jsonb)) t(v)
         where t.v::timestamptz <= uploaded + interval '5 seconds';
      end if;
      extra := jsonb_build_object(
        'photo', path,
        'source', case when f->>'source' in ('camera', 'file') then f->>'source' end,
        'taken_at', left(f->>'taken_at', 40),
        'file_modified_at', left(f->>'file_modified_at', 40),
        'alt', case when (f->>'alt')::boolean then true end,
        'skip', case when path is null then true end,
        'skip_reason', case when path is null then left(btrim(coalesce(f->>'skip_reason', '')), 200) end,
        'asked_at', asked,
        'uploaded_at', uploaded,
        'late', case when path is not null then asked is null or uploaded - asked > interval '5 minutes 30 seconds' end,
        'tries', jsonb_array_length(coalesce(s.asks->(q->>'id'), '[]'::jsonb)));
    elsif kind = 'doc' then
      path := f->>'doc';
      if path is null then
        if not coalesce((q->>'optional')::boolean, false) then
          if v_notyet then dropped := dropped || (q->>'id'); f := null; continue; end if;
          raise exception 'missing_answer' using detail = 'q:' || (q->>'id');
        end if;
        clean := clean || jsonb_build_array(jsonb_build_object('q', q->>'id', 'skip', true));
        f := null;
        continue;
      end if;
      if path not like s.token || '/%'
         or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path) then
        raise exception 'file_not_found' using detail = 'q:' || (q->>'id');
      end if;
      extra := jsonb_build_object('doc', path, 'doc_mime', left(coalesce(f->>'doc_mime', ''), 60));
    else
      if f is null or (f->>'video' is null and f->>'audio' is null and length(btrim(coalesce(f->>'text', ''))) < 2) then
        if coalesce((q->>'optional')::boolean, false) then
          f := null;
          continue;
        end if;
        -- Money questions fail open on the page, so they never block here either.
        if q->>'id' ~ '^money_q' then
          dropped := dropped || (q->>'id');
          f := null;
          continue;
        end if;
        if v_notyet then dropped := dropped || (q->>'id'); f := null; continue; end if;
        raise exception 'missing_answer' using detail = 'q:' || (q->>'id');
      end if;
      foreach path in array array[f->>'video', f->>'audio'] loop
        if path is not null and (path not like s.token || '/%'
           or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path)) then
          raise exception 'file_not_found' using detail = 'q:' || (q->>'id');
        end if;
      end loop;
      -- Typed intro: the selfie, kept only when it is really theirs and really there. Never an error.
      -- (`f` is the phone's answer or the saved draft, so both paths keep it.)
      selfie := null;
      if q->>'id' = 'intro' and f->>'photo' like s.token || '/intro-selfie-%'
         and exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = f->>'photo') then
        selfie := f->>'photo';
      end if;
      extra := jsonb_build_object(
        'video', f->>'video', 'audio', f->>'audio', 'photo', selfie,
        'seconds', least(greatest(coalesce((f->>'seconds')::numeric, 0), 0), 600),
        'text', nullif(left(btrim(coalesce(f->>'text', '')), 600), ''),
        'first', nullif(left(btrim(coalesce(f->>'first', '')), 600), ''),
        'coach', nullif(left(btrim(coalesce(f->>'coach', '')), 300), ''),
        'choice', case when kind = 'medical' and f->>'choice' in ('none', 'paid', 'future', 'ongoing') then f->>'choice' end);
    end if;

    clean := clean || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('q', q->>'id') || extra));
    f := null;
  end loop;

  for d in select * from jsonb_array_elements(in_docs) loop
    path := d->>'path';
    if path is null or path not like s.token || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path) then
      raise exception 'file_not_found' using detail = 'proof';
    end if;
    -- kind: what an income-questions upload is (missing = proof of income, as before).
    docs := docs || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'path', path,
      'name', left(coalesce(d->>'name', ''), 200),
      'mime', left(coalesce(d->>'mime', ''), 60),
      'size', greatest(coalesce((d->>'size')::bigint, 0), 0),
      'kind', case when s.intake_flow and d->>'kind' in ('bill', 'gcash', 'history') then d->>'kind' end)));
  end loop;

  -- Videos watched: the most either the phone or the saved progress says.
  watched_n := greatest(coalesce(p_videos, 0), coalesce(s.draft_videos, 0));
  video_n := coalesce(array_length(string_to_array(nullif(s.video_id, ''), ','), 1), 0);

  update public.pre_screenings
     set status = 'sent', answers = clean, income_files = docs,
         video_watched = coalesce(p_watched, false) or (video_n > 0 and watched_n >= video_n),
         videos_watched = case when p_videos is null and s.draft_videos is null then null else least(greatest(watched_n, 0), 20) end,
         questions = case when cardinality(dropped) = 0 then questions else
           coalesce((select jsonb_agg(x order by n) from jsonb_array_elements(questions) with ordinality t(x, n)
                      where not (x->>'id' = any(dropped))), '[]'::jsonb) end,
         sent_at = now(),
         intake = case when s.intake_flow then s.draft_intake else intake end,
         intake_at = case when s.intake_flow then now() else intake_at end
   where id = s.id;
  perform app_private.pre_screening_call(jsonb_build_object('prescreen', s.id));
  return jsonb_build_object('status', 'done');
end;
$function$;

-- ── 5. service role: the AI read of one upload, and the placement ───────────────────────────────────────
-- Saved even when the phone stopped waiting (20 s): the server's result at grading uses it.
create or replace function public.intake_save_read(p_id uuid, p_card text, p_read jsonb)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if p_card not in ('proof', 'bill', 'gcash', 'extra') or jsonb_typeof(p_read) <> 'object' or length(p_read::text) > 8000 then
    raise exception 'bad_read';
  end if;
  update public.pre_screenings
     set intake_reads = coalesce(intake_reads, '{}'::jsonb) || jsonb_build_object(p_card, p_read)
   where id = p_id and intake_flow;
  return found;
end;
$function$;

-- The server's result (evaluateIntake on the saved answers and its own reads) and the profile answers it
-- writes through, so the bio screen doesn't ask again. Only whitelisted values are written; anything else
-- is skipped (and listed in the reply). The service role may move monthly_income either way: the borrower-
-- side guard (guard_ladder_inputs) only applies to anon / authenticated.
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
       or (k = 'other_income' and jsonb_typeof(v) = 'string' and length(v #>> '{}') between 1 and 200) then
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
    other_income = case when v_set ? 'other_income' then v_set->>'other_income' else u.other_income end
  where u.id = s.user_id;
  return jsonb_build_object('ok', true, 'wrote', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_object_keys(v_set) x),
                            'skipped', to_jsonb(v_skipped));
end;
$function$;

revoke all on function public.intake_save_read(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.intake_save_read(uuid, text, jsonb) to service_role;
revoke all on function public.intake_place(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.intake_place(uuid, jsonb, jsonb) to service_role;

-- ── 6b. what the income questions proved, for the ladder ────────────────────────────────────────────────
-- {"monthly_php": 12000, "dated": "2026-12-01"} or null. From their LATEST pre-screening that asked the
-- income questions and was placed: the proven monthly figure the SERVER read from the proof (never the
-- phone's), unless the answer was "Not yet" or the team turned the pre-screening down. Counts for 90 days
-- from the placement. (limit_ceiling takes the lower of this and what they said, at most tier 4.)
create or replace function app_private.limit_intake_evidence(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  select case when x.php > 0 and x.dated >= current_date - 90 then jsonb_build_object('monthly_php', x.php, 'dated', x.dated) end
  from (
    select app_private.safe_num(p.intake_result->>'shownPhp') as php,
           coalesce(app_private.safe_date(left(p.intake_result->>'at', 10)), p.created_at::date) as dated,
           p.intake_result->>'outcome' as outcome, p.team_decision, p.team_rejected_at
    from public.pre_screenings p
    where p.user_id = p_user and p.intake_flow and p.intake_result is not null
    order by p.created_at desc
    limit 1
  ) x
  where x.outcome in ('result', 'held') and x.team_rejected_at is null and coalesce(x.team_decision, '') <> 'not_fit';
$function$;

revoke all on function app_private.limit_intake_evidence(uuid) from public, anon, authenticated;

-- ── 6. approval: the tier 1 pass and the start amount ──────────────────────────────────────────────────
-- Any path that approves (the call's ✅ Showed up, approve after all, admin approve, SQL) changes
-- users.loan_access_status, so the trigger catches them all.
--   * The tier 1 pass: only for people placed by the income questions (their latest pre-screening has an
--     intake result that is not "Not yet") in tier 1 (the result carries "tier1": proven income under
--     P10,000). Nothing approves such a person automatically (the result is always "a person decides"), so
--     an approval IS a person's confirmation: the pass is recorded with what the harsh check had said, and
--     they are treated as tier 2 from now on. Nobody else gets a pass here.
--   * The start amount: for EVERYONE approved who has never had a funded loan, placed by the income
--     questions or not (owner, 2026-11-30). app_private.apply_group_start sets $10 for a tier 2 borrower
--     still on the default limit (none, or $15); tiers 3 to 5 keep the default $15; tier 1 without a pass,
--     legacy joiners and Indonesia are left exactly as they are; and EVERYONE while the ladder gate is closed.
--   * It never breaks an approval: whatever goes wrong in here is a warning, and the approval stands.
create or replace function app_private.intake_group_start_on_approve()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_result jsonb;
begin
  select p.intake_result into v_result
  from public.pre_screenings p
  where p.user_id = new.id and p.intake_result is not null
  order by p.created_at desc
  limit 1;
  if v_result is not null and v_result->>'outcome' is distinct from 'not_yet' and jsonb_typeof(v_result->'tier1') = 'object' then
    -- ("pass" is read as text: anything but a plain true counts as "the harsh check said not now")
    insert into public.tier1_passes (user_id, source, note)
    values (new.id, 'intake', left(case when v_result->'tier1'->>'pass' = 'true'
      then 'approved by a person; the harsh check had passed'
      else 'approved by a person although the harsh check said not now: ' || coalesce(v_result->'tier1'->>'reasons', '') end, 500))
    on conflict (user_id) do nothing;
  end if;
  perform app_private.apply_group_start(new.id);
  return null;
exception when others then
  raise warning 'intake_group_start_on_approve failed for %: %', new.id, sqlerrm;
  return null;
end;
$function$;
revoke all on function app_private.intake_group_start_on_approve() from public, anon, authenticated;

do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to run DDL', current_setting('lock_timeout');
  end if;
  drop trigger if exists zz_intake_group_start on public.users;
  create trigger zz_intake_group_start after update of loan_access_status on public.users
    for each row when (new.loan_access_status = 'approved' and old.loan_access_status is distinct from 'approved')
    execute function app_private.intake_group_start_on_approve();
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;

-- ── 7. admin: the Income check queue and one applicant ─────────────────────────────────────────────────
-- p_status: null = all; 'held' / 'result' / 'not_yet' = the outcome; 'pending' / 'good' / 'not_fit' = the
-- team's decision. Needs-a-person (held, undecided) first, then newest.
create or replace function public.admin_income_checks(p_status text default null, p_limit integer default 50)
returns table (
  id uuid, user_id uuid, finished_at timestamptz, said text, shown_php numeric, tier text, "group" text,
  left_over numeric, holds jsonb, flags jsonb, outcome text, team_status text)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return query
  select p.id, p.user_id, p.sent_at, p.intake_result->>'said', (p.intake_result->>'shownPhp')::numeric,
         p.intake_result->>'tier', p.intake_result->>'group', (p.intake_result->>'leftOverPhp')::numeric,
         coalesce(p.intake_result->'holds', '[]'::jsonb), coalesce(p.intake_result->'flags', '[]'::jsonb),
         p.intake_result->>'outcome', coalesce(p.team_decision, 'pending')
  from public.pre_screenings p
  where p.intake_result is not null
    and (p_status is null
         or (p_status in ('held', 'result', 'not_yet') and p.intake_result->>'outcome' = p_status)
         or (p_status in ('pending', 'good', 'not_fit') and coalesce(p.team_decision, 'pending') = p_status))
  order by (p.intake_result->>'outcome' = 'held' and p.team_decision is null) desc, p.sent_at desc nulls last, p.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$function$;

create or replace function public.admin_income_check(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v jsonb;
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', p.id, 'user_id', p.user_id, 'name', p.name, 'status', p.status, 'finished_at', p.sent_at,
    'intake', coalesce(p.intake, p.draft_intake), 'reads', coalesce(p.intake_reads, '{}'::jsonb), 'result', p.intake_result,
    'files', coalesce(p.income_files, '[]'::jsonb), 'team_decision', p.team_decision, 'team_reason', p.team_reason,
    'auto_check', p.auto_check)
  into v
  from public.pre_screenings p where p.id = p_id and p.intake_flow;
  return v;
end;
$function$;

revoke all on function public.admin_income_checks(text, integer) from public, anon;
grant execute on function public.admin_income_checks(text, integer) to authenticated;
revoke all on function public.admin_income_check(uuid) from public, anon;
grant execute on function public.admin_income_check(uuid) to authenticated;
