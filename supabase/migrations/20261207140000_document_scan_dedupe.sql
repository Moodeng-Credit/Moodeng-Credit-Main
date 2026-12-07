-- Document scans: no duplicate copies (follows 20261207110000_document_scans).
--
-- The Documents page, Messenger photos and after-call proof links now keep a copy too (origins income_doc and
-- proof_request), and the same files often come back: a resend of the same screenshot, a proof link submitted
-- twice. document_scan_save() now skips the insert when this account already has a copy from the same origin
-- with the same SET of file hashes (order and repeats ignored), and returns that copy's id instead.
--
--   Dedupes only when the account is known (p_user_id not null) and p_file_hashes has at least one hash with no
--   null in it. Null or empty hashes, or no account (a pre-screening before sign-up), always insert as before.
--   Two saves of the same files at the same moment are taken one at a time (a transaction lock on account +
--   origin), so they still keep one copy.
--   Same signature, same return type, same grants, same checks (setting off = null; unknown origin, non-object
--   and over ~2 MB refused). Replaces the function only: no table, data or setting changes. Safe to run twice.
--
-- ROLLBACK (the 20261207110000 body, without the duplicate check):
--   create or replace function public.document_scan_save(p_user_id uuid, p_pre_screening_id uuid, p_origin text,
--     p_slot text, p_paths text[], p_doc_type text, p_readable boolean, p_extracted jsonb, p_facts jsonb,
--     p_model text, p_reader_version text, p_file_hashes text[])
--   returns uuid language plpgsql security definer set search_path = '' as $$
--   declare v_id uuid;
--   begin
--     if not app_private.document_scans_on() then return null; end if;
--     if p_origin is null or p_origin not in ('intake_card', 'statement', 'prescreen_grade', 'income_doc', 'proof_request') then
--       raise exception 'unknown origin';
--     end if;
--     if p_extracted is null or jsonb_typeof(p_extracted) <> 'object' then raise exception 'extracted must be a json object'; end if;
--     if pg_column_size(p_extracted) > 2000000 then raise exception 'scan too large'; end if;
--     insert into public.document_scans (user_id, pre_screening_id, origin, slot, paths, doc_type, readable, extracted, facts,
--                                        model, reader_version, file_hashes)
--     values (p_user_id, p_pre_screening_id, p_origin, p_slot, coalesce(p_paths, '{}'), p_doc_type, p_readable, p_extracted,
--             case when jsonb_typeof(p_facts) = 'object' then p_facts else '{}'::jsonb end,
--             p_model, p_reader_version, p_file_hashes)
--     returning id into v_id;
--     return v_id;
--   end; $$;
--   (then the same revoke / grant as below)
-- Tests: supabase/tests/document_scan_dedupe.test.sql.

create or replace function public.document_scan_save(
  p_user_id uuid,
  p_pre_screening_id uuid,
  p_origin text,
  p_slot text,
  p_paths text[],
  p_doc_type text,
  p_readable boolean,
  p_extracted jsonb,
  p_facts jsonb,
  p_model text,
  p_reader_version text,
  p_file_hashes text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not app_private.document_scans_on() then
    return null;
  end if;
  if p_origin is null or p_origin not in ('intake_card', 'statement', 'prescreen_grade', 'income_doc', 'proof_request') then
    raise exception 'unknown origin';
  end if;
  if p_extracted is null or jsonb_typeof(p_extracted) <> 'object' then
    raise exception 'extracted must be a json object';
  end if;
  if pg_column_size(p_extracted) > 2000000 then
    raise exception 'scan too large';
  end if;

  -- The same files from the same place for the same account: keep the copy we have.
  if p_user_id is not null and coalesce(cardinality(p_file_hashes), 0) > 0 and array_position(p_file_hashes, null) is null then
    perform pg_advisory_xact_lock(hashtextextended('document_scan_save:' || p_user_id::text || ':' || p_origin, 0));
    select s.id into v_id
    from public.document_scans s
    where s.user_id = p_user_id
      and s.origin = p_origin
      and s.file_hashes is not null
      and cardinality(s.file_hashes) > 0
      and s.file_hashes @> p_file_hashes
      and s.file_hashes <@ p_file_hashes
    order by s.created_at
    limit 1;
    if v_id is not null then
      return v_id;
    end if;
  end if;

  insert into public.document_scans (user_id, pre_screening_id, origin, slot, paths, doc_type, readable, extracted, facts,
                                     model, reader_version, file_hashes)
  values (p_user_id, p_pre_screening_id, p_origin, p_slot, coalesce(p_paths, '{}'), p_doc_type, p_readable, p_extracted,
          case when jsonb_typeof(p_facts) = 'object' then p_facts else '{}'::jsonb end,
          p_model, p_reader_version, p_file_hashes)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.document_scan_save(uuid, uuid, text, text, text[], text, boolean, jsonb, jsonb, text, text, text[])
  from public, anon, authenticated;
grant execute on function public.document_scan_save(uuid, uuid, text, text, text[], text, boolean, jsonb, jsonb, text, text, text[])
  to service_role;
