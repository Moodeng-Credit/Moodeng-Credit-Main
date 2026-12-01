-- Proof of income has to be useful before it lets a loan request through (George, 2026-12-01).
--
-- Until now get_income_doc_requirement counted ANY send from the last 90 days that the team hadn't declined
-- and the AI hadn't sent back ("resend"): a send scored 0 with balance math that didn't add up, and sends the
-- AI never read at all (DeepSeek out of credit 2026-12-01 09:23–10:44 BKK, 7 sends), all opened the request.
--
-- Now a send counts only when it is USEFUL:
--   - the team approved it, or
--   - the AI read it (status done), it is a financial document (doc_type not 'other'), it was not sent back,
--     it scored at least income_doc_min_score (0–100, the rule-based score from _shared/incomeDocs.ts) and
--     it has no red flag (fake signs: same file on another account, AI image tags, repeated GCash refs …).
--
-- Switch: telegram_bot_settings.income_doc_min_score = a number (default 50) | off.
--   off (or anything not a number) = the old rule: every read or unread send that wasn't sent back counts.
--   The score is NOT calibrated against repayment yet; 50 is a starting point (owner, 2026-12-01).
--
-- get_income_doc_requirement() changes:
--   doc     the newest USEFUL send (was: the newest send). Same shape, so older apps keep working (they just
--           see "no document" when the only one is weak, and ask for proof).
--   latest  the newest send of any kind, so the app can say "the one you sent doesn't show enough" (or "we
--           couldn't read it" when the AI read failed on our side) instead of "send proof":
--           {id, created_at, read, failed, useful}.
--   min_score the threshold in force (null = off).
-- Borrowers never see the score; only the team does (Admin → Risk → Income docs). A weak send stays with the
-- team as before, and their approval makes it count.
set lock_timeout = '5s';

insert into public.telegram_bot_settings (key, value) values ('income_doc_min_score', '50') on conflict (key) do nothing;

-- The threshold, or null when the switch is off.
create or replace function app_private.income_doc_min_score()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when btrim(coalesce(s.value, '')) ~ '^\d{1,3}$' then least(100, btrim(s.value)::integer) end
  from (select (select t.value from public.telegram_bot_settings t where t.key = 'income_doc_min_score') as value) s;
$$;

revoke all on function app_private.income_doc_min_score() from public, anon, authenticated;

-- Does this send count as proof of income for a loan request?
create or replace function app_private.income_doc_useful(p_doc public.income_documents)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_doc.decision = 'approved' then true
    when p_doc.decision = 'declined' then false
    when app_private.income_doc_min_score() is null then p_doc.verdict is distinct from 'resend'
    else p_doc.status = 'done'
     and p_doc.verdict is distinct from 'resend'
     and coalesce(p_doc.doc_type, 'other') <> 'other'
     and coalesce(p_doc.score, -1) >= app_private.income_doc_min_score()
     and not exists (
       select 1 from jsonb_array_elements(case when jsonb_typeof(p_doc.flags) = 'array' then p_doc.flags else '[]'::jsonb end) f
       where f->>'severity' = 'red')
  end;
$$;

revoke all on function app_private.income_doc_useful(public.income_documents) from public, anon, authenticated;

create or replace function public.get_income_doc_requirement()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  with recent as (
    select d.*
    from public.income_documents d
    where d.user_id = auth.uid()
      and d.created_at > now() - interval '90 days'
      and d.decision is distinct from 'declined'
      and (d.decision = 'approved' or d.verdict is distinct from 'resend')
  )
  select jsonb_build_object(
    'tiers', coalesce((select value::jsonb from public.telegram_bot_settings where key = 'income_doc_tiers'), '[]'::jsonb),
    'doc', (
      select jsonb_build_object(
        'created_at', r.created_at,
        'months', (r.metrics->>'months_covered')::numeric,
        'read', r.status in ('done', 'failed', 'skipped'),
        'approved', r.decision = 'approved'
      )
      from recent r
      where app_private.income_doc_useful(r)
      order by r.created_at desc
      limit 1
    ),
    'latest', (
      select jsonb_build_object(
        'id', d.id,
        'created_at', d.created_at,
        'read', d.status in ('done', 'skipped'),
        'failed', d.status = 'failed',
        'useful', app_private.income_doc_useful(d)
      )
      from public.income_documents d
      where d.user_id = auth.uid()
      order by d.created_at desc
      limit 1
    ),
    'last_funded_at', (
      select max(l.funded_at) from public.loans l
      where l.borrower_user_id = auth.uid() and l.funded_at is not null and coalesce(l.is_test, false) = false
    ),
    'min_score', app_private.income_doc_min_score(),
    'min_usd', null,
    'ok', true
  );
$function$;
