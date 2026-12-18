-- The same checks for every paper, however it was sent (George, 2026-12-18): the name is there and is theirs, it is recent,
-- it was not changed, made with AI or sent by another account, and every loan on a payslip is counted.
--
-- The checks are worked out when the paper is read (supabase/functions/_shared/paperChecks.ts) and kept next to it:
--   income_documents.doc_checks, document_scans.doc_checks = {hold: [the checks that failed], name, ends, made_with, loans}
-- Here they only decide one thing: a paper with a failed check does not count on the loan form until a person approves it. It
-- shows as "sent, waiting for the team"; nobody is told to send it again and nothing is turned down.
--
-- SWITCH: telegram_bot_settings 'paper_checks'. Anything but 'on' (no row) = nothing is held, every rule as before. The team
-- sees the failed checks either way (admin_paper_checks). Who would be held: app_private.paper_checks_dry_run().
-- A person's yes settles it: the paper approved by hand, its proof link reviewed as fine, or the papers pass (Approve).
--
-- The rules below are patched in place, so nothing newer in them is lost. ROLLBACK: the switch.
-- Tests: supabase/tests/paper_checks.test.sql

alter table public.income_documents add column if not exists doc_checks jsonb;
alter table public.document_scans add column if not exists doc_checks jsonb;

-- moodeng.paper_checks is set only inside paper_states and the dry run below, for one look: 'skip' = as if off, 'force' = as if on.
create or replace function app_private.paper_checks_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case coalesce(current_setting('moodeng.paper_checks', true), '')
    when 'skip' then false
    when 'force' then true
    else coalesce((select lower(btrim(s.value)) = 'on' from public.telegram_bot_settings s where s.key = 'paper_checks'), false) end;
$$;

create or replace function app_private.paper_failed(p_checks jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p_checks->'hold') = 'array' then jsonb_array_length(p_checks->'hold') > 0 else false end;
$$;

