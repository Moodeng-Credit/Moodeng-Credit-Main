-- Behaviour test for 20261231235000_returning_borrowers_no_videos.sql. Run it on a database that has the migration
-- (it undoes everything it writes): psql "$DB" -v ON_ERROR_STOP=1 -f this file. It picks people and says only counts.
begin;
do $$
declare
  v_repaid int; v_asked int; v_new uuid; v_owes int;
begin
  update public.telegram_bot_settings set value = 'on' where key = 'video_questions';
  update public.telegram_bot_settings set value = '' where key = 'video_questions_test_user_ids';
  select count(*), count(*) filter (where app_private.video_questions_on(u.id)) into v_repaid, v_asked
    from public.users u where exists (select 1 from public.loans l where l.borrower_user_id = u.id and app_private.is_loan_fully_repaid(l));
  if v_asked <> 0 then raise exception 'paid back a loan and still asked: % of %', v_asked, v_repaid; end if;
  -- New people are asked as before.
  select u.id into v_new from public.users u where not coalesce(u.is_test, false) and u.market is distinct from 'ID'
     and coalesce(u.loan_access_status::text, 'none') not in ('rejected', 'blocked')
     and not exists (select 1 from public.loans l where l.borrower_user_id = u.id) limit 1;
  if v_new is not null and not app_private.video_questions_on(v_new) then raise exception 'a new person is not asked'; end if;
  -- A loan that is still open is not a loan paid back.
  select count(*) into v_owes from public.users u where not coalesce(u.is_test, false) and u.market is distinct from 'ID'
     and coalesce(u.loan_access_status::text, 'none') not in ('rejected', 'blocked')
     and exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.funded_at is not null)
     and not exists (select 1 from public.loans l where l.borrower_user_id = u.id and app_private.is_loan_fully_repaid(l))
     and not app_private.video_questions_on(u.id);
  if v_owes <> 0 then raise exception 'never paid back and not asked: %', v_owes; end if;
  -- The test list still wins.
  update public.telegram_bot_settings set value = (select l.borrower_user_id::text from public.loans l where app_private.is_loan_fully_repaid(l) limit 1)
   where key = 'video_questions_test_user_ids';
  if v_repaid > 0 and not exists (select 1 from public.telegram_bot_settings s where s.key = 'video_questions_test_user_ids' and app_private.video_questions_on(s.value::uuid)) then
    raise exception 'the test list does not win';
  end if;
  raise notice 'ok: % people paid back a loan, none of them is asked', v_repaid;
end $$;
rollback;
