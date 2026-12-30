-- DRY RUN of 20261231070000_only_what_stops_the_request. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody with a question on a file or a link, or an unsent request lately: what Home asks (public.my_paper_questions), the loan form's
--    list (public.my_papers_for, $15), who the Messenger reminder would write to (paper_questions_to_tell in its own dry mode), and the last
--    look at each held request (app_private.last_check) are read.
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error
--    text. Nothing is sent.
-- "other_changes"     must be 0: people whose form differs in anything else than a too short earnings screen that now waits for a person.
-- "home_changes"      must be 0: people whose Home lost a question that stops a request and was not moved to the team.
-- "home"              people with the card "Your papers aren't complete yet", before and after. "only_optional": it stood there for p1 / p2 alone.
-- "reminder"          people the Messenger reminder would write to now, before and after; "reminder_gone" = no longer.
-- "cant_get"          earnings screens that now wait for a person.
-- "links", "asks"     links that give the AI's wish for a paper to the team, and how many. "links_free": nothing is open on them any more.
--                     "sooner": of those, asked less than a day ago, so "Ask again" by the app may come sooner.
-- "held"              the last look at each held request: "before > after" for the ones that change.
-- "slowest_ms"        the slowest answer of Home before and after.
do $do$
declare
  who record;
  v_ids uuid[];
  v_t timestamptz;
  v_ms0 numeric := 0;
  v_ms1 numeric := 0;
  v_home0 jsonb := '{}'::jsonb;
  v_home1 jsonb := '{}'::jsonb;
  v_form0 jsonb := '{}'::jsonb;
  v_form1 jsonb := '{}'::jsonb;
  v_tell0 jsonb;
  v_tell1 jsonb;
  v_held0 jsonb := '{}'::jsonb;
  v_held1 jsonb := '{}'::jsonb;
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select array_agg(u.id order by u.id) into v_ids
    from public.users u
   where not coalesce(u.is_test, false) and coalesce(u.loan_access_status::text, '') <> 'rejected'
     and (exists (select 1 from public.income_documents i where i.user_id = u.id and greatest(i.created_at, i.questions_asked_at) > now() - interval '15 days' and jsonb_typeof(i.questions) = 'array')
          or exists (select 1 from public.proof_requests p where p.user_id = u.id and p.status = 'submitted' and p.submitted_at > now() - interval '15 days' and jsonb_typeof(p.ai_ask) = 'object')
          or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null and d.updated_at > now() - interval '14 days'));
  v_tell0 := public.paper_questions_to_tell(true) -> 'items';
  for who in select unnest(v_ids) as u loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', who.u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', who.u::text, true);
    v_t := clock_timestamp();
    v_home0 := v_home0 || jsonb_build_object(who.u::text, public.my_paper_questions());
    v_ms0 := greatest(v_ms0, extract(epoch from clock_timestamp() - v_t) * 1000);
    v_form0 := v_form0 || jsonb_build_object(who.u::text, public.my_papers_for('', 15));
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  for who in select l.id from public.loans l where l.loan_status::text = 'Requested' and l.funded_at is null and l.on_hold_reason = 'awaiting_proof' loop
    v_held0 := v_held0 || jsonb_build_object(who.id::text, coalesce(app_private.last_check(who.id) ->> 'state', '?'));
  end loop;

  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;

  v_tell1 := public.paper_questions_to_tell(true) -> 'items';
  for who in select unnest(v_ids) as u loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', who.u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', who.u::text, true);
    v_t := clock_timestamp();
    v_home1 := v_home1 || jsonb_build_object(who.u::text, public.my_paper_questions());
    v_ms1 := greatest(v_ms1, extract(epoch from clock_timestamp() - v_t) * 1000);
    v_form1 := v_form1 || jsonb_build_object(who.u::text, public.my_papers_for('', 15));
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  for who in select l.id from public.loans l where l.loan_status::text = 'Requested' and l.funded_at is null and l.on_hold_reason = 'awaiting_proof' loop
    v_held1 := v_held1 || jsonb_build_object(who.id::text, coalesce(app_private.last_check(who.id) ->> 'state', '?'));
  end loop;

  with rows_ as (
    select b.key as u, x.o, x.p as before, y.p as after
      from jsonb_each(v_form0) b
      cross join lateral jsonb_array_elements(case when jsonb_typeof(b.value -> 'papers') = 'array' then b.value -> 'papers' else '[]'::jsonb end) with ordinality x(p, o)
      left join lateral jsonb_array_elements(case when jsonb_typeof(v_form1 -> b.key -> 'papers') = 'array' then v_form1 -> b.key -> 'papers' else '[]'::jsonb end) with ordinality y(p, o) on y.o = x.o
  ), q as (
    -- each question Home showed, whether it stops a request, and whether it is with the team now
    select b.key as u, k ->> 'id' as id, app_private.paper_question_optional(k ->> 'id') and not b.value ? 'link' as optional,
           exists (select 1 from public.proof_requests p cross join lateral jsonb_array_elements(case when jsonb_typeof(p.ai_ask -> 'moved') = 'array' then p.ai_ask -> 'moved' else '[]'::jsonb end) m
                    where b.value ? 'link' and p.id::text = b.value ->> 'doc' and m ->> 'id' = k ->> 'id') as moved,
           b.value ->> 'doc' = v_home1 -> b.key ->> 'doc' and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(v_home1 -> b.key -> 'open') = 'array' then v_home1 -> b.key -> 'open' else '[]'::jsonb end) n where n ->> 'id' = k ->> 'id' and n ->> 'q' = k ->> 'q') as still
      from jsonb_each(v_home0) b cross join lateral jsonb_array_elements(case when jsonb_typeof(b.value -> 'open') = 'array' then b.value -> 'open' else '[]'::jsonb end) k
  ), links as (
    select p.id, jsonb_array_length(p.ai_ask -> 'moved') as n, app_private.proof_ask(p.id) is null as free, app_private.stage_ts(p.ai_ask ->> 'at') > now() - interval '24 hours' as fresh
      from public.proof_requests p where jsonb_typeof(p.ai_ask -> 'moved') = 'array'
  )
  select jsonb_build_object(
    'people', coalesce(cardinality(v_ids), 0),
    'other_changes', (select count(distinct r.u) from rows_ r where r.after is distinct from r.before
                       and not (r.before ->> 'code' is not distinct from 'short_earnings' and r.after ->> 'state' is not distinct from 'waiting_team'))
                     + (select count(*) from jsonb_each(v_form0) b where b.value - 'papers' is distinct from (v_form1 -> b.key) - 'papers'),
    'home_changes', (select count(distinct q.u) from q where not q.optional and not q.moved and q.still is not true),
    'home', jsonb_build_array((select count(*) from jsonb_each(v_home0) h where jsonb_typeof(h.value) = 'object'), (select count(*) from jsonb_each(v_home1) h where jsonb_typeof(h.value) = 'object')),
    'only_optional', (select count(*) from (select q.u from q group by q.u having bool_and(q.optional)) t),
    'reminder', jsonb_build_array(jsonb_array_length(v_tell0), jsonb_array_length(v_tell1)),
    'reminder_gone', (select count(*) from jsonb_array_elements(v_tell0) a where not exists (select 1 from jsonb_array_elements(v_tell1) b where b ->> 'user_id' = a ->> 'user_id')),
    'cant_get', (select count(*) from rows_ r where r.before ->> 'code' = 'short_earnings' and r.after ->> 'state' = 'waiting_team'),
    'links', (select count(*) from links), 'asks', (select coalesce(sum(n), 0) from links), 'links_free', (select count(*) from links where free), 'sooner', (select count(*) from links where free and fresh),
    'held', (select coalesce(jsonb_object_agg(g.k, g.n), '{}'::jsonb) from (select h.value #>> '{}' || ' > ' || (v_held1 ->> h.key) as k, count(*) as n from jsonb_each(v_held0) h where h.value #>> '{}' is distinct from v_held1 ->> h.key group by 1) g),
    'slowest_ms', jsonb_build_array(round(v_ms0), round(v_ms1)))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
