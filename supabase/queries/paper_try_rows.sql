-- WHAT SHE WOULD SEE. Takes one or more answers of the try door (kyc-cross-check {"paper_try": …}, _shared/paperTry.ts), puts them on a made-up
-- person, and reads every place that says something about that paper. Changes nothing: ONE transaction, undone at the end
-- (the last line raises an error on purpose, and the result is in its text).
--
-- HOW: put the input between the two $in$ marks, then run this ONE statement.
--   {"today": "2026-12-31",        the day of the papers (Manila). Another day than today: see THE CLOCK. Left out = today.
--    "paper": "papers_history",    the row to look at
--    "amount": 20, "reason": "groceries",   the loan request she is writing. Over $20 = two months of history are asked.
--    "name": "Maria Santos",
--    "hours_between": 2,           between two sends
--    "sends": [<"saved" of the first answer>, <"saved" of the next one>]}   in the order she sent them, exactly as the door gave them
--
-- WHAT COMES BACK, for "before anything" and after each send:
--   row          the row as the loan form gets it (my_papers_for): state, code, days, saw, window, want, ask. This is what the card is made from
--                (paperFault in src/lib/paperFaults.ts takes it as it is).
--   list         the same paper in the one list (still_needed): the days held and missing, which every ask of ours names.
--   row_done     the row is finished.
--   asks_open    questions on it that stop the request (paper_asks_open). Optional ones are in row.ask, not here.
--   request_stops_on   every paper of the list that stops the request now. Empty = it could go out, as far as papers go.
--   before_request     what we tell her about sending it (public.before_request).
--   link         for a proof link: its state (paper_link_state), its mark, and if the ask-again job would write (would_ask).
--   team_form    what the team's form says to asking for this paper now: MADE, or its words.
-- "called"        the calls of ours that would have gone out. None did.
--
-- NOBODY CAN BE REACHED: the person is made in here, app_private.proof_request_call is replaced first by one that only counts, and
-- whatever a trigger puts in the queue of net.http_post is undone with the rest before anything reads it.
-- THE CLOCK: with another "today", every database function these answers go through gets, inside this transaction, a copy of its own text with now()
-- and current_date moved. "clock" says by how many days, and how many functions. The door itself always reads on the real day.
do $do$
declare
  v_in jsonb := $in$
PASTE_THE_INPUT_HERE
$in$::jsonb;
  v_uid uuid := gen_random_uuid();
  v_admin uuid;
  v_real date := (now() at time zone 'Asia/Manila')::date;
  v_move int;
  v_now timestamptz;
  v_paper text := coalesce(v_in ->> 'paper', 'papers_history');
  v_amount numeric := coalesce((v_in ->> 'amount')::numeric, 20);
  v_reason text := coalesce(v_in ->> 'reason', 'groceries');
  v_gap interval := make_interval(mins => (coalesce((v_in ->> 'hours_between')::numeric, 2) * 60)::int);
  v_n int := jsonb_array_length(coalesce(v_in -> 'sends', '[]'));
  v_steps jsonb := '[]';
  v_moved int := 0;
  v_names text[];
  v_more text[];
  v_link uuid;
  v_at timestamptz;
  s jsonb;
  x jsonb;
  r record;
  v_row jsonb;
  v_list jsonb;
  v_papers jsonb;
  v_step jsonb;
  v_text text;
