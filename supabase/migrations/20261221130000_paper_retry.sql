-- Proof of income our AI could not read waits and is read again by itself (George 2026-12-21, _shared/paperRetry.ts).
-- read_retry_at = when to try again; null = not waiting. Only reads made with the switch on set it, so papers that failed
-- before this are never picked up. read_tries = second reads already used up.
alter table public.income_documents add column if not exists read_retry_at timestamptz;
alter table public.income_documents add column if not exists read_tries smallint not null default 0;
create index if not exists income_documents_read_retry_idx on public.income_documents (read_retry_at) where read_retry_at is not null;

-- Off until George says so: 'on' starts it.
insert into public.telegram_bot_settings (key, value) values ('paper_retry', 'off') on conflict (key) do nothing;

-- Same as 20261215130000 but for 'failed' and the new 'waiting': the proof page told people "Sorry, please send it again".
create or replace function public.get_income_doc_requirement()
returns jsonb
language sql
stable
security definer
set search_path to ''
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
    'tiers', app_private.income_doc_tiers_for(auth.uid()),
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
        -- Waiting to be read again by itself: not a failure to them, so nothing asks them to send it again.
        'failed', d.status = 'failed' and d.read_retry_at is null,
        -- Not while the first read is still running (it sets read_retry_at too, in case it gets killed).
        'waiting', d.read_retry_at is not null and (d.status = 'failed' or d.read_tries > 0 or d.created_at < now() - interval '10 minutes'),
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
