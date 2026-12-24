-- /send/<token> tells people WHY a paper was refused (George, 2026-12-25).
-- 7 of 8 refusals in two weeks were clear photos of the wrong thing (a loan app screen, one receipt, a job offer), and the
-- page answered "I can't read this one. Add a clearer photo." get_send_link now also gives last.reason: the check's own
-- code, and only a code this list knows (never free text: the page has no sign-in and writes its own words for each).
-- "stage" is unchanged, so a phone still on the old page reads it as before.
-- The whole function, as it is live (20261216190000 + the questions count of 20261217170000), plus the one new line.
-- Safe to run twice.
create or replace function public.get_send_link(p_token text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l public.send_links;
  d public.income_documents;
  v_open boolean;
begin
  select * into l from public.send_links where token = p_token;
  if not found then
    return null;
  end if;
  if l.opened_at is null then
    update public.send_links set opened_at = now() where token = l.token;
  end if;
  select * into d from public.income_documents x
   where x.user_id = l.user_id and x.created_at >= l.created_at
     and x.files->0->>'path' like l.user_id::text || '/link-' || l.token || '/%'
   order by x.created_at desc limit 1;
  v_open := l.expires_at > now() and app_private.send_link_owner_open(l.user_id);
  return jsonb_build_object(
    'stage', case when v_open then 'open' else 'expired' end,
    'folder', case when v_open then l.user_id::text || '/link-' || l.token end,
    'paper', l.paper,
    'last', case when d.id is null then null else jsonb_build_object(
      'sent_at', d.created_at,
      'files', jsonb_array_length(d.files),
      'stage', case
        when d.status in ('pending', 'processing') then 'checking'
        when d.verdict = 'resend' and d.resend_reason = 'password_protected' then 'locked'
        when d.verdict = 'resend' then 'unclear'
        -- Read, or our own reader failed (a person looks): either way we have it, nothing to do again.
        else 'got' end,
      -- why it was refused: a known code or nothing (src/lib/paperRefusal.ts has the words)
      'reason', case when d.status not in ('pending', 'processing') and d.verdict = 'resend'
                          and d.resend_reason in ('not_financial', 'no_income', 'short_history', 'old_document',
                                                  'unreadable', 'cut_off', 'scanned_pdf', 'unsupported_file', 'garbled_print')
        then d.resend_reason end,
      -- a number only: this page has no sign-in (my_paper_questions asks them inside Moodeng)
      'questions', case when v_open and d.status = 'done' and d.verdict is distinct from 'resend'
                             and (d.decision is null or (d.decision = 'approved' and coalesce(d.decided_by, '') like 'auto%'))
                             and jsonb_typeof(d.questions) = 'array'
        then (select count(*) from jsonb_array_elements(d.questions) q
              where not exists (select 1 from jsonb_array_elements(coalesce(d.answers, '[]'::jsonb)) a where a->>'id' = q->>'id')
                and (l.paper is null or q->>'id' not in ('p0', 'p3', 'p4'))) else 0 end
    ) end
  );
end;
$$;
revoke all on function public.get_send_link(text) from public;
grant execute on function public.get_send_link(text) to anon, authenticated;
