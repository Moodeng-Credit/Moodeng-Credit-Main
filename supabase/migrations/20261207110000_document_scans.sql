-- Document scans: keep a FULL copy of every sign-up document read, then work things out from the copy (owner,
-- 2026-12-07: "The stuff should be scanned first, everything taken in as a copy, then analysed").
--
-- Today the AI reader (_shared/incomeDocs.ts) returns every transaction row and the payslip's fields, but the
-- sign-up paths keep only a summary: the intake cards (pre_screenings.intake_reads, 8000-char cap), the statement
-- step (borrower_statement_drafts.rows, 600 rows) and the pre-screening grade (IncomeProofRead). With the setting
-- on, each of those reads ALSO saves the reader's whole output here, plus facts worked out from it in code
-- (_shared/scanFacts.ts: biggest money in and who sent it, cash-ins, senders by month, payslip deductions by kind,
-- hire date / year-to-date gross, SSS months). Nothing reads this yet to decide, score or show anything.
--
--   telegram_bot_settings 'document_scans'   'off' (default) | 'on'. Off = no row saved, and the reader's prompt
--                                            and every output are exactly as before.
--   public.document_scans                    one row per read. Admins may read; borrowers and visitors see nothing.
--   public.document_scan_save(...)           service role only: inserts one row, returns its id (null while the
--                                            setting is off). Trims nothing; refuses a copy over ~2 MB.
--   app_private.document_scans_on()          true only when the setting is exactly 'on' (false on any error).
--
-- Government ID numbers (Extracted.id_numbers) are never stored: the edge functions empty them before saving, as
-- /documents does. Additive only. Safe to run twice. No edge function added.
--
-- ROLLBACK:
--   drop function if exists public.document_scan_save(uuid, uuid, text, text, text[], text, boolean, jsonb, jsonb, text, text, text[]);
--   drop function if exists app_private.document_scans_on();
--   drop table if exists public.document_scans;
--   delete from public.telegram_bot_settings where key = 'document_scans';
-- Tests: supabase/tests/document_scans.test.sql.

-- 1) The setting --------------------------------------------------------------------------------------------
insert into public.telegram_bot_settings (key, value) values ('document_scans', 'off')
on conflict (key) do nothing;

create or replace function app_private.document_scans_on()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return coalesce((select s.value from public.telegram_bot_settings s where s.key = 'document_scans') = 'on', false);
exception when others then
  return false;
end;
$$;

revoke all on function app_private.document_scans_on() from public, anon, authenticated;

-- 2) The copies ---------------------------------------------------------------------------------------------
create table if not exists public.document_scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid null references public.users (id) on delete cascade,
  pre_screening_id uuid null references public.pre_screenings (id) on delete cascade,
  -- where the read happened
  origin text not null check (origin in ('intake_card', 'statement', 'prescreen_grade', 'income_doc', 'proof_request')),
  -- e.g. the intake card: proof / bill / gcash / extra
  slot text null,
  -- storage paths of the files read
  paths text[] not null default '{}',
  doc_type text null,
  readable boolean,
  -- the reader's full output (incomeDocs Extracted), id_numbers emptied
  extracted jsonb not null,
  -- worked out from extracted in code (scanFacts.ts)
  facts jsonb not null default '{}'::jsonb,
  model text null,
  reader_version text null,
  -- sha-256 of each file read
  file_hashes text[] null,
  created_at timestamptz not null default now()
);

create index if not exists document_scans_pre_screening_idx on public.document_scans (pre_screening_id, created_at desc);
create index if not exists document_scans_user_idx on public.document_scans (user_id, created_at desc);

alter table public.document_scans enable row level security;

revoke all on public.document_scans from anon, authenticated;
grant select on public.document_scans to authenticated;

drop policy if exists "admins read document scans" on public.document_scans;
create policy "admins read document scans" on public.document_scans
  for select to authenticated
  using (app_private.is_moodeng_admin());

-- 3) Saving one (service role, from the edge functions) ------------------------------------------------------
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
