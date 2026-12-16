-- Sign-up papers that were refused or lost (George 2026-12-17, "Yes, fix both"). Found on one applicant whose three payslips
-- never reached the score.
--
-- 1. Send took 6 papers at most while the cards allow 12 (3 proof + 1 bill + 6 history + 2 from another account). Anyone
--    who sent 7 or more was told "your proof of income didn't reach us" again and again.
-- 2. After Send the interview still asks for papers and videos, and every one was refused: the upload (storage policy), the
--    card's save, and the 30-day history step. Now they are taken until the team decides, for 30 days at most. The team and
--    the score keep every file, old and new, and a paper our AI can't read never takes the place of one it could.
-- 3. "Can't add a file right now" wiped the files already on the card. It leaves them now.
--
-- Nobody is scored again by this, nothing is decided and nobody is written to. The 5 functions below are the live versions
-- with only these lines changed.

-- Papers and videos are still taken: not sent yet, or sent, with the interview, and the team has not decided.
create or replace function app_private.pre_screening_takes_papers(s public.pre_screenings)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select s.status = 'open'
      or (s.status <> 'open' and s.sent_at > now() - interval '30 days' and s.files_removed_at is null
          and app_private.interview_takes(s.status, s.team_decision,
                exists (select 1 from public.intake_interviews i where i.pre_screening_id = s.id)));
$function$;
revoke all on function app_private.pre_screening_takes_papers(public.pre_screenings) from public, anon, authenticated;

-- What our AI read on the papers now in this card's answer; null when there is nothing it could read.
create or replace function app_private.late_paper_read(p_answers jsonb, p_reads jsonb, p_card text)
 returns jsonb
 language sql
 immutable
 set search_path to ''
as $function$
  select case when p_card = 'mismatch' then app_private.evidence_intake_read(jsonb_build_object('extra', p_answers->'mismatch'), p_reads, 'extra')
              else app_private.evidence_intake_read(p_answers, p_reads, p_card) end;