begin
  set local lock_timeout = '3s';
  if v_n = 0 then raise exception 'no sends: give the "saved" of at least one answer'; end if;
  v_move := coalesce((v_in ->> 'today')::date, v_real) - v_real;
  v_now := now() + make_interval(days => v_move);

  create temp table try_calls (key text, id uuid) on commit drop;
  execute $f$
    create or replace function app_private.proof_request_call(p_key text, p_id uuid) returns void
    language sql security definer set search_path = ''
    as $c$ insert into pg_temp.try_calls values (p_key, p_id) $c$
  $f$;
  -- One saved row into its table: the columns it has and the table has, empty ones left to the table.
  execute $f$
    create function pg_temp.put(p_table text, p_row jsonb) returns void language plpgsql as $c$
    declare v_cols text;
    begin
      select string_agg(quote_ident(a.attname), ', ') into v_cols from pg_attribute a
       where a.attrelid = ('public.' || p_table)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and jsonb_typeof(p_row -> a.attname) <> 'null';
      execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)', p_table, v_cols, v_cols, p_table) using p_row;
    end $c$
  $f$;

  -- THE CLOCK
  if v_move <> 0 then
    v_names := array['my_papers_for', 'still_needed', 'link_missing', 'paper_link_state', 'create_proof_request', 'before_request'];
    loop
      select array_agg(distinct c.name) into v_more
        from pg_proc p cross join lateral (select m[2] as name from regexp_matches(p.prosrc, '\m(app_private|public)\.(\w+)\s*\(', 'g') m) c
       where p.proname = any(v_names) and p.pronamespace in ('app_private'::regnamespace, 'public'::regnamespace)
         and c.name <> all(v_names) and exists (select 1 from pg_proc q where q.proname = c.name and q.pronamespace in ('app_private'::regnamespace, 'public'::regnamespace));
      exit when v_more is null;
      v_names := v_names || v_more;
    end loop;
    for r in select p.oid, pg_get_functiondef(p.oid) as def from pg_proc p join pg_language l on l.oid = p.prolang
              where p.proname = any(v_names) and p.pronamespace in ('app_private'::regnamespace, 'public'::regnamespace) and p.prokind = 'f' and l.lanname in ('sql', 'plpgsql')
                and pg_get_functiondef(p.oid) ~* '\m(now\s*\(\s*\)|current_date|current_timestamp|clock_timestamp\s*\(\s*\))' loop
      execute regexp_replace(regexp_replace(r.def, '\m(now\s*\(\s*\)|clock_timestamp\s*\(\s*\)|current_timestamp)', format('(\1 + interval ''%s days'')', v_move), 'gi'),
                             '\mcurrent_date\M', format('(current_date + (%s))', v_move), 'gi');
      v_moved := v_moved + 1;
    end loop;
  end if;

  -- THE PERSON, with the request she is writing
  select a.user_id into v_admin from public.admin_users a where a.active and a.role in ('owner', 'admin') order by a.user_id limit 1;
  insert into auth.users (id, email, created_at) values (v_uid, 'paper-try-' || left(v_uid::text, 8) || '@example.invalid', v_now - interval '20 days');
  if not exists (select 1 from public.users u where u.id = v_uid) then
    insert into public.users (id, email, username) values (v_uid, 'paper-try-' || left(v_uid::text, 8) || '@example.invalid', 'paper_try_' || left(v_uid::text, 8));
  end if;
  update public.users set display_name = coalesce(v_in ->> 'name', 'Maria Santos'), market = 'PH', loan_access_status = 'approved' where id = v_uid;
  perform pg_temp.put('loan_request_drafts', jsonb_build_object('user_id', v_uid, 'amount', v_amount, 'reason', v_reason, 'started_at', v_now, 'updated_at', v_now));

  for k in 0 .. v_n loop
    -- Everything sent so far, as of now: the newest 25 minutes ago (an ask of ours never comes sooner), the ones before it earlier.
    delete from public.paper_sends where user_id = v_uid;
    delete from public.income_documents where user_id = v_uid;
    delete from public.document_scans where user_id = v_uid;
    delete from public.proof_requests where user_id = v_uid;
    v_link := null;
    for j in 1 .. k loop
      s := v_in -> 'sends' -> (j - 1);
      v_at := v_now - interval '25 minutes' - (k - j) * v_gap;
      for x in select * from jsonb_array_elements(coalesce(s -> 'income_documents', '[]')) loop
        perform pg_temp.put('income_documents', x || jsonb_build_object('user_id', v_uid, 'created_at', v_at, 'loan_id', null) || case when jsonb_typeof(x -> 'questions') = 'array' then jsonb_build_object('questions_asked_at', v_at + interval '1 minute') else '{}' end);
      end loop;
      for x in select * from jsonb_array_elements(coalesce(s -> 'paper_sends', '[]')) loop
        perform pg_temp.put('paper_sends', (x - 'id') || jsonb_build_object('user_id', v_uid, 'created_at', v_at));
      end loop;
      for x in select * from jsonb_array_elements(coalesce(s -> 'proof_requests', '[]')) loop
        -- The same link again = the app asked for more, half way between the two sends.
        v_text := case when exists (select 1 from public.proof_requests q where q.id = (x ->> 'id')::uuid) then 'again' end;
        delete from public.proof_requests where id = (x ->> 'id')::uuid and user_id = v_uid;
        v_link := (x ->> 'id')::uuid;
        perform pg_temp.put('proof_requests', (x - '{reviewed_at,reviewed_by,review}'::text[]) || jsonb_build_object('user_id', v_uid, 'status', 'submitted', 'created_at', v_now - interval '10 days', 'sent_at', v_now - interval '10 days', 'submitted_at', v_at,
            'expires_at', v_now + interval '7 days')
          || case when jsonb_typeof(x -> 'ai_read') = 'object' then jsonb_build_object('ai_read', (x -> 'ai_read') || jsonb_build_object('at', v_at + interval '1 minute')) else '{}' end
          || case when jsonb_typeof(x -> 'ai_ask') = 'object' then jsonb_build_object('ai_ask', (x -> 'ai_ask') || jsonb_build_object('at', v_at + interval '1 minute')) else '{}' end
          || case when v_text = 'again' then jsonb_build_object('review', 'ask_again', 'reviewed_by', 'Papers ask again', 'reviewed_at', v_at - v_gap / 2, 'app_asks', 1) else '{}' end);
      end loop;
      for x in select * from jsonb_array_elements(coalesce(s -> 'document_scans', '[]')) loop
        perform pg_temp.put('document_scans', x || jsonb_build_object('user_id', v_uid, 'created_at', v_at + interval '1 minute'));
      end loop;
    end loop;

    -- WHAT EACH PLACE SAYS. As her:
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', v_uid::text, true);
    v_papers := public.my_papers_for(v_reason, v_amount);
    select p into v_row from jsonb_array_elements(case when jsonb_typeof(v_papers -> 'papers') = 'array' then v_papers -> 'papers' else '[]'::jsonb end) p where p ->> 'id' = v_paper limit 1;
    perform set_config('moodeng.ask_usd', v_amount::text, true);
    v_list := app_private.still_needed(v_uid);
    v_step := jsonb_build_object(
      'after', case when k = 0 then 'before anything' else 'send ' || k end,
      'row', case when v_papers -> 'on' = 'true' then v_row else v_papers end,
      'list', (select p from jsonb_array_elements(v_list -> 'papers') p where p ->> 'id' = v_paper limit 1),
      'row_done', coalesce(v_row ->> 'state' = 'done', false),
      'asks_open', app_private.paper_asks_open(coalesce(v_row, '{}')),
      'request_stops_on', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', p -> 'id', 'state', p -> 'state', 'code', p -> 'code', 'questions', nullif(app_private.paper_asks_open(p), 0)))), '[]')
                             from jsonb_array_elements(case when jsonb_typeof(v_papers -> 'papers') = 'array' then v_papers -> 'papers' else '[]'::jsonb end) p
                            where p ->> 'state' in ('missing', 'not_enough', 'reading') or p -> 'checking' = 'true' or app_private.paper_asks_open(p) > 0));
    begin
      v_step := v_step || jsonb_build_object('before_request', public.before_request(v_uid));
    exception when others then v_step := v_step || jsonb_build_object('before_request', 'could not be asked: ' || left(sqlerrm, 120));
    end;
    if v_link is not null then
      x := public.link_missing(v_link);
      v_step := v_step || jsonb_build_object('link', jsonb_build_object('state', app_private.paper_link_state(v_uid, v_paper) - 'sent', 'mark', x, 'would_ask', x ->> 'mark' = 'missing' and x -> 'skip' is distinct from 'true'::jsonb));
    end if;
    -- As the team, and undone at once: a link it makes must not be there for the next step.
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    begin
      perform public.create_proof_request(v_uid, jsonb_build_array(jsonb_build_object('id', v_paper, 'kind', 'proof', 'label', coalesce(v_row ->> 'label', v_paper))), null, false, null);
      raise exception using errcode = 'WK002', message = 'undo';
    exception
      when sqlstate 'WK002' then v_step := v_step || jsonb_build_object('team_form', 'MADE');
      when others then v_step := v_step || jsonb_build_object('team_form', left(sqlerrm, 200));
    end;
    perform set_config('moodeng.ask_usd', '', true);
    v_steps := v_steps || jsonb_build_array(v_step);
  end loop;

  raise exception 'DRYRUN %', jsonb_build_object('paper', v_paper, 'amount', v_amount, 'day', v_real + v_move, 'clock', jsonb_build_object('days', v_move, 'functions', v_moved),
    'called', (select coalesce(jsonb_agg(c.key), '[]') from pg_temp.try_calls c), 'steps', v_steps);
end $do$;
