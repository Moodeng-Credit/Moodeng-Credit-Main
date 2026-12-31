-- "No answer" is never "a clean paper", the two other doors (2026-12-31). 20261231190000's release did it for a proof of income. Our look for
-- "this is a sample", for words printed wrong, and our question whether another account sent the same paper can end without an answer. On a proof
-- link and at sign-up that ended the same way as "nothing found": the link could close by itself, and somebody could be "all clean", a loan
-- without a call.
--
-- The functions now write such a look down: document_scans.doc_checks "not_looked" (a link, a bill, a history page), pre_screenings.grade
-- "not_looked" (sign-up), and an orange flag on income_documents. supabase/functions/_shared/notLooked.ts says how; lateCopies.ts and
-- lateLooks.ts look again up to four times and take it away. What such a later look finds is for a person ("late_find").
--
-- 1) app_private.papers_not_looked(user, link): the first line of what is open, or null. With a link: only the copies of that link.
-- 2) link_mark: a link with something open is for a person, not clean. When the later look had its answer it closes as it would have.
-- 3) clean_for_loan and last_check: not clean while something is open.
-- 4) stage_flag_words: the checklist's words for it.
-- 5) read_kind: "photo" = a picture of a person, a room, a thing, or nothing at all: a wrong paper, not an unreadable one. The lists of words are
--    those of supabase/functions/_shared/unreadPhotos.ts.
--
-- Papers from before this have no mark, so nothing changes for them, but for a readable copy on an open link whose checks were never saved.
-- Nothing is sent. Safe to run again. Can go before or after the functions.
-- Dry run: supabase/queries/dryrun_20261231200000.sql. Tests: supabase/tests/no_answer_is_not_clean.sh.
-- ROLLBACK: take the pieces marked 20261231200000 out of the four functions, read_kind from 20261231190000, drop papers_not_looked.

-- For the sweep that looks for them every 30 minutes (lateCopies.ts copiesDue).
create index if not exists document_scans_not_looked_idx on public.document_scans ((doc_checks -> 'not_looked' ->> 'since'));

create or replace function app_private.papers_not_looked(p_user uuid, p_link uuid default null)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  -- What a person said yes to since is settled.
  with since as (
    select greatest(now() - interval '90 days', case when u.loan_access_status::text = 'approved' then u.loan_access_approved_at end) as at
      from public.users u where u.id = p_user
  )
  select x.line from (
    select 1 as o, s.created_at,
           case when s.doc_checks ->> 'late_find' = 'true' then 'Our later look at a paper found something: look at it'
                else coalesce(nullif(btrim(regexp_replace(s.doc_checks -> 'not_looked' ->> 'line', '^[^A-Za-z]+', '')), ''), 'A paper was not looked at by our checks: please open it') end as line
      from public.document_scans s
     where s.user_id = p_user and s.created_at > (select at from since)
       and (p_link is null or (s.origin = 'proof_request' and s.slot = p_link::text))
       and (jsonb_typeof(s.doc_checks -> 'not_looked') = 'object' or s.doc_checks ->> 'late_find' = 'true'
            or (s.origin = 'proof_request' and s.readable and s.doc_checks is null))
       and not exists (select 1 from public.proof_requests q
                        where s.origin = 'proof_request' and q.id::text = s.slot and q.review = 'ok' and coalesce(q.reviewed_by, '') not like 'Papers %'
                          and q.reviewed_at > s.created_at)
    union all
    select 2, d.created_at, f ->> 'detail'
      from public.income_documents d
      cross join lateral jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
     where p_link is null and d.user_id = p_user and d.created_at > (select at from since) and d.status = 'done' and d.decision is null
       and d.verdict is distinct from 'resend' and f ->> 'code' in ('sample_not_checked', 'garbled_not_checked', 'other_accounts_not_checked')
    union all
    select 3, g.graded_at, regexp_replace(g.grade -> 'not_looked' ->> 'line', '^[^A-Za-z]+', '')
      from (select p.graded_at, p.grade from public.pre_screenings p where p.user_id = p_user and p.graded_at is not null
             order by p.sent_at desc nulls last, p.created_at desc limit 1) g
     where p_link is null and g.graded_at > (select at from since) and jsonb_typeof(g.grade -> 'not_looked') = 'object'
  ) x
  order by x.o, x.created_at desc limit 1;
$$;
revoke all on function app_private.papers_not_looked(uuid, uuid) from public, anon, authenticated;
comment on function app_private.papers_not_looked(uuid, uuid) is
  'What one of our looks at their papers gave no answer about (notLooked.ts), or a later look found: the first line, or null. Nothing says yes by itself while it is there.';

do $piece$
declare
  v record;
  d text;