$function$;
revoke all on function app_private.late_paper_read(jsonb, jsonb, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.pre_screening_open(p_token text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- At most 60 files per link: answers (video + sound), up to 12 papers, 2 job photos and their retakes, a certificate,
  -- the interview's recordings, and retries.
  select exists (
    select 1 from public.pre_screenings s
    where s.token = p_token and p_token ~ '^[0-9a-f]{32}$'
      and case when s.status = 'open' then s.created_at > now() - interval '1 day' else app_private.pre_screening_takes_papers(s) end
  ) and (
    select count(*) from storage.objects o
    where o.bucket_id = 'pre-screenings' and o.name like p_token || '/%'
  ) < 60;
$function$;

CREATE OR REPLACE FUNCTION public.pre_screening_intake_save(p_token text, p_card text, p_value jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.pre_screenings;
  v_draft jsonb;
  v_full boolean;
  v_now jsonb;
  v_docs jsonb;
  v_read jsonb;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  if s.status <> 'open' then
    -- After Send the interview can still ask for a paper. Only a card with files is taken, only until the team decides.
    -- income_files (what the team opens and the score reads) keeps everything: the new files are ADDED. The card's answer
    -- holds one set, as before Send: the new one, unless our AI could read the old one. Then it moves over only when the
    -- new one can be read too (intake_save_read).
    if not coalesce(s.intake_flow, false) or p_card is null or not (p_card = any(array['proof', 'bill', 'gcash', 'mismatch']))
       or not jsonb_path_exists(coalesce(p_value, 'null'::jsonb), '$.files[*]') or not app_private.pre_screening_takes_papers(s) then
      return jsonb_build_object('status', 'done');
    end if;
    v_full := coalesce(s.intake_reads->'rules'->'full_list' = 'true'::jsonb, false);
    if not coalesce(app_private.intake_full_value_ok(p_card, p_value, s.token, v_full), false) then raise exception 'bad_value' using detail = p_card; end if;
    if exists (select 1 from jsonb_array_elements(p_value->'files') f
                where not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = f->>'path')) then
      raise exception 'file_not_found' using detail = p_card;
    end if;
    v_now := coalesce(s.intake, s.draft_intake, '{}'::jsonb);
    v_docs := case when jsonb_typeof(s.income_files) = 'array' then s.income_files else '[]'::jsonb end;
    v_docs := v_docs || coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'path', d->>'path', 'name', left(coalesce(d->>'name', ''), 200), 'mime', left(coalesce(d->>'mime', ''), 60),
               'size', greatest(coalesce((d->>'size')::bigint, 0), 0),
               'kind', case when d->>'kind' in ('bill', 'gcash', 'history') then d->>'kind' end,
               'added_at', now())) order by n)
        from jsonb_array_elements(app_private.intake_docs(jsonb_build_object('work', v_now->'work', p_card, p_value))) with ordinality t(d, n)
       where not exists (select 1 from jsonb_array_elements(v_docs) h where h->>'path' = d->>'path')), '[]'::jsonb);
    if jsonb_array_length(v_docs) > 30 then raise exception 'too_many'; end if;
    v_read := app_private.late_paper_read(v_now, s.intake_reads, p_card);
    if v_read is null or exists (select 1 from jsonb_array_elements(p_value->'files') f where f->>'path' = s.intake_reads->(case p_card when 'mismatch' then 'extra' else p_card end)->>'path') then
      v_now := v_now || jsonb_build_object(p_card, p_value);
    end if;
    if length(v_now::text) > 20000 then raise exception 'too_big'; end if;
    update public.pre_screenings
       set intake = v_now, draft_intake = coalesce(draft_intake, '{}'::jsonb) || jsonb_build_object(p_card, p_value), income_files = v_docs, draft_at = now()
     where id = s.id;
    -- Its read came before this save: now it counts.
    v_read := s.intake_reads->'late'->(case p_card when 'mismatch' then 'extra' else p_card end);
    if exists (select 1 from jsonb_array_elements(p_value->'files') f where f->>'path' = v_read->>'path') then
      perform public.intake_save_read(s.id, case p_card when 'mismatch' then 'extra' else p_card end, v_read);
    end if;
    return jsonb_build_object('status', 'saved');
  end if;
  if not s.intake_flow then return jsonb_build_object('status', 'off'); end if;
  -- Sign-up full list (20261215210000): stamped at the start only; read from the row, never from the switch now.
  v_full := coalesce(s.intake_reads->'rules'->'full_list' = 'true'::jsonb, false);
  if p_card is null or not (p_card = any(array['work', 'famwho', 'famoften', 'famwhen', 'payday', 'worktime', 'sales', 'band', 'side', 'proof',
       'mismatch', 'mismatch2', 'rent', 'bills', 'billsby', 'late', 'debts', 'appdebt', 'bill', 'gcash', 'g1', 'g2', 'people', 'purpose', 'payback', 'backup'])
       or (v_full and p_card in ('jobstart', 'apphist'))) then
    raise exception 'bad_card';
  end if;
  if p_value is null or p_value = 'null'::jsonb then
    v_draft := coalesce(s.draft_intake, '{}'::jsonb) - p_card;
  else
    if not coalesce(app_private.intake_full_value_ok(p_card, p_value, s.token, v_full), false) then raise exception 'bad_value' using detail = p_card; end if;
    -- "Can't add a file right now" never takes away files already on that card.
    if p_value->'skipped' = 'true'::jsonb and jsonb_path_exists(coalesce(s.draft_intake, '{}'::jsonb)->p_card, '$.files[*]') then
      return jsonb_build_object('status', 'saved');
    end if;
    v_draft := coalesce(s.draft_intake, '{}'::jsonb) || jsonb_build_object(p_card, p_value);
  end if;
  if length(v_draft::text) > 20000 then raise exception 'too_big'; end if;
  update public.pre_screenings set draft_intake = v_draft, draft_at = now() where id = s.id;
  return jsonb_build_object('status', 'saved');
end;
$function$;

