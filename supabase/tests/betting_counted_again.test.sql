-- Tests for 20261227150000_betting_counted_again.sql. supabase/tests/betting_counted_again.sh runs it. Everyone here is made up.
\if :{?stand_ins}
-- The betting part of the live app_private.open_issues; the finds of the papers themselves come from a table here.
create table public.test_finds (php numeric, names text[]);
create function app_private.betting_finds(p_user uuid, p_since timestamptz) returns table (src text, at timestamptz, php numeric, names text[])
language sql stable as $$ select 'income', now(), t.php, t.names from public.test_finds t $$;
create function app_private.open_issues(p_user uuid, p_for_loan boolean) returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_since timestamptz := now() - interval '90 days'; v_php numeric; v_names text[]; out jsonb := '[]'::jsonb;
begin
  select max(x.php), array_agg(distinct n) filter (where n is not null) into v_php, v_names
  from app_private.betting_finds(p_user, v_since) x left join lateral unnest(x.names) n on true;
  if v_php is not null or v_names is not null then
    out := out || jsonb_build_object('key', 'betting', 'text', 'Betting in their papers'
      || coalesce(': ₱' || to_char(nullif(v_php, 0), 'FM999,999,990'), '')
      || coalesce(' (' || array_to_string(v_names[1:4], ', ') || ')', '') || '.');
  end if;
  return out;
end $function$;
\endif
\if :{?run_tests}
create temp table results (name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_got jsonb, p_want jsonb) returns void language sql as $$
  insert into results values (p_name, p_got is not distinct from p_want, 'got ' || coalesce(p_got::text, 'null') || ', want ' || coalesce(p_want::text, 'null')) $$;
create function pg_temp.u() returns uuid language sql immutable as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create function pg_temp.d() returns uuid language sql immutable as $$ select '00000000-0000-0000-0000-0000000000d1'::uuid $$;
create function pg_temp.notes() returns jsonb language sql as $$
  select coalesce(jsonb_agg(n ->> 'detail'), '[]') from jsonb_array_elements(app_private.paper_not_checked(pg_temp.u())) x cross join jsonb_array_elements(coalesce(x -> 'notes', '[]')) n
   where n ->> 'code' = 'gambling_maybe' $$;
create function pg_temp.issue() returns jsonb language sql as $$ select app_private.open_issues(pg_temp.u(), false) -> 0 -> 'text' $$;
insert into public.users values (pg_temp.u(), 'approved');
insert into public.test_finds values (1200, '{Lucky Reels}');
insert into public.income_documents (id, user_id, status, doc_type, created_at, flags, decision, decided_by, files)
values (pg_temp.d(), pg_temp.u(), 'done', 'gcash_history', now() - interval '13 days', '[{"code": "gambling", "detail": "8 lines (Lucky Reels 8). PHP 1,200 out."}]', 'declined', 'auto (gambling)',
  '[{"path": "u/1.jpg", "mime": "image/jpeg"}, {"path": "u/2.jpg", "mime": "image/jpeg"}]');

do $t$
declare s timestamptz;
begin
  perform pg_temp.check('before the photos are read: the amount of the paper', jsonb_build_array(pg_temp.issue(), pg_temp.notes()), '["Betting in their papers: ₱1,200 (Lucky Reels).", []]');
  s := public.late_photo_claim('income', pg_temp.d(), pg_temp.u(), null, 1);
  perform public.late_photo_marks('income', pg_temp.d(), '{"u/1.jpg": {"ok": true, "names": ["Lucky Reels", "Spin Hall"], "bets": [{"n": "Spin Hall", "a": 9000}]}, "u/2.jpg": {"ok": true}}');
  perform public.late_photo_done('income', pg_temp.d(), s, false);
  perform public.late_photo_bet('income', pg_temp.d(), '{"php": 9000, "open": 0, "names": ["Spin Hall"]}');
  perform pg_temp.check('the note on an approval says the bigger amount', pg_temp.issue(), '"Betting in their papers: ₱9,000 (Lucky Reels, Spin Hall)."');
  perform pg_temp.check('the paper itself still says what it said, and the rules still read that', jsonb_build_array((select max(f.php) from app_private.betting_finds(pg_temp.u(), now()) f), (select d.flags -> 0 ->> 'detail' from public.income_documents d)),
    '[1200, "8 lines (Lucky Reels 8). PHP 1,200 out."]');
  perform pg_temp.check('the Approve card says both amounts, also when the betting rule had turned the paper down', pg_temp.notes(), '["₱9,000 of betting on the photos, read again. The first read said ₱1,200. May be betting, please look: Spin Hall."]');
  update public.income_documents set decision = null, decided_by = null;
  update public.income_documents set flags = '[{"code": "gambling", "detail": "8 lines (Lucky Reels 6, Spin Hall 2). PHP 1,200 out."}]';
  perform pg_temp.check('...also when there is no new name', pg_temp.notes(), '["₱9,000 of betting on the photos, read again. The first read said ₱1,200."]');
  perform public.late_photo_bet('income', pg_temp.d(), '{"php": 1500, "open": 0, "names": ["Spin Hall"]}');
  perform pg_temp.check('about the same amount: nothing is said', jsonb_build_array(pg_temp.notes(), pg_temp.issue()), '[[], "Betting in their papers: ₱1,200 (Lucky Reels)."]');
  perform public.late_photo_bet('income', pg_temp.d(), '{"php": 9000, "open": 0, "names": ["Spin Hall"]}');
  update public.income_documents set decision = 'approved', decided_by = 'Team member', decided_at = now() + interval '1 hour';
  perform pg_temp.check('a person looked and approved the paper after it: the late amount is not said again', pg_temp.issue(), '"Betting in their papers: ₱1,200 (Lucky Reels)."');
  perform pg_temp.check('the words', to_jsonb(array[app_private.late_bet_words('{"php": 9000}', null), app_private.late_bet_words('{"open": 1}', 5), app_private.late_bet_words(null, 5)]), '["₱9,000 of betting on the photos, read again.", null, null]');
end $t$;

-- No rule that decides may read the late amounts: only the card, the note, and what belongs to the late read itself.
select pg_temp.check('who reads the late amounts', jsonb_agg(p.proname order by p.proname), '["late_bets", "late_photo_papers", "open_issues", "paper_not_checked"]')
  from (select distinct p.proname from pg_proc p where p.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace) and p.prosrc ~ 'late_photo_papers|late_bets') p;
select pg_temp.check('nobody outside may call the two helpers', to_jsonb(bool_or(has_function_privilege(r.r, p.oid, 'execute'))), 'false')
  from pg_proc p cross join unnest(array['anon', 'authenticated', 'service_role']) r(r) where p.proname in ('late_bets', 'late_bet_words');

select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ': ' || detail end from results;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' from results;
do $$ begin if exists (select 1 from results where not ok) then raise exception 'some tests failed'; end if; end $$;
\endif
