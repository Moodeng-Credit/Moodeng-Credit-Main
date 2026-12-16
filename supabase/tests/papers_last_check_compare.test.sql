-- What goes to the borrower, before and after 20261216170000_papers_last_check, side by side. Run by
--   supabase/tests/papers_last_check.sh compare
-- which loads this file into three databases: "old" (what is live before it), "new" (with it) and "release" (live before it,
-- and the migration in the middle of the 48 hours), and then compares their logs (-v verdict=1). Everyone here is made up.
-- One person per situation, all in one run: the things they and the team do happen at their hour, the sweep runs every 15
-- minutes, and after each step every moment in the database is moved 15 minutes back, so that now() is true for every
-- function. The edge function's part is played here: a link that was sent gets its sent_at, a last reminder is delivered.
\set ON_ERROR_STOP 1
set timezone = 'Asia/Manila';
\if :{?verdict}
-- 3) The verdict -----------------------------------------------------------------------------------------------------------
create temp table diff as
-- A reminder is one message for a person, whichever of their requests it names; a removal is of one request.
with l as (select l.*, case when action = 'remove' then loan end as one from sim.log l where action in ('remind', 'last_call', 'remove', 'remind_funded')),
     n as (select l.*, row_number() over (partition by db, run, s, one, action order by step) as i from l where db <> 'old'),
     o as (select l.*, row_number() over (partition by run, s, one, action order by step) as i from l where db = 'old')
select n.*, (select o.step from o where (o.run, o.s, coalesce(o.one, '-'), o.action, o.i) = (n.run, n.s, coalesce(n.one, '-'), n.action, n.i)) as old_step from n;
-- (The one reminder after funding, with two funded loans: live picks one of them by chance, twice in a sweep, and waits for the
-- next sweep when the two picks differ. That quarter of an hour is not a difference.)
delete from diff where old_step <= step + (action = 'remind_funded')::int;
alter table diff add column why text;
update diff d set why = case
  when exists (select 1 from sim.events e where e.s = d.s and e.what = 'decline' and e.at * 4 <= d.step) then '1 a person declined a paper: full hours from then'
  when d.loan = 'B' and exists (select 1 from sim.events e where e.s = d.s and e.what = 'fund_anyway' and e.at * 4 <= d.step) then '2 loan B, after "Fund anyway" on loan A'
  when exists (select 1 from sim.events e where e.s = d.s and e.what = 'happened' and e.a = 'bill' and e.at * 4 <= d.step) then '3 "A bill that can''t wait": the bill is asked'
  when exists (select 1 from sim.events e where e.s = d.s and e.what = 'lift' and e.at * 4 <= d.step) then '4 held for a call, then parked by the guard: full hours from then' end;
-- What new does on its own: never after something came in, always the full hours, only a request the guard holds.
create temp table acts as
select l.*, (select max(e.at * 4) from sim.events e where e.s = l.s and e.at * 4 <= l.step and e.what in ('loan', 'team', 'ask_again', 'decline', 'happened', 'lift', 'fund')) as asked,
  (select max(e.at * 4 + e.id / 1e6) from sim.events e where e.s = l.s and e.at * 4 <= l.step and e.what in ('loan', 'team', 'ask_again', 'decline', 'happened', 'lift', 'fund')) as asked_id,
  (select max(e.at * 4 + e.id / 1e6) from sim.events e where e.s = l.s and e.at * 4 <= l.step and e.what in ('paper', 'doc', 'web', 'chat', 'stmt', 'pdf', 'card', 'send', 'approve')
     and not exists (select 1 from sim.log x where (x.db, x.run, x.s, x.step) = (l.db, l.run, l.s, e.at * 4) and x.action like 'error ' || e.what || '%')) as sent_id   -- not a send on a link that is not there
from sim.log l where db = 'new' and action in ('remind', 'last_call', 'remove', 'remind_funded');
create temp table bad (what text, db text, run text, s int, loan text, action text, step numeric, old_step numeric);
insert into bad select 'not in old, or earlier than in old', db, run, s, loan, action, step, old_step from diff where why is null;
insert into bad select 'something came in since the last ask', db, run, s, loan, action, step, null from acts where sent_id > asked_id and action <> 'remind_funded';
insert into bad select 'removed before the full 24 hours', db, run, s, loan, action, step, null from acts where action = 'remove' and step - asked < 96;
insert into bad select 'removed without a reminder and a last reminder 3 h before', db, run, s, loan, action, step, null from acts r where action = 'remove'
  and not (exists (select 1 from acts x where (x.run, x.s) = (r.run, r.s) and x.action = 'remind' and x.step between r.asked and r.step)
       and exists (select 1 from acts x where (x.run, x.s) = (r.run, r.s) and x.action = 'last_call' and x.step between r.asked and r.step - 12));
insert into bad select 'a request the guard does not hold', db, run, s, loan, action, step, null from acts where action <> 'remind_funded' and held is distinct from 'awaiting_proof';
-- Someone who sends nothing, and nobody says no: exactly as before.
insert into bad select 'ignored the ask: not as in old', coalesce(a.db, b.want), coalesce(a.run, b.run), coalesce(a.s, b.s), coalesce(a.loan, b.loan), coalesce(a.action, b.action), a.step, b.step
  from (select l.* from sim.log l join sim.people p using (s) where db <> 'old' and 'ignored' = any(p.tags)) a
  full join (select l.*, x.db as want from sim.log l join sim.people p using (s) cross join (values ('new'), ('release')) x(db) where l.db = 'old' and 'ignored' = any(p.tags)
             and exists (select 1 from sim.log z where z.db = x.db)) b
    on (a.db, a.run, a.s, case when a.action = 'remove' then a.loan else '-' end, a.action, a.step) = (b.want, b.run, b.s, case when b.action = 'remove' then b.loan else '-' end, b.action, b.step) where a.db is null or b.db is null;
