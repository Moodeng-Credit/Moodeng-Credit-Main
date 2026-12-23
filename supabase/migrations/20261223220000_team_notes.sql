-- Notes the team keeps on an account (George 2026-12-23: "approved, but notes on her account for the issues", "in the
-- future notes like this need to be there automatically").
--
-- 1) public.team_notes: one row per note. source 'approved' = written by itself the moment somebody is approved with
--    something still open; 'person' = typed by an admin. Read and written only through the functions below.
-- 2) app_private.open_issues(user, for_loan): what is still open, in plain words, from what our checks already saved
--    (pay not found, papers not finished, betting, money straight in and out, flags on papers). It decides nothing.
-- 3) Triggers write the note, so every way of approving is covered: the papers pass, a held request let go, "Looks
--    good" on a link while a request waits, and the account being approved. A failure never stops the approval.
-- 4) admin_team_notes / admin_team_note_add / admin_team_note_done for the admin pages.
--
-- The borrower never sees any of it.
-- ROLLBACK: drop trigger zz_team_note on public.paper_passes, public.request_declines, public.proof_requests,
--   public.users; drop the functions below; drop table public.team_notes.

create table if not exists public.team_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  source text not null check (source in ('approved', 'person')),
  -- [{key, text}]
  lines jsonb not null check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) > 0),
  -- why it was OK anyway, in the words of who approved
  reason text,
  made_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references public.users(id) on delete set null
);
create index if not exists team_notes_user on public.team_notes (user_id, created_at desc);
alter table public.team_notes enable row level security;
revoke all on public.team_notes from public, anon, authenticated;
grant select, insert, update, delete on public.team_notes to service_role;

create or replace function app_private.open_issues(p_user uuid, p_for_loan boolean)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  v_since timestamptz := now() - interval '90 days';
  v_pay public.pay_landings;
  v_cash boolean;
  v_text text;
  v_php numeric;
  v_names text[];
  v_doc record;
  r record;
  out jsonb := '[]'::jsonb;
