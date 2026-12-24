-- Ask until it is settled, and keep what we missed (George, 2026-12-24).
-- 1. income_documents.questions_asked_at: when the newest question on a paper was added. A paper can now be asked about more
--    than once (_shared/askMore.ts: up to 3 rounds, and at a loan request), so "how old is the send" no longer says how old
--    the question is. Set by a trigger, so no writer can forget it.
-- 2. The home screen shows a question for 14 days after it was ASKED (was: after the paper was sent).
-- 3. paper_questions_to_tell: the Messenger message also goes out for a later round, and says if a loan request waits on it.
--    Still at most one a day per person, 8am to 9pm Manila, and never while Messenger refuses. Switch
--    paper_questions_messenger as before.
-- 4. A statement whose own balances say its last pages are missing: those days are marked as not seen on the reads of the last
--    90 days (new reads: _shared/photoGaps.ts tailCut). Undo: take the "tail": true entries out of extracted.unseen.
-- 5. check_misses: what our checks missed on papers, by our own code or by a person. Read by the Monday post (aiBrainLearn.ts).
-- 6. ai_brain_lessons area 'papers': approved checks for the AI that reads papers.
-- 7. The note on an account approved with something open (team_notes) also names the questions they left unanswered.
-- Safe to run twice.

-- ── 1 ──
alter table public.income_documents add column if not exists questions_asked_at timestamptz;
comment on column public.income_documents.questions_asked_at is 'When the newest question about this paper was added (trigger income_documents_questions_asked).';

create or replace function app_private.income_doc_questions_asked()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(new.questions) = 'array'
     and jsonb_array_length(new.questions) > (case when jsonb_typeof(old.questions) = 'array' then jsonb_array_length(old.questions) else 0 end) then
    new.questions_asked_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists income_documents_questions_asked on public.income_documents;
create trigger income_documents_questions_asked before update of questions on public.income_documents
  for each row execute function app_private.income_doc_questions_asked();

-- ── 2 ── one line of the live function changes; it stops here if that line is not there.
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.my_income_doc_questions()'::regprocedure);
  v_old constant text := 'where d.created_at > now() - interval ''14 days''';
  v_new constant text := 'where greatest(d.created_at, d.questions_asked_at) > now() - interval ''14 days''';
