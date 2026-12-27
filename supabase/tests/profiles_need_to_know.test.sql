-- Who can read a name: see 20261228060000_profiles_need_to_know.sql. Run by profiles_need_to_know.sh. Everybody here is made up.
\if :{?setup}
-- 1 Ana: open request, funded by 3 Lena. 2 Ben: request on hold, funded by Lena, one note for sale. 4 Sam: no loan.
-- 5 Ina invited Ana with a code, Oli as a friend, Pia by hand; we paid her for Quin. 6 Oli, 9 Pia, 10 Quin: open requests,
-- never funded. 7 Gil: guest. 8 Tess: team.
create table public.referral_codes (id uuid primary key, owner_user_id uuid);
create table public.friend_referrals (referred_user_id uuid, referrer_user_id uuid);
create table public.referral_claims (owner_user_id uuid, matched_user_id uuid, referral_code_id uuid, status text);
create table public.referral_code_payouts (owner_user_id uuid, referred_user_id uuid);
alter table public.users add column redeemed_referral_code_id uuid;
create or replace function app_private.is_moodeng_admin() returns boolean language sql stable security definer
  set search_path to '' as $$ select coalesce(auth.uid() = '00000000-0000-0000-0000-000000000008', false) $$;
insert into public.users (id, username, display_name, user_role) values
  (t.u(5), 'inainvites', 'Ina Inviter', 'affiliate'), (t.u(6), 'olicruz', 'Oli Cruz', 'borrower'), (t.u(8), 'tessteam', 'Tess Team', 'lender'),
  (t.u(9), 'piasantos', 'Pia Santos', 'borrower'), (t.u(10), 'quinramos', 'Quin Ramos', 'borrower');
update public.users set user_role = 'lender' where id = t.u(4);
insert into public.referral_codes values (t.u(90), t.u(5));
update public.users set redeemed_referral_code_id = t.u(90) where id = t.u(1);
insert into public.friend_referrals values (t.u(6), t.u(5));
insert into public.referral_claims values (t.u(5), t.u(9), null, 'approved');
insert into public.referral_code_payouts values (t.u(5), t.u(10));
insert into public.loans (label, borrower_user_id, loan_status, repayment_status, loan_amount) values
  ('oli request', t.u(6), 'Requested', 'Unpaid', 20), ('pia request', t.u(9), 'Requested', 'Unpaid', 20), ('quin request', t.u(10), 'Requested', 'Unpaid', 20);
\else
create temp table results (name text, got text, want text);
insert into results
select 'names for ' || who, t.q(who, 'select coalesce(string_agg(username, '','' order by username), ''none'') from public.public_user_profiles'), want
from (values
  ('visitor', 'none'), ('visitor-no-claims', 'none'),
  ('guest:7', 'guest7'),
  ('1', 'anareyes,lenapark,olicruz,piasantos,quinramos'),
  ('2', 'anareyes,bencruz,lenapark,olicruz,piasantos,quinramos'),
  ('3', 'anareyes,bencruz,lenapark,olicruz,piasantos,quinramos'),
  ('4', 'anareyes,olicruz,piasantos,quinramos,samlee'),
  ('5', 'inainvites'),
  ('6', 'anareyes,olicruz,piasantos,quinramos'),
  ('8', 'anareyes,bencruz,guest7,inainvites,lenapark,olicruz,piasantos,quinramos,samlee,tessteam'),
  ('server', 'anareyes,bencruz,guest7,inainvites,lenapark,olicruz,piasantos,quinramos,samlee,tessteam')
) v (who, want);
insert into results
select 'username lookup ' || who || ' ' || name, coalesce(t.q(who, format('select (public.get_user_id_by_username(%L) is not null)::text', name)), 'null'), want
from (values
  ('visitor', 'anareyes', 'false'), ('4', 'bencruz', 'false'), ('4', 'anareyes', 'true'), ('5', 'anareyes', 'false'),
  ('5', 'olicruz', 'false'), ('3', 'bencruz', 'true'), ('2', 'lenapark', 'true'), ('server', 'bencruz', 'true')
) v (who, name, want);
-- Once Ana's request is off the board only her lender and the team still see her.
update public.loans set loan_status = 'Lent', lender_user_id = t.u(3) where label = 'ana request';
insert into results
select 'request funded: Ana for ' || who, t.q(who, 'select count(*)::text from public.public_user_profiles where username = ''anareyes'''), want
from (values ('4', '0'), ('2', '0'), ('5', '0'), ('3', '1'), ('8', '1'), ('1', '1')) v (who, want);
insert into results select 'columns unchanged',
  (select string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute
    where attrelid = 'public.public_user_profiles'::regclass and attnum > 0),
  (select cols from t.before);
select 'FAILED ' || name || ': got ' || coalesce(got, 'null') || ', want ' || coalesce(want, 'null') from results where got is distinct from want;
select count(*) filter (where got is not distinct from want) || '/' || count(*) || ' passed' from results;
\endif