begin
  -- Their pay, looked for in the histories they sent
  select * into v_pay from public.pay_landings l where l.user_id = p_user and l.checked_at >= v_since;
  v_cash := exists (select 1 from public.paid_in_cash_says c where c.user_id = p_user and c.said_at >= v_since);
  if v_pay.status = 'not_landed' then
    out := out || jsonb_build_object('key', 'pay_not_found', 'text',
      'Pay not proven: ' || coalesce('₱' || to_char(v_pay.payslip_net, 'FM999,999,990'), 'the pay on their payslip')
      || coalesce(' from payday ' || to_char(v_pay.payday, 'FMDD Mon'), '') || ' is not in the history they sent.'
      || case when v_cash then ' They say they are paid in cash.' else '' end);
  end if;

  -- Papers the loan form asks for. Only for a loan: somebody just let in was not asked for them yet.
  if p_for_loan and app_private.papers_rule_on() then
    select string_agg(replace(regexp_replace(p->>'label', '^(Your|The) ', ''), 'your', 'their'), ', ' order by n) into v_text
    from jsonb_array_elements(coalesce(app_private.paper_states(p_user, coalesce(
      (select l.reason from public.loans l where l.borrower_user_id = p_user and l.loan_status = 'Requested' order by l.created_at desc limit 1),
      (select d.reason from public.loan_request_drafts d where d.user_id = p_user), '')), '[]'::jsonb)) with ordinality x(p, n)
    where p->>'state' is distinct from 'done' and not (p->>'id' = 'papers_pay_lands' and v_pay.status = 'not_landed');
    if v_text is not null then
      out := out || jsonb_build_object('key', 'papers', 'text', 'Papers not finished: ' || v_text || '.');
    end if;
  end if;

  -- Betting
  select max(x.php), array_agg(distinct n) filter (where n is not null) into v_php, v_names
  from app_private.betting_finds(p_user, v_since) x left join lateral unnest(x.names) n on true;
  if v_php is not null or v_names is not null then
    out := out || jsonb_build_object('key', 'betting', 'text', 'Betting in their papers'
      || coalesce(': ₱' || to_char(nullif(v_php, 0), 'FM999,999,990'), '')
      || coalesce(' (' || array_to_string(v_names[1:4], ', ') || ')', '') || '.');
  end if;

  -- The newest history we could read: money straight in and out, and no pay in it
  select d.metrics, d.flags into v_doc from public.income_documents d
  where d.user_id = p_user and d.status = 'done' and d.created_at >= v_since and coalesce(d.decision, '') <> 'declined'
    and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and jsonb_typeof(d.metrics) = 'object'
  order by d.created_at desc limit 1;
  if found then
    select sum((n->>'total')::numeric) into v_php
    from jsonb_array_elements(case when jsonb_typeof(v_doc.metrics->'not_income') = 'array' then v_doc.metrics->'not_income' else '[]'::jsonb end) n
    where n->>'kind' = 'in_and_out' and jsonb_typeof(n->'total') = 'number';
    if jsonb_typeof(v_doc.metrics->'total_in') = 'number' and v_php >= 0.3 * (v_doc.metrics->>'total_in')::numeric and v_php > 0 then
      out := out || jsonb_build_object('key', 'passing', 'text',
        'Money passing through: ₱' || to_char(v_php, 'FM999,999,990') || ' of the ₱' || to_char((v_doc.metrics->>'total_in')::numeric, 'FM999,999,990')
        || ' that came in went out again within a day, same amount.');
    end if;
    if v_pay.status is distinct from 'landed' and v_pay.status is distinct from 'not_landed'
       and jsonb_typeof(v_doc.flags) = 'array' and v_doc.flags @> '[{"code": "no_regular_income"}]' then
      out := out || jsonb_build_object('key', 'no_pay_seen', 'text', 'No regular pay in the newest history they sent.');
    end if;
  end if;

  -- What our checks marked on a paper: the newest of each kind
  for r in
    select distinct on (k.key) k.key, d.created_at, d.doc_type, f->>'detail' as detail
    from public.income_documents d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
    cross join lateral (select case f->>'code' when 'ai_generator' then 'ai_label' else f->>'code' end as key) k
    where d.user_id = p_user and d.created_at >= v_since and coalesce(d.decision, '') <> 'declined'
      and k.key in ('ai_label', 'name_mismatch', 'payslip_math', 'payslip_sent_before_period_end', 'repayment_vs_income')
    order by k.key, d.created_at desc
  loop
    out := out || jsonb_build_object('key', r.key, 'text', case r.key
      when 'ai_label' then 'AI label on a photo of their ' || replace(coalesce(r.doc_type, 'paper'), '_', ' ') || ', sent '
        || to_char(r.created_at at time zone 'Asia/Bangkok', 'FMDD Mon') || '. A photo enhancer can do this too: ask for the original.'
      else left(coalesce(r.detail, replace(r.key, '_', ' ')), 240) end);
  end loop;
  return out;
end;
$function$;
revoke all on function app_private.open_issues(uuid, boolean) from public, anon, authenticated;

create or replace function app_private.note_open_issues(p_user uuid, p_reason text, p_by uuid, p_for_loan boolean)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_lines jsonb;
  v_same uuid;
begin
  if exists (select 1 from public.users u where u.id = p_user and coalesce(u.is_test, false)) then return; end if;
  v_lines := app_private.open_issues(p_user, p_for_loan);
  if jsonb_array_length(v_lines) = 0 then return; end if;
  -- One tap on Approve can give the pass, let a held request go and OK a link: that is one note.
  select t.id into v_same from public.team_notes t
  where t.user_id = p_user and t.source = 'approved' and t.done_at is null and t.created_at > now() - interval '10 minutes'
  order by t.created_at desc limit 1;
  if v_same is not null then
    update public.team_notes t set
      reason = coalesce(t.reason, p_reason),
      made_by = coalesce(t.made_by, p_by),
      lines = t.lines || coalesce((select jsonb_agg(n) from jsonb_array_elements(v_lines) n
        where not exists (select 1 from jsonb_array_elements(t.lines) o where o->>'key' = n->>'key')), '[]'::jsonb)
    where t.id = v_same;
    return;
  end if;
  -- The new one says what is open now: an older one written by itself is over. What a person typed stays.
  update public.team_notes t set done_at = now() where t.user_id = p_user and t.source = 'approved' and t.done_at is null;
  insert into public.team_notes (user_id, source, lines, reason, made_by)
  values (p_user, 'approved', v_lines, nullif(left(btrim(coalesce(p_reason, '')), 300), ''),
          (select u.id from public.users u where u.id = p_by));