-- (With the papers rule off there is no link to "Ask again" on: the same refusal in all of them.)
insert into bad select 'an error', db, run, s, loan, left(action, 120), step, null from sim.log e where action like 'error%'
  and exists (select 1 from sim.log z where z.run = e.run and not exists (select 1 from sim.log o where (o.db, o.run, o.s, o.action, o.step) = (z.db, e.run, e.s, e.action, e.step)));
select 'sweeps: ' || count(distinct (db, run)) || ' runs of 48 hours, ' || (select count(*) from sim.people) || ' situations' from sim.log;
select 'to borrowers, ' || action || ': ' || string_agg(db || ' ' || n, ', ' order by db desc) from (select db, action, count(*) as n from sim.log where action in ('remind', 'last_call', 'remove', 'remind_funded', 'ask') group by 1, 2) x group by action order by action;
select distinct on (p.s) 'asked more often than in old: ' || p.name || ' (' || x.o || ' -> ' || x.n || ')' from (
  select s, run, count(*) filter (where db = 'new') as n, count(*) filter (where db = 'old') as o from sim.log where action = 'ask' group by 1, 2) x join sim.people p using (s) where x.n > x.o order by p.s;
select 'on purpose, ' || why || ': ' || count(*) || ' messages or removals, ' || count(distinct s) || ' situations' from diff where why is not null group by why order by why;
select '  ' || left(why, 1) || ') ' || p.name || ': ' || string_agg(distinct d.action || coalesce(' ' || nullif(d.loan, 'A'), ''), ', ') from diff d join sim.people p using (s) where why is not null group by why, p.s, p.name order by why, p.s;
select 'not removed any more, ' || why || ': ' || count(distinct (s, loan)) from (
  select o.s, o.loan, coalesce('after ' || (select string_agg(distinct e.what, '+' order by e.what) from sim.events e where e.s = o.s and e.at * 4 <= o.step
    and e.what in ('paper', 'doc', 'web', 'chat', 'stmt', 'pdf', 'card', 'send', 'approve', 'ask_again', 'decline', 'landing', 'hold', 'lift', 'happened', 'fund_anyway', 'read', 'loan') and not (e.what = 'loan' and e.a = 'A')), 'NOTHING') as why
  from sim.log o where o.db = 'old' and o.action = 'remove' and not exists (select 1 from sim.log n where (n.db, n.run, n.s, n.loan, n.action) = ('new', o.run, o.s, o.loan, 'remove'))) x group by why order by count(*) desc, why limit 40;
insert into bad select 'not removed any more, and nothing explains it', 'new', o.run, o.s, o.loan, o.action, o.step, null from sim.log o join sim.people p using (s)
  where o.db = 'old' and o.action = 'remove' and 'ignored' = any(p.tags) and not exists (select 1 from sim.log n where (n.db, n.run, n.s, n.loan, n.action) = ('new', o.run, o.s, o.loan, 'remove'));
select 'FAIL ' || b.what || ': ' || b.db || ' ' || b.run || ' #' || b.s || ' ' || p.name || ' loan ' || coalesce(b.loan, '-') || ' ' || b.action || ' at ' || coalesce((b.step / 4)::float8::text, '-') || ' h, old ' || coalesce((b.old_step / 4)::float8::text, '-')
  from bad b left join sim.people p using (s) order by b.what, b.s, b.step limit 60;
select case when count(*) = 0 then 'ok' else 'FAIL' end || ': ' || count(*) || ' differences that are not on the list' from bad;
\else

-- 1) The people, and what happens to them -----------------------------------------------------------------------------------
create schema sim;
create table sim.people (s int primary key, name text, tags text[], stamped boolean not null default true);
create table sim.events (id int generated always as identity primary key, s int, at numeric, what text, a text, b jsonb not null default '{}');
create table sim.log (db text, run text, s int, loan text, action text, step numeric, held text);
create table sim.now (off interval, start interval, last timestamptz);
create table sim.gone (id uuid, held text);
-- Both databases take the same situations: the two columns that only the migration makes.
alter table public.evidence_card_attempts add column if not exists failed boolean not null default false;
alter table public.proof_requests add column if not exists funded_anyway_before uuid[] not null default '{}';

-- A new paper waits for its read, as live (the stand-in table says "done").
alter table public.income_documents alter column status set default 'pending';
-- One person: 'hour what a {json}' per line.
create function sim.add(p_name text, p_lines text, p_tags text[] default '{}', p_stamped boolean default true) returns void language plpgsql as $$
declare v int; m text[]; l text;
begin
  insert into sim.people select coalesce(max(s), 0) + 1, p_name, p_tags, p_stamped from sim.people returning s into v;
  foreach l in array string_to_array(p_lines, ';') loop
    m := regexp_match(trim(l), '^([0-9.]+) +([a-z_]+) *([^ {]*) *({.*})?$');
    if m is null then raise exception 'cannot read "%" of %', l, p_name; end if;
    insert into sim.events (s, at, what, a, b) values (v, m[1]::numeric, m[2], nullif(m[3], ''), coalesce(m[4], '{}')::jsonb);
  end loop;
