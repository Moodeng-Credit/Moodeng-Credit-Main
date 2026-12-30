-- DRY RUN of 20261230064000_papers_rule_stops. Changes nothing.
-- Paste the whole migration file between the two $mig$ marks, then run this ONE statement.
-- 1. The one function that calls the server (app_private.proof_request_call) is replaced first, inside this transaction,
--    by one that only writes down what would have been called: nothing can be sent, not even for a moment.
-- 2. For every person with an open loan request the rule is run as it is now, its answer is written down, and that run
--    is undone. Then the migration is put in, the rule is run again for the same people, and that is undone too.
-- 3. The last line raises an error on purpose: the whole transaction is rolled back (the migration, the replaced
--    function, every row) and the comparison comes back in the error text.
do $do$
declare
  r record;
  v_pass int;
  v_one jsonb;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_changed jsonb := '[]'::jsonb;
  v_people int := 0;
begin
  create temp table dry_calls (key text, id uuid) on commit drop;
  execute $f$
    create or replace function app_private.proof_request_call(p_key text, p_id uuid) returns void
    language sql security definer set search_path = ''
    as $c$ insert into pg_temp.dry_calls values (p_key, p_id) $c$
  $f$;

  for v_pass in 1 .. 2 loop
    if v_pass = 2 then
      execute $mig$
PASTE_THE_MIGRATION_HERE
      $mig$;
    end if;
    for r in
      select distinct l.borrower_user_id as u
        from public.loans l
        join public.users u on u.id = l.borrower_user_id
       where l.loan_status = 'Requested' and l.lender_user_id is null and l.funded_at is null
         and not coalesce(l.is_test, false) and l.market is distinct from 'ID' and l.created_at > now() - interval '7 days'
         and not coalesce(u.is_test, false) and u.market is distinct from 'ID'
         and coalesce(u.loan_access_status::text, '') <> 'rejected'
         and not app_private.papers_pass(l.borrower_user_id)
       order by 1
       limit 60
    loop
      begin
        perform app_private.papers_ask(r.u, app_private.papers_reasons(r.u), null);
        select jsonb_build_object(
                 -- what would have gone to the server: "proof_request_send" = a message to them, "papers_waiting" = a post to the team
                 'calls', (select coalesce(jsonb_agg(c.key), '[]'::jsonb) from pg_temp.dry_calls c),
                 -- their newest link after the run
                 'link', (select jsonb_build_object('by', q.created_by, 'status', q.status,
                                   'rows', (select jsonb_agg(concat_ws(' ', i ->> 'id', case when i ->> 'waiting' = 'true' then 'waits' end,
                                                                         'later:' || (i ->> 'later'), case when i ? 'enough' then 'asked-3-times' end,
                                                                         case when i ->> 'hint' ~ '^We (already )?have your payslip' then 'payslip-words' end))
                                              from jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) i))
                            from public.proof_requests q where q.user_id = r.u
                           order by coalesce(q.sent_at, q.created_at) desc, q.created_at desc limit 1))
          into v_one;
        -- undo this person's run
        raise exception 'undo' using errcode = 'DRY01';
      exception when sqlstate 'DRY01' then null;
      end;
      if v_pass = 1 then
        v_before := v_before || jsonb_build_object(r.u::text, v_one);
        v_people := v_people + 1;
      else
        v_after := v_after || jsonb_build_object(r.u::text, v_one);
      end if;
    end loop;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
           'person', left(md5(k.key), 6),
           'before', k.value, 'after', v_after -> k.key,
           'not_now', app_private.papers_ask_wait(k.key::uuid)) order by k.key), '[]'::jsonb)
    into v_changed
    from jsonb_each(v_before) k
   where k.value is distinct from (v_after -> k.key);

  raise exception 'DRYRUN %', jsonb_build_object(
    'people', v_people,
    'changed', jsonb_array_length(v_changed),
    'messages_before', (select count(*) from jsonb_each(v_before) k where k.value -> 'calls' ? 'proof_request_send'),
    'messages_after', (select count(*) from jsonb_each(v_after) k where k.value -> 'calls' ? 'proof_request_send'),
    'who', v_changed);
end
$do$;