exception when others then
  raise warning 'note_open_issues(%): %', p_user, sqlerrm;
end;
$function$;
revoke all on function app_private.note_open_issues(uuid, text, uuid, boolean) from public, anon, authenticated;

create or replace function app_private.tg_team_note()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if tg_table_name = 'paper_passes' then
    perform app_private.note_open_issues(new.user_id, new.reason, new.given_by, true);
  elsif tg_table_name = 'request_declines' then
    perform app_private.note_open_issues(new.user_id, new.approved_note, new.approved_by, true);
  elsif tg_table_name = 'proof_requests' then
    -- Before the row changes: a paper this "Looks good" covers still counts as open here.
    if exists (select 1 from public.loans l where l.borrower_user_id = new.user_id and l.loan_status = 'Requested') then
      perform app_private.note_open_issues(new.user_id, new.review_note, auth.uid(), true);
    end if;
  elsif tg_table_name = 'users' then
    perform app_private.note_open_issues(new.id, null, auth.uid(), false);
  end if;
  return new;
exception when others then
  raise warning 'team note on %: %', tg_table_name, sqlerrm;
  return new;
end;
$function$;
revoke all on function app_private.tg_team_note() from public, anon, authenticated;

drop trigger if exists zz_team_note on public.paper_passes;
create trigger zz_team_note after insert on public.paper_passes
  for each row execute function app_private.tg_team_note();
drop trigger if exists zz_team_note on public.request_declines;
create trigger zz_team_note after update of approved_at on public.request_declines
  for each row when (old.approved_at is null and new.approved_at is not null) execute function app_private.tg_team_note();
drop trigger if exists zz_team_note on public.proof_requests;
create trigger zz_team_note before update of review on public.proof_requests
  for each row when (new.review = 'ok' and old.review is distinct from 'ok') execute function app_private.tg_team_note();
drop trigger if exists zz_team_note on public.users;
create trigger zz_team_note after update of loan_access_status on public.users
  for each row when (new.loan_access_status::text = 'approved' and old.loan_access_status::text is distinct from 'approved')
  execute function app_private.tg_team_note();

create or replace function public.admin_team_notes(p_user uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'source', t.source, 'lines', t.lines, 'reason', t.reason, 'at', t.created_at,
      'by', (select coalesce(u.display_name, u.username) from public.users u where u.id = t.made_by)) order by t.created_at desc)
    from public.team_notes t where t.user_id = p_user and t.done_at is null), '[]'::jsonb);
end;
$function$;

create or replace function public.admin_team_note_add(p_user uuid, p_text text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_lines jsonb;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  -- One line typed = one line shown.
  select jsonb_agg(jsonb_build_object('key', 'typed', 'text', btrim(x)) order by n) into v_lines
  from regexp_split_to_table(left(coalesce(p_text, ''), 2000), E'[\r\n]+') with ordinality t(x, n) where btrim(x) <> '';
  if v_lines is null then raise exception 'write something first'; end if;
  insert into public.team_notes (user_id, source, lines, made_by) values (p_user, 'person', v_lines, auth.uid());
  return public.admin_team_notes(p_user);
end;
$function$;

create or replace function public.admin_team_note_done(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  update public.team_notes t set done_at = coalesce(t.done_at, now()), done_by = coalesce(t.done_by, auth.uid())
  where t.id = p_id returning t.user_id into v_user;
  if v_user is null then raise exception 'note not found'; end if;
  return public.admin_team_notes(v_user);
end;
$function$;
revoke all on function public.admin_team_notes(uuid), public.admin_team_note_add(uuid, text), public.admin_team_note_done(uuid) from public, anon;
grant execute on function public.admin_team_notes(uuid), public.admin_team_note_add(uuid, text), public.admin_team_note_done(uuid) to authenticated;
