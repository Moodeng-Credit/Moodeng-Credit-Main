-- DRY RUN of 20261231235500_sent_before_we_read. Changes nothing.
-- Paste the whole migration file at PASTE_THE_MIGRATION_HERE, then run this ONE statement (supabase db query --linked -f).
-- One approved borrower with no loan and no request is taken. Inside this transaction their papers are changed to made-up ones, they
-- send a request as the app does (their own sign-in), the paper is "read", and the 15-minute look runs. Each case is undone before the
-- next. The last line raises an error on purpose: everything is rolled back, nothing is sent, and the answers come back in the error text.
-- For each case: hold right after Send > hold after the read, what the server would have called, and what each side is told.
-- "others" must be {}: every open request of real people, before and after the migration and one full look.
do $do$
declare
  u uuid;
  v_out jsonb := '{}'::jsonb;
  r jsonb;
  c record;
  d uuid;
  v_loan uuid;
  v_due date;
  v_q0 bigint;
  v_before jsonb;
  v_after jsonb;
  v_flags jsonb;
begin
  set local lock_timeout = '3s';
  select coalesce(jsonb_object_agg(l.id::text, coalesce(l.on_hold_reason, 'board')), '{}') into v_before from public.loans l where l.loan_status = 'Requested' and l.funded_at is null;
  execute $mig$