-- Does this paper wait for a person?
create or replace function app_private.paper_held(p_checks jsonb, p_decision text default null, p_decided_by text default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.paper_failed(p_checks)
    and not (coalesce(p_decision, '') = 'approved' and coalesce(p_decided_by, 'auto') not like 'auto%')
    and app_private.paper_checks_on();
$$;

-- The same for a file we only keep a copy of (sign-up, statements, bills).
create or replace function app_private.paper_file_held(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.paper_checks_on() and coalesce(p_path, '') <> ''
    and coalesce((select app_private.paper_failed(s.doc_checks) from public.document_scans s
                  where s.paths @> array[p_path] order by s.created_at desc limit 1), false);
$$;

-- Someone who sells or earns online: is one of their earnings papers fine?
create or replace function app_private.income_paper_fine(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not app_private.paper_checks_on()
    or exists (select 1 from public.income_documents d
               where d.user_id = p_user and d.status = 'done' and d.created_at >= now() - interval '90 days'
                 and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
                 and (d.doc_type in ('payslip', 'gig_earnings', 'seller_payout', 'freelance_earnings', 'business_permit', 'sss_contributions')
                      or jsonb_typeof(d.metrics->'pay_papers') = 'array')
                 and not app_private.paper_held(d.doc_checks, d.decision, d.decided_by))
    or exists (select 1 from public.pre_screenings p
               cross join lateral (select app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'proof') as read) r
               where p.user_id = p_user and p.created_at >= now() - interval '90 days'
                 and (r.read->>'doc_type' = 'payslip' or p.payslip_month is not null)
                 and not app_private.paper_file_held(r.read->>'path'));
$$;

create or replace function pg_temp.patch(p_fn text, p_old text, p_new text, p_times int default 1)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn::regprocedure);
  n int := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
begin
  if strpos(v_def, p_new) > 0 then return; end if;   -- run twice
  if n <> p_times then raise exception '% has the text % times, not %: %', p_fn, n, p_times, p_old; end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

do $do$
begin
  -- what they earn
  perform pg_temp.patch('app_private.papers_check(uuid, text)',
    $a$          and coalesce(d.extracted->>'readable', 'true') <> 'false'
          and (
            (d.doc_type = 'payslip' and ($a$,
    $a$          and coalesce(d.extracted->>'readable', 'true') <> 'false'
          and not app_private.paper_held(d.doc_checks, d.decision, d.decided_by)
          and (
            (d.doc_type = 'payslip' and ($a$);
  perform pg_temp.patch('app_private.papers_check(uuid, text)',
    $a$        where p.user_id = p_user and p.created_at >= v_since
          and ((p.payslip_month$a$,
    $a$        where p.user_id = p_user and p.created_at >= v_since
          and not app_private.paper_file_held(app_private.evidence_intake_read(coalesce(p.intake, p.draft_intake), p.intake_reads, 'proof')->>'path')
          and ((p.payslip_month$a$);
  perform pg_temp.patch('app_private.papers_check(uuid, text)',
    $a$      'done', coalesce((v_parts->>'income')::boolean, false) or $a$,
    $a$      'done', (coalesce((v_parts->>'income')::boolean, false) and app_private.income_paper_fine(p_user)) or $a$);
  -- the bills and the prescription
  perform pg_temp.patch('app_private.papers_check(uuid, text)',
    $a$e.value->'readable' = 'true'::jsonb and e.updated_at >= v_since$a$,
    $a$e.value->'readable' = 'true'::jsonb and not app_private.paper_file_held(e.value->>'path') and e.updated_at >= v_since$a$, 3);
  perform pg_temp.patch('app_private.earnings_paid_days(uuid)',
    $a$      and app_private.is_earnings_paper(d.doc_type)$a$,
    $a$      and app_private.is_earnings_paper(d.doc_type)
      and not app_private.paper_held(d.doc_checks, d.decision, d.decided_by)$a$);
  perform pg_temp.patch('app_private.paper_slips_full(uuid)',
    $a$        and coalesce(i.extracted->>'readable', 'true') <> 'false'$a$,
    $a$        and coalesce(i.extracted->>'readable', 'true') <> 'false'
        and not app_private.paper_held(i.doc_checks, i.decision, i.decided_by)$a$);
  perform pg_temp.patch('app_private.paper_link_scans(uuid)',
    $a$    and coalesce(d.readable, true) and coalesce(d.extracted->>'readable', 'true') <> 'false'$a$,
    $a$    and coalesce(d.readable, true) and coalesce(d.extracted->>'readable', 'true') <> 'false'
    and not app_private.paper_held(d.doc_checks)$a$);
  -- a month of history
  perform pg_temp.patch('app_private.papers_history_ok(uuid)',
    $a$        and coalesce(d.extracted->>'readable', 'true') <> 'false'$a$,
    $a$        and coalesce(d.extracted->>'readable', 'true') <> 'false'
        and not app_private.paper_held(d.doc_checks, d.decision, d.decided_by)$a$);
  perform pg_temp.patch('app_private.papers_history_ok(uuid)',
    $a$ and b.submitted_at >= v_since and coalesce(b.days_covered, 0) >= 28)$a$,
    $a$ and b.submitted_at >= v_since and coalesce(b.days_covered, 0) >= 28
        and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(to_jsonb(b)->'files') = 'array' then to_jsonb(b)->'files' else '[]'::jsonb end) f
                        where jsonb_typeof(f) = 'object' and app_private.paper_file_held(f->>'path')))$a$);
  perform pg_temp.patch('app_private.papers_history_ok(uuid)',
    $a$ and app_private.evidence_read_days(r.read) >= 28)$a$,
    $a$ and app_private.evidence_read_days(r.read) >= 28 and not app_private.paper_file_held(r.read->>'path'))$a$);

  -- Where each paper stands: one that is only not done because of a failed check waits for the team. Never "send it again".
  perform pg_temp.patch('app_private.paper_states(uuid, text)',
    $a$  out jsonb := '[]'::jsonb;
begin$a$,
    $a$  out jsonb := '[]'::jsonb;
  v_held text[] := app_private.papers_held_only(p_user, p_reason);
begin$a$);
  perform pg_temp.patch('app_private.paper_states(uuid, text)',
    $a$    if (x->>'done')::boolean then
      v_state := 'done';$a$,
    $a$    if (x->>'done')::boolean then
      v_state := 'done';
    elsif x->>'id' = any(v_held) then
      v_state := 'waiting_team';$a$);

  -- A prescription or hospital bill in another name (often family): the same one-tap question as on a bill, once the switch is on.
  perform pg_temp.patch('app_private.papers_with_names(uuid, jsonb)',
    $a$and x->>'kind' is distinct from 'medical' then$a$,
    $a$and (x->>'kind' is distinct from 'medical' or app_private.paper_checks_on()) then$a$);
  perform pg_temp.patch('app_private.papers_with_names(uuid, jsonb)',
    $a$        and case when x->>'id' = 'papers_electric' then e.key = 'bills:bill'$a$,
    $a$        and case when x->>'kind' = 'medical' then e.key = 'need:loan_paper' and e.value->>'name_is' = 'other'
                 when x->>'id' = 'papers_electric' then e.key = 'bills:bill'$a$);
  perform pg_temp.patch('app_private.bill_name_known()', $a$('bills:bill', 'bills:loan_bill')$a$, $a$('bills:bill', 'bills:loan_bill', 'need:loan_paper')$a$);
  perform pg_temp.patch('public.say_bill_name(text, text, text, text)', $a$('bills:bill', 'bills:loan_bill')$a$, $a$('bills:bill', 'bills:loan_bill', 'need:loan_paper')$a$, 2);
end;
$do$;

-- The papers that would be done if it were not for a failed check.
create or replace function app_private.papers_held_only(p_user uuid, p_reason text)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_was text := coalesce(current_setting('moodeng.paper_checks', true), '');
  v_now jsonb;
  v_free jsonb;
begin
  if not app_private.paper_checks_on() then return '{}'; end if;
  v_now := app_private.papers_check(p_user, p_reason);
  perform set_config('moodeng.paper_checks', 'skip', true);
  v_free := app_private.papers_check(p_user, p_reason);
  perform set_config('moodeng.paper_checks', v_was, true);
  return coalesce((select array_agg(f->>'id') from jsonb_array_elements(v_free) f
                   where (f->>'done')::boolean
                     and exists (select 1 from jsonb_array_elements(v_now) n where n->>'id' = f->>'id' and not (n->>'done')::boolean)), '{}');
end;
$$;

-- Who would be held if the switch were on: everyone who can borrow, one row per paper.
create or replace function app_private.paper_checks_dry_run()
returns table (user_id uuid, paper text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  u record;
begin
  perform set_config('moodeng.paper_checks', 'force', true);
  for u in select x.id, coalesce((select l.reason from public.loans l where l.borrower_user_id = x.id order by l.created_at desc limit 1), '') as reason
           from public.users x where x.loan_access_status = 'approved' and not coalesce(x.is_test, false) and x.market is distinct from 'ID' loop
    return query select u.id, h from unnest(app_private.papers_held_only(u.id, u.reason)) h;
  end loop;
  perform set_config('moodeng.paper_checks', '', true);
end;
$$;

-- For the team: each of their papers from the last 90 days that failed a check or lists loans, newest first.
create or replace function app_private.paper_check_list(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('type', c.doc_type, 'sent_at', c.created_at, 'doc', c.doc, 'settled', c.settled, 'checks', c.doc_checks)
                            order by c.created_at desc), '[]'::jsonb)
  from (
    select d.doc_type, d.created_at, d.id as doc, d.doc_checks,
           d.decision = 'declined' or (d.decision = 'approved' and coalesce(d.decided_by, 'auto') not like 'auto%') as settled
    from public.income_documents d
    where d.user_id = p_user and d.status = 'done'
    union all
    select s.doc_type, s.created_at, null::uuid, s.doc_checks,
           exists (select 1 from public.proof_requests r where r.user_id = p_user and r.id::text = s.slot and r.status = 'reviewed')
    from public.document_scans s
    where s.user_id = p_user
      -- a copy of a paper that is already in the list above
      and not exists (select 1 from public.income_documents d where d.user_id = p_user and d.status = 'done' and d.file_hashes && s.file_hashes)
  ) c
  where c.created_at >= now() - interval '90 days' and (app_private.paper_failed(c.doc_checks) or jsonb_typeof(c.doc_checks->'loans') = 'object');
$$;

create or replace function public.admin_paper_checks(p_users uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return jsonb_build_object('on', app_private.paper_checks_on(),
    'people', (select coalesce(jsonb_object_agg(u.id, l.list), '{}'::jsonb)
               from unnest(coalesce(p_users, '{}'::uuid[])) u(id)
               cross join lateral (select app_private.paper_check_list(u.id) as list) l
               where l.list <> '[]'::jsonb));
end;
$$;

-- The checks of a saved copy, worked out just after it (documentScans.ts). p_holder = the name the second read put right.
create or replace function public.document_scan_checked(p_id uuid, p_checks jsonb, p_holder text default null, p_read jsonb default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.document_scans s
  set doc_checks = p_checks,
      extracted = s.extracted || jsonb_strip_nulls(jsonb_build_object('holder_name', p_holder, 'name_read', p_read))
  where s.id = p_id;
$$;

revoke all on function app_private.paper_checks_on(), app_private.paper_failed(jsonb), app_private.paper_held(jsonb, text, text),
  app_private.paper_file_held(text), app_private.income_paper_fine(uuid), app_private.papers_held_only(uuid, text),
  app_private.paper_checks_dry_run(), app_private.paper_check_list(uuid) from public, anon, authenticated;
revoke all on function public.admin_paper_checks(uuid[]), public.document_scan_checked(uuid, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_paper_checks(uuid[]) to authenticated;
grant execute on function public.document_scan_checked(uuid, jsonb, text, jsonb) to service_role;
