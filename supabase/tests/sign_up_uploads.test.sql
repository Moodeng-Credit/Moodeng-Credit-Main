-- Behaviour tests for migration 20261217020000_sign_up_uploads.sql.
--
-- Run against a THROWAWAY Postgres database only (never production):
--
--   createdb uploadstest
--   psql -d uploadstest -f supabase/tests/sign_up_uploads.test.sql                     -- part 1 creates stand-ins
--   psql -d uploadstest -f supabase/migrations/20261217020000_sign_up_uploads.sql      -- twice: safe to run again
--   psql -d uploadstest -f supabase/migrations/20261217020000_sign_up_uploads.sql
--   psql -d uploadstest -v run_tests=1 -f supabase/tests/sign_up_uploads.test.sql
--
-- Expected final line: "N/N passed". Everyone here is made up (numbered).

\if :{?run_tests}
\set ON_ERROR_STOP 1
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.t(n int) returns text language sql immutable as $$ select lpad(n::text, 32, '0') $$;
create or replace function pg_temp.raises(p_name text, p_sql text, p_err text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    insert into results values (p_name, position(p_err in sqlerrm) > 0, sqlerrm);
    return;
  end;
  insert into results values (p_name, false, 'no error');
end $$;
/* n files of one card, really in storage: {"files": [...]} */
create or replace function pg_temp.files(p_t int, p_card text, p_from int, p_to int) returns jsonb language plpgsql as $$
declare out jsonb;
begin
  insert into storage.objects (bucket_id, name)
  select 'pre-screenings', pg_temp.t(p_t) || '/intake-' || p_card || '-' || i || '.jpg' from generate_series(p_from, p_to) i on conflict do nothing;
  select jsonb_build_object('files', jsonb_agg(jsonb_build_object('path', pg_temp.t(p_t) || '/intake-' || p_card || '-' || i || '.jpg',
           'name', p_card || i || '.jpg', 'mime', 'image/jpeg', 'size', 1000) order by i)) into out from generate_series(p_from, p_to) i;
  return out;
end $$;
create or replace function pg_temp.row(n int) returns public.pre_screenings language sql as $$ select * from public.pre_screenings where id = pg_temp.u(n) $$;
create or replace function pg_temp.names(p jsonb) returns text language sql as $$
  select string_agg(regexp_replace(f->>'path', '^.*/intake-|\.jpg$', '', 'g'), ',' order by n) from jsonb_array_elements(p) with ordinality t(f, n) $$;
create or replace function pg_temp.read(p_t int, p_file text, p_ok boolean) returns jsonb language sql as $$
  select jsonb_build_object('path', pg_temp.t(p_t) || '/intake-' || p_file || '.jpg', 'status', 'read', 'readable', p_ok, 'doc_type', 'gcash_history') $$;

insert into public.users (id) select pg_temp.u(n) from generate_series(1, 9) n;
insert into public.pre_screenings (id, user_id, token, intake_flow, draft_intake)
select pg_temp.u(n), pg_temp.u(n), pg_temp.t(n), n <> 3, '{"work": "job"}' from generate_series(1, 9) n;

-- 1. Send takes everything the cards allow.
select public.pre_screening_intake_save(pg_temp.t(1), 'proof', pg_temp.files(1, 'proof', 1, 3));
select public.pre_screening_intake_save(pg_temp.t(1), 'bill', pg_temp.files(1, 'bill', 1, 1));
select public.pre_screening_intake_save(pg_temp.t(1), 'gcash', pg_temp.files(1, 'gcash', 1, 6));
select public.pre_screening_intake_save(pg_temp.t(1), 'mismatch', '{"v": "other_account"}'::jsonb || pg_temp.files(1, 'extra', 1, 2));
select pg_temp.check('12 papers can be sent', public.pre_screening_submit(pg_temp.t(1), true, '[]') = '{"status": "done"}'::jsonb);
select pg_temp.check('all 12 reach the score, the 3 payslips too', jsonb_array_length((pg_temp.row(1)).income_files) = 12
  and pg_temp.names((pg_temp.row(1)).income_files) like 'proof-1,proof-2,proof-3,%', pg_temp.names((pg_temp.row(1)).income_files));
update public.pre_screenings set draft_intake = draft_intake || jsonb_build_object('gcash', pg_temp.files(2, 'gcash', 1, 13)) where id = pg_temp.u(2);
select pg_temp.raises('13 are refused', format($$select public.pre_screening_submit(%L, true, '[]')$$, pg_temp.t(2)), 'bad_docs');
select pg_temp.raises('without the cards: still 6 at most', format($$select public.pre_screening_submit(%L, true, '[]', %L)$$, pg_temp.t(3), pg_temp.files(3, 'x', 1, 7)->'files'), 'bad_docs');
select pg_temp.check('without the cards: 6 can be sent', public.pre_screening_submit(pg_temp.t(3), true, '[]', pg_temp.files(3, 'x', 1, 6)->'files') = '{"status": "done"}'::jsonb);

-- 2. A skip never takes away files; a clear and "Send a different one" still work.
select public.pre_screening_intake_save(pg_temp.t(4), 'proof', pg_temp.files(4, 'proof', 1, 3));
select pg_temp.check('a skip over 3 payslips says saved', public.pre_screening_intake_save(pg_temp.t(4), 'proof', '{"files": [], "skipped": true}') = '{"status": "saved"}'::jsonb);
select pg_temp.check('the 3 payslips are still there', pg_temp.names((pg_temp.row(4)).draft_intake->'proof'->'files') = 'proof-1,proof-2,proof-3');
select public.pre_screening_intake_save(pg_temp.t(4), 'proof', pg_temp.files(4, 'proof', 4, 4));
select pg_temp.check('"Send a different one" replaces them', pg_temp.names((pg_temp.row(4)).draft_intake->'proof'->'files') = 'proof-4');
select public.pre_screening_intake_save(pg_temp.t(4), 'proof', null);
select pg_temp.check('a clear clears', not (pg_temp.row(4)).draft_intake ? 'proof');
select public.pre_screening_intake_save(pg_temp.t(4), 'proof', '{"files": [], "skipped": true}');
select pg_temp.check('a skip with no files is a skip', (pg_temp.row(4)).draft_intake->'proof'->>'skipped' = 'true');

-- 3. Before Send a link takes uploads for a day, as before.
select pg_temp.check('open link: takes uploads', app_private.pre_screening_open(pg_temp.t(5)));
update public.pre_screenings set created_at = now() - interval '25 hours' where id = pg_temp.u(5);
select pg_temp.check('open link from yesterday: no uploads', not app_private.pre_screening_open(pg_temp.t(5)));
select pg_temp.check('a wrong link: no uploads', not app_private.pre_screening_open('nope'));

-- 4. After Send, with the interview and no decision: papers are taken and added.
select public.pre_screening_intake_save(pg_temp.t(6), 'gcash', pg_temp.files(6, 'gcash', 1, 2));
select public.intake_save_read(pg_temp.u(6), 'gcash', pg_temp.read(6, 'gcash-1', true));
select public.pre_screening_submit(pg_temp.t(6), true, '[]');
update public.pre_screenings set created_at = now() - interval '3 days' where id = pg_temp.u(6);
select pg_temp.check('sent, no interview: no uploads', not app_private.pre_screening_open(pg_temp.t(6)));
select pg_temp.check('sent, no interview: the card is not saved',
  public.pre_screening_intake_save(pg_temp.t(6), 'gcash', pg_temp.files(6, 'gcash', 3, 3)) = '{"status": "done"}'::jsonb);
insert into public.intake_interviews (pre_screening_id) values (pg_temp.u(6));
select pg_temp.check('sent, with the interview: uploads are taken', app_private.pre_screening_open(pg_temp.t(6)));
select pg_temp.check('sent: a history is saved', public.pre_screening_intake_save(pg_temp.t(6), 'gcash', pg_temp.files(6, 'gcash', 3, 4)) = '{"status": "saved"}'::jsonb);
select pg_temp.check('not read yet: the answer still shows the history our AI could read', pg_temp.names((pg_temp.row(6)).intake->'gcash'->'files') = 'gcash-1,gcash-2');
select pg_temp.check('the team opens the old and the new files', pg_temp.names((pg_temp.row(6)).income_files) = 'gcash-1,gcash-2,gcash-3,gcash-4');
select pg_temp.check('the new ones are marked as a history sent later', (pg_temp.row(6)).income_files->3->>'kind' = 'gcash' and (pg_temp.row(6)).income_files->3 ? 'added_at'
  and not (pg_temp.row(6)).income_files->0 ? 'added_at');
select pg_temp.check('a first bill goes in too', public.pre_screening_intake_save(pg_temp.t(6), 'bill', pg_temp.files(6, 'bill', 1, 1)) = '{"status": "saved"}'::jsonb);
select pg_temp.check('the bill is a bill', (pg_temp.row(6)).income_files->4->>'kind' = 'bill');
select pg_temp.check('nothing read there before: it is the answer at once', pg_temp.names((pg_temp.row(6)).intake->'bill'->'files') = 'bill-1');
select public.pre_screening_intake_save(pg_temp.t(6), 'bill', pg_temp.files(6, 'bill', 1, 1));
select pg_temp.check('the phone trying again adds nothing twice', jsonb_array_length((pg_temp.row(6)).income_files) = 5 and jsonb_array_length((pg_temp.row(6)).intake->'bill'->'files') = 1);
select public.pre_screening_intake_save(pg_temp.t(6), 'mismatch', '{"v": "other_account"}'::jsonb || pg_temp.files(6, 'extra', 1, 1));
select pg_temp.check('another account counts as proof', (pg_temp.row(6)).income_files->5->>'kind' is null and (pg_temp.row(6)).intake->'mismatch'->>'v' = 'other_account');
select pg_temp.check('nothing else about them changed', (pg_temp.row(6)).status = 'sent' and (pg_temp.row(6)).intake->>'work' = 'job' and (pg_temp.row(6)).graded_at is null);

-- 5. After Send: what is not taken.
select pg_temp.check('an answer cannot be changed after Send', public.pre_screening_intake_save(pg_temp.t(6), 'work', '"sell"') = '{"status": "done"}'::jsonb and (pg_temp.row(6)).intake->>'work' = 'job');
select pg_temp.check('a skip after Send changes nothing', public.pre_screening_intake_save(pg_temp.t(6), 'gcash', '{"files": [], "skipped": true}') = '{"status": "done"}'::jsonb);
select pg_temp.check('a clear after Send changes nothing', public.pre_screening_intake_save(pg_temp.t(6), 'gcash', null) = '{"status": "done"}'::jsonb
  and jsonb_array_length((pg_temp.row(6)).intake->'gcash'->'files') = 2);
select pg_temp.raises('someone else''s file is refused', format($$select public.pre_screening_intake_save(%L, 'bill', %L)$$, pg_temp.t(6), pg_temp.files(7, 'bill', 1, 1)), 'bad_value');
select pg_temp.raises('a file that never arrived is refused', format($$select public.pre_screening_intake_save(%L, 'bill', %L)$$, pg_temp.t(6),
  jsonb_build_object('files', jsonb_build_array(jsonb_build_object('path', pg_temp.t(6) || '/intake-bill-99.jpg', 'name', 'x', 'mime', 'image/jpeg', 'size', 1)))), 'file_not_found');

-- 6. The AI's read after Send: a better one is kept, an unreadable one never takes a good one's place.
select pg_temp.check('an unreadable late photo: the save says fine', public.intake_save_read(pg_temp.u(6), 'gcash', pg_temp.read(6, 'gcash-3', false)));
select pg_temp.check('the good read stays and still counts', app_private.evidence_intake_read((pg_temp.row(6)).intake, (pg_temp.row(6)).intake_reads, 'gcash')->>'path' like '%gcash-1.jpg');
select public.intake_save_read(pg_temp.u(6), 'gcash', pg_temp.read(6, 'gcash-3', true));
select pg_temp.check('and its files are the answer now, never more than the card allows', pg_temp.names((pg_temp.row(6)).intake->'gcash'->'files') = 'gcash-3,gcash-4');
select pg_temp.check('the team still opens all of them', pg_temp.names((pg_temp.row(6)).income_files) = 'gcash-1,gcash-2,gcash-3,gcash-4,bill-1,extra-1');
select pg_temp.check('a readable late photo counts', app_private.evidence_intake_read((pg_temp.row(6)).intake, (pg_temp.row(6)).intake_reads, 'gcash')->>'path' like '%gcash-3.jpg');
select public.intake_save_read(pg_temp.u(6), 'bill', pg_temp.read(6, 'bill-1', false));
select pg_temp.check('no good read yet: the unreadable one is kept', (pg_temp.row(6)).intake_reads->'bill'->>'readable' = 'false');
select public.pre_screening_intake_save(pg_temp.t(7), 'gcash', pg_temp.files(7, 'gcash', 1, 1));
select public.intake_save_read(pg_temp.u(7), 'gcash', pg_temp.read(7, 'gcash-1', true));
select public.intake_save_read(pg_temp.u(7), 'gcash', pg_temp.read(7, 'gcash-1', false));
select public.intake_save_read(pg_temp.u(6), 'extra', pg_temp.read(6, 'extra-1', true));
select public.intake_save_read(pg_temp.u(6), 'extra', pg_temp.read(6, 'extra-2', false));
select pg_temp.check('another account: the good read stays too', (pg_temp.row(6)).intake_reads->'extra'->>'readable' = 'true');
-- The 30-day history step: its read is saved before the card.
select pg_temp.files(6, 'gcash', 7, 8);
select public.intake_save_read(pg_temp.u(6), 'gcash', pg_temp.read(6, 'gcash-7', true));
select pg_temp.check('read, but the phone never saved the card: the history they had still counts',
  app_private.evidence_intake_read((pg_temp.row(6)).intake, (pg_temp.row(6)).intake_reads, 'gcash')->>'path' like '%gcash-3.jpg');
select pg_temp.check('the new read waits', (pg_temp.row(6)).intake_reads->'late'->'gcash'->>'path' like '%gcash-7.jpg');
select public.pre_screening_intake_save(pg_temp.t(6), 'gcash', pg_temp.files(6, 'gcash', 7, 8));
select pg_temp.check('read first, card after: it counts', app_private.evidence_intake_read((pg_temp.row(6)).intake, (pg_temp.row(6)).intake_reads, 'gcash')->>'path' like '%gcash-7.jpg'
  and pg_temp.names((pg_temp.row(6)).intake->'gcash'->'files') = 'gcash-7,gcash-8');
select pg_temp.check('nothing waits any more', not coalesce((pg_temp.row(6)).intake_reads->'late' ? 'gcash', false));
select pg_temp.files(6, 'extra', 5, 5);
select public.intake_save_read(pg_temp.u(6), 'extra', pg_temp.read(6, 'extra-5', true));
select pg_temp.check('another account waits too', (pg_temp.row(6)).intake_reads->'extra'->>'path' like '%extra-1.jpg');
select public.pre_screening_intake_save(pg_temp.t(6), 'mismatch', '{"v": "other_account"}'::jsonb || pg_temp.files(6, 'extra', 5, 5));
select pg_temp.check('and counts once saved', (pg_temp.row(6)).intake_reads->'extra'->>'path' like '%extra-5.jpg' and pg_temp.names((pg_temp.row(6)).intake->'mismatch'->'files') = 'extra-5');
select pg_temp.check('before Send nothing is copied to the sent answers', (pg_temp.row(7)).intake is null);
select pg_temp.check('before Send the newest read is kept, as before', (pg_temp.row(7)).intake_reads->'gcash'->>'readable' = 'false');

-- 7. The 30-day history step after Send belongs to the sent link.
select set_config('test.uid', pg_temp.u(6)::text, false);
select public.statement_open('registration');
select pg_temp.check('the history step joins the sent link', (select pre_screening_id from public.borrower_statements where user_id = pg_temp.u(6)) = pg_temp.u(6));

-- 8. It ends when the team decides, after 30 days, when the files are gone, and at 60 files.
update public.pre_screenings set team_decision = 'good' where id = pg_temp.u(6);
select pg_temp.check('decided: no uploads', not app_private.pre_screening_open(pg_temp.t(6)));
select pg_temp.check('decided: no saves', public.pre_screening_intake_save(pg_temp.t(6), 'gcash', pg_temp.files(6, 'gcash', 5, 5)) = '{"status": "done"}'::jsonb);
update public.pre_screenings set team_decision = null, sent_at = now() - interval '31 days' where id = pg_temp.u(6);
select pg_temp.check('a month after Send: no uploads', not app_private.pre_screening_open(pg_temp.t(6)));
update public.pre_screenings set sent_at = now(), files_removed_at = now() where id = pg_temp.u(6);
select pg_temp.check('files removed: no uploads', not app_private.pre_screening_open(pg_temp.t(6)));
update public.pre_screenings set files_removed_at = null, status = 'failed' where id = pg_temp.u(6);
select pg_temp.check('a failed score: no uploads, like the interview', not app_private.pre_screening_open(pg_temp.t(6)));
update public.pre_screenings set status = 'graded' where id = pg_temp.u(6);
select pg_temp.check('scored, not decided: uploads', app_private.pre_screening_open(pg_temp.t(6)));
select pg_temp.files(6, 'fill', 1, 60);
select pg_temp.check('60 files: full', not app_private.pre_screening_open(pg_temp.t(6)));

-- 9. Who may call what did not change.
select pg_temp.check('the new check is not for the public', not has_function_privilege('anon', 'app_private.pre_screening_takes_papers(public.pre_screenings)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.pre_screening_takes_papers(public.pre_screenings)', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\else
-- Part 1: stand-ins. The small checks are copies of the live ones (2026-12-17).
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema app_private; create schema storage; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table storage.objects (bucket_id text, name text, created_at timestamptz default now(), primary key (bucket_id, name));
create table public.users (id uuid primary key);
create table public.pre_screenings (
  id uuid primary key default gen_random_uuid(), user_id uuid, token text unique, status text not null default 'open', video_id text,
  questions jsonb not null default '[]', answers jsonb, asks jsonb, video_watched boolean, videos_watched integer,
  draft_answers jsonb, draft_docs jsonb, draft_videos integer, draft_at timestamptz, draft_intake jsonb, intake jsonb, intake_reads jsonb,
  intake_at timestamptz, intake_flow boolean default false, income_files jsonb, team_decision text, files_removed_at timestamptz,
  created_at timestamptz not null default now(), sent_at timestamptz, graded_at timestamptz);
create table public.intake_interviews (pre_screening_id uuid primary key);
create table public.borrower_evidence (user_id uuid, key text, value jsonb);
create table public.borrower_statements (id uuid primary key default gen_random_uuid(), user_id uuid, context text, pre_screening_id uuid, source_app text,
  status text default 'open', created_at timestamptz default now());
create table public.borrower_statement_drafts (statement_id uuid, updated_at timestamptz default now());
create function app_private.statement_required_for(uuid) returns boolean language sql as $$ select true $$;
create function app_private.pre_screening_call(jsonb) returns void language sql as $$ select null::void $$;
-- The files part of app_private.intake_value_ok_two, whole-card checks left out.
create function app_private.intake_value_ok_two(p_card text, v jsonb, p_token text) returns boolean language plpgsql as $$
declare f jsonb; n integer;
begin
  if p_card = 'work' then return v #>> '{}' in ('job', 'sell'); end if;
  if p_card = 'mismatch' then return v->>'v' = 'other_account' and app_private.intake_value_ok_two('extra', jsonb_build_object('files', v->'files'), p_token); end if;
  n := jsonb_array_length(v->'files');
  if v->'skipped' = 'true'::jsonb then return n = 0; end if;
  if n < 1 or n > (case p_card when 'proof' then 3 when 'bill' then 1 else 2 end) then return false; end if;
  for f in select * from jsonb_array_elements(v->'files') loop
    if f->>'path' not like p_token || '/intake-' || p_card || '-%' then return false; end if;
  end loop;
  return true;
end $$;
CREATE OR REPLACE FUNCTION app_private.intake_value_ok(p_card text, v jsonb, p_token text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
      declare
        n integer;
        i integer := 0;
      begin
        if p_card <> 'gcash' or jsonb_typeof(v) <> 'object' or jsonb_typeof(v->'files') <> 'array' then
          return app_private.intake_value_ok_two(p_card, v, p_token);
        end if;
        n := jsonb_array_length(v->'files');
        if n <= 2 then return app_private.intake_value_ok_two(p_card, v, p_token); end if;
        if n > 6 then return false; end if;
        while i < n loop
          if not coalesce(app_private.intake_value_ok_two(p_card,
               jsonb_set(v, '{files}', (select coalesce(jsonb_agg(f order by o), '[]'::jsonb)
                                          from jsonb_array_elements(v->'files') with ordinality t(f, o)
                                         where o > i and o <= i + 2)), p_token), false) then
            return false;
          end if;
          i := i + 2;
        end loop;
        return true;
      end;
      $function$;
CREATE OR REPLACE FUNCTION app_private.intake_full_value_ok(p_card text, v jsonb, p_token text, p_full boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  s text := case when jsonb_typeof(v) = 'string' then v #>> '{}' end;
begin
  -- Not stamped: exactly the old check (and the new cards are not on its list).
  if not coalesce(p_full, false) then
    return coalesce(app_private.intake_value_ok(p_card, v, p_token), false);
  end if;
  if v is null or length(v::text) > 2000 then return false; end if;
  case p_card
    when 'worktime' then
      return jsonb_typeof(v) = 'object'
        and (not (v ? 'hours') or app_private.intake_int_ok(v->'hours', 1, 24))
        and coalesce(app_private.intake_value_ok('worktime', v - 'hours', p_token), false);
    when 'appdebt' then
      return jsonb_typeof(v) = 'object'
        and (not (v ? 'gscore') or app_private.intake_gscore_ok(v->'gscore'))
        and coalesce(app_private.intake_value_ok('appdebt', v - 'gscore', p_token), false);
    when 'jobstart' then
      return s in ('lt4', '4to12', 'gt12');
    when 'apphist' then
      if not app_private.intake_keys_ok(v, array['used', 'why', 'gscore']) then return false; end if;
      -- The phone's shape exactly (cards.ts apphist): "no" carries why and gscore, both null.
      if v->>'used' = 'no' then
        return v->'why' = 'null'::jsonb and v->'gscore' = 'null'::jsonb;
      end if;
      return v->>'used' = 'yes' and jsonb_typeof(v->'why') = 'string'
        and v->>'why' in ('limit', 'interest', 'no', 'late', 'options', 'rather')
        and v ? 'gscore' and app_private.intake_gscore_ok(v->'gscore');
    else
      return coalesce(app_private.intake_value_ok(p_card, v, p_token), false);
  end case;
end;
$function$;
CREATE OR REPLACE FUNCTION app_private.intake_not_yet(p jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select coalesce(
    p->>'work' in ('student', 'none')
    or (p->>'work' = 'family' and p->>'famwho' = 'parents')
    or (p->>'work' = 'family' and p->>'famwho' = 'relatives' and p->>'famoften' = 'changes'), false)
$function$;
CREATE OR REPLACE FUNCTION app_private.intake_docs(p jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(f || jsonb_build_object('kind', k.kind) order by k.n, f.ord), '[]'::jsonb)
  from (values
    ('proof', case when p->>'work' = 'family' then 'history' else 'proof' end, 1),
    ('bill', 'bill', 2),
    ('gcash', 'gcash', 3),
    -- spec 3.8: the other account sent on the "help us understand" card is proof too
    ('mismatch', case when p->>'work' = 'family' then 'history' else 'proof' end, 4)) as k(card, kind, n)
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(p->k.card->'files') = 'array' then p->k.card->'files' else '[]'::jsonb end) with ordinality as f(f, ord)
$function$;
CREATE OR REPLACE FUNCTION app_private.interview_takes(p_status text, p_team_decision text, p_has_interview boolean)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select p_status = 'open' or (p_status in ('sent', 'graded') and coalesce(p_team_decision, '') = '' and coalesce(p_has_interview, false));
$function$;
CREATE OR REPLACE FUNCTION app_private.evidence_intake_read(p_answers jsonb, p_reads jsonb, p_card text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  r jsonb := p_reads -> p_card;
  files jsonb := p_answers -> p_card -> 'files';
begin
  if r is null or jsonb_typeof(r) <> 'object' or coalesce(r ->> 'status', '') <> 'read'
     or coalesce(r -> 'readable', 'false'::jsonb) <> 'true'::jsonb
     or files is null or jsonb_typeof(files) <> 'array' then
    return null;
  end if;
  if not exists (select 1 from jsonb_array_elements(files) f where jsonb_typeof(f) = 'object' and f ->> 'path' = r ->> 'path') then
    return null;
  end if;
  return r;
exception when others then
  return null;
end;
$function$;
\endif