CREATE OR REPLACE FUNCTION public.intake_save_read(p_id uuid, p_card text, p_read jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid;
  v_saved boolean;
  v_slot text;
  -- The answer a paper's read belongs to ("another account" is answered on the mismatch card).
  v_card text := case when p_card in ('proof', 'bill', 'gcash') then p_card when p_card = 'extra' then 'mismatch' end;
  p public.pre_screenings;
begin
  if p_card not in ('proof', 'bill', 'gcash', 'extra', 'gscore', 'biz0', 'biz1', 'biz2', 'biz3', 'bizp', 'bizc', 'apps', 'appsshots')
     or jsonb_typeof(p_read) <> 'object' or length(p_read::text) > 8000 then
    raise exception 'bad_read';
  end if;
  -- After Send, with a paper on this card our AI could read: it stays until a new one is on the card AND could be read.
  if v_card is not null then
    select * into p from public.pre_screenings where id = p_id for update;
    if p.intake_flow and p.status <> 'open' and app_private.late_paper_read(coalesce(p.intake, p.draft_intake), p.intake_reads, v_card) is not null then
      if not (coalesce(p_read->>'status', '') = 'read' and coalesce(p_read->'readable', 'false'::jsonb) = 'true'::jsonb) then return true; end if;
      -- Read before the phone saved the card: kept aside (intake_reads.late) until it does (pre_screening_intake_save).
      if not exists (select 1 from (select jsonb_path_query(p.intake->v_card, '$.files[*].path') union all select jsonb_path_query(p.draft_intake->v_card, '$.files[*].path')) f(x)
                      where f.x = p_read->'path') then
        update public.pre_screenings
           set intake_reads = intake_reads || jsonb_build_object('late', coalesce(intake_reads->'late', '{}'::jsonb) || jsonb_build_object(p_card, p_read))
         where id = p_id;
        return true;
      end if;
    end if;
  end if;
  update public.pre_screenings
     set intake_reads = (coalesce(intake_reads, '{}'::jsonb) #- array['late', p_card]) || jsonb_build_object(p_card, p_read),
         -- After Send: the new files are the card's answer once their read is in (pre_screening_intake_save).
         intake = case when status <> 'open' and v_card is not null and intake is not null
                        and exists (select 1 from jsonb_path_query(draft_intake->v_card, '$.files[*]') f where f->>'path' = p_read->>'path')
                       then intake || jsonb_build_object(v_card, draft_intake->v_card) else intake end
   where id = p_id and intake_flow
  returning user_id into v_user;
  v_saved := found;
  if v_saved and v_user is not null and p_card in ('proof', 'gcash', 'extra') then
    delete from public.borrower_evidence e
     where e.user_id = v_user
       and (e.key like 'income:sender:' || p_card || ':%'
         or e.key like 'income:cash_in:' || p_card || ':%'
         or e.key like 'debts:deduction:' || p_card || ':%'
         or e.key = 'debts:deduction_lump:' || p_card
         or (e.key = 'job_start:paper' and e.value ->> 'card' = p_card));
  end if;
  if v_saved and v_user is not null and p_card in ('biz0', 'biz1', 'biz2', 'biz3', 'bizp', 'bizc') then
    v_slot := case p_card when 'bizp' then 'permit' when 'bizc' then 'cash' else right(p_card, 1) end;
    delete from public.borrower_evidence e
     where e.user_id = v_user
       and (e.key = 'business:photo:' || v_slot
         or e.key = 'business:call:' || v_slot
         or (e.key like 'business:ask:%' and e.value ->> 'from_slot' = v_slot));
  end if;
  if v_saved and v_user is not null and p_card in ('apps', 'appsshots') then
    delete from public.borrower_evidence e
     where e.user_id = v_user and e.key in ('apps:recording', 'apps:call');
  end if;
  return v_saved;
end;
$function$;

CREATE OR REPLACE FUNCTION public.pre_screening_submit(p_token text, p_watched boolean, p_files jsonb, p_docs jsonb DEFAULT '[]'::jsonb, p_videos integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.pre_screenings;
  q jsonb;
  f jsonb;
  d jsonb;
  saved jsonb;
  clean jsonb := '[]'::jsonb;
  docs jsonb := '[]'::jsonb;
  in_docs jsonb;
  dropped text[] := '{}';
  path text;
  kind text;
  uploaded timestamptz;
  asked timestamptz;
  extra jsonb;
  selfie text;
  -- Income questions: "Not yet" ends before the medical question, so its unanswered questions are dropped.
  v_notyet boolean;
  watched_n integer;
  video_n integer;
begin
  select * into s from public.pre_screenings where token = p_token for update;
  if s.id is null then raise exception 'bad_link'; end if;
  if s.status <> 'open' then return jsonb_build_object('status', 'done'); end if;
  if jsonb_typeof(p_files) <> 'array' then raise exception 'bad_files'; end if;
  -- No files from the phone (a new phone, a lost page): the ones saved as they went.
  in_docs := coalesce(p_docs, '[]'::jsonb);
  if jsonb_typeof(in_docs) = 'array' and jsonb_array_length(in_docs) = 0 and jsonb_typeof(s.draft_docs) = 'array' then
    in_docs := s.draft_docs;
  end if;
  -- Income questions: the uploads are the ones saved on the cards (proof / bill / GCash), never the phone's list.
  v_notyet := s.intake_flow and app_private.intake_not_yet(s.draft_intake);
  if s.intake_flow then
    in_docs := app_private.intake_docs(s.draft_intake);
  end if;
  -- As many as the cards allow (src/lib/intake/cards.ts MAX_FILES: 3 proof + 1 bill + 6 history, + 2 from another
  -- account). Without the cards: 6, as before.
  if jsonb_typeof(in_docs) <> 'array' or jsonb_array_length(in_docs) > (case when s.intake_flow then 12 else 6 end) then
    raise exception 'bad_docs' using detail = 'proof';
  end if;

  for q in select * from jsonb_array_elements(s.questions) loop
    select x into f from jsonb_array_elements(p_files) x where x->>'q' = q->>'id' limit 1;
    -- Not on the phone: the answer saved as they went, if it answered this same question.
    if f is null then
      saved := s.draft_answers->(q->>'id');
      if saved is not null and saved->>'_text' is not distinct from q->>'text' then
        f := saved - '_text';
      end if;
    end if;
    kind := coalesce(q->>'kind', 'video');
    extra := '{}'::jsonb;

    if kind = 'photo' then
      if f is null or (f->>'photo' is null and coalesce((f->>'skip')::boolean, false) is not true) then
        if v_notyet then dropped := dropped || (q->>'id'); f := null; continue; end if;
        raise exception 'missing_answer' using detail = 'q:' || (q->>'id');
      end if;
      path := f->>'photo';
      uploaded := null;
      asked := null;
      if path is not null then
        if path not like s.token || '/%' then raise exception 'file_not_found' using detail = 'q:' || (q->>'id'); end if;
        select o.created_at into uploaded from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path;
        if uploaded is null then raise exception 'file_not_found' using detail = 'q:' || (q->>'id'); end if;
        select max(t.v::timestamptz) into asked
          from jsonb_array_elements_text(coalesce(s.asks->(q->>'id'), '[]'::jsonb)) t(v)
         where t.v::timestamptz <= uploaded + interval '5 seconds';
      end if;
      extra := jsonb_build_object(
        'photo', path,
        'source', case when f->>'source' in ('camera', 'file') then f->>'source' end,
        'taken_at', left(f->>'taken_at', 40),
        'file_modified_at', left(f->>'file_modified_at', 40),
        'alt', case when (f->>'alt')::boolean then true end,
        'skip', case when path is null then true end,
        'skip_reason', case when path is null then left(btrim(coalesce(f->>'skip_reason', '')), 200) end,
        'asked_at', asked,
        'uploaded_at', uploaded,
        'late', case when path is not null then asked is null or uploaded - asked > interval '5 minutes 30 seconds' end,
        'tries', jsonb_array_length(coalesce(s.asks->(q->>'id'), '[]'::jsonb)));
    elsif kind = 'doc' then
      path := f->>'doc';
      if path is null then
        if not coalesce((q->>'optional')::boolean, false) then
          if v_notyet then dropped := dropped || (q->>'id'); f := null; continue; end if;
          raise exception 'missing_answer' using detail = 'q:' || (q->>'id');
        end if;
        clean := clean || jsonb_build_array(jsonb_build_object('q', q->>'id', 'skip', true));
        f := null;
        continue;
      end if;
      if path not like s.token || '/%'
         or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path) then
        raise exception 'file_not_found' using detail = 'q:' || (q->>'id');
      end if;
      extra := jsonb_build_object('doc', path, 'doc_mime', left(coalesce(f->>'doc_mime', ''), 60));
    else
      if f is null or (f->>'video' is null and f->>'audio' is null and length(btrim(coalesce(f->>'text', ''))) < 2) then
        if coalesce((q->>'optional')::boolean, false) then
          f := null;
          continue;
        end if;
        -- Money questions fail open on the page, so they never block here either.
        if q->>'id' ~ '^money_q' then
          dropped := dropped || (q->>'id');
          f := null;
          continue;
        end if;
        if v_notyet then dropped := dropped || (q->>'id'); f := null; continue; end if;
        raise exception 'missing_answer' using detail = 'q:' || (q->>'id');
      end if;
      foreach path in array array[f->>'video', f->>'audio'] loop
        if path is not null and (path not like s.token || '/%'
           or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path)) then
          raise exception 'file_not_found' using detail = 'q:' || (q->>'id');
        end if;
      end loop;
      -- Typed intro: the selfie, kept only when it is really theirs and really there. Never an error.
      -- (`f` is the phone's answer or the saved draft, so both paths keep it.)
      selfie := null;
      if q->>'id' = 'intro' and f->>'photo' like s.token || '/intro-selfie-%'
         and exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = f->>'photo') then
        selfie := f->>'photo';
      end if;
      extra := jsonb_build_object(
        'video', f->>'video', 'audio', f->>'audio', 'photo', selfie,
        'seconds', least(greatest(coalesce((f->>'seconds')::numeric, 0), 0), 600),
        'text', nullif(left(btrim(coalesce(f->>'text', '')), 600), ''),
        'first', nullif(left(btrim(coalesce(f->>'first', '')), 600), ''),
        'coach', nullif(left(btrim(coalesce(f->>'coach', '')), 300), ''),
        'choice', case when kind = 'medical' and f->>'choice' in ('none', 'paid', 'future', 'ongoing') then f->>'choice' end);
    end if;

    clean := clean || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('q', q->>'id') || extra));
    f := null;
  end loop;

  for d in select * from jsonb_array_elements(in_docs) loop
    path := d->>'path';
    if path is null or path not like s.token || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'pre-screenings' and o.name = path) then
      raise exception 'file_not_found' using detail = 'proof';
    end if;
    -- kind: what an income-questions upload is (missing = proof of income, as before).
    docs := docs || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'path', path,
      'name', left(coalesce(d->>'name', ''), 200),
      'mime', left(coalesce(d->>'mime', ''), 60),
      'size', greatest(coalesce((d->>'size')::bigint, 0), 0),
      'kind', case when s.intake_flow and d->>'kind' in ('bill', 'gcash', 'history') then d->>'kind' end)));
  end loop;

  -- Videos watched: the most either the phone or the saved progress says.
  watched_n := greatest(coalesce(p_videos, 0), coalesce(s.draft_videos, 0));
  video_n := coalesce(array_length(string_to_array(nullif(s.video_id, ''), ','), 1), 0);

  update public.pre_screenings
     set status = 'sent', answers = clean, income_files = docs,
         video_watched = coalesce(p_watched, false) or (video_n > 0 and watched_n >= video_n),
         videos_watched = case when p_videos is null and s.draft_videos is null then null else least(greatest(watched_n, 0), 20) end,
         questions = case when cardinality(dropped) = 0 then questions else
           coalesce((select jsonb_agg(x order by n) from jsonb_array_elements(questions) with ordinality t(x, n)
                      where not (x->>'id' = any(dropped))), '[]'::jsonb) end,
         sent_at = now(),
         intake = case when s.intake_flow then s.draft_intake else intake end,
         intake_at = case when s.intake_flow then now() else intake_at end
   where id = s.id;
  perform app_private.pre_screening_call(jsonb_build_object('prescreen', s.id));
  return jsonb_build_object('status', 'done');