end $$;
\set good '{"metrics":{"pay_month":{"status":"full"}},"verdict":"looks_good"}'
\set team '{"items":[{"id":"cf_bank","kind":"proof","label":"GCash history"},{"id":"cf_payslips","kind":"proof","label":"Payslips"}]}'
\set quest '{"items":[{"id":"q_1","kind":"question","label":"Who is your boss?"}]}'
\set work '{"items":[{"id":"p_1","kind":"proof","label":"Work ID"}]}'
\set mixed '{"items":[{"id":"cf_bank","kind":"proof","label":"GCash"},{"id":"p_1","kind":"proof","label":"Work ID"}]}'
\set bills '{"items":[{"id":"cf_bills","kind":"proof","label":"The bill"},{"id":"q_1","kind":"question","label":"Who is your boss?"}]}'

-- 1a) The first review's situations (s1 to s7)
select sim.add(n, l) from (values
  ('s1 A history only, then silence', '0 loan A; 5 paper papers_history {"type":"gcash_history","verdict":"looks_good"}'),
  ('s1 B everything as photos in Messenger', '0 loan A; 22 chat image; 22 chat image; 22 chat image'),
  ('s1 C both on /documents, the COE waits', '0 loan A; 21 doc gcash_history {"verdict":"looks_good"}; 21 doc coe {"verdict":"needs_review"}'),
  ('s1 D team link, all with the team, the COE declined', '0 team - ' || :'team' || '; 0 loan A; 10 paper papers_history {"type":"gcash_history","verdict":"looks_good"}; 10 paper papers_payslips {"type":"coe","verdict":"needs_review"}; 20 decline'),
  ('s2 E the bill read hangs, then fails', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0 card bill; 0.25 loan A {"reason":"pay my rent"}; 0.5 card_read bill {"failed":true}'),
  ('s2 F a failed bill, then a good one', '0 paper papers_history {"type":"gcash_history"}; 0 card bill {"failed":true}; 0.25 loan A {"reason":"pay my rent"}; 6 card bill {"readable":true}; 6 bill_saved'),
  ('s2 G funded anyway, then funded', '0 loan A; 5 fund_anyway A; 6 fund A'),
  ('s2 H funded anyway, B asks, then A is funded', '0 loan A; 21 fund_anyway A; 22 loan B; 24 fund A'),
  ('s4 I "Emergency" and a bill, saved late', '0 loan A {"reason":"Emergency"}; 18 happened bill; 10 paper papers_history {"type":"gcash_history"}; 10 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}'),
  ('s4 J the payday read says not landed, all else in', '0 loan A; 5 paper papers_history {"type":"gcash_history"}; 5 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 8 landing not_landed'),
  ('s4 K sent on the link, asked again', '0 loan A; 2 send rule; 15 ask_again'),
  ('s5 L on our own waiting link, the COE declined', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"coe","verdict":"needs_review"}; 0.25 loan A; 12 decline'),
  ('s5 N a bill with no file, then a bad photo', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0 card bill {"failed":true}; 0.25 loan A {"reason":"pay my rent"}; 3 card bill {"readable":false}'),
  ('s6 I2 "Emergency" and a bill, payslips never sent', '0 loan A {"reason":"Emergency"}; 10 paper papers_history {"type":"gcash_history"}; 18 happened bill'),
  ('s6 P a failed bill, asked again', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0 card bill {"failed":true}; 0.25 loan A {"reason":"pay my rent"}; 10 ask_again'),
  ('s6 P ... and a photo in Messenger', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0 card bill {"failed":true}; 0.25 loan A {"reason":"pay my rent"}; 10 ask_again; 11 chat image'),
  ('s6 Q a payslip on /documents whose read failed', '0 loan A; 12 paper papers_history {"type":"gcash_history"}; 12 doc - {"status":"failed","verdict":"needs_review"}'),
  ('s7 sent late in the evening', '0 loan A; 14.5 paper papers_history {"type":"gcash_history"}')) v(n, l);
-- 1b) The second review's (t1 to t9)
select sim.add(n, l) from (values
  ('t1 D1 A funded anyway on a team question, B after it', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0 team - ' || :'quest' || '; 1 loan A; 2 fund_anyway A; 3 fund A; 12 loan B'),
  ('t1 D1b the same with a pass', '0 team - ' || :'team' || '; 1 loan A; 2 fund_anyway A; 3 fund A; 11 pass; 12 loan B'),
  ('t1 D1c the same, papers link', '0 team - ' || :'team' || '; 1 loan A; 2 fund_anyway A; 3 fund A; 12 loan B'),
  ('t2 3a a COE on /documents approved', '0 loan A; 1 paper papers_history {"type":"gcash_history"}; 2 doc coe {"verdict":"needs_review"}; 9 approve'),
  ('t2 3b a COE on the form approved', '0 loan A; 1 paper papers_history {"type":"gcash_history"}; 2 paper papers_payslips {"type":"coe","verdict":"needs_review"}; 9 approve'),
  ('t2 3c a history of 25 days approved', '0 loan A; 1 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 2 doc gcash_history {"days":25,"verdict":"looks_good"}; 9 approve'),
  ('t2 4 an older team link sent while the rule''s is newest', '0 team - ' || :'team' || '; 0.25 rule_link; 0.5 loan A; 23 send team'),
  ('t2 4b an older team link sent while another team link is newest', '0 team - ' || :'team' || '; 0.25 team George ' || :'mixed' || '; 0.5 loan A; 23 send Emma'),
  ('t2 5 the statement step of a request', '0 loan A; 1 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 23 stmt loan_request {"status":"pending"}'),
  ('t2 5 ... alone', '0 loan A; 23 stmt loan_request {"status":"alternative"}'),
  ('t2 6a the prescription failed, then a plain bill', '0 paper papers_history {"type":"gcash_history"}; 0 loan A {"reason":"medicine for my mother"}; 10 card bill-med {"failed":true}; 11 card bill {"readable":true}'),
  ('t9 6c a prescription as a plain bill', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0.25 loan A {"reason":"medicine for my mother"}; 3 card bill {"readable":true}'),
  ('t3 4c the rule''s link sent while a newer team link asks more', '0 loan A; 10 team - ' || :'work' || '; 29 send rule'),
  ('t3 7 a team link with the bill and a question, the bill in', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0 team - ' || :'bills' || '; 0.25 loan A {"reason":"pay my electric bill"}; 5 card bill {"readable":true}; 5 bill_saved'),
  ('t3 8a a payslip being read when the team asks again', '0 team - ' || :'team' || '; 0 loan A; 4 paper papers_history {"type":"gcash_history"}; 4.75 doc payslip {"status":"processing"}; 5 ask_again; 5.25 read looks_good {"metrics":{"pay_month":{"status":"full"}}}'),
  ('t3 8b sent before the team''s ask, approved after it', '0 paper papers_history {"type":"gcash_history"}; 1 doc payslip {"verdict":"needs_review"}; 2 team - {"items":[{"id":"cf_payslips","kind":"proof","label":"Payslips"}]}; 2 loan A; 11 approve'),
  ('t3 M one batch in Messenger, read as one paper', '0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0.25 loan A {"reason":"pay my electric bill"}; 2 chat image; 2 chat image; 2 doc gcash_history {"verdict":"looks_good","note":"Sent on Messenger"}'),
  ('t3 V the history as a video in Messenger', '0 loan A; 22 chat video {"skipped":"video_not_stored"}'),
  ('t3 R a rent photo we failed to read', '0 loan A; 22 card rent {"failed":true}'),
  ('t5 two requests, A funded anyway', '0 loan A; 8 loan B {"reason":"pay my electric bill"}; 10 fund_anyway A'),
  ('t5 A funded anyway and funded, B asks', '0 loan A; 2 fund_anyway A; 3 fund A; 12 loan B'),
  ('t5 B waits already when A is funded (a team question)', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0 team - ' || :'quest' || '; 1 loan A; 2 loan B; 10 fund_anyway A; 11 fund A'),
  ('t6 a COE the numbers do not agree with, approved', '0 loan A; 1 paper papers_history {"type":"gcash_history"}; 2 doc coe {"verdict":"needs_review","metrics":{"pay_papers":[{"kind":"coe","amount":20000,"agreed":false,"name_matches":true}]}}; 9 approve'),
  ('t7 3d a short history on the form, approved', '0 loan A; 1 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 2 paper papers_history {"type":"gcash_history","days":25,"verdict":"needs_review"}; 9 approve'),
  ('t7 3e a remittance on /documents, approved', '0 loan A; 1 paper papers_history {"type":"gcash_history"}; 2 doc remittance {"verdict":"looks_good"}; 9 approve'),
  ('t7 C an odd paper declined', '0 loan A; 1 paper papers_history {"type":"gcash_history"}; 2 doc other {"verdict":"needs_review"}; 20 decline'),
  ('t7 C nothing sent, asked again', '0 loan A; 22 ask_again'),
  ('t8 one upload holds the history and both payslips', '0 loan A; 2 doc gcash_history {"verdict":"looks_good","days":60}')) v(n, l);

-- 1c) The mix. Every way in, at three moments, on each kind of link.
create temp table ways (w text, ev text);
insert into ways values
  ('a history on the form', 'paper papers_history {"type":"gcash_history","verdict":"looks_good"}'), ('a blurry history', 'paper papers_history {"type":"gcash_history","verdict":"resend","resend_reason":"blurry"}'),
  ('half a payslip month', 'paper papers_payslips {"type":"payslip","verdict":"looks_good","metrics":{"pay_month":{"status":"part"}}}'), ('a COE on /documents', 'doc coe {"verdict":"needs_review"}'),
  ('a paper not read yet', 'doc - {"status":"pending"}'), ('the website link, for the history', 'web papers_history'), ('the website link, any paper', 'web'), ('an odd paper sent back', 'doc other {"verdict":"resend"}'), ('a photo in Messenger', 'chat image'), ('a photo the sorter left out', 'chat image {"skipped":"not_relevant"}'),
  ('a file in Messenger', 'chat file'), ('a video in Messenger', 'chat video {"skipped":"video_not_stored"}'), ('the statement step', 'stmt loan_request {"status":"complete"}'), ('a history on its own', 'stmt history {"status":"partial"}'),
  ('a PDF password', 'pdf typed'), ('a bill photo', 'card bill {"readable":true}'), ('a bill photo nobody can read', 'card bill {"readable":false}'), ('a GScore we failed to read', 'card gscore {"failed":true}'), ('a rent photo', 'card rent {"readable":true}');
create temp table kinds (k text, ev text);
insert into kinds values ('the rule''s link', '0 loan A'), ('a team link', '0 team - ' || :'team' || '; 0.25 loan A'), ('a team question', '0 team - ' || :'work' || '; 0.25 loan A'),
  ('both links', '0 loan A; 1 team - ' || :'mixed'), ('two requests', '0 loan A; 3 loan B {"reason":"pay my rent"}');
select count(sim.add(w || ' at ' || t || ' h, ' || k, k.ev || '; ' || t || ' ' || w.ev)) from ways w cross join kinds k cross join (values (2), (21.5), (23.75)) t(t);
-- Nothing is sent: the guard does its work, at the same minute as before.
select count(sim.add('silence, ' || k || ' ' || x.n, k.ev || x.ev, '{ignored}', x.ok)) from kinds k cross join (values ('', '', true), ('(the message did not go out)', '', false), ('(asked for one more day)', '; 13 team - ' || :'quest', true)) x(n, ev, ok)
  where not (k.k = 'two requests' and x.n <> '');
-- Something, then the team decides; then silence or one more send.
select count(sim.add(w.w || ', ' || d.n || ', ' || k.k || ', then ' || z.n, k.ev || '; 3 ' || w.ev || d.ev || z.ev)) from ways w cross join kinds k
  cross join (values ('declined', '; 12 decline'), ('approved', '; 12 approve'), ('approved by itself', '; 12 auto_approve'), ('asked again', '; 12 ask_again'), ('asked again after it was sent on the link', '; 5 send -; 12 ask_again')) d(n, ev)
  cross join (values ('silence', ''), ('one more photo', '; 25 chat image')) z(n, ev)
  where w.w in ('half a payslip month', 'a COE on /documents', 'a photo in Messenger', 'a bill photo') and k.k <> 'a team question' and (w.ev like 'paper%' or w.ev like 'doc%' or d.n like 'asked again%');
-- Declined or asked again while another one still waits for us.
select sim.add(n, l) from (values
  ('a COE declined, a remittance waits', '0 loan A; 2 doc remittance {"verdict":"needs_review"}; 3 doc coe {"verdict":"needs_review"}; 12 decline'),
  ('a COE declined, a photo in Messenger waits', '0 loan A; 2 chat image; 3 doc coe {"verdict":"needs_review"}; 12 decline'),
  ('a COE declined, a failed bill waits', '0 loan A {"reason":"pay my rent"}; 2 card bill {"failed":true}; 3 paper papers_payslips {"type":"coe","verdict":"needs_review"}; 12 decline'),
  ('a COE declined, an older link was sent', '0 team - ' || :'team' || '; 0.25 rule_link; 0.5 loan A; 2 send team; 3 doc coe {"verdict":"needs_review"}; 12 decline'),
  ('an old paper declined, the history just came in Messenger', '0 doc other {"verdict":"needs_review"}; 1 loan A; 10 chat image; 12 decline'),
  ('declined, sent again, declined again', '0 loan A; 2 paper papers_payslips {"type":"coe","verdict":"needs_review"}; 5 decline; 8 paper papers_payslips {"type":"coe","verdict":"needs_review"}; 12 decline'),
  ('the website link, sent back by the AI', '0 loan A; 3 web papers_payslips; 3.25 read resend'),
  ('the website link, looks good, then silence', '0 loan A; 3 web papers_payslips; 3.25 read looks_good {"metrics":{"pay_month":{"status":"full"}}}'),
  ('the website link, then a person declined it', '0 loan A; 3 web papers_payslips; 3.25 read needs_review; 12 decline'),
  ('the website link, then asked again, then once more', '0 loan A; 3 web papers_payslips; 3.25 read needs_review; 12 ask_again; 30 web papers_payslips'),
  ('the website link before the request, not enough', '0 paper papers_history {"type":"gcash_history"}; 0 web papers_payslips; 0.25 loan A; 3 read resend'),
  ('a Messenger paper declined', '0 loan A; 3 chat image; 3 doc coe {"verdict":"needs_review","note":"Sent on Messenger"}; 12 decline'),
  ('our waiting link, the payslip is not enough', '0 paper papers_history {"type":"gcash_history"}; 0 doc payslip {"status":"processing"}; 0.25 loan A; 3 read resend'),
  ('our waiting link, two requests, then not enough', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"status":"processing"}; 0.25 loan A; 2 loan B; 3 read resend'),
  ('our waiting link, not enough, then one more request', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"status":"processing"}; 0.25 loan A; 3 read resend; 5 loan B'),
  ('a bill that cannot wait, its photo was read too late', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0 card bill; 0 loan A {"reason":"Emergency"}; 0.25 happened bill; 0.5 card_read bill {"readable":false}'),
  ('a bill that cannot wait, on the board', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0 loan A {"reason":"Emergency"}; 0.25 happened bill'),
  ('a bill that cannot wait, parked 18 h, nothing sent', '0 loan A {"reason":"Emergency"}; 18 happened bill'),
  ('the payday read says not landed, on the board', '0 paper papers_history {"type":"gcash_history"}; 0 paper papers_payslips {"type":"payslip","metrics":{"pay_month":{"status":"full"}}}; 0 loan A; 2 landing not_landed'),
  ('the payday read says not landed, parked, nothing sent', '0 loan A; 2 landing not_landed'),
  ('paid in cash', '0 loan A; 0 landing not_landed; 5 cash'),
  ('the reason changes while it waits', '0 loan A; 10 edit A {"reason":"pay my rent"}'),
  ('held for a call, asked, then free again', '0 loan A; 1 hold A; 25 lift A'),
  ('held for a call from the start', '0 loan A {"hold":"no_show"}; 20 lift A'),
  ('a team link while held for a call', '0 loan A {"hold":"no_show"}; 1 team - ' || :'work' || '; 26 lift A'),
  ('a pass while it waits', '0 loan A; 10 pass'),
  ('a link that runs out', '0 loan A; 0.25 runs_out; 5 paper papers_history {"type":"gcash_history"}'),
  ('looks good on the team link, papers still missing', '0 loan A; 1 team - ' || :'work' || '; 3 send Emma; 6 ok Emma'),
  ('looks good on the older link, the newest is not answered', '0 team - ' || :'work' || '; 0.5 send Emma; 1 team George ' || :'team' || '; 1 loan A; 6 ok Emma'),
  ('funded anyway after the last reminder', '0 loan A; 21 fund_anyway A'),
  ('funded anyway, B parked before A is funded', '0 loan A; 2 loan B; 10 fund_anyway A; 12 fund A'),
  ('funded anyway twice', '0 loan A; 2 loan B; 5 fund_anyway A; 6 fund_anyway B; 9 fund A; 10 fund B'),
  ('funded with no "Fund anyway"', '0 loan A; 2 fund A'),
  ('funded with no "Fund anyway", then one paper', '0 loan A; 2 fund A; 5 paper papers_history {"type":"gcash_history"}'),
  ('funded with no "Fund anyway", then B', '0 loan A; 2 fund A; 5 loan B')) v(n, l);
select count(sim.add('A funded anyway, B ' || b || ' h later, ' || k.k || ', ' || coalesce(w.w, 'silence'), k.ev || '; 2 fund_anyway A; 4 fund A; ' || (4 + b) || ' loan B' || coalesce('; ' || (6 + b) || ' ' || w.ev, '')))
  from kinds k cross join (values (1), (10)) t(b) left join ways w on w.w in ('a history on the form', 'a photo in Messenger', 'a video in Messenger') where k.k <> 'two requests';
select count(sim.add('A funded anyway, B 5 h later, silence, ' || k.k, k.ev || '; 2 fund_anyway A; 4 fund A; 9 loan B')) from kinds k where k.k <> 'two requests';
\if :{?only}
delete from sim.events where s not in (select s from sim.people where name ~ :'only');
delete from sim.people where name !~ :'only';
\endif

-- 2) Their 48 hours ----------------------------------------------------------------------------------------------------------
create function sim.u(p_s int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0001-' || lpad(p_s::text, 12, '0'))::uuid $$;
create function sim.l(p_s int, p_loan text) returns uuid language sql immutable as $$ select ('00000000-0000-0000-000' || case p_loan when 'A' then '2' else '3' end || '-' || lpad(p_s::text, 12, '0'))::uuid $$;
insert into public.users (id) select sim.u(s) from sim.people;
insert into auth.users (id) select sim.u(s) from sim.people;
insert into public.admin_users (user_id, display_name, active) values (sim.u(0), 'Emma', true);
-- Which of their links: the rule's, a team member's, or the newest.
create function sim.link(p_s int, p_who text) returns uuid language sql as $$
  select id from public.proof_requests where user_id = sim.u(p_s)
    and case coalesce(p_who, '-') when '-' then true when 'rule' then created_by = 'Papers rule' when 'team' then created_by <> 'Papers rule' else created_by = p_who end
  order by coalesce(sent_at, created_at) desc, created_at desc limit 1 $$;
create function sim.doc(p_s int) returns uuid language sql as $$ select id from public.income_documents where user_id = sim.u(p_s) order by created_at desc limit 1 $$;
create function sim.act(e sim.events) returns void language plpgsql as $$
declare v uuid := sim.u(e.s); d uuid;
begin
  perform set_config('request.jwt.claim.sub', sim.u(0)::text, true);
  case e.what
    when 'loan' then
      insert into public.loans (id, tracking_id, borrower_user_id, loan_amount, loan_status, repayment_status, reason, on_hold_since, on_hold_reason)
      values (sim.l(e.s, e.a), 'LOAN-' || e.s || e.a, v, 60, 'Requested', 'Unpaid', coalesce(e.b->>'reason', 'food'), case when e.b ? 'hold' then now() end, e.b->>'hold');
    when 'hold' then update public.loans set on_hold_since = now(), on_hold_reason = 'no_show' where id = sim.l(e.s, e.a);
    when 'lift' then update public.loans set on_hold_since = null, on_hold_reason = null where id = sim.l(e.s, e.a);
    when 'edit' then update public.loans set reason = e.b->>'reason' where id = sim.l(e.s, e.a);
    when 'fund' then update public.loans set loan_status = 'Lent', funded_at = now(), lender_user_id = sim.u(0), on_hold_since = null, on_hold_reason = null where id = sim.l(e.s, e.a);
    when 'fund_anyway' then if exists (select 1 from public.loans where id = sim.l(e.s, e.a)) and sim.link(e.s, '-') is not null then perform public.fund_without_proof(sim.l(e.s, e.a), 'Repaid two loans on time'); end if;
    when 'team' then insert into public.proof_requests (user_id, items, created_by) values (v, e.b->'items', case when coalesce(e.a, '-') = '-' then 'Emma' else e.a end);
      insert into public.calls select 'proof_request_send', sim.link(e.s, '-');
    when 'rule_link' then insert into public.proof_requests (user_id, items, created_by, told_papers) values (v, '[{"id":"papers_history","kind":"proof","label":"One month of GCash or bank history"},{"id":"papers_payslips","kind":"proof","label":"Payslips for the whole month"}]', 'Papers rule', '{papers_history,papers_payslips}');
    when 'send' then update public.proof_requests set status = 'submitted', submitted_at = now(), files = jsonb_build_array(jsonb_build_object('item', items->0->>'id', 'path', 'x/1.jpg')) where id = sim.link(e.s, e.a) and status = 'open';
      if not found then raise exception 'not found'; end if;
    when 'ok' then perform public.review_proof_request(sim.link(e.s, e.a), 'ok');
    when 'ask_again' then perform public.review_proof_request(sim.link(e.s, e.a), 'ask_again', 'One is cut off');
    when 'runs_out' then update public.proof_requests set expires_at = now() + interval '3 hours' where id = sim.link(e.s, e.a);
    when 'paper', 'doc' then
      insert into public.income_documents (user_id, doc_type, status, verdict, resend_reason, metrics, extracted, note, analyzed_at)
      values (v, case when e.what = 'doc' then nullif(e.a, '-') else e.b->>'type' end, coalesce(e.b->>'status', 'done'), e.b->>'verdict', e.b->>'resend_reason', coalesce(e.b->'metrics', '{}'),
        jsonb_build_object('period_start', now()::date - coalesce((e.b->>'days')::int, 45), 'period_end', now()::date), e.b->>'note', case when e.b ? 'status' then null else now() end) returning id into d;
      if e.what = 'paper' then insert into public.paper_sends (doc_id, user_id, paper) values (d, v, e.a); end if;
    when 'web' then   -- moodeng.app/send/<token> (20261216190000_send_links): the real functions
      declare t text := app_private.send_link_for(v, e.a, 'app');
      begin
        insert into storage.objects (bucket_id, name) values ('income-docs', v || '/link-' || t || '/1.jpg');
        perform public.submit_send_link(t, jsonb_build_array(jsonb_build_object('path', v || '/link-' || t || '/1.jpg', 'name', '1.jpg')));
      end;
    when 'read' then update public.income_documents set status = 'done', doc_type = coalesce(doc_type, 'payslip'), verdict = e.a, metrics = coalesce(e.b->'metrics', metrics), analyzed_at = now() where id = sim.doc(e.s);
    when 'decline', 'approve', 'auto_approve' then
      update public.income_documents set decision = case e.what when 'decline' then 'declined' else 'approved' end, decided_at = now(), decided_by = case e.what when 'auto_approve' then 'auto (AI lend)' else 'Emma' end where id = sim.doc(e.s);
    when 'chat' then insert into public.messenger_attachments (user_id, kind, sent_at, skipped) values (v, e.a, now(), e.b->>'skipped');
    when 'stmt' then insert into public.borrower_statements (user_id, status, submitted_at, context) values (v, e.b->>'status', now(), e.a);
    when 'pdf' then insert into public.locked_pdfs (bucket, path, user_id, opened_at, opened_how) values ('proof-requests', 'x', v, now(), e.a);
    when 'card' then insert into public.evidence_card_attempts (user_id, card, path, readable, failed) values (v, split_part(e.a, '-', 1), 'x/evidence/' || e.a || '-1.jpg', (e.b->>'readable')::boolean, coalesce((e.b->>'failed')::boolean, false));
    when 'card_read' then update public.evidence_card_attempts set readable = (e.b->>'readable')::boolean, failed = coalesce((e.b->>'failed')::boolean, false) where user_id = v;
    when 'bill_saved' then insert into public.borrower_evidence (user_id, key, value) values (v, 'bills:bill', '{"readable":true}');
    when 'happened' then insert into public.loan_sick_answers (loan_id, user_id, what_happened) select id, v, e.a from public.loans where id = sim.l(e.s, 'A');
    when 'landing' then insert into public.pay_landings (user_id, status, payday) values (v, e.a, (now() at time zone 'Asia/Manila')::date - 5);
    when 'cash' then insert into public.paid_in_cash_says (user_id, said_at) values (v, now());
    when 'pass' then insert into public.paper_passes (user_id, given_by, reason, ends_at) values (v, sim.u(0), 'No payslips at her job', now() + interval '7 days');
  end case;
end $$;
-- The quiet hours follow the pretend clock: 'start' after midnight in Manila, plus the steps.
create or replace function app_private.proof_guard_daytime(p timestamptz) returns timestamptz language sql stable set search_path = '' as $$
  select case when extract(hour from v) < 8 then date_trunc('day', v) + interval '8 hours' when extract(hour from v) >= 21 then date_trunc('day', v) + interval '32 hours' else v end - off
  from (select off, p + off as v from (select (select n.off from sim.now n) as off) x) y $$;
-- 15 minutes less what the step took, and 2 seconds more, so that nothing comes a step late for being a moment short.
create function sim.back() returns void language plpgsql as $$
declare t record; v_by interval := (select interval '15 minutes 2 seconds' - (now() - n.last) from sim.now n);
begin
  update sim.now set last = now();
  if v_by is null then return; end if;
  set local session_replication_role = replica;
  for t in select c.table_name, string_agg(format('%1$I = %1$I - %2$L::interval', c.column_name, v_by), ', ') as cols
           from information_schema.columns c where c.table_schema = 'public' and c.data_type = 'timestamp with time zone'
             and c.table_name in ('loans', 'proof_requests', 'income_documents', 'messenger_attachments', 'borrower_statements', 'evidence_card_attempts', 'locked_pdfs', 'paper_sends', 'paper_passes',
                                  'borrower_evidence', 'pay_landings', 'paid_in_cash_says', 'loan_sick_answers') group by 1 loop
    execute format('update public.%I set %s', t.table_name, t.cols);
  end loop;
  update public.proof_requests p set items = (select jsonb_agg(case when i ? 'added_at' then i || jsonb_build_object('added_at', (i->>'added_at')::timestamptz - v_by) else i end order by o)
                                              from jsonb_array_elements(p.items) with ordinality x(i, o)) where p.items::text like '%added_at%';
end $$;
-- proofRequests.ts: the message went out, so the link has its moment.
create function sim.sent(p_db text, p_run text, p_step int) returns void language plpgsql as $$
begin
  insert into sim.log select p_db, p_run, pe.s, null, 'ask', p_step from public.calls c join public.proof_requests p on p.id = c.id and p.status = 'open' join sim.people pe on sim.u(pe.s) = p.user_id where c.key = 'proof_request_send';
  update public.proof_requests p set sent_at = now() from public.calls c, sim.people pe where c.key = 'proof_request_send' and p.id = c.id and p.status = 'open' and sim.u(pe.s) = p.user_id and pe.stamped;
  delete from public.calls;
end $$;
create procedure sim.run(p_db text, p_run text, p_from int, p_to int) language plpgsql as $$
declare e sim.events; v jsonb;
begin
  for k in p_from..p_to loop
    perform sim.back(); commit;
    for e in select * from sim.events where at * 4 = k order by id loop
      begin perform sim.act(e); exception when others then insert into sim.log values (p_db, p_run, e.s, e.a, 'error ' || e.what || ': ' || sqlerrm, k); end;
    end loop;
    commit;
    perform sim.sent(p_db, p_run, k); commit;
    update sim.now n set off = (timestamptz '2026-12-14 00:00+08' at time zone 'Asia/Manila' + n.start + k * interval '15 minutes') - (now() at time zone 'Asia/Manila');
    v := public.proof_guard_sweep(false, now())->'items';
    insert into sim.log select p_db, p_run, pe.s, case when i->>'loan_id' = sim.l(pe.s, 'A')::text then 'A' else 'B' end, i->>'action', k, coalesce(l.on_hold_reason, g.held, 'free')
      from jsonb_array_elements(v) i join sim.people pe on sim.u(pe.s)::text = i->>'user_id'
      left join public.loans l on l.id::text = i->>'loan_id' left join sim.gone g on g.id::text = i->>'loan_id';
    update public.proof_requests set last_call_ok = true where last_call_at = now();
    commit;
    perform sim.sent(p_db, p_run, k); commit;
  end loop;
end $$;
create function sim.removed() returns trigger language plpgsql as $$ begin insert into sim.gone values (old.id, coalesce(old.on_hold_reason, 'free')); return old; end $$;
create trigger sim_removed before delete on public.loans for each row execute function sim.removed();
-- "More than 5 at once: none" has its own test; here everybody is in one sweep.
do $$ begin execute replace(pg_get_functiondef('public.proof_guard_sweep(boolean,timestamptz)'::regprocedure), 'n_remove > 5', 'n_remove > 100000'); end $$;
insert into public.telegram_bot_settings (key, value) values ('papers_rule', :'rule'), ('proof_guard', '{"on": true}') on conflict (key) do update set value = excluded.value;
insert into sim.now values (interval '0', :'start'::interval, null);
analyze;
-- In pieces of 4 hours, cleaned up in between (every row is rewritten at every step). No JIT: it costs more than it gives here.
set jit = off;
create table sim.todo (n int, q text);
insert into sim.todo select k * 2, format('call sim.run(%L, %L, %s, %s)', :'db', :'run', k * 16, least(k * 16 + 15, :steps)) from generate_series(0, :steps / 16) k;
insert into sim.todo select n + 1, 'vacuum analyze' from sim.todo;
\if :{?release}
-- The release falls in the middle of one piece.
update sim.todo set q = format('call sim.run(%L, %L, %s, %s)', :'db', :'run', n * 8, :release - 1) where n = :release / 16 * 2;
select q from sim.todo where n <= :release / 16 * 2 order by n \gexec
\i :migration
call sim.run(:'db', :'run', :release, :release / 16 * 16 + 15);
select q from sim.todo where n > :release / 16 * 2 order by n \gexec
\else
select q from sim.todo order by n \gexec
\endif
\endif
