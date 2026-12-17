-- One Messenger message when our questions about a paper they sent are waiting (George, 2026-12-18: "the ai isnt asking
-- for more but wants to"). The questions only showed inside Moodeng: of 58 sends with questions in 30 days, 31 never got
-- an answer. The message says what we need and opens the website; the papers and answers stay there.
--
-- kyc-cross-check's 15-minute job reads public.paper_questions_to_tell() and sends (_shared/questionsNudge.ts).
-- Who: exactly what my_paper_questions shows that borrower at that moment, so never about something already answered,
-- closed by the team, or replaced by a newer send; never someone turned down or with an unpaid loan.
-- When: 20 minutes after their last send (they may still be adding), 8am to 9pm Manila, while Messenger still takes it.
-- Delivered once per send, and at most one a day per person. Messenger refuses when they have not written to us in the last
-- 24 hours: then it is tried again every 3 hours, until the send is 22 hours old.
--
-- Switch: telegram_bot_settings.paper_questions_messenger = 'on' | 'off' (no row = OFF until George turns it on).

alter table public.income_documents add column if not exists questions_told_at timestamptz;
alter table public.income_documents add column if not exists questions_tried_at timestamptz;
comment on column public.income_documents.questions_told_at is 'When we messaged them that questions about this paper wait on the website (questionsNudge.ts).';
comment on column public.income_documents.questions_tried_at is 'Last try of that message. Messenger only takes one within 24 hours of THEIR last chat message: refused = tried again after 3 hours.';

create or replace function public.paper_questions_to_tell(p_dry boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_on boolean := coalesce((select lower(trim(value)) from public.telegram_bot_settings where key = 'paper_questions_messenger'), 'off') = 'on';
  v_hour int := extract(hour from now() at time zone 'Asia/Manila')::int;
  v_claim text := current_setting('request.jwt.claim.sub', true);
  v_ask jsonb;
  v_open jsonb;
  v_items jsonb := '[]'::jsonb;
  r record;
begin
  if not p_dry and (not v_on or v_hour < 8 or v_hour >= 21) then
    return jsonb_build_object('on', v_on, 'items', v_items);
  end if;
  for r in
    select distinct on (u.id) u.id as user_id, u.messenger_psid, u.preferred_locale, u.market
    from public.income_documents d join public.users u on u.id = d.user_id
    where d.created_at > now() - interval '22 hours' and d.created_at < now() - interval '20 minutes'
      and d.status = 'done' and jsonb_typeof(d.questions) = 'array' and jsonb_array_length(d.questions) > 0
      and d.questions_told_at is null and d.messenger_asked_at is null
      and coalesce(u.messenger_psid, '') <> '' and u.is_test is not true
      and coalesce(u.account_status::text, '') not in ('blocked', 'banned', 'suspended') and u.blocked_for_good_at is null
    order by u.id
  loop
    -- Still sending or still being read, or told today already: not now.
    continue when exists (select 1 from public.income_documents d where d.user_id = r.user_id
                            and (d.created_at >= now() - interval '20 minutes' or d.questions_told_at > now() - interval '24 hours'
                                 or (not p_dry and d.questions_tried_at > now() - interval '3 hours')));
    -- What this borrower would see in Moodeng right now, in their language.
    perform set_config('request.jwt.claim.sub', r.user_id::text, true);
    v_ask := app_private.my_income_doc_questions();
    v_open := v_ask->'open';
    continue when v_open is null or not exists (
      select 1 from public.income_documents d where d.id = (v_ask->>'doc')::uuid and d.questions_told_at is null
        and d.messenger_asked_at is null and d.created_at > now() - interval '22 hours');
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'doc', v_ask->>'doc', 'user_id', r.user_id, 'psid', r.messenger_psid, 'locale', r.preferred_locale, 'market', r.market,
      'question', v_open->0->>'q', 'count', jsonb_array_length(v_open),
      -- Only files are asked for: their own send link needs no sign-in. A question to answer needs Moodeng itself.
      'files_only', not exists (select 1 from jsonb_array_elements(v_open) q where q->>'kind' is distinct from 'file'),
      'token', case when not p_dry and not exists (select 1 from jsonb_array_elements(v_open) q where q->>'kind' is distinct from 'file')
                    then app_private.send_link_for(r.user_id, v_ask->>'paper', 'bot') end));
  end loop;
  perform set_config('request.jwt.claim.sub', coalesce(v_claim, ''), true);
  return jsonb_build_object('on', v_on, 'items', v_items);
end;
$$;
revoke all on function public.paper_questions_to_tell(boolean) from public, anon, authenticated;
grant execute on function public.paper_questions_to_tell(boolean) to service_role;