begin
  if position(v_new in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'my_income_doc_questions is not the version this was written for'; end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;

-- ── 3 ──
create or replace function public.paper_questions_to_tell(p_dry boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_on boolean := coalesce((select lower(trim(value)) from public.telegram_bot_settings where key = 'paper_questions_messenger'), 'off') = 'on';
  v_hour int := extract(hour from now() at time zone 'Asia/Manila')::int;
  v_claim text := current_setting('request.jwt.claim.sub', true);
  v_ask jsonb;
  v_open jsonb;
  v_items jsonb := '[]'::jsonb;
  r record;
begin
  if not p_dry and (not v_on or v_hour < 8 or v_hour >= 21) then
    return jsonb_build_object('on', v_on, 'items', v_items);
  end if;
  for r in
    select distinct on (u.id) u.id as user_id, u.messenger_psid, u.preferred_locale, u.market
    from public.income_documents d join public.users u on u.id = d.user_id
    where greatest(d.created_at, d.questions_asked_at) > now() - interval '22 hours'
      and greatest(d.created_at, d.questions_asked_at) < now() - interval '20 minutes'
      and d.status = 'done' and jsonb_typeof(d.questions) = 'array' and jsonb_array_length(d.questions) > 0
      -- told about these questions already: only a newer one is worth another message
      and (d.questions_told_at is null or d.questions_told_at < d.questions_asked_at) and d.messenger_asked_at is null
      and coalesce(u.messenger_psid, '') <> '' and u.is_test is not true
      and coalesce(u.account_status::text, '') not in ('blocked', 'banned', 'suspended') and u.blocked_for_good_at is null
    order by u.id
  loop
    -- Still sending or still being read, or told today already: not now.
    continue when exists (select 1 from public.income_documents d where d.user_id = r.user_id
                            and (d.created_at >= now() - interval '20 minutes' or d.questions_told_at > now() - interval '24 hours'
                                 or (not p_dry and d.questions_tried_at > now() - interval '3 hours')));
    -- What this borrower would see in Moodeng right now, in their language.
    perform set_config('request.jwt.claim.sub', r.user_id::text, true);
    v_ask := app_private.my_income_doc_questions();
    v_open := v_ask->'open';
    continue when v_open is null or not exists (
      select 1 from public.income_documents d where d.id = (v_ask->>'doc')::uuid
        and (d.questions_told_at is null or d.questions_told_at < d.questions_asked_at)
        and d.messenger_asked_at is null and greatest(d.created_at, d.questions_asked_at) > now() - interval '22 hours');
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'doc', v_ask->>'doc', 'user_id', r.user_id, 'psid', r.messenger_psid, 'locale', r.preferred_locale, 'market', r.market,
      'question', v_open->0->>'q', 'count', jsonb_array_length(v_open),
      -- A loan request waits on it, sent or stopped at the papers (as in my_request_status): the message says so.
      'request', exists (select 1 from public.loans l where l.borrower_user_id = r.user_id and l.loan_status = 'Requested' and l.funded_at is null
                           and l.created_at > now() - interval '7 days' and app_private.loan_past_due_at(l) > now())
              or exists (select 1 from public.loan_request_drafts x where x.user_id = r.user_id and x.sent_at is null and x.stopped_at in ('papers', 'video_answers')
                           and x.updated_at > now() - interval '7 days' and x.amount > 0),
      -- Only files are asked for: their own send link needs no sign-in. A question to answer needs Moodeng itself.
      'files_only', not exists (select 1 from jsonb_array_elements(v_open) q where q->>'kind' is distinct from 'file'),
      'token', case when not p_dry and not exists (select 1 from jsonb_array_elements(v_open) q where q->>'kind' is distinct from 'file')
                    then app_private.send_link_for(r.user_id, v_ask->>'paper', 'bot') end));
  end loop;
  perform set_config('request.jwt.claim.sub', coalesce(v_claim, ''), true);
  return jsonb_build_object('on', v_on, 'items', v_items);
end;
$$;
revoke all on function public.paper_questions_to_tell(boolean) from public, anon, authenticated;
grant execute on function public.paper_questions_to_tell(boolean) to service_role;

-- ── 4 ── the same three signs as tailCut: rows stop 7 days early, no row of that last day has the closing balance, and opening
-- plus rows is not the closing balance.
with doc as (
  select d.id, d.extracted as e, app_private.evidence_try_date(d.extracted ->> 'period_end') as day_to
  from public.income_documents d
  where d.status = 'done' and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement') and d.created_at > now() - interval '90 days'
    and jsonb_typeof(d.extracted -> 'transactions') = 'array' and d.extracted -> 'accounts' is null
    and jsonb_typeof(d.extracted -> 'opening_balance') = 'number' and jsonb_typeof(d.extracted -> 'closing_balance') = 'number'
    and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.extracted -> 'unseen') = 'array' then d.extracted -> 'unseen' else '[]'::jsonb end) u where u ->> 'tail' = 'true')
), line as (
  select doc.id, app_private.evidence_try_date(x ->> 'date') as day,
         case when jsonb_typeof(x -> 'amount') = 'number' then (x ->> 'amount')::numeric else 0 end as amount,
         case when jsonb_typeof(x -> 'balance') = 'number' then (x ->> 'balance')::numeric end as balance
  from doc cross join lateral jsonb_array_elements(doc.e -> 'transactions') x
), sums as (
  select id, max(day) as last_day, sum(amount) as total from line group by id
), cut as (
  select doc.id, s.last_day, doc.day_to
  from doc join sums s on s.id = doc.id
  where doc.day_to - s.last_day >= 7
    and abs((doc.e ->> 'opening_balance')::numeric + s.total - (doc.e ->> 'closing_balance')::numeric) > 1
    and not exists (select 1 from line l where l.id = doc.id and l.day = s.last_day and abs(l.balance - (doc.e ->> 'closing_balance')::numeric) <= 1)
)
update public.income_documents d
set extracted = d.extracted || jsonb_build_object('unseen',
      (case when jsonb_typeof(d.extracted -> 'unseen') = 'array' then d.extracted -> 'unseen' else '[]'::jsonb end)
      || jsonb_build_array(jsonb_build_object('from', (c.last_day + 1)::text, 'to', c.day_to::text, 'tail', true)))
