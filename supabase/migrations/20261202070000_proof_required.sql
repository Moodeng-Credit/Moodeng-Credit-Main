-- Income proof is mandatory at registration (George, 2026-12-01, after the first statement-step applicant left
-- with "I don't have one" although her GCash history was the proof we needed).
--
-- Switch: telegram_bot_settings.proof_required = on | off (default ON). The rule applies only where the
-- statement step applies (statement_required on, or test for the listed ids; never the exempt Indonesia
-- market) AND proof_required is on. Rollback = set proof_required to off: the app shows today's step again
-- (its exits and "a person decides") and the submit gate lets everything through.
--
--   1. app_private.prescreen_proof(pre_screening) → 'readable' | 'checking' | 'unreadable' | 'none'.
--      The ONE rule for "this pre-screening has readable proof", used by the submit gate and by the app's
--      "I sent it" check, so they never disagree. Readable = any of:
--        - the income questions' proof (or "other account") upload read readable, not doc_type other;
--        - the income questions' GCash read readable as a history (the statement step saves its read there);
--        - a submitted statement (registration, or any in the last 30 days) with days covered > 0;
--        - an income document they sent (Messenger photo intake, /documents) since the pre-screening
--          started, read by the AI (status done), a known doc type and not a "resend" verdict.
--      checking = an income document still pending / processing (the AI read runs ~1 min after the photo).
--      unreadable = an income document sent since, read, and not proof. A wrong document never counts.
--   2. public.pre_screening_proof_status(token): that answer for the app (same token rule as the other
--      pre-screening calls), plus whether the rule applies to this person.
--   3. Submit gate: a BEFORE UPDATE trigger on pre_screenings refuses open → sent for an income-questions
--      row whose owner is under the rule, that is not "Not yet", and has no readable proof. The error is
--      'bad_docs' with detail 'proof' (what every app already routes back to the income cards) and hint
--      'no_proof' (the new app opens the Messenger fallback). Anything going wrong inside the check lets the
--      submit through (fail open); only a clean "no proof" answer refuses. Rows without a signed-in owner
--      (the Messenger intake can't match them) and the old proof stage (intake_flow false) are not gated.
--   4. my_statement_state(): adds proof_required (missing in the app = off).
set lock_timeout = '5s';

insert into public.telegram_bot_settings (key, value) values ('proof_required', 'on') on conflict (key) do nothing;

create or replace function app_private.proof_required_for(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null
     and lower(trim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'proof_required'), 'on'))) = 'on'
     and app_private.statement_required_for(p_user);
$$;

create or replace function app_private.prescreen_proof(p_ps public.pre_screenings)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r jsonb := coalesce(p_ps.intake_reads, '{}'::jsonb);
  k text;
  v_since timestamptz := coalesce(p_ps.created_at, now()) - interval '1 day';
begin
  foreach k in array array['proof', 'extra'] loop
    if jsonb_typeof(r->k) = 'object' and (r->k->>'readable') = 'true' and coalesce(r->k->>'doc_type', '') <> 'other' then
      return 'readable';
    end if;
  end loop;
  if jsonb_typeof(r->'gcash') = 'object' and (r->'gcash'->>'readable') = 'true'
     and ((r->'gcash'->>'statement') = 'true' or r->'gcash'->>'doc_type' in ('gcash_history', 'maya_history', 'bank_statement')) then
    return 'readable';
  end if;
  if p_ps.user_id is null then
    return 'none';
  end if;
  if exists (select 1 from public.borrower_statements b
              where b.user_id = p_ps.user_id and b.status in ('complete', 'partial') and coalesce(b.days_covered, 0) > 0
                and (b.pre_screening_id = p_ps.id or b.submitted_at > now() - interval '30 days')) then
    return 'readable';
  end if;
  if exists (select 1 from public.income_documents d
              where d.user_id = p_ps.user_id and d.created_at >= v_since and d.status = 'done'
                and coalesce(d.doc_type, 'other') <> 'other' and d.verdict is distinct from 'resend') then
    return 'readable';
  end if;
  if exists (select 1 from public.income_documents d
              where d.user_id = p_ps.user_id and d.created_at >= v_since and d.status in ('pending', 'processing')) then
    return 'checking';
  end if;
  if exists (select 1 from public.income_documents d where d.user_id = p_ps.user_id and d.created_at >= v_since) then
    return 'unreadable';
  end if;
  return 'none';
