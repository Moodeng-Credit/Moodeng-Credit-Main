-- Behaviour tests for 20261230210000_loan_family_answers.sql. Run by supabase/tests/loan_family_answers.sh on a throwaway
-- database (never production). Expected last line: "N/N passed". Everyone here is made up.
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$
  select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- One statement as a role; 'ok', or 'ERR <sqlstate>'.
create or replace function pg_temp.as_role(p_role text, p_user uuid, p_sql text) returns text language plpgsql as $$
declare r text := 'ok';
begin
  perform set_config('test.uid', coalesce(p_user::text, ''), false);
  execute format('set role %I', p_role);
  begin execute p_sql; exception when others then r := 'ERR ' || sqlstate; end;
  reset role;
  return r;
end $$;
-- Person n asks for loan m, signed in, the way the app does it.
create or replace function pg_temp.ask(n int, m int) returns text language sql as $$
  select pg_temp.as_role('authenticated', pg_temp.u(n),
    format('insert into public.loans (id, borrower_user_id, loan_amount) values (%L, %L, 20)', pg_temp.l(m), pg_temp.u(n))) $$;
create or replace function pg_temp.fam(m int) returns public.loan_family_answers language sql as $$
  select * from public.loan_family_answers where loan_id = pg_temp.l(m) $$;
create or replace function pg_temp.loan_there(m int) returns boolean language sql as $$
  select exists (select 1 from public.loans where id = pg_temp.l(m)) $$;

select pg_temp.check('no backfill: an older loan has no row', pg_temp.loan_there(99) and (select count(*) = 0 from public.loan_family_answers));

-- Answered: a row with the answer of that day
select pg_temp.check('about you saved', pg_temp.as_role('authenticated', pg_temp.u(1), $q$select public.save_about_you('female', 27, 2, 1)$q$) = 'ok');
select pg_temp.check('answered: the request goes in', pg_temp.ask(1, 1) = 'ok' and pg_temp.loan_there(1));
select pg_temp.check('answered: the row holds the answer',
  (select f.user_id = pg_temp.u(1) and f.kids = 2 and f.others = 1 and f.gender = 'female' and f.age = 27
      and f.about_you_at = u.about_you_at and f.about_others_at = u.about_others_at and f.taken_at is not null
     from pg_temp.fam(1) f, public.users u where u.id = pg_temp.u(1)));

-- A later answer: the old row stays, the next loan gets the new one
select pg_temp.as_role('authenticated', pg_temp.u(1), $q$select public.save_family(3, 0)$q$) as saved \gset
update public.loans set loan_status = 'Lent', funded_at = now() where id = pg_temp.l(1);
select pg_temp.ask(1, 2) as asked \gset
select pg_temp.check('a later answer or funding never changes the old row', :'saved' = 'ok' and (select f.kids = 2 and f.others = 1 from pg_temp.fam(1) f));
select pg_temp.check('the next loan gets the new answer', :'asked' = 'ok' and (select f.kids = 3 and f.others = 0 from pg_temp.fam(2) f));

-- Never answered
select pg_temp.check('not answered: the request goes in', pg_temp.ask(2, 3) = 'ok' and pg_temp.loan_there(3));
select pg_temp.check('not answered: no row', not exists (select 1 from public.loan_family_answers where loan_id = pg_temp.l(3)));

-- Only the "Your family" card
select pg_temp.as_role('authenticated', pg_temp.u(3), $q$select public.save_family(4, 2)$q$) as saved \gset
select pg_temp.ask(3, 4) as asked \gset
select pg_temp.check('family card only: kids and others, no gender or age',
  :'asked' = 'ok' and (select f.kids = 4 and f.others = 2 and f.gender is null and f.age is null and f.about_you_at is null and f.about_others_at is not null from pg_temp.fam(4) f));

-- A broken answer
update public.users set about_you_at = now(), about_kids = null where id = pg_temp.u(4);
select pg_temp.check('broken answer (no kids): the request goes in', pg_temp.ask(4, 5) = 'ok' and pg_temp.loan_there(5));
select pg_temp.check('broken answer: a row with kids empty', (select f.user_id = pg_temp.u(4) and f.kids is null from pg_temp.fam(5) f));

-- Other ways in
insert into public.loans (id, borrower_user_id, loan_amount, on_hold_since) values (pg_temp.l(6), pg_temp.u(1), 20, now()), (pg_temp.l(7), pg_temp.u(2), 20, null), (pg_temp.l(8), null, 20, null);
select pg_temp.check('several at once, on hold, no borrower: only the answered one gets a row',
  (select array_agg(loan_id) = array[pg_temp.l(6)] from public.loan_family_answers where loan_id in (pg_temp.l(6), pg_temp.l(7), pg_temp.l(8))));
delete from public.loans where id = pg_temp.l(6);
select pg_temp.check('the row goes with a deleted request', not exists (select 1 from public.loan_family_answers where loan_id = pg_temp.l(6)));

-- Private
select pg_temp.check('nobody from outside can read, write or call it (' || r || ')',
  pg_temp.as_role(r, pg_temp.u(1), 'select 1 from public.loan_family_answers') = 'ERR 42501'
  and pg_temp.as_role(r, pg_temp.u(1), 'delete from public.loan_family_answers') = 'ERR 42501'
  and pg_temp.as_role(r, pg_temp.u(1), 'select app_private.save_loan_family_answers()') = 'ERR 42501')
  from unnest(array['anon', 'authenticated']) r;
select pg_temp.check('row level security on, no policy',
  (select relrowsecurity from pg_class where oid = 'public.loan_family_answers'::regclass)
  and not exists (select 1 from pg_policies where tablename = 'loan_family_answers'));
select pg_temp.check('the server can read it', pg_temp.as_role('service_role', null, 'select 1 from public.loan_family_answers') = 'ok');

-- Whatever breaks, the request goes in
create table public.nobody (id uuid primary key);
alter table public.loan_family_answers add constraint broken foreign key (user_id) references public.nobody (id) not valid;
select pg_temp.check('a failing foreign key does not stop a request', pg_temp.ask(1, 10) = 'ok' and pg_temp.loan_there(10));
select pg_temp.check('a failing foreign key: no row', not exists (select 1 from public.loan_family_answers where loan_id = pg_temp.l(10)));
alter table public.loan_family_answers drop constraint broken;
alter table public.users rename column about_kids to about_kids_gone;
select pg_temp.check('a missing column does not stop a request', pg_temp.ask(1, 11) = 'ok' and pg_temp.loan_there(11));
alter table public.users rename column about_kids_gone to about_kids;
drop table public.loan_family_answers cascade;
select pg_temp.check('a missing table does not stop a request', pg_temp.ask(1, 12) = 'ok' and pg_temp.loan_there(12));

select 'FAILED: ' || name || coalesce(' — ' || detail, '') from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
