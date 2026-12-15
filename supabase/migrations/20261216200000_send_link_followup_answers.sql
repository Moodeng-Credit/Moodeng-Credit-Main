-- Follow-up questions after pre-screening: photos now go on the website link instead of the Messenger chat
-- (20261216190000_send_links, George 2026-12-16). While a round waits for their answers, what they add on the link is
-- also an answer of that round, the same as a photo sent in the chat was (preScreeningAsk.handlePreScreeningPhotos):
-- without this the round would close on them as "no answer". The 30-minute sweep reads it with their typed answers.
-- Same rule as waitingRow() there: asked in the last 24 hours, has its team card, no team decision, loop not stopped.

create or replace function app_private.send_link_answers_followup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select p.id into v_id from (
    select x.* from public.pre_screenings x
     where x.user_id = new.user_id and x.followup_sent_at is not null
     order by x.followup_sent_at desc limit 1
  ) p
  where p.followup_sent_at > now() - interval '24 hours'
    and p.followup_card is not null
    and p.team_decision is null
    and coalesce(p.asks->'_loop'->>'stopped', '') = '';
  if v_id is not null then
    update public.pre_screenings
       set followup_answers = coalesce(followup_answers, '[]'::jsonb) || (
         select jsonb_agg(jsonb_build_object('photo', f->>'path', 'at', to_jsonb(now())))
           from jsonb_array_elements(new.files) f)
     where id = v_id;
  end if;
  return null;
exception when others then
  -- Never stops a send: the paper itself is in and read either way.
  raise warning 'send link follow-up answer failed: %', sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.send_link_answers_followup() from public, anon, authenticated;

drop trigger if exists send_link_answers_followup on public.income_documents;
create trigger send_link_answers_followup
  after insert on public.income_documents
  for each row when (new.note = 'Sent on the website link')
  execute function app_private.send_link_answers_followup();
