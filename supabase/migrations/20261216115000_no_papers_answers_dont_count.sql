-- 7-day no-papers rule: an answer is not a paper (answer checks review, 2026-12-16).
--
-- app_private.no_papers_has_any counted EVERY row of borrower_evidence as a paper. Most of those rows are taps and short
-- answers a person gives at sign-up with no file behind them (how long in the job, where the pay lands, "I can't" on
-- the GScore, "How do you pay it?"), so one tap stopped their reminders and the rule for good. The rule says any UPLOAD stops
-- the clock. Now a row counts unless it is one of the known answers below. A key that is not known here still counts
-- (safe side), and so does a row with a file path in it, whatever its key.
--
-- Nothing else about the rule changes: uploads (their folders, documents, statements, card reads and tries, proof links,
-- Messenger files) count as before, and an answer still moves the clock where it did (app_private.no_papers_clock).
-- The switch signup_no_papers is not touched.
--
--   app_private.no_papers_is_answer(key, value)   NEW: is this evidence row only an answer?
--   app_private.no_papers_has_any(user)           REPLACED: that one condition. The rest is copied from its newest body,
--                                                 20261215280000_signup_no_papers_fixes.sql.
-- ROLLBACK: re-run app_private.no_papers_has_any from 20261215280000_signup_no_papers_fixes.sql;
--   drop function app_private.no_papers_is_answer(text, jsonb);
-- Tests: supabase/tests/signup_no_papers.test.sql (section "answers are not papers").
set lock_timeout = '5s';

create or replace function app_private.no_papers_is_answer(p_key text, p_value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select not (coalesce(p_value, '{}'::jsonb) ?| array['path', 'paths'])
     and (p_key in ('bills:rent_via',              -- "How do you pay it?" (public.save_rent_how)
                    'job_start:band', 'pay_lands:where', 'debts:gcredit',  -- sign-up taps (public.evidence_signup_save)
                    'seen:proof', 'seen:gcash',    -- "This is wrong" on a recap: the upload it is about counts by itself
                    'apps:call',                   -- "Show us in your call" (public.evidence_apps_save)
                    'business:type', 'business:permit')
          or p_key like 'business:ask:%' or p_key like 'business:call:%'   -- public.evidence_business_save
          -- The GScore: a read number comes from a screenshot and counts; "I can't" and "in the call" do not.
          or (p_key = 'debts:gscore' and coalesce(p_value ->> 'status', '') in ('cant', 'call')));
$$;
revoke all on function app_private.no_papers_is_answer(text, jsonb) from public, anon, authenticated;

-- Any money paper from anywhere, readable or not, in any state. An error answers true.
create or replace function app_private.no_papers_has_any(p_user uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_psid text;
  v_meta text;
  s record;
  v_media text[];
begin
  select u.messenger_psid into v_psid from public.users u where u.id = p_user;
  select m.meta_psid into v_meta from public.messenger_meta_links m where m.user_id = p_user;
  if exists (select 1 from public.income_documents d where d.user_id = p_user)
     or exists (select 1 from public.borrower_statements b where b.user_id = p_user)
     or exists (select 1 from public.borrower_evidence e
                 where e.user_id = p_user and not app_private.no_papers_is_answer(e.key, e.value))
     or exists (select 1 from public.evidence_card_attempts a where a.user_id = p_user)
     or exists (select 1 from public.paper_sends ps where ps.user_id = p_user)
     or exists (select 1 from public.proof_requests r
                 where r.user_id = p_user and jsonb_typeof(r.files) = 'array' and jsonb_array_length(r.files) > 0)
     or exists (select 1 from public.messenger_attachments a where a.user_id = p_user)
     or (v_psid is not null and exists (select 1 from public.messenger_attachments a where a.contact_id = v_psid))
     or (v_meta is not null and exists (select 1 from public.messenger_attachments a where a.contact_id = v_meta))
     -- Their own folder in income-docs (byte range = prefix '<uid>/').
     or exists (select 1 from storage.objects o
                 where o.bucket_id = 'income-docs' and o.name ~>=~ (p_user::text || '/') and o.name ~<~ (p_user::text || '0')) then
    return true;
  end if;
  for s in
    select p.token, p.income_files, p.draft_docs, p.intake_reads, p.payslip_month, p.coe_read, p.draft_intake, p.intake,
           p.draft_answers, p.answers, p.followup_answers
      from public.pre_screenings p where p.user_id = p_user
  loop
    if (jsonb_typeof(s.income_files) = 'array' and jsonb_array_length(s.income_files) > 0)
       or (s.draft_docs is not null and s.draft_docs not in ('null'::jsonb, '[]'::jsonb, '{}'::jsonb))
       or (jsonb_typeof(s.intake_reads) = 'object' and exists (select 1 from jsonb_object_keys(s.intake_reads) k where k <> 'rules'))
       or s.payslip_month is not null
       or s.coe_read is not null
       or jsonb_path_exists(coalesce(s.draft_intake, '{}'::jsonb), '$.*.files[*]')
       or jsonb_path_exists(coalesce(s.intake, '{}'::jsonb), '$.*.files[*]')
       -- A COE or any other document answer (draft or sent, first questions or the follow-ups).
       or cardinality(app_private.no_papers_json_strings(s.draft_answers, 'doc')) > 0
       or cardinality(app_private.no_papers_json_strings(s.answers, 'doc')) > 0
       or cardinality(app_private.no_papers_json_strings(s.followup_answers, 'doc')) > 0 then
      return true;
    end if;
    continue when s.token is null or s.token = '';
    -- Every file in their folder counts, except the answer clips and photos (src/app/screen/page.tsx,
    -- LivePhoto.tsx, lib/intake/interviewUi.ts): <token>/interview-…, video / audio by extension, and any path
    -- saved as an answer's video, audio or photo. An answer photo not saved yet counts as a paper (safe side).
    v_media := app_private.no_papers_json_strings(s.draft_answers, 'video') || app_private.no_papers_json_strings(s.draft_answers, 'audio')
            || app_private.no_papers_json_strings(s.draft_answers, 'photo') || app_private.no_papers_json_strings(s.answers, 'video')
            || app_private.no_papers_json_strings(s.answers, 'audio') || app_private.no_papers_json_strings(s.answers, 'photo')
            || app_private.no_papers_json_strings(s.followup_answers, 'video') || app_private.no_papers_json_strings(s.followup_answers, 'audio')
            || app_private.no_papers_json_strings(s.followup_answers, 'photo');
    if exists (
      select 1 from storage.objects o
       where o.bucket_id = 'pre-screenings' and o.name ~>=~ (s.token || '/') and o.name ~<~ (s.token || '0')
         -- intake-… is always a paper, a screen recording (.mp4) too: its read can fail after the upload.
         and (substr(o.name, length(s.token) + 2) ~ '^intake-'
              or (substr(o.name, length(s.token) + 2) !~ '^interview-'
                  and lower(o.name) !~ '\.(webm|mp4|m4v|mov|wav|m4a|mp3|ogg|oga|opus|aac|3gp|mkv)$'
                  and not (o.name = any(v_media))))) then
      return true;
    end if;
  end loop;
  return false;
exception when others then
  return true;
end;
$$;
revoke all on function app_private.no_papers_has_any(uuid) from public, anon, authenticated;