end;
$function$;

CREATE OR REPLACE FUNCTION public.statement_open(p_context text, p_source_app text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_row public.borrower_statements;
  v_ps uuid;
begin
  if v_uid is null then
    raise exception 'sign_in' using errcode = '42501';
  end if;
  if p_context is null or p_context not in ('registration', 'loan_request') then
    raise exception 'bad_context' using errcode = '22023';
  end if;
  if p_source_app is not null and p_source_app !~ '^[a-z0-9_]{2,20}$' then
    raise exception 'bad_source_app' using errcode = '22023';
  end if;
  if not app_private.statement_required_for(v_uid) then
    raise exception 'not_required' using errcode = 'P0001';
  end if;
  delete from public.borrower_statement_drafts d where d.updated_at < now() - interval '2 days';
  if p_context = 'registration' then
    select p.id into v_ps from public.pre_screenings p where p.user_id = v_uid and app_private.pre_screening_takes_papers(p) order by p.created_at desc limit 1;
  end if;
  select * into v_row from public.borrower_statements s where s.user_id = v_uid and s.status = 'open' limit 1;
  if v_row.id is not null then
    update public.borrower_statements s
       set context = p_context,
           pre_screening_id = coalesce(v_ps, s.pre_screening_id),
           source_app = coalesce(p_source_app, s.source_app)
     where s.id = v_row.id;
    return jsonb_build_object('id', v_row.id);
  end if;
  if (select count(*) from public.borrower_statements s where s.user_id = v_uid and s.created_at > now() - interval '1 day') >= 6 then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  insert into public.borrower_statements (user_id, context, pre_screening_id, source_app)
  values (v_uid, p_context, v_ps, p_source_app)
  returning * into v_row;
  return jsonb_build_object('id', v_row.id);
end;
$function$;
