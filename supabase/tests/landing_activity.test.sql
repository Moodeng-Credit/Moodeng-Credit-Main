-- What the public feed says about a loan: see 20261228080000_landing_activity_no_initials.sql. Everybody here is made up.
\if :{?setup}
create table public.users (id int primary key, facebook_name text, display_name text);
create table public.loans (id int primary key, borrower_user_id int, loan_amount numeric, reason text, created_at timestamptz,
  funded_at timestamptz, is_test boolean, refunded_at timestamptz);
insert into public.users values (1, 'Zed Quill', null), (2, null, 'Wanda Xu');
insert into public.loans
select n, 1 + n % 2, 10 + n, reason, funded - waited, funded, test, refunded from (values
  -- 23:30 in Manila is still the 10th there; half an hour later is the 11th.
  (1, 'Electric bill of my mother', '2026-12-10 15:30+00'::timestamptz, interval '23 minutes', false, null::timestamptz),
  (2, 'rice and milk', '2026-12-10 16:00+00', interval '1 minute', false, null),
  (3, 'my secret reason', '2026-12-11 03:00+00', interval '90 minutes', false, null),
  (4, 'stock for my store', '2026-12-12 03:00+00', interval '5 hours 20 minutes', null, null),
  (5, 'birthday', '2026-12-14 03:00+00', interval '49 hours', false, null),
  (6, 'fare', '2026-12-15 03:00+00', interval '10 minutes', true, null),
  (7, 'fare', '2026-12-15 04:00+00', interval '10 minutes', false, now()),
  (8, 'Payment plan for old loan', '2026-12-15 05:00+00', interval '10 minutes', false, null),
  (9, 'wifi', null, interval '1 minute', false, null)
) v (n, reason, funded, waited, test, refunded);
\else
create temp table results (name text, got text, want text);
insert into results
select 'row ' || i, public.landing_activity() -> 'latest' ->> (i - 1), want from (values
  (1, '{"kind": "Personal need", "amount": 15, "funded_on": "2026-12-14", "about_minutes": 2880}'),
  (2, '{"kind": "Business stock", "amount": 14, "funded_on": "2026-12-12", "about_minutes": 300}'),
  (3, '{"kind": "Personal need", "amount": 13, "funded_on": "2026-12-11", "about_minutes": 90}'),
  (4, '{"kind": "Food and fare", "amount": 12, "funded_on": "2026-12-11", "about_minutes": 5}'),
  (5, '{"kind": "Bills and rent", "amount": 11, "funded_on": "2026-12-10", "about_minutes": 25}'),
  (6, null)) v (i, want);
insert into results select 'nothing else in it', (select string_agg(k, ',' order by k) from jsonb_object_keys(public.landing_activity()) k), 'latest,median_minutes_to_fund';
insert into results select 'no name, initials, reason or clock time',
  (public.landing_activity()::text ~* 'zed|quill|wanda|xu|z\. |w\. |secret|mother|initials|[0-9]:[0-9]{2}')::text, 'false';
select 'FAILED ' || name || ': got ' || coalesce(got, 'null') || ', want ' || coalesce(want, 'null') from results where got is distinct from want;
select count(*) filter (where got is not distinct from want) || '/' || count(*) || ' passed' from results;
\endif
