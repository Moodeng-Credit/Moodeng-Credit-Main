-- READ-ONLY. Messages that might still hold a locked PDF's password, for a person to look at (privacy fix,
-- 2026-11-30; see migration 20261201130000_hide_pdf_passwords.sql, which already overwrote every message that
-- looks like a password in the 3 days after a password ask). These are the rest of what each borrower sent in that
-- window, plus their pre-screening follow-up answers, which the migration does not touch because the team and the
-- AI score them. Nothing here changes data. Needs migration 20261130190000 (app_private.pdf_password_asks).
--
-- To clear one by hand after reading it (one row at a time, as the service role):
--   update public.messenger_contact_events set payload = '{"redacted":"pdf_password","last_message":"🔒 password sent (hidden)"}'::jsonb where id = <id>;

with asks as (
  select * from app_private.pdf_password_asks()
)
select 'messenger_contact_events' as source, e.id::text as row_id, e.user_id, e.occurred_at as at,
       coalesce(e.payload->>'last_message', e.payload #>> '{info,message,channel_data,message,text}', e.payload #>> '{info,message,text}', e.payload->>'truncated') as text
  from public.messenger_contact_events e
 where e.kind = 'message'
   and coalesce(e.payload->>'redacted', '') <> 'pdf_password'
   and exists (select 1 from asks a
                where (e.user_id = a.user_id or (a.contact_id is not null and e.contact_id = a.contact_id))
                  and e.occurred_at >= a.asked_at and e.occurred_at < a.asked_at + interval '3 days')
union all
select 'pre_screenings.followup_answers', ps.id::text || '#' || (x.n - 1)::text, ps.user_id, (x.item->>'at')::timestamptz, x.item->>'text'
  from public.pre_screenings ps
  cross join lateral jsonb_array_elements(coalesce(ps.followup_answers, '[]'::jsonb)) with ordinality as x(item, n)
 where x.item ? 'text' and coalesce(x.item->>'at', '') ~ '^\d{4}-\d{2}-\d{2}'
   and exists (select 1 from asks a where a.user_id = ps.user_id
                 and (x.item->>'at')::timestamptz >= a.asked_at and (x.item->>'at')::timestamptz < a.asked_at + interval '3 days')
union all
-- Earlier rounds of follow-up answers (asks._followups[].answers[]); no time per answer, so the round's.
select 'pre_screenings.asks._followups', ps.id::text || '#round' || (r.n - 1)::text, ps.user_id, (r.round->>'at')::timestamptz, a2.answer
  from public.pre_screenings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.asks->'_followups') = 'array' then ps.asks->'_followups' else '[]'::jsonb end) with ordinality as r(round, n)
  cross join lateral jsonb_array_elements_text(case when jsonb_typeof(r.round->'answers') = 'array' then r.round->'answers' else '[]'::jsonb end) as a2(answer)
 where coalesce(r.round->>'at', '') ~ '^\d{4}-\d{2}-\d{2}'
   and exists (select 1 from asks a where a.user_id = ps.user_id
                 and (r.round->>'at')::timestamptz >= a.asked_at and (r.round->>'at')::timestamptz < a.asked_at + interval '3 days')
order by at desc nulls last;

-- The Messenger support tickets (widget_messages) in the same windows, when that table exists:
-- select m.id, c.messenger_contact_id, m.created_at, m.sender, m.body
--   from public.widget_messages m join public.widget_conversations c on c.id = m.conversation_id
--  where exists (select 1 from app_private.pdf_password_asks() a where a.contact_id = c.messenger_contact_id
--                  and m.created_at >= a.asked_at and m.created_at < a.asked_at + interval '3 days')
--    and m.body not like '🔒 password sent (hidden)%'
--  order by m.created_at desc;
