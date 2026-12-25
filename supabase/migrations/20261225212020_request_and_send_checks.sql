-- Four small checks the page already makes, now made by the server too:
--   accept_old_loan_plan()      an offered plan starts only with the agreement signed, while the switch
--                               telegram_bot_settings.old_loan_contract is on. sign_old_loan_contract() saves the
--                               signature first and then calls this, so signing works as before. The team's own start is
--                               not touched.
--   new_request_server_fields() a request made from the app is always in USDC, and a loan code that does not look like ours
--                               (LOAN- and 5 to 40 letters, digits or dashes) gets one made here. Never a refusal.
--   redeem_referral_code()      a code can be added until the first loan request, as on the request board. Who already has
--                               a code gets the same answer as before. The text is one the page knows.
--   submit_income_document()    "Sent on Messenger" is how our Messenger pickup marks its own sends, so a typed note that
--                               starts with it is left empty. The paper itself is always taken. submit_my_paper() sends
--                               no note, so it needs no change.
--
-- Built from the live text of each function; stops when live is another text. Safe to run again. No row changes.
--
-- ROLLBACK: the same block with v_old and v_new swapped, and md5_live and md5_new swapped.
set lock_timeout = '3s';

do $patch$
declare
  r record;
  v_md5 text;
begin
  for r in
    select * from (values
      ('public.accept_old_loan_plan()', '3af75bdf7decdec58e5859deb9bc96f3', 'c69fe389d9364b5e8436f94ad7039da1',
$q$   if v_plan.status = 'offered' then
$q$,
$q$   if v_plan.status = 'offered' then
      if app_private.old_loan_contract_on()
         and not exists (select 1 from public.old_loan_contracts c where c.plan_id = v_plan.id) then
         raise exception 'Sign the agreement first.' using errcode = 'P0001';
      end if;
$q$),
      ('app_private.new_request_server_fields()', '669228473f806e5e5fb217f1495e6ff1', '09d81ce8523d3b6b975536cc097f176c',
$q$    new.repayment_schedule_late_at := null;
$q$,
$q$    new.repayment_schedule_late_at := null;
    new.coin := 'USDC';
    -- Same shape as the page makes: LOAN-<milliseconds>-<7 letters or digits>.
    if coalesce(new.tracking_id, '') !~ '^LOAN-[A-Za-z0-9-]{5,40}$' then
      new.tracking_id := 'LOAN-' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
        || '-' || left(replace(gen_random_uuid()::text, '-', ''), 7);
    end if;
$q$),
      ('public.redeem_referral_code(text)', '5f9ff74fa43012f9ee8b513b76d77b4f', 'e596a3d1e78d2d83ec5f56a0e87b301f',
$q$    raise exception 'Your account already has a friend who invited you.' using errcode = 'P0001';
  end if;
$q$,
$q$    raise exception 'Your account already has a friend who invited you.' using errcode = 'P0001';
  end if;

  -- Codes are for new borrowers: before the first loan request, like the code box on the request board.
  if exists (select 1 from public.loans l where l.borrower_user_id = current_user_id) then
    raise exception 'Referral code incorrect. If you have issues, contact support.' using errcode = 'P0001';
  end if;
$q$),
      ('public.submit_income_document(jsonb,text,numeric,numeric)', '9031a2de2a06ab6767f11b7504257885', '7c2a2253afd577d67bfc7e55187a98dc',
$q$    uid, p_files, nullif(left(trim(p_note), 300), ''),
$q$,
$q$    uid, p_files,
    -- That mark belongs to the Messenger pickup, which saves its own rows.
    case when trim(p_note) not like 'Sent on Messenger%' then nullif(left(trim(p_note), 300), '') end,
$q$)
    ) v (f, md5_live, md5_new, v_old, v_new)
  loop
    select md5(prosrc) into v_md5 from pg_proc where oid = r.f::regprocedure;
    if v_md5 = r.md5_new then continue; end if;
    if v_md5 <> r.md5_live then raise exception '% is not the one we know', r.f; end if;
    execute replace(pg_get_functiondef(r.f::regprocedure), r.v_old, r.v_new);
    select md5(prosrc) into v_md5 from pg_proc where oid = r.f::regprocedure;
    if v_md5 <> r.md5_new then raise exception '% did not come out as planned', r.f; end if;
  end loop;
end;
$patch$;

reset lock_timeout;
