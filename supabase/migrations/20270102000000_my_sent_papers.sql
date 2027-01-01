-- "My papers" shows everything they sent us, not only the newest income paper (2027-01-02). A borrower sends papers on the loan form, on a link, at
-- sign-up, in Messenger; her own page knew one of them, so she could not tell what reached us and sent the same again.
--
-- app_private.sent_papers(user)  one line per thing they sent that we still hold, newest first. Only the server.
-- public.my_sent_papers()        the same for whoever is signed in. Nothing by id.
--
-- A line: at (when), door (form | page | link | sign_up | messenger | email | home), what (gcash | maya | bank | history | payslip | earnings | bill …),
-- days (the exact days it shows, as far as we know them), files, state, reason + why (the codes their card gets already, paperFaults.ts has the words),
-- to (where to send it again, or null).
-- state:  received    we have it. Also when it waits for a person, whatever for, and whatever anyone decided: one word for all of them, because
--                     two different words would tell
--         reading     our reader has it now
--         again       their newest paper, sent back: the same rule as my_info_needed and get_my_income_document
--         not_opened  a locked PDF, or a kind of file we cannot open
--         unused      sent back once, and they sent another one since
-- NEVER in it: betting, edited / AI-made / sample, a score, a mark, a decision, a note, whose name is on it. The function does not read those columns,
-- so no later change of them can show up here. A paper with bad print ("garbled_print") is "received": its card says to message us.
-- TEST: supabase/tests/my_sent_papers.sh. DRY RUN: supabase/queries/dryrun_20270102000000.sql.
-- ROLLBACK: drop function public.my_sent_papers(); drop function app_private.sent_papers(uuid); drop function app_private.sent_what(text, text, text);
--           drop function app_private.sent_days(jsonb[]);

-- What it is in their words (a code): by what our reader saw, else by what we asked for.
create or replace function app_private.sent_what(p_type text, p_paper text, p_saw text) returns text
language sql immutable set search_path to '' as $$
  select case p_type
      when 'gcash_history' then 'gcash' when 'maya_history' then 'maya' when 'bank_statement' then 'bank' when 'payslip' then 'payslip' when 'salary_notice' then 'payslip'
      when 'coe' then 'coe' when 'contract' then 'contract' when 'freelance_earnings' then 'earnings' when 'gig_earnings' then 'earnings' when 'seller_payout' then 'earnings'
      when 'remittance' then 'remittance' when 'business_permit' then 'permit' when 'sss_contributions' then 'sss'
      else case
        when p_paper in ('papers_bill', 'papers_bill_medical', 'papers_electric') then 'bill'
        when p_paper = 'papers_gscore' then 'gscore'
        -- A photo our reader looked at and named (app_private.read_kind): a fixed list of plain things.
        when p_type is not null and p_saw in ('id_card', 'credit_card', 'loan_schedule', 'chat', 'home_screen', 'receipt', 'photo') then p_saw
        when p_type is not null then 'paper'
        when p_paper = 'papers_history' then 'history' when p_paper in ('papers_payslips', 'papers_pay_lands') then 'payslip'
        else 'paper' end end;
$$;

-- The days shown in several reads, put together: [{from, to}], oldest first. Days nobody can tell are left out.
create or replace function app_private.sent_days(p_reads jsonb[]) returns jsonb
language sql stable set search_path to '' as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object('from', lower(r), 'to', upper(r) - 1) order by lower(r))
      from (select range_agg(daterange(p.day_from, p.day_to, '[]')) as m
              from unnest(p_reads) x(e) cross join lateral app_private.paper_periods(x.e) p
             where p.day_from <= p.day_to and p.day_to - p.day_from < 400) a, unnest(a.m) r), '[]'::jsonb);
$$;

