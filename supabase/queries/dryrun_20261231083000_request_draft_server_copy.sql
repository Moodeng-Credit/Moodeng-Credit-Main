-- DRY RUN of 20261231083000_request_draft_server_copy. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. For everybody with a row in loan_request_drafts: the row, what my_request_status and my_next_step give its owner, and what the team's readers
--    say about them (person_stage, person_papers, still_needed, before_request; admin_request_pipeline and admin_unsent_why as an admin; paper_nudge_rows).
-- 2. The migration is put in, inside this transaction, and the same is read again.
-- 3. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back in the error
--    text. Nothing is sent or saved.
-- "other_changes"    must all be 0, by reader. my_request_status is compared without the new keys and without the drafts that newly come back.
-- "now_visible"      drafts the page can now compare with, no card, by the screen they stopped on.
-- "card_on"          drafts with the card, before and after: the same number.
-- "slowest_ms"       the slowest my_request_status before and after.
do $do$
declare
  who record;
  v_step int;
  v_admin uuid := (select a.user_id from public.admin_users a where a.active limit 1);
  v_ids uuid[] := (select array_agg(d.user_id order by d.updated_at desc) from public.loan_request_drafts d);
  v_t timestamptz;
  v_ms numeric[] := array[0, 0];
  v_all jsonb[] := array['{}'::jsonb, '{}'::jsonb];
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  for v_step in 1..2 loop
    if v_step = 2 then
      execute $mig$
PASTE_THE_MIGRATION_HERE
      $mig$;
    end if;
    for who in select unnest(v_ids) as u loop
      perform set_config('request.jwt.claims', jsonb_build_object('sub', who.u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', who.u::text, true);
      v_t := clock_timestamp();
      v_all[v_step] := v_all[v_step] || jsonb_build_object('my_request_status ' || who.u, public.my_request_status());
      v_ms[v_step] := greatest(v_ms[v_step], extract(epoch from clock_timestamp() - v_t) * 1000);
      v_all[v_step] := v_all[v_step] || jsonb_build_object('my_next_step ' || who.u, public.my_next_step());
      perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
      v_all[v_step] := v_all[v_step] || jsonb_build_object('person_stage ' || who.u, app_private.person_stage(who.u), 'person_papers ' || who.u, app_private.person_papers(who.u),
        'still_needed ' || who.u, public.still_needed_for(who.u), 'before_request ' || who.u, public.before_request(who.u),
        'row ' || who.u, (select to_jsonb(d) - '{pay_in_parts,referral_code,steps_done}'::text[] from public.loan_request_drafts d where d.user_id = who.u));
    end loop;
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', v_admin::text, true);
    v_all[v_step] := v_all[v_step] || jsonb_build_object('admin_request_pipeline', public.admin_request_pipeline(7), 'admin_unsent_why', public.admin_unsent_why(v_ids[1:200]));
    perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    v_all[v_step] := v_all[v_step] || jsonb_build_object('paper_nudge_rows', (select coalesce(jsonb_agg(to_jsonb(n) order by n::text), '[]'::jsonb) from app_private.paper_nudge_rows(now()) n));
  end loop;

  with x as (
    select split_part(b.key, ' ', 1) as reader, b.value as before, v_all[2] -> b.key as after from jsonb_each(v_all[1]) b
  ), y as (
    select x.reader, x.before, x.after, case when x.reader <> 'my_request_status' then x.after when x.after ->> 'card' = 'false' then '{"on": true, "stage": null}'::jsonb
             else x.after - '{card,pay_in_parts,steps_done,referral}'::text[] end as same from x
  )
  select jsonb_build_object(
    'drafts', coalesce(cardinality(v_ids), 0),
    'other_changes', (select jsonb_object_agg(g.reader, g.n) from (select y.reader, count(*) filter (where y.same is distinct from y.before) as n from y group by y.reader) g),
    'now_visible', (select coalesce(jsonb_object_agg(g.k, g.n), '{}'::jsonb) from (select coalesce(y.after ->> 'stopped_at', 'none') as k, count(*) as n from y where y.reader = 'my_request_status' and y.after ->> 'card' = 'false' group by 1) g),
    'card_on', jsonb_build_array((select count(*) from y where y.reader = 'my_request_status' and y.before ->> 'stage' = 'draft'), (select count(*) from y where y.reader = 'my_request_status' and y.after ->> 'card' = 'true')),
    'slowest_ms', jsonb_build_array(round(v_ms[1]), round(v_ms[2])))
    into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
