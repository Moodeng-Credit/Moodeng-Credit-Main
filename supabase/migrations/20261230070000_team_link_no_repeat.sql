-- A team member's own link: no second link for the same papers, and a reason to ask again for a paper we hold.
--
-- Before (counted over 30 days): 8 links made by hand asked for a paper that a link they had not answered yet already
-- asked for, 5 of them row for row the same. Two people had two open links with the same rows. The ready-made history
-- row was on 35 links, and nothing on it said if we held the history already.
--
-- Now create_proof_request refuses two things:
--   1. a row that an open link of the person already asks for: that link is sent again instead;
--   2. a paper the one list (app_private.still_needed) says is complete, unless the team member says why it is needed
--      again. The reason is kept on the link (why_again), for the team only.
-- app_private.ask_key says what a row asks for: the paper, else its kind and words. The form has the same rule
-- (src/app/admin/proof/sameAsk.ts). "Your GCash or Maya, last 30 days" is its own ask: it is asked as well as the
-- history of the account the pay goes into. Betting rows (bet_, agent_) are never compared: a person picks those
-- payments each time.
--
-- Nothing here sends a message or changes a row that is there.
--
-- ROLLBACK: drop function public.create_proof_request(uuid, jsonb, text, boolean, text); put create_proof_request back
-- from 20261226100000_agent_proof.sql, with the grants of 20261106120000_proof_requests.sql;
-- drop function app_private.ask_key(jsonb); the column can stay.

alter table public.proof_requests add column if not exists why_again text;
comment on column public.proof_requests.why_again is 'Why a person of the team asked again for a paper the one list (app_private.still_needed) says we hold. For the team only, never shown to the borrower.';

-- What a row asks for. Null = never compared.
create or replace function app_private.ask_key(i jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when i ->> 'id' ~ '^(bet|agent)_' then null
    when i ->> 'kind' = 'proof' and i ->> 'id' = 'wallet' and i ->> 'label' = 'Your GCash or Maya, last 30 days' then 'wallet_also'
    else coalesce(app_private.paper_of_item(i),
                  coalesce(i ->> 'kind', '') || ':' || lower(btrim(regexp_replace(coalesce(i ->> 'label', ''), '\s+', ' ', 'g'))))
  end;
$$;
revoke all on function app_private.ask_key(jsonb) from public, anon, authenticated;

-- One function only: with the old one still there, a call without a reason would fit both.
drop function if exists public.create_proof_request(uuid, jsonb, text, boolean);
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

  -- 2) A paper the one list says we hold: only with a reason.
  if v_why is null or length(v_why) < 10 then
    begin
      select string_agg(distinct n ->> 'label', ', ') into v_held
        from jsonb_array_elements(clean) n
        join jsonb_array_elements(coalesce(app_private.still_needed(p_user_id) -> 'papers', '[]'::jsonb)) p
          on (p ->> 'done')::boolean
         and app_private.ask_key(n) = case when p ->> 'id' = 'papers_bill' and p ->> 'kind' = 'medical' then 'papers_bill_medical' else p ->> 'id' end
       where n ->> 'kind' = 'proof';
    exception when others then
      -- The list could not be read: that is our fault, and the team is not stopped by it.
      raise warning 'create_proof_request: the list of % could not be read: %', p_user_id, sqlerrm;
      v_held := null;
    end;
    if v_held is not null then
      raise exception 'We already have: %. Say why it is needed again (10 letters or more).', v_held;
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
notify pgrst, 'reload schema';
