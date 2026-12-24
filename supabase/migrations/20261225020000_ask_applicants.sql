-- ASK THEM (George, 2026-12-24: "Add Ask them"): the third side of the board on New applicants → Approve or reject.
-- Someone who is neither a yes nor a no gets one question on their own page (a proof_requests link whose only item is
-- 'applicant_ask'). The question is written and sent by kyc-cross-check (_shared/applicantAsk.ts). Here:
--   1. the text for people no app, chat or notification reaches (no link in it: the phone network blocks those)
--   2. a yes or no closes the question, so it never parks the loan request of someone who was approved
--   3. the app's "We need 1 thing from you" card knows a question from a paper
-- Only adds. Undo: drop the two triggers and the three new functions; an unknown 'kind' is ignored by the app.

-- ── 1. the text ─────────────────────────────────────────────────────────────────────────────────────
create or replace function private.prescreen_ask_sms(p_user uuid)
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_digits   text;
  v_key      text;
  v_sender   text;
  v_response extensions.http_response;
begin
  if not private.call_sms_enabled() then return 'off'; end if;

  v_digits := coalesce(private.call_sms_digits(p_user),
                       private.call_sms_normalize((select whatsapp_number from public.users where id = p_user)));
  if v_digits is null then return 'no_number'; end if;

  select nullif(btrim(decrypted_secret), '') into v_key from vault.decrypted_secrets where name = 'UNISMS_SECRET_KEY' limit 1;
  select nullif(btrim(decrypted_secret), '') into v_sender from vault.decrypted_secrets where name = 'UNISMS_SENDER_ID' limit 1;
  if v_key is null or v_sender is null then return 'failed'; end if;

  begin
    perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '1500');
    v_response := extensions.http((
      'POST',
      'https://unismsapi.com/api/sms',
      array[extensions.http_header('Authorization',
        'Basic ' || replace(encode(convert_to(v_key || ':', 'UTF8'), 'base64'), E'\n', ''))],
      'application/json',
      jsonb_build_object('recipient', '+' || v_digits,
        'content', 'Moodeng Credit: we have one question about your application. It is waiting, not rejected. Open the Moodeng app to answer. It takes 1 minute.',
        'sender_id', v_sender)::text
    )::extensions.http_request);
  exception when others then
    return 'unconfirmed';
  end;

  return case
    when v_response.status between 200 and 299 then 'sent'
    when v_response.status = 422 and v_response.content ~* 'smart|tnt|sun' then 'rejected_network'
    else 'failed' end;
exception when others then
  return 'failed';
end;
$$;
revoke all on function private.prescreen_ask_sms(uuid) from public, anon, authenticated;

create or replace function public.prescreen_ask_sms(p_user uuid)
 returns text
 language sql
 security definer
 set search_path to ''
as $$
  select private.prescreen_ask_sms(p_user);
$$;
revoke all on function public.prescreen_ask_sms(uuid) from public, anon, authenticated;
grant execute on function public.prescreen_ask_sms(uuid) to service_role;

-- ── 2. a yes or no closes the question ──────────────────────────────────────────────────────────────
-- Also when the account itself is approved or turned down another way (missed calls, betting, a linked account): a
-- turned-down person must not read "your application is waiting, not rejected" on their link.
create or replace function app_private.close_applicant_asks()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $$
declare
  v_row jsonb := to_jsonb(new);
  v_user uuid;
begin
  v_user := (case when tg_table_name = 'users' then v_row->>'id' else v_row->>'user_id' end)::uuid;
  update public.proof_requests p
     set status = 'reviewed', reviewed_at = now(), reviewed_by = coalesce(v_row->>'team_decided_by', 'team')
   where p.user_id = v_user and p.status in ('open', 'submitted') and jsonb_typeof(p.items) = 'array'
     and p.items @> '[{"id": "applicant_ask"}]'
     -- a paper the loan request needs was added to the same link: that one still counts
     and not exists (select 1 from jsonb_array_elements(p.items) i where i->>'id' is distinct from 'applicant_ask');
  return new;
exception when others then
  -- never in the way of the decision itself
  raise warning 'close_applicant_asks(%): %', new.id, sqlerrm;
  return new;
end;
$$;
revoke all on function app_private.close_applicant_asks() from public, anon, authenticated;

drop trigger if exists pre_screenings_close_asks on public.pre_screenings;
create trigger pre_screenings_close_asks
  after update of team_decision on public.pre_screenings
  for each row when (new.team_decision is not null and old.team_decision is null and new.user_id is not null)
  execute function app_private.close_applicant_asks();

drop trigger if exists users_close_asks on public.users;
create trigger users_close_asks
  after update of loan_access_status on public.users
  for each row when (new.loan_access_status is distinct from old.loan_access_status
                     and new.loan_access_status::text in ('approved', 'rejected'))
  execute function app_private.close_applicant_asks();

-- ── 3. my_info_needed: the same as before, plus each item's kind ────────────────────────────────────
create or replace function public.my_info_needed()
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  with me as (
    select u.id from public.users u
    where u.id = auth.uid() and coalesce(u.loan_access_status::text, '') <> 'rejected'
  ),
  link as (
    select n.* from (
      select p.status, p.expires_at, p.token, p.items, p.review, p.review_note from public.proof_requests p join me on me.id = p.user_id
      order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1) n
    where n.status = 'open' and n.expires_at > now()
  ),
  doc as (
    select n.* from (
      select d.id, d.files, d.decision, d.verdict, d.resend_reason, d.password_tries
      from public.income_documents d join me on me.id = d.user_id
      order by d.created_at desc limit 1) n
    where n.decision is null and n.verdict = 'resend' and n.resend_reason = 'password_protected'
  )
  select jsonb_build_object(
    'amount', (select l.loan_amount from public.loans l join me on me.id = l.borrower_user_id
               where l.loan_status = 'Requested' and l.on_hold_reason = 'awaiting_proof' and l.funded_at is null
               order by l.created_at desc limit 1),
    'token', (select token from link),
    'items', coalesce(
      (select jsonb_build_array(jsonb_build_object('label', 'One more thing for our team', 'hint', link.review_note))
       from link where link.review = 'ask_again' and coalesce(link.review_note, '') <> ''),
      (select jsonb_agg(jsonb_build_object('label', i->>'label', 'hint', i->>'hint', 'kind', i->>'kind') order by o)
       from link, jsonb_array_elements(link.items) with ordinality t(i, o)), '[]'::jsonb),
    'locked', (select jsonb_build_object('doc', doc.id, 'tries_left', greatest(0, 5 - coalesce(doc.password_tries, 0)), 'files', coalesce(
                 (select jsonb_agg(p.name order by p.name) from (
                    select distinct f->>'name' as name from jsonb_array_elements(doc.files) f
                    join public.locked_pdfs k on k.path = f->>'path' and k.opened_at is null) p where p.name is not null), '[]'::jsonb))
               from doc),
    'locked_link', (select w.waits || jsonb_build_object('token', w.token) from (
        select p.token, app_private.link_pdf_waits(p.id) as waits, coalesce(p.sent_at, p.created_at) as at
        from public.proof_requests p join me on me.id = p.user_id
        where p.status in ('open', 'submitted')) w
      where w.waits is not null order by w.at desc limit 1)
  );
$function$;