PASTE_THE_MIGRATION_HERE
  $mig$;
  update public.telegram_bot_settings set value = 'on' where key = 'request_read_wait';
  -- As if it was day in Manila: at night nobody is told, the next morning they are.
  execute format('create or replace function app_private.proof_guard_daytime(%s) returns timestamptz language sql stable as %L',
                 pg_get_function_arguments('app_private.proof_guard_daytime(timestamptz)'::regprocedure), 'select $1');
  perform app_private.sync_proof_holds();
  select coalesce(jsonb_object_agg(l.id::text, coalesce(l.on_hold_reason, 'board')), '{}') into v_after from public.loans l where l.loan_status = 'Requested' and l.funded_at is null;
  v_out := jsonb_build_object('others', (select coalesce(jsonb_object_agg(k, (v_before ->> k) || ' > ' || coalesce(v_after ->> k, 'gone')), '{}') from jsonb_object_keys(v_before) k where v_before ->> k is distinct from v_after ->> k),
                              'open_requests', (select count(*) from jsonb_object_keys(v_before)));

  select x.id into u from public.users x
   where x.loan_access_status = 'approved' and x.market is distinct from 'ID' and not coalesce(x.is_test, false) and x.account_status = 'active' and x.cs >= 15
     and not coalesce(x.loan_requests_blocked, false)
     and not exists (select 1 from public.loans l where l.borrower_user_id = x.id and (l.loan_status = 'Requested' or (l.loan_status = 'Lent' and l.repayment_status is distinct from 'Paid')))
     and app_private.bet_gate_state(x.id) is null and app_private.request_decline_reasons(x.id) ->> 'hold' = 'false' and app_private.request_decline_reasons(x.id) -> 'reasons' = '[]'::jsonb
     and not app_private.papers_pass(x.id)
     and exists (select 1 from public.income_documents i where i.user_id = x.id)
   order by x.created_at limit 1;
  if u is null then raise exception 'DRYRUN nobody fits %', v_out; end if;

  for c in select * from (values
      -- name, papers rule, an older good paper, switch, sent by them, score, severity, bet pesos, question, then
      ('good',            'off', false, 'on',  true,  70, null,    null::int, false, null),
      ('weak',            'off', false, 'on',  true,  30, null,    null,      false, null),
      ('red flag',        'off', false, 'on',  true,  70, 'red',   null,      false, null),
      ('question',        'off', false, 'on',  true,  30, null,    null,      true,  null),
      ('small betting',   'off', false, 'on',  true,  70, 'amber', 500,       false, null),
      ('red betting',     'off', false, 'on',  true,  70, 'red',   500,       false, null),
      ('big betting',     'off', false, 'on',  true,  70, 'red',   5000,      false, null),
      ('weak, approved',  'off', false, 'on',  true,  30, null,    null,      false, 'approve'),
      ('weak, then good', 'off', false, 'on',  true,  30, null,    null,      false, 'again'),
      ('older good one',  'off', true,  'on',  true,  30, null,    null,      false, null),
      ('switch off',      'off', false, 'off', true,  70, null,    null,      false, null),
      ('put in by us',    'off', false, 'on',  false, 70, null,    null,      false, null),
      ('papers rule on',  'on',  false, 'on',  true,  70, null,    null,      false, null)
    ) t(name, rule, older, switch, mine, score, severity, php, question, later) loop
    begin
      r := '{}'::jsonb;
      update public.telegram_bot_settings set value = c.rule where key = 'papers_rule';
      update public.telegram_bot_settings set value = c.switch where key = 'request_read_wait';
      delete from public.proof_requests where user_id = u;
      update public.income_documents set decision = null, verdict = 'resend', created_at = now() - interval '40 days', questions = null where user_id = u;
      if c.older then
        update public.income_documents set decision = 'approved', verdict = 'looks_good', status = 'done', created_at = now() - interval '20 days'
         where id = (select i.id from public.income_documents i where i.user_id = u order by i.id limit 1);
      end if;
      insert into public.income_documents (user_id, files, status, error, read_retry_at, read_tries, created_at)
      values (u, '[]', 'failed', 'waits for Claude', now() + interval '1 hour', 0, now() - interval '20 minutes') returning id into d;
      insert into public.paper_sends (user_id, paper, doc_id) values (u, 'papers_history', d);

      if c.mine then perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', u::text, true); end if;
      r := r || jsonb_build_object('form_may_send', public.get_income_doc_requirement() -> 'hold_unread');
      v_loan := null;
      for v_due in select (now() at time zone 'Asia/Manila')::date + g from generate_series(8, 30) g loop
        begin
          if c.mine then set local role authenticated; end if;
          insert into public.loans (tracking_id, borrower_user_id, loan_amount, total_repayment_amount, reason, due_date, coin)
          values ('LOAN-' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint || '-dryrun1', u, 15, 16.5, 'Dry run: a rice cooker for the small food stall at our home', v_due, 'USDC');
          reset role;
          select l.id into v_loan from public.loans l where l.borrower_user_id = u and l.loan_status = 'Requested';
          exit;
        exception when others then reset role; r := r || jsonb_build_object('insert_error', sqlerrm); end;
      end loop;
      if v_loan is null then raise exception 'undo'; end if;
      r := r - 'insert_error' || jsonb_build_object('sent', (select coalesce(l.on_hold_reason, 'board') from public.loans l where l.id = v_loan),
             'wait', (select app_private.request_read_state(l) from public.loans l where l.id = v_loan),
             'team_line', app_private.stage_team_line(app_private.person_stage(u)),
             'whose', app_private.person_stage(u) ->> 'whose', 'card', public.my_request_status() - 'reason' - 'loan_id' - 'at' - 'on',
             'team_told', (select count(*) from app_private.requests_waiting() w where w.user_id = u));

      -- Claude's answer. The moment after the read (2 minutes) is over.
      v_flags := case when c.php is not null then jsonb_build_array(jsonb_build_object('code', 'gambling', 'severity', c.severity, 'detail', 'dry run', 'bet', jsonb_build_object('php', c.php, 'open', 0, 'names', '["Dry run bets"]'::jsonb)))
                      when c.severity is not null then jsonb_build_array(jsonb_build_object('code', 'dry_run', 'severity', c.severity, 'detail', 'dry run')) else '[]'::jsonb end;
      update public.income_documents set status = 'done', error = null, read_retry_at = null, doc_type = 'gcash_history', score = c.score, flags = v_flags,
             verdict = case when c.score >= 50 and c.severity is null then 'looks_good' else 'needs_review' end, analyzed_at = now() - interval '5 minutes',
             questions = case when c.question then '[{"id": "q1", "en": "Dry run: who sent you this?", "kind": "text"}]'::jsonb end
       where id = d;
      v_q0 := coalesce((select max(q.id) from net.http_request_queue q), 0);
      perform app_private.sync_proof_holds(u);
      if c.later = 'approve' then
        update app_private.request_read_waits set let_at = now() where loan_id = v_loan;
        perform app_private.sync_proof_holds(u);
      elsif c.later = 'again' then
        r := r || jsonb_build_object('between', (select coalesce(l.on_hold_reason, 'board') from public.loans l where l.id = v_loan));
        insert into public.income_documents (user_id, files, status, doc_type, score, verdict, flags, analyzed_at, created_at)
        values (u, '[]', 'done', 'gcash_history', 80, 'looks_good', '[]', now() - interval '4 minutes', now() - interval '6 minutes');
        perform app_private.sync_proof_holds(u);
      end if;
      r := r || jsonb_build_object('after', (select coalesce(l.on_hold_reason, 'board') from public.loans l where l.id = v_loan),
             'after_wait', (select app_private.request_read_state(l) from public.loans l where l.id = v_loan),
             'after_line', app_private.stage_team_line(app_private.person_stage(u)), 'after_whose', app_private.person_stage(u) ->> 'whose',
             'after_card', public.my_request_status() - 'reason' - 'loan_id' - 'at' - 'on', 'after_need', public.my_info_needed() -> 'income',
             'after_step', public.my_next_step() ->> 'step', 'after_items', public.my_next_step() -> 'items',
             'calls', (select coalesce(jsonb_agg(x.k order by x.id), '[]') from (select q.id, (select string_agg(kk, ',') from jsonb_object_keys(convert_from(q.body, 'utf8')::jsonb) kk) || ' ' || regexp_replace(q.url, '^.*/', '') as k
                         from net.http_request_queue q where q.id > v_q0) x));
      raise exception 'undo';
    exception when others then
      reset role;
      if sqlerrm <> 'undo' then r := r || jsonb_build_object('error', sqlerrm); end if;
      v_out := v_out || jsonb_build_object(c.name, r);
      perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
    end;
  end loop;
  raise exception 'DRYRUN %', jsonb_pretty(v_out);
end $do$;
