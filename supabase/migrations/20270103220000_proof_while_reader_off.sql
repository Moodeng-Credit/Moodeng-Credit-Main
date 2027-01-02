-- 2027-01-02: Gemini is off (telegram_bot_settings.gemini_via = 'off'), so nothing can read a paper while the person waits, and a
-- sign-up could not be sent ("proof required" wants a READ paper). While it is off, a paper they sent is enough to send; Claude's
-- batch reads it afterwards and the team decides as always. With Gemini on, this function answers exactly as before.
create or replace function app_private.prescreen_proof(p_ps public.pre_screenings)
returns text
language plpgsql
stable security definer
set search_path to ''
as $function$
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
  -- Nobody can read it now: what they sent counts. Their file waits for Claude (529), or the history step gave up on reading it.
  if exists (select 1 from public.telegram_bot_settings t where t.key = 'gemini_via' and lower(btrim(t.value)) = 'off')
     and (exists (select 1 from public.income_documents d
                   where d.user_id = p_ps.user_id and d.created_at >= v_since
                     and (d.status in ('pending', 'processing') or d.error like '%gemini 529%'))
          or exists (select 1 from public.borrower_statements b
                      where b.user_id = p_ps.user_id and b.pre_screening_id = p_ps.id and 'read_failed' = any (b.problems))) then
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
$function$;
