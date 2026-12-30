-- DRY RUN of 20261230090000_team_link_knows_waiting. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. The one function that calls the server (app_private.proof_request_call) is replaced first, inside this transaction, by
--    one that does nothing: nothing can be sent. The links are asked for with p_send = false as well.
-- 2. For every person with an open loan request or a loan form not sent, the team's form is tried with the ready-made
--    history row and no reason, as an active admin (picked here from admin_users, never shown). Each try is undone at once.
-- 3. The migration is put in and the same is tried again.
-- 4. The last line raises an error on purpose: the whole transaction is rolled back and the comparison comes back in the
--    error text: counts, and short ids that are no part of a real one.
-- "refused_before_made_now" and "other_words" must be 0.
do $do$
declare
  r record;
  v_ids uuid[];
  v_admin uuid;
  v_pass int;
  v_said text;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_out jsonb;
begin
  set local lock_timeout = '3s';
  select a.user_id into v_admin from public.admin_users a where a.active and a.role in ('owner', 'admin', 'support') order by a.user_id limit 1;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not app_private.is_moodeng_admin() then raise exception 'no admin to try it as'; end if;
  execute $f$
    create or replace function app_private.proof_request_call(p_key text, p_id uuid) returns void
    language sql security definer set search_path = '' as $c$ select $c$
  $f$;

  select array_agg(u.id order by u.id) into v_ids
    from public.users u
   where not coalesce(u.is_test, false) and u.market is distinct from 'ID' and coalesce(u.loan_access_status::text, '') <> 'rejected'
     and (exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status::text = 'Requested' and l.funded_at is null
                    and not coalesce(l.is_test, false) and l.created_at > now() - interval '7 days')
          or exists (select 1 from public.loan_request_drafts d where d.user_id = u.id and d.sent_at is null and d.updated_at > now() - interval '14 days'));

  for v_pass in 1 .. 2 loop
    if v_pass = 2 then
      execute $mig$
PASTE_THE_MIGRATION_HERE
      $mig$;
    end if;
    for r in select unnest(v_ids) as u loop
      begin
        perform public.create_proof_request(p_user_id => r.u,
          p_items => '[{"id": "papers_history", "kind": "proof", "label": "The account your pay goes into", "hint": null}]'::jsonb,
          p_message => null, p_send => false, p_why => null);
        -- undo this link
        raise exception 'undo' using errcode = 'DRY01';
      exception
        when sqlstate 'DRY01' then v_said := 'made';
        when others then v_said := case when sqlerrm like 'They already have a link that asks for: %' then 'open link'
                                        when sqlerrm like 'We already have: %' then 'a'
                                        when sqlerrm like 'Already with us and not looked at yet, or a file that may be it is not read yet: %' then 'b'
                                        when sqlerrm like 'Asked for 3 times in the last 24 hours: %' then 'c'
                                        else 'other: ' || sqlstate end;
      end;
      if v_pass = 1 then v_before := v_before || jsonb_build_object(r.u::text, v_said);
      else v_after := v_after || jsonb_build_object(r.u::text, v_said); end if;
    end loop;
  end loop;

  with t as (select b.key as u, b.value #>> '{}' as was, v_after ->> b.key as now_is from jsonb_each(v_before) b)
  select jsonb_build_object(
    'people', count(*),
    'made_by_both', count(*) filter (where was = 'made' and now_is = 'made'),
    'refused_by_both', count(*) filter (where was <> 'made' and now_is <> 'made'),
    'made_before_refused_now', count(*) filter (where was = 'made' and now_is <> 'made'),
    'refused_before_made_now', count(*) filter (where was <> 'made' and now_is = 'made'),
    'other_words', count(*) filter (where was like 'other%' or now_is like 'other%' or (was <> 'made' and now_is <> was)),
    'refused_before', (select coalesce(jsonb_object_agg(g.was, g.n), '{}'::jsonb) from (select was, count(*) as n from t where was <> 'made' group by 1) g),
    'refused_now', (select coalesce(jsonb_object_agg(g.now_is, g.n), '{}'::jsonb) from (select now_is, count(*) as n from t where now_is <> 'made' group by 1) g),
    'who', coalesce(jsonb_agg(jsonb_build_object('person', left(md5(u), 6), 'reason', now_is) order by left(md5(u), 6)) filter (where was = 'made' and now_is <> 'made'), '[]'::jsonb))
    into v_out from t;
  raise exception 'DRYRUN %', v_out;
end
$do$;
