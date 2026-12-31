-- The server's copy of an unsent loan request also keeps "in 2 parts", the referral code and the steps they finished, and the page can read
-- it wherever they stopped. Until now those lived only on the phone: on another phone, or after Facebook's browser threw its storage away, the
-- form asked again, and an older phone could send older terms by itself without knowing (2026-12-31).
--
-- 1) loan_request_drafts: pay_in_parts (null = not known), referral_code, steps_done ({"contacts", "video_call", "about_you"}, booleans only).
-- 2) save_loan_request_draft: three more inputs, all may be left out. Left out = what is there stays, so an old page wipes nothing. They start
--    empty again after a request was sent, and after a week without a word (a month-old "contacts done" is not about this request). "In 2 parts"
--    was picked for an amount: another amount without a word about parts = not known.
-- 3) my_request_status: a draft comes back wherever it stopped; "card": false = the card must not show it. An older page knows only the two
--    stops of the card and takes the others as "nothing", as before.
--    "referral" comes from their account, never from the phone. The form's "Apply" already puts the code on the account (redeem_referral_code), and
--    asked again that function gives the account's own code back, also when it is full or switched off since, with a bonus of 0. So: the saved
--    code, when it is the one on their account. Any other = null.
--
-- Nothing is sent. Both functions keep their live text, with only the pieces below; it stops when one is not there. Safe to run again.
-- ORDER: this first, then the page: a page that sends eight inputs to the old function saves nothing.
-- ROLLBACK: the pieces back (drop the eight-input function, create the five-input one with its grant), then drop the three columns and two helpers.

alter table public.loan_request_drafts
  add column if not exists pay_in_parts boolean,
  add column if not exists referral_code text check (referral_code is null or char_length(referral_code) <= 40),
  add column if not exists steps_done jsonb check (steps_done is null or jsonb_typeof(steps_done) = 'object');

-- Only the three keys we know, only true or false. Nothing left = null.
create or replace function app_private.draft_steps(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_object_agg(e.key, e.value) from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e
   where e.key in ('contacts', 'video_call', 'about_you') and jsonb_typeof(e.value) = 'boolean'
$$;

create or replace function app_private.draft_referral(p_user uuid, p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', c.id, 'code', c.code, 'boost_amount', 0)
    from public.users u join public.referral_codes c on c.id = u.redeemed_referral_code_id
   where u.id = p_user and c.code = upper(btrim(p_code))
$$;
revoke all on function app_private.draft_steps(jsonb), app_private.draft_referral(uuid, text) from public, anon, authenticated;

do $piece$
declare
  r record;
  v_def text;
begin
  if to_regprocedure('public.save_loan_request_draft(numeric,numeric,text,text,text)') is not null then
    v_def := pg_get_functiondef('public.save_loan_request_draft(numeric,numeric,text,text,text)'::regprocedure);
    for r in
      select * from (values
        ($o$p_stopped_at text)$o$, $n$p_stopped_at text, p_pay_in_parts boolean DEFAULT NULL::boolean, p_referral_code text DEFAULT NULL::text, p_steps_done jsonb DEFAULT NULL::jsonb)$n$),
        ($o$(user_id, amount, repay, reason, due_date, stopped_at)$o$, $n$(user_id, amount, repay, reason, due_date, stopped_at, pay_in_parts, referral_code, steps_done)$n$),
        ($o$    nullif(left(btrim(coalesce(p_stopped_at, '')), 40), '')
$o$, $n$    nullif(left(btrim(coalesce(p_stopped_at, '')), 40), ''),
    p_pay_in_parts,
    case when char_length(btrim(p_referral_code)) between 1 and 40 then upper(btrim(p_referral_code)) end,
    app_private.draft_steps(p_steps_done)
$n$),
        ($o$    stopped_at = excluded.stopped_at,
    started_at$o$, $n$    stopped_at = excluded.stopped_at,
    -- 20261231080000: left out = stays. A new request (the last one was sent, or a week went by) starts without them.
    pay_in_parts = case when excluded.pay_in_parts is not null then excluded.pay_in_parts
                        when d.sent_at is null and d.updated_at > now() - interval '7 days' and d.amount is not distinct from excluded.amount then d.pay_in_parts end,
    referral_code = coalesce(excluded.referral_code, case when d.sent_at is null and d.updated_at > now() - interval '7 days' then d.referral_code end),
    steps_done = nullif(coalesce(case when d.sent_at is null and d.updated_at > now() - interval '7 days' then d.steps_done end, '{}'::jsonb) || coalesce(excluded.steps_done, '{}'::jsonb), '{}'::jsonb),
    started_at$n$)
      ) t(old, new)
    loop
      if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception 'save_loan_request_draft does not have the expected text once: %', left(r.old, 60); end if;
      v_def := replace(v_def, r.old, r.new);
    end loop;
    drop function public.save_loan_request_draft(numeric, numeric, text, text, text);
    execute v_def;
  end if;

  v_def := pg_get_functiondef('public.my_request_status()'::regprocedure);
  if position('app_private.draft_referral(' in v_def) = 0 then
    for r in
      select * from (values
        ($o$ and x.sent_at is null and x.stopped_at in ('papers', 'video_answers')$o$, $n$ and x.sent_at is null$n$),
        ($o$'due_date', d.due_date, 'stopped_at', d.stopped_at);$o$, $n$'due_date', d.due_date, 'stopped_at', d.stopped_at,
      -- 20261231080000: false = only for the page to compare with, no card
      'card', coalesce(d.stopped_at in ('papers', 'video_answers'), false),
      'pay_in_parts', d.pay_in_parts, 'steps_done', d.steps_done, 'referral', app_private.draft_referral(v_uid, d.referral_code));$n$)
      ) t(old, new)
    loop
      if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception 'my_request_status does not have the expected text once: %', left(r.old, 60); end if;
      v_def := replace(v_def, r.old, r.new);
    end loop;
    execute v_def;
  end if;
end $piece$;
revoke all on function public.save_loan_request_draft(numeric, numeric, text, text, text, boolean, text, jsonb) from public, anon;
grant execute on function public.save_loan_request_draft(numeric, numeric, text, text, text, boolean, text, jsonb) to authenticated;
