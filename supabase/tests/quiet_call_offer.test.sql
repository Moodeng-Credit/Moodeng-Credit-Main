-- The offer of a call to quiet people with most papers in (20261228030000_quiet_call_offer.sql). Run with quiet_call_offer.sh.
\if :{?stand_ins}
alter table public.pre_screenings add column graded_at timestamptz, add column team_decided_by text, add column team_decided_at timestamptz,
  add column book_nudges integer default 0, add column book_nudged_at timestamptz;
create table public.linked_account_alerts (user_id uuid, hold_at timestamptz, hold_released_at timestamptz);
alter table public.users add column checklist jsonb;
create function app_private.person_checklist(p uuid) returns jsonb language sql stable as $$ select u.checklist from public.users u where u.id = p $$;
\endif
\if :{?run_tests}
begin;
create function pg_temp.want(p_what text, p_is text, p_want text) returns void language plpgsql as $$
begin
  if p_is is distinct from p_want then raise exception '% : got %, wanted %', p_what, p_is, p_want; end if;
  raise notice 'ok %', p_what;
end $$;
create function pg_temp.list(p_missing text[], p_pay text default 'done', p_history text default 'missing', p_betting text default 'later') returns jsonb language sql as $$
  select jsonb_build_object('missing', to_jsonb(p_missing), 'lines', jsonb_build_array(jsonb_build_object('key', 'pay', 'state', p_pay),
    jsonb_build_object('key', 'history', 'state', p_history), jsonb_build_object('key', 'betting', 'state', p_betting))) $$;
create function pg_temp.person(p_name text, p_list jsonb) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.users (username, messenger_psid, messenger_verified_at, created_at, did_at, stage, checklist)
  values (p_name, p_name, now() - interval '20 days', now() - interval '20 days', now() - interval '13 hours', 'decision', p_list) returning id into v;
  insert into public.messenger_contacts (contact_id, last_seen_at) values (p_name, now() - interval '13 hours');
  insert into public.stuck_chats (user_id, read_to) values (v, now() - interval '13 hours');
  insert into public.pre_screenings (user_id, status, graded_at) values (v, 'sent', now() - interval '1 day');
  return v;
end $$;
create function pg_temp.ready(v uuid) returns text language sql as $$ select coalesce((select array_to_string(r.missing, '+') from public.quiet_call_ready(array[v]) r), 'no') $$;
create function pg_temp.claim(v uuid) returns uuid language sql as $$ select public.quiet_call_claim(v, q.act_at, 'answer', 'words') from public.quiet_rows(array[v]) q $$;

do $$
declare v uuid; w uuid; s uuid;
begin
  v := pg_temp.person('most', pg_temp.list(array['the bill']));
  perform pg_temp.want('switch off: nobody', pg_temp.ready(v), 'no');
  perform pg_temp.want('a dry look works with the switch off', (select count(*)::text from public.quiet_call_ready(array[v], true)), '1');
  perform pg_temp.want('switch off: no claim', pg_temp.claim(v)::text, null);
  insert into public.telegram_bot_settings values ('quiet_call_offer', 'on');
  perform pg_temp.want('most papers in', pg_temp.ready(v), 'the bill');

  perform pg_temp.want('history here, two missing', pg_temp.ready(pg_temp.person('two', pg_temp.list(array['payslips', 'the bill'], 'missing', 'done'))), 'payslips+the bill');
  perform pg_temp.want('three missing', pg_temp.ready(pg_temp.person('three', pg_temp.list(array['a', 'b', 'c']))), 'no');
  perform pg_temp.want('nothing missing: the team decides', pg_temp.ready(pg_temp.person('all', pg_temp.list('{}'))), 'no');
  perform pg_temp.want('no pay and no history', pg_temp.ready(pg_temp.person('none', pg_temp.list(array['a', 'b'], 'missing', 'missing'))), 'no');
  perform pg_temp.want('betting: a person looks first', pg_temp.ready(pg_temp.person('bets', pg_temp.list(array['the bill'], 'done', 'missing', 'person'))), 'no');
  perform pg_temp.want('no checklist', pg_temp.ready(pg_temp.person('nolist', null)), 'no');
  w := pg_temp.person('open', pg_temp.list(array['a'])); update public.pre_screenings set status = 'open' where user_id = w;
  perform pg_temp.want('interview not sent', pg_temp.ready(w), 'no');
  w := pg_temp.person('no', pg_temp.list(array['a'])); update public.pre_screenings set team_decision = 'not_fit' where user_id = w;
  perform pg_temp.want('we said no', pg_temp.ready(w), 'no');
  w := pg_temp.person('rejected', pg_temp.list(array['a'])); update public.users set loan_access_status = 'rejected' where id = w;
  perform pg_temp.want('rejected', pg_temp.ready(w), 'no');
  w := pg_temp.person('home', pg_temp.list(array['a'])); insert into public.linked_account_alerts values (w, now(), null);
  perform pg_temp.want('on hold for one home', pg_temp.ready(w), 'no');

  -- the message and the yes for a call, together
  s := pg_temp.claim(v);
  perform pg_temp.want('claimed', (s is not null)::text, 'true');
  perform pg_temp.want('a yes for a call, not by a person', (select team_decision || '/' || (team_decided_by ~* '^(ai|auto)\M')::text from public.pre_screenings where user_id = v), 'good/true');
  perform pg_temp.want('no loan access', (select loan_access_status from public.users where id = v), 'none');
  perform pg_temp.want('not twice', pg_temp.claim(v)::text, null);
  perform public.quiet_call_sent(s, array['Messenger']);
  perform pg_temp.want('no booking reminder that says "you passed"', (select book_nudges::text || (book_nudged_at is not null)::text from public.pre_screenings where user_id = v), '2true');
  perform pg_temp.want('kept on their page', (select step || cardinality(ways) from public.person_updates where user_id = v), 'call1');

  -- reached nobody: the yes is taken back
  w := pg_temp.person('unreached', pg_temp.list(array['a']));
  perform public.quiet_call_sent(pg_temp.claim(w), '{}');
  perform pg_temp.want('reached nobody', (select book_nudges::text || coalesce(team_decision, ' no yes') || coalesce(team_decided_by, '') from public.pre_screenings where user_id = w), '0 no yes');

  -- told 5 hours ago, or the team is in the chat: nothing, and no yes either
  w := pg_temp.person('told', pg_temp.list(array['a'])); insert into public.person_updates (user_id, step, body, ways, created_at) values (w, 'answer', 'x', '{Messenger}', now() - interval '5 hours');
  perform pg_temp.want('told 5 hours ago', pg_temp.claim(w)::text, null);
  update public.messenger_contacts set team_typed_at = now() - interval '1 hour' where contact_id = 'two';
  perform pg_temp.want('the team is in the chat', pg_temp.claim((select id from public.users where username = 'two'))::text, null);
  perform pg_temp.want('and no yes is written', (select count(*)::text from public.pre_screenings p join public.users u on u.id = p.user_id where u.username in ('told', 'two') and p.team_decision is not null), '0');
end $$;
rollback;
select 'all good';
\endif
