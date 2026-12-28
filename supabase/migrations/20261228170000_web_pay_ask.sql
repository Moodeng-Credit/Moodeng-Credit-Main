-- "Web Pay" again and again on one day: ask for a screenshot of one of those payments with a proof link (George, 2026-12-28:
-- can't you just send them a Messenger message about it). Who and what: supabase/functions/_shared/webPayAsk.ts.
--
-- 1) start_web_pay_proof: kyc-cross-check makes the link here. Once in 60 days. It goes out like every proof link.
-- 2) the job: every 30 minutes, 8 am to 9 pm in Manila, kyc-cross-check {"web_pay_ask": true} (webPayAskRun.ts).
-- 3) proof_hold_needed, proof_guard_rows: the newest link holds a request and later removes it. They no longer see this link,
--    so it never puts a request on hold, never removes one, and never takes the place of a link that does.
-- Nobody is approved or turned down by any of this. Somebody with a loan request or another link waiting is not asked.
--
-- Switch: telegram_bot_settings.web_pay_ask = on. No row = off, and none is added here: George reads the words first.
-- ROLLBACK: delete the setting; select cron.unschedule('web-pay-ask-30min'); drop the functions below; take
--   "p.created_by is distinct from 'Web Pay check'" out of app_private.proof_hold_needed and app_private.proof_guard_rows again.

create or replace function app_private.web_pay_ask_on()
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select coalesce((select btrim(s.value::text, '" ') = 'on' from public.telegram_bot_settings s where s.key = 'web_pay_ask'), false);
$function$;

create or replace function app_private.web_pay_asked(p_user uuid)
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select exists (select 1 from public.proof_requests r where r.user_id = p_user and r.created_by = 'Web Pay check'
                 and r.created_at > now() - interval '60 days');
$function$;

-- Null = not asked: switched off, asked before, not open with us, or something of theirs is waiting.
create or replace function public.start_web_pay_proof(p_user uuid, p_items jsonb)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_items jsonb;
  v_id uuid;
begin
  if not app_private.web_pay_ask_on() then return null; end if;
  -- two runs at once ask once
  perform pg_advisory_xact_lock(hashtextextended('web_pay_ask:' || p_user::text, 0));
  if app_private.web_pay_asked(p_user) then return null; end if;
  if not exists (select 1 from public.users u where u.id = p_user and not coalesce(u.is_test, false) and coalesce(u.market, 'PH') <> 'ID'
                 and coalesce(u.loan_access_status::text, 'none') <> 'rejected'
                 and u.blocked_for_good_at is null and u.ghosted_at is null and u.account_status::text = 'active') then return null; end if;
  -- One thing at a time: a request or another link of theirs is waiting.
  if exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.loan_status::text = 'Requested' and l.funded_at is null
             and l.created_at > now() - interval '7 days')   -- older ones are expired, as in proof_guard_rows
     or exists (select 1 from public.proof_requests r where r.user_id = p_user
                and (r.status = 'submitted' or (r.status = 'open' and r.expires_at > now()))) then return null; end if;
  select jsonb_agg(jsonb_build_object('id', i.e ->> 'id', 'kind', 'proof', 'label', left(i.e ->> 'label', 140), 'hint', left(i.e ->> 'hint', 200))
                   || coalesce((select jsonb_build_object('list', l.v) from (select app_private.clean_payment_list(i.e -> 'list') as v) l where l.v is not null), '{}'::jsonb))
    into v_items
  from (select x.e from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) with ordinality x(e, n)
        where x.e ->> 'id' = 'web_pay_screen' and length(btrim(coalesce(x.e ->> 'label', ''))) > 0 order by x.n limit 1) i;
  if v_items is null then return null; end if;
  insert into public.proof_requests (user_id, items, created_by) values (p_user, v_items, 'Web Pay check') returning id into v_id;
  perform app_private.proof_request_call('proof_request_send', v_id);
  return v_id;
end;
$function$;

-- The job. Off or at night it calls nothing.
create or replace function app_private.web_pay_ask()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not app_private.web_pay_ask_on() then return jsonb_build_object('off', true); end if;
  if extract(hour from now() at time zone 'Asia/Manila') not between 8 and 20 then return jsonb_build_object('night', true); end if;
  -- As app_private.proof_request_call, which only takes an id.
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1)
      || '/functions/v1/kyc-cross-check',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN' limit 1)
    ),
    body := jsonb_build_object('web_pay_ask', true),
    timeout_milliseconds := 60000
  );
  return jsonb_build_object('started', true);
end;
$function$;

revoke all on function app_private.web_pay_ask_on(), app_private.web_pay_asked(uuid), app_private.web_pay_ask(),
  public.start_web_pay_proof(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.start_web_pay_proof(uuid, jsonb) to service_role;

-- The link never holds or removes a request. The live functions, with only this piece changed; safe to run twice.
do $patch$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('app_private.proof_hold_needed(public.loans)'::regprocedure);
  if position('Web Pay check' in v_def) = 0 then
    v_new := regexp_replace(v_def,
      $a$(from\s+public\.proof_requests\s+p\s+where\s+p\.user_id\s*=\s*p_loan\.borrower_user_id)(\s+order\s+by)$a$,
      $b$\1 and p.created_by is distinct from 'Web Pay check'\2$b$);
    if v_new = v_def then raise exception 'proof_hold_needed changed: the piece is not there'; end if;
    execute v_new;
  end if;

  v_def := pg_get_functiondef('app_private.proof_guard_rows(timestamptz)'::regprocedure);
  if position('Web Pay check' in v_def) = 0 then
    v_new := regexp_replace(v_def,
      $a$(select\s+distinct\s+on\s*\(p\.user_id\)\s+p\.\*,\s*coalesce\(p\.sent_at,\s*p\.created_at\)\s+as\s+asked_at\s+from\s+public\.proof_requests\s+p)(\s+order\s+by)$a$,
      $b$\1 where p.created_by is distinct from 'Web Pay check'\2$b$);
    if v_new = v_def then raise exception 'proof_guard_rows changed: the piece is not there'; end if;
    execute v_new;
  end if;
end;
$patch$;

-- On the shared connection (docs/SCHEDULED_JOBS.md).
select cron.schedule('web-pay-ask-30min', '27,57 * * * *', 'select app_private.web_pay_ask()');
insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
values ('web-pay-ask-30min', 30, 27, null, '27,57 * * * *', 60)
on conflict (jobname) do nothing;
select private.cron_fold('web-pay-ask-30min');