from cut c
where d.id = c.id;

-- ── 5 ──
create table if not exists public.check_misses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  loan_id uuid references public.loans (id) on delete set null,
  kind text not null check (length(kind) between 1 and 60),
  found_by text not null check (found_by in ('code', 'person')),
  note text check (length(note) between 5 and 400),
  created_by uuid,
  created_at timestamptz not null default now(),
  learned_at timestamptz,
  constraint check_misses_once unique nulls not distinct (user_id, loan_id, kind, note)
);
comment on table public.check_misses is 'What our checks missed on papers (_shared/checkMisses.ts). learned_at = the Monday post told the team.';
alter table public.check_misses enable row level security;
revoke all on table public.check_misses from public, anon, authenticated;
grant select, insert, update on table public.check_misses to service_role;
create index if not exists check_misses_new_idx on public.check_misses (created_at) where learned_at is null;

create or replace function public.record_check_miss(p_user uuid, p_note text, p_loan uuid default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := left(regexp_replace(trim(coalesce(p_note, '')), '\s+', ' ', 'g'), 400);
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if length(v_note) < 5 then
    raise exception 'Say in a few words what was missed' using errcode = '22023';
  end if;
  insert into public.check_misses (user_id, loan_id, kind, found_by, note, created_by)
  values (p_user, p_loan, 'person_note', 'person', v_note, auth.uid())
  on conflict on constraint check_misses_once do nothing;
  return true;
end;
$$;
revoke all on function public.record_check_miss(uuid, text, uuid) from public, anon;
grant execute on function public.record_check_miss(uuid, text, uuid) to authenticated;

-- ── 6 ──
alter table public.ai_brain_lessons drop constraint if exists ai_brain_lessons_area_check;
alter table public.ai_brain_lessons add constraint ai_brain_lessons_area_check
  check (area = any (array['lending', 'tier', 'repay', 'prescreen', 'upload_wording', 'proof_rule', 'papers']));

-- ── 7 ── only what was asked at a loan request (d_, l_) or in a later round (r2_…): the first questions about a paper are often
-- answered by the next paper.
create or replace function app_private.unanswered_questions(p_user uuid)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', 'unanswered', 'text', 'Asked in the app, not answered yet: ' || x.list)), '[]'::jsonb)
  from (
    select left(string_agg(q ->> 'en', ' ' order by d.created_at desc, o), 400) as list
    from public.income_documents d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.questions) = 'array' then d.questions else '[]'::jsonb end) with ordinality t(q, o)
    where d.user_id = p_user and d.status = 'done' and d.questions_asked_at > now() - interval '30 days'
      and q ->> 'id' ~ '^(d|l|r[0-9]+)_'
      and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.answers) = 'array' then d.answers else '[]'::jsonb end) a where a ->> 'id' = q ->> 'id')
  ) x where x.list is not null
$$;
revoke all on function app_private.unanswered_questions(uuid) from public, anon, authenticated;

do $patch$
declare
  v_def text := pg_get_functiondef('app_private.open_issues(uuid,boolean)'::regprocedure);
  v_old constant text := E'\n  return out;\n';
  v_new constant text := E'\n  out := out || app_private.unanswered_questions(p_user);\n  return out;\n';
begin
  if position('unanswered_questions' in v_def) > 0 then return; end if;
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then raise exception 'open_issues is not the version this was written for'; end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;