create or replace function app_private.sent_papers(p_user uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  with me as (
    -- Nobody is asked to send again once we said no, or while their account is closed.
    select u.id, coalesce(u.user_role is distinct from 'lender' and u.loan_access_status::text is distinct from 'rejected' and u.account_status::text = 'active'
                          and not coalesce(u.loan_requests_blocked, false) and u.blocked_for_good_at is null, false) as may_send
      from public.users u where u.id = p_user
  ),
  -- What our reader saw in each stored file: only what kind of paper, and the days.
  seen as (
    select distinct on (f.path) f.path, s.doc_type, app_private.read_kind(s.extracted ->> 'unreadable_reason') as saw,
           jsonb_build_object('period_start', s.extracted -> 'period_start', 'period_end', s.extracted -> 'period_end', 'accounts', s.extracted -> 'accounts') as days
      from public.document_scans s join me on me.id = s.user_id cross join lateral unnest(s.paths) f(path)
     order by f.path, s.created_at desc
  ),
  locked as (select k.bucket, k.path from public.locked_pdfs k join me on me.id = k.user_id where k.opened_at is null),
  docs as (
    select d.created_at as at, d.doc_type, d.extracted, d.note, d.resend_reason, d.id, s.paper,
           jsonb_array_length(case when jsonb_typeof(d.files) = 'array' then d.files else '[]'::jsonb end) as files,
           d.status in ('pending', 'processing') as is_reading,
           d.status not in ('pending', 'processing') and d.decision is null and d.verdict = 'resend' and coalesce(d.resend_reason, 'garbled_print') <> 'garbled_print' as is_back,
           row_number() over (order by d.created_at desc) = 1 as is_newest
      from public.income_documents d join me on me.id = d.user_id
      left join public.paper_sends s on s.doc_id = d.id
  ),
  doc_lines as (
    select d.at,
           case when d.note like 'Sent on Messenger%' then 'messenger' when d.note = 'Sent on the website link' then 'link' when d.paper is not null then 'form' else 'page' end as door,
           case when d.is_back and d.resend_reason = 'password_protected' then 'pdf'
                else app_private.sent_what(d.doc_type, d.paper, app_private.read_kind(d.extracted ->> 'unreadable_reason')) end as what,
           app_private.sent_days(array[d.extracted]) as days, d.files,
           case when d.is_reading then 'reading' when not d.is_back then 'received'
                when d.resend_reason in ('password_protected', 'unsupported_file', 'scanned_pdf') then 'not_opened'
                when d.is_newest and me.may_send then 'again' else 'unused' end as state,
           case when d.is_back then d.resend_reason end as reason,
           case when d.is_back and d.is_newest then app_private.refused_why(d.id) end as why,
           case when d.is_back and d.is_newest and me.may_send then '/documents?again=1' end as link
      from docs d, me
  ),
  -- The history step at sign-up and on the loan form. Files that were no history, or could not be read, are a line of their own.
  steps as (
    select b.submitted_at as at, b.context, b.source_app, f.value as f, f.value ->> 'problem' as problem
      from public.borrower_statements b join me on me.id = b.user_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(b.files) = 'array' then b.files else '[]'::jsonb end) f
     where b.submitted_at is not null
  ),
  step_lines as (
    select s.at, case when s.context = 'registration' then 'sign_up' else 'form' end as door,
           case g.part when 'pdf' then 'pdf' when 'bad' then 'photo'
                else case s.source_app when 'gcash' then 'gcash' when 'maya' then 'maya' when 'shopeepay' then 'history' when 'other' then 'history' else case when s.source_app is null then 'history' else 'bank' end end end as what,
           case when g.part = 'good' then app_private.sent_days(array_agg(jsonb_build_object('period_start', s.f -> 'from', 'period_end', s.f -> 'to'))) else '[]'::jsonb end as days,
           count(*)::int as files,
           case g.part when 'pdf' then 'not_opened' when 'bad' then 'unused' else 'received' end as state,
           case g.part when 'pdf' then 'password_protected' end as reason, null::text as why, null::text as link
      from steps s cross join lateral (select case when s.problem = 'locked' then 'pdf' when s.problem in ('wrong_doc', 'unreadable', 'upload_failed') then 'bad' else 'good' end as part) g
     group by s.at, s.context, s.source_app, g.part
  ),
  -- The other papers of the sign-up. The history's files are in this list too: those are above.
  sign_up as (
    select p.sent_at as at, f.value ->> 'path' as path, case f.value ->> 'kind' when 'bill' then 'papers_bill' when 'gcash' then 'papers_history' end as paper
      from public.pre_screenings p join me on me.id = p.user_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(p.income_files) = 'array' then p.income_files else '[]'::jsonb end) f
     where p.sent_at is not null and p.files_removed_at is null
       and not exists (select 1 from public.borrower_statements b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.files) = 'array' then b.files else '[]'::jsonb end) x
                        where b.user_id = p_user and b.submitted_at is not null and x.value ->> 'path' = f.value ->> 'path')
  ),
  links as (
    select coalesce(q.submitted_at, q.created_at) as at, case when q.created_by = 'Email' then 'email' else 'link' end as door, q.id, q.token,
           f.value ->> 'path' as path, app_private.paper_of_item(i.item) as paper
      from public.proof_requests q join me on me.id = q.user_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(q.files) = 'array' then q.files else '[]'::jsonb end) f
      left join lateral (select x as item from jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) x
                          where x ->> 'id' = f.value ->> 'item' limit 1) i on true
  ),
  kept as (
    select s.at, 'sign_up' as door, null::uuid as id, null::text as token, s.path, s.paper, 'pre-screenings' as bucket from sign_up s
    union all select l.at, l.door, l.id, l.token, l.path, l.paper, 'proof-requests' from links l
  ),
  kept_lines as (
    select k.at, k.door, g.what, app_private.sent_days(array_agg(s.days) filter (where s.days is not null)) as days, count(distinct k.path)::int as files,
           case when g.what = 'pdf' then 'not_opened' else 'received' end as state,
           case when g.what = 'pdf' then 'password_protected' end as reason, null::text as why,
           case when g.what = 'pdf' and k.id is not null and bool_and(me.may_send) and app_private.link_pdf_waits(k.id) is not null then '/proof/' || k.token end as link
      from kept k cross join me left join seen s on s.path = k.path
      cross join lateral (select case when exists (select 1 from locked l where l.bucket = k.bucket and l.path = k.path) then 'pdf' else app_private.sent_what(s.doc_type, k.paper, s.saw) end as what) g
     group by k.at, k.door, k.id, k.token, g.what
  ),
  -- The bill and the GCash score from the cards on Home.
  card_lines as (
    select a.created_at as at, 'home' as door, case a.card when 'bill' then 'bill' when 'gscore' then 'gscore' else 'paper' end as what, '[]'::jsonb as days, 1 as files,
           case when a.readable or a.failed then 'received' else 'unused' end as state, null::text as reason, null::text as why, null::text as link
      from public.evidence_card_attempts a join me on me.id = a.user_id
  ),
  lines as (
    select * from doc_lines union all select * from step_lines union all select * from kept_lines union all select * from card_lines
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('at', x.at, 'door', x.door, 'what', x.what, 'days', x.days, 'files', x.files, 'state', x.state,
                                                                 'reason', x.reason, 'why', x.why, 'to', x.link)) order by x.at desc, x.what), '[]'::jsonb)
    from (select * from lines l where l.files > 0 order by l.at desc, l.what limit 100) x;
$$;

create or replace function public.my_sent_papers() returns jsonb
language sql stable security definer set search_path to '' as $$
  select case when auth.uid() is null then '[]'::jsonb else app_private.sent_papers(auth.uid()) end;
$$;

revoke all on function app_private.sent_what(text, text, text) from public, anon, authenticated;
revoke all on function app_private.sent_days(jsonb[]) from public, anon, authenticated;
revoke all on function app_private.sent_papers(uuid) from public, anon, authenticated;
revoke all on function public.my_sent_papers() from public, anon;
grant execute on function public.my_sent_papers() to authenticated;
comment on function public.my_sent_papers() is 'Everything the signed-in person sent us, for My papers. Never a mark, a score, a decision or a name.';
