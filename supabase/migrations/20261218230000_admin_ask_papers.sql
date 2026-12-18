-- One button on Admin → Requests: ask a borrower for every paper still missing (George, 2026-12-18).
-- The hole it closes: papers_ask stays quiet while the newest link is a person's, so a paper that link never asked for
-- was asked nowhere. Here a person on the team taps, and the server decides what is really missing:
--   their newest link is still open  → the missing papers go on that link (never a second link next to it)
--   it was sent back, or there is none → one new link with the missing papers
-- The borrower is told with the words of the papers rule ("Your request is waiting, not rejected. Please send: …":
-- items with added_at, proofRequests.ts addedSince) and sees the same list on their home screen (my_info_needed).
-- An earlier link is never marked as looked at here: an OK on it would count as that paper for 90 days.
create or replace function public.admin_ask_papers(p_user uuid, p_papers text[] default null, p_message text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_who text;
  v_hold text;
  v_items jsonb;
  v_new jsonb;
  v_kept jsonb;
  v_labels text;
  v_ask text;
  v_old text;
  v_msg text := nullif(left(btrim(coalesce(p_message, '')), 300), '');
  n public.proof_requests;
  v_id uuid;
  v_token text;
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if not app_private.papers_rule_on() then raise exception 'the papers rule is off'; end if;
  if exists (select 1 from public.users u where u.id = p_user and u.loan_access_status::text is distinct from 'approved') then
    raise exception 'not approved to borrow: decide on their page first';
  end if;
  -- Two taps, or a tap next to the papers rule itself, never make two asks.
  perform pg_advisory_xact_lock(hashtextextended('papers_rule:' || p_user::text, 0));
  select l.on_hold_reason into v_hold from public.loans l
  where l.borrower_user_id = p_user and l.loan_status = 'Requested' and l.lender_user_id is null and l.funded_at is null
  order by l.created_at desc limit 1;
  if v_hold is null or v_hold not in ('awaiting_proof', 'over_cap') then raise exception 'their request is not waiting for papers'; end if;
  if app_private.papers_pass(p_user) then raise exception 'they have a pass: no paper is needed'; end if;

  select coalesce(jsonb_agg(x || jsonb_build_object('added_at', now()) order by o), '[]'::jsonb), string_agg(x->>'label', ', ' order by o)
    into v_items, v_labels
  from jsonb_array_elements(app_private.papers_items(app_private.paper_states(p_user, app_private.papers_reasons(p_user)), array['missing', 'not_enough']))
       with ordinality t(x, o)
  where p_papers is null or x->>'id' = any(p_papers);
  if jsonb_array_length(v_items) = 0 then raise exception 'nothing is missing any more: tap Refresh'; end if;

  select * into n from public.proof_requests p where p.user_id = p_user
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1 for update;

  if n.id is not null and n.status = 'open' and n.expires_at > now() then
    -- What is already on it stays (a work ID, their files); a missing paper on it is named again, the others are added.
    select coalesce(jsonb_agg(case when exists (select 1 from jsonb_array_elements(v_items) x where app_private.paper_of_item(x) = app_private.paper_of_item(i))
                                   then app_private.papers_item_fresh(i - 'waiting', v_items) || jsonb_build_object('added_at', now()) else i end order by o), '[]'::jsonb)
      into v_kept
    from jsonb_array_elements(n.items) with ordinality t(i, o)
    -- one row per id: the bill of an earlier request gives way to the prescription of this one
    where not exists (select 1 from jsonb_array_elements(v_items) x
                      where x->>'id' = i->>'id' and app_private.paper_of_item(x) is distinct from app_private.paper_of_item(i));
    select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into v_new
    from jsonb_array_elements(v_items) with ordinality t(x, o)
    where not exists (select 1 from jsonb_array_elements(v_kept) i where app_private.paper_of_item(i) = app_private.paper_of_item(x));
    if jsonb_array_length(v_new) = 0 and coalesce(n.sent_at, n.created_at) > now() - interval '1 hour' then
      raise exception 'we asked them for this less than an hour ago';
    end if;
    v_ask := 'Please send: ' || v_labels || '.';
    v_old := case when exists (select 1 from jsonb_array_elements(v_kept) i where not (i ? 'added_at' and i->>'added_at' = v_items->0->>'added_at'))
                  then replace(coalesce(n.review_note, ''), coalesce(v_msg, ''), '') else '' end;
    update public.proof_requests p
    set items = v_kept || v_new,
        message = coalesce(v_msg, p.message),
        -- "Asked again" shows its note in place of the list, on the link and on their home screen: the note must name these
        -- too, and what we asked before stays on it while that is still on the link.
        review_note = case when p.review = 'ask_again'
                           then concat_ws(' ', nullif(left(btrim(replace(v_old, v_ask, '')), greatest(0, 499 - length(concat_ws(' ', v_msg, v_ask)))), ''), v_msg, v_ask)
                           else p.review_note end,
        told_papers = array(select distinct unnest(p.told_papers || array(select app_private.paper_of_item(x) from jsonb_array_elements(v_items) x))),
        sent_at = now(),
        expires_at = greatest(p.expires_at, now() + interval '7 days')
    where p.id = n.id
    returning p.id, p.token into v_id, v_token;
  else
    select coalesce(a.display_name, 'admin') into v_who from public.admin_users a where a.user_id = auth.uid() and a.active limit 1;
    insert into public.proof_requests (user_id, items, message, created_by, sent_at, told_papers)
    values (p_user, v_items, v_msg, coalesce(v_who, 'admin'), now(), array(select app_private.paper_of_item(x) from jsonb_array_elements(v_items) x))
    returning id, token into v_id, v_token;
  end if;
  perform app_private.proof_request_call('proof_request_send', v_id);
  return jsonb_build_object(
    'id', v_id, 'token', v_token, 'asked', v_labels, 'same_link', n.id is not distinct from v_id,
    -- When the proof guard takes the request off if nothing comes (null: it doesn't, a person decides).
    'remove_at', (select min(g.remove_at) from app_private.proof_guard_rows(now()) g where g.proof_id = v_id and g.kind = 'request'));
end;
$$;
revoke all on function public.admin_ask_papers(uuid, text[], text) from public, anon;
grant execute on function public.admin_ask_papers(uuid, text[], text) to authenticated, service_role;