begin
  for v in select * from (values
      ('app_private.link_mark(uuid)', $o$  return jsonb_build_object('mark', 'clean');
exception$o$,
       $n$  -- 20261231200000: a look at one of its files gave no answer. The later look takes this away, and then it closes.
  v_label := app_private.papers_not_looked(p.user_id, p.id);
  if v_label is not null then return jsonb_build_object('mark', 'person', 'why', v_label); end if;

  return jsonb_build_object('mark', 'clean');
exception$n$),
      ('app_private.clean_for_loan(uuid)', $o$    return jsonb_build_object('clean', false, 'why', 'a paper nobody has checked for betting yet');
  end if;
$o$,
       $n$    return jsonb_build_object('clean', false, 'why', 'a paper nobody has checked for betting yet');
  end if;
  -- 20261231200000: a look at a paper that gave no answer.
  v_why := app_private.papers_not_looked(p_user);
  if v_why is not null then return jsonb_build_object('clean', false, 'why', v_why); end if;
$n$),
      ('app_private.last_check(uuid)', $o$                     else jsonb_build_object('state', 'us', 'key', 'not_checked', 'why', 'a paper nobody has checked for betting yet') end;
  end if;
$o$,
       $n$                     else jsonb_build_object('state', 'us', 'key', 'not_checked', 'why', 'a paper nobody has checked for betting yet') end;
  end if;
  -- 20261231200000: a look at a paper that gave no answer. The later look takes this away.
  v_text := app_private.papers_not_looked(u.id);
  if v_text is not null then
    return o || case when v_sent > now() - interval '20 minutes' then jsonb_build_object('state', 'wait', 'why', 'a paper is being checked')
                     else jsonb_build_object('state', 'us', 'key', 'not_looked', 'why', v_text) end;
  end if;
$n$),
      ('app_private.stage_flag_words(text)', $o$      (13, '^a paper they sent after applying has not been read', 'a paper our AI has not read'),
$o$,
       $n$      (13, '^a paper they sent after applying has not been read', 'a paper our AI has not read'),
      (37, '^Not looked at: ', 'a paper our check gave no answer about'),
$n$)
    ) t(sig, old, new)
  loop
    d := pg_get_functiondef(v.sig::regprocedure);
    if position(v.new in d) > 0 then continue; end if;
    if (length(d) - length(replace(d, v.old, ''))) <> length(v.old) then raise exception '% does not have the expected text once', v.sig; end if;
    execute replace(d, v.old, v.new);
  end loop;
end $piece$;

create or replace function app_private.read_kind(p_reason text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
              when s.head ~ '^((an?|the|one|company|employee|employer|staff|work|office|school|student|government|national|valid|philippine) ){0,5}(id|identification) (card|badge)\M(?! (?:or|and)\M)'
                or s.head ~ '^((an?|the) )?(company|employee|staff|work|office|school|student|national|government) id\M(?! (?:or|and)\M)' then 'id_card'
              when s.head ~ '^(?:(?!(?:and|or|not|no|with|of|for|from)\M)[\w.&''-]+ ){0,4}credit card (statement|bill|billing|account)\M(?! (?:or|and)\M)' then 'credit_card'
              when s.head ~ '^(?:(?!(?:and|or|not|no|with|of|for|from)\M)[\w.&''-]+ ){0,3}(loan|lending)\M' and s.whole ~ '\m(schedule|amortization|instal?lments?)\M' then 'loan_schedule'
              when s.head ~ '^((an?|the|one|messenger|facebook|viber|whatsapp|telegram|text|sms) ){0,3}(chat|conversation)\M(?! (?:or|and)\M)' or s.head ~ '^((an?|the) )?screen ?shot of an? ([\w]+ ){0,2}(chat|conversation)\M(?! (?:or|and)\M)' then 'chat'
              when s.head ~ '^(?:(?!(?:and|or|not|no|with|of|for|from)\M)[\w.&''-]+ ){0,3}home ?screen\M(?! (?:or|and)\M)' and s.head !~ '\m(moodeng|loan|lending|phone|game|receipt)\M' then 'home_screen'
              when s.whole ~ '^an? receipt or bill for something they paid or bought\M' and s.rest ~ '\mreceipt\M' and s.rest !~ '\m(bill|receipts|remittance|payslip)\M' then 'receipt'
              -- 20261231200000: the picture is of no paper at all, and no paper is anywhere in it.
              when (split_part(regexp_replace(s.said, '[,;:.(\n]', '|', 'g'), '|', 1) ~ '\m(selfies?|persons?|people|man|woman|men|women|boy|girl|child|children|baby|faces?|portrait|avatar|silhouette|cartoon|drawing|rooms?|bedroom|shops?|stores?|kitchen|house|building|street|landscape|scenery|sky|floor|ceiling|wall|objects?|furniture|food|meal|dogs?|cats?|pets?|animals?|plants?|flowers?|cars?|motorcycles?|vehicles?)\M'
                    or s.said ~ '\mblank\M|\mempty (image|photo|picture|page)\M|(all|completely|entirely|fully|solid) (black|white|dark)')
                   and s.said !~ '\m(pay ?slips?|statements?|histor(y|ies)|receipts?|bills?|invoices?|cards?|ids?|certificates?|documents?|papers?|permits?|contracts?|letters?|forms?|notebooks?|lists?|tables?|records?|registration|slips?|licen[cs]e|passport|cheques?|checks?|money|cash|screens?|screen ?shots?|apps?|chats?|gcash|maya|wallets?|banks?|numbers?|figures|amounts?|text|(hand)?writing)\M' then 'photo'
              when s.head ~ '\m(not|no|or|and|several|multiple|two|three)\M' then null
              when s.head ~ '\mhome ?screen\M' and s.head !~ '\m(moodeng|loan|lending|phone|game|receipt)\M' then 'home_screen'
              when s.head ~ '\mreceipt\M' and s.head !~ '\m(receipts|remittance|payslip|statement|history|list|screen ?shots)\M' then 'receipt' end
    from (select btrim(split_part(regexp_replace(w.whole, '[,;:.(\n—–]', '|', 'g'), '|', 1)) as head, w.whole, regexp_replace(w.whole, '^[^,;:.(\n—–]*', '') as rest,
                 regexp_replace(w.whole, '\m(no|not an?|not|without( an?)?)\M[^,;.()]*', '', 'g') as said
            from (select btrim(lower(coalesce(p_reason, ''))) as whole) w) s;
$$;
revoke all on function app_private.read_kind(text) from public, anon, authenticated;
