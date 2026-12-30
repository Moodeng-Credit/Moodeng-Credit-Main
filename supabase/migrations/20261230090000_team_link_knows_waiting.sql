-- A team member's own link: a reason is also needed to ask for a paper that waits for a look, or was asked 3 times today.
--
-- Before (20261230070000): only a paper the one list (app_private.still_needed) calls complete needed a reason. When a
-- history had just come in and nobody had looked at it yet, the form still made a link that asked for it, with no word.
-- Now rule 2 of create_proof_request has three parts, said in this order, each with its own rows:
--   a. we hold it, complete (as before);
--   b. it is being read, it waits for a person, or a file came in that is not read yet and may be it;
--   c. it was asked for 3 times in the last 24 hours, by anyone.
-- With a reason of 10 letters or more the link is made as before, and the reason is kept on it (why_again).
-- The form says the same (src/app/admin/proof/stillNeeded.ts whyAgain, sameAsk.ts refusedAsHeld).
--
-- Rule 1 (an open link already asks for it) stays as it was, and stays first. When the list can't be read nobody is
-- stopped. Nothing here sends a message or changes a row that is there. Safe to run again.
--
-- ROLLBACK: create_proof_request and the comment on why_again from 20261230070000_team_link_no_repeat.sql.

comment on column public.proof_requests.why_again is 'Why a person of the team asked again for a paper we hold, that waits for a look, or that was asked for 3 times in 24 hours (the one list, app_private.still_needed). For the team only, never shown to the borrower.';

create or replace function public.create_proof_request(
  p_user_id uuid,
  p_items jsonb,
  p_message text default null,
  p_send boolean default true,
  p_why text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  who text;
  it jsonb;
  clean jsonb := '[]'::jsonb;
  row_id uuid;
  row_token text;
  v_why text := nullif(left(btrim(coalesce(p_why, '')), 500), '');
  v_same text;
  v_held text;
  v_came text;
  v_often text;
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only'; end if;
  if not exists (select 1 from public.users u where u.id = p_user_id) then raise exception 'user not found'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 10 then
    raise exception 'ask for 1 to 10 things';
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if coalesce(it->>'kind', '') not in ('proof', 'question') or length(trim(coalesce(it->>'label', ''))) = 0
       or length(coalesce(it->>'id', '')) not between 1 and 40 then
      raise exception 'each item needs an id, a kind (proof or question) and a label';
    end if;
    clean := clean || jsonb_build_array(jsonb_build_object(
      'id', it->>'id',
      'kind', it->>'kind',
      'label', left(trim(it->>'label'), 140),
      'hint', nullif(left(trim(coalesce(it->>'hint', '')), 200), '')
    ) || case when app_private.clean_payment_list(it->'list') is not null
              then jsonb_build_object('list', app_private.clean_payment_list(it->'list')) else '{}'::jsonb end);
  end loop;

  -- 1) Nothing that an open link of theirs already asks for. Open = they can still use it (as open_links in still_needed).
  select string_agg(distinct n ->> 'label', ', ') into v_same
    from jsonb_array_elements(clean) n
   where exists (select 1 from public.proof_requests q
                   cross join lateral jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) o
                  where q.user_id = p_user_id and q.status = 'open' and q.declined_at is null and q.expires_at > now()
                    and app_private.ask_key(o) = app_private.ask_key(n));
  if v_same is not null then
    raise exception 'They already have a link that asks for: %. Send that link again.', v_same;
  end if;

  -- 2) A paper the one list says we hold (a), that came in and waits for a look (b), or that was asked for 3 times in the
  --    last 24 hours (c): only with a reason. The first that applies is said, with its own rows.
  if v_why is null or length(v_why) < 10 then
    begin
      select string_agg(distinct g.label, ', ') filter (where g.is_a = 'held'),
             string_agg(distinct g.label, ', ') filter (where g.is_a = 'came'),
             string_agg(distinct g.label, ', ') filter (where g.is_a = 'often')
        into v_held, v_came, v_often
        from (select n ->> 'label' as label,
                     case when (p ->> 'done')::boolean then 'held'
                          -- "received" on a missing paper: a file came in that is not read yet and may be it
                          when p ->> 'state' in ('reading', 'waiting_team') or jsonb_typeof(p -> 'received') = 'object' then 'came'
                          when (p ->> 'asked')::int >= 3 then 'often' end as is_a
                from jsonb_array_elements(clean) n
                join jsonb_array_elements(coalesce(app_private.still_needed(p_user_id) -> 'papers', '[]'::jsonb)) p
                  on app_private.ask_key(n) = case when p ->> 'id' = 'papers_bill' and p ->> 'kind' = 'medical' then 'papers_bill_medical' else p ->> 'id' end
               where n ->> 'kind' = 'proof') g;
    exception when others then
      -- The list could not be read: that is our fault, and the team is not stopped by it.
      raise warning 'create_proof_request: the list of % could not be read: %', p_user_id, sqlerrm;
      v_held := null; v_came := null; v_often := null;
    end;
    if v_held is not null then
      raise exception 'We already have: %. Say why it is needed again (10 letters or more).', v_held;
    elsif v_came is not null then
      raise exception 'Already with us and not looked at yet, or a file that may be it is not read yet: %. Say why it is asked for again (10 letters or more).', v_came;
    elsif v_often is not null then
      raise exception 'Asked for 3 times in the last 24 hours: %. Say why it is asked for again (10 letters or more).', v_often;
    end if;
  end if;

  select coalesce(a.display_name, 'admin') into who from public.admin_users a where a.user_id = auth.uid() and a.active limit 1;

  insert into public.proof_requests (user_id, items, message, created_by, why_again)
  values (p_user_id, clean, nullif(left(trim(p_message), 500), ''), coalesce(who, 'admin'), v_why)
  returning id, token into row_id, row_token;

  if p_send then perform app_private.proof_request_call('proof_request_send', row_id); end if;
  return jsonb_build_object('id', row_id, 'token', row_token);
end;
$$;
revoke all on function public.create_proof_request(uuid, jsonb, text, boolean, text) from public, anon;
grant execute on function public.create_proof_request(uuid, jsonb, text, boolean, text) to authenticated;