end;
$$;

-- The app's "I sent it" / "Check again": {required, status}. Unknown link → status 'none', required false.
create or replace function public.pre_screening_proof_status(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.pre_screenings;
begin
  select * into s from public.pre_screenings where token = p_token;
  if s.id is null then
    return jsonb_build_object('required', false, 'status', 'none');
  end if;
  return jsonb_build_object(
    'required', coalesce(s.intake_flow, false) and app_private.proof_required_for(s.user_id),
    'status', app_private.prescreen_proof(s));
end;
$$;

-- The submit gate (see 3. above).
create or replace function app_private.pre_screenings_proof_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_refuse boolean := false;
begin
  if old.status is distinct from 'open' or new.status is distinct from 'sent' or not coalesce(new.intake_flow, false) or new.user_id is null then
    return new;
  end if;
  begin
    v_refuse := app_private.proof_required_for(new.user_id)
      and not coalesce(app_private.intake_not_yet(new.draft_intake), false)
      and app_private.prescreen_proof(new) <> 'readable';
  exception when others then
    v_refuse := false; -- fail open: a broken check never stops a sign-up
  end;
  if v_refuse then
    raise exception 'bad_docs' using detail = 'proof', hint = 'no_proof';
  end if;
  return new;
end;
$$;

drop trigger if exists pre_screenings_proof_gate on public.pre_screenings;
create trigger pre_screenings_proof_gate
  before update of status on public.pre_screenings
  for each row execute function app_private.pre_screenings_proof_gate();

-- my_statement_state (20261130160500) + proof_required. Same body otherwise.
create or replace function public.my_statement_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_min integer := app_private.statement_setting_int('statement_min_days_covered', 28, 1, 30);
  v_refresh integer := app_private.statement_setting_int('history_refresh_days', 30, 1, 365);
  v_last public.borrower_statements;
  v_open public.borrower_statements;
  v_stale boolean;
begin
  if v_uid is null or not app_private.statement_required_for(v_uid) then
    return jsonb_build_object('required', false, 'stale', false, 'last_at', null, 'reason', null, 'source_hint', null,
                              'min_days', v_min, 'refresh_days', v_refresh, 'open_id', null, 'test', false, 'proof_required', false);
  end if;
  select * into v_last from public.borrower_statements s
   where s.user_id = v_uid and s.status <> 'open' and s.submitted_at is not null
   order by s.submitted_at desc limit 1;
  select * into v_open from public.borrower_statements s where s.user_id = v_uid and s.status = 'open' limit 1;
  -- A no_statement mark is fresh for the next request only: once a request was made after it, ask again.
  v_stale := v_last.id is null or v_last.submitted_at < now() - make_interval(days => v_refresh)
    or app_private.statement_used_by(v_last) is not null;
  return jsonb_build_object(
    'required', true,
    'stale', v_stale,
    'last_at', v_last.submitted_at,
    'reason', case when v_last.id is null then 'never' when v_stale then 'older_than' when v_last.status = 'partial' then 'partial' else null end,
    'source_hint', coalesce(v_open.source_app, v_last.source_app),
    'min_days', v_min,
    'refresh_days', v_refresh,
    'open_id', v_open.id,
    'test', app_private.statement_mode() = 'test',
    'proof_required', app_private.proof_required_for(v_uid));
end;
$$;

revoke all on function app_private.proof_required_for(uuid) from public, anon, authenticated;
revoke all on function app_private.prescreen_proof(public.pre_screenings) from public, anon, authenticated;
revoke all on function app_private.pre_screenings_proof_gate() from public, anon, authenticated;
revoke all on function public.pre_screening_proof_status(text) from public;
grant execute on function public.pre_screening_proof_status(text) to anon, authenticated;
