-- The app asks by itself for a paper a person's link forgot (George, 2026-12-18: "Yes, ask by itself").
-- Until now papers_ask stayed quiet while the newest link was a person's, so a paper that link never named was asked nowhere.
-- Now, from an hour after that link was last sent, sent back or reviewed, and only 8:00-21:00 in Manila:
--   their link is still open → the missing papers go on that link, they are told about those only, and the link's 24 hours
--                              (proof guard: reminders, then removed) start again
--   they sent it back        → one new link with the missing papers (next_to = the link a person still has to look at)
-- It asks for everything still missing in one message, and only when that link forgot at least one paper. Never asked: what
-- they answered "I can't get this" for, what waits for our look, people with a pass, Indonesia, test people. Each paper is
-- told once (told_papers).
-- The link they sent back is not forgotten either: while nobody has looked at it nothing is removed, and when the new ask
-- is settled the request waits on it again (proof_request_syncs_holds). The "Ask for missing papers" button does the same.
-- SWITCH: telegram_bot_settings 'papers_forgotten'. Anything but 'on' (no row) = as before.
alter table public.proof_requests add column if not exists next_to uuid references public.proof_requests(id) on delete set null;
comment on column public.proof_requests.next_to is 'Asked next to this link, which they sent back and a person had not looked at yet (papers_ask).';

-- A person's link that holds the request, and papers still missing that it never named. Pure but for the switch.
create or replace function app_private.papers_forgotten(n public.proof_requests, p_papers jsonb, p_now timestamptz)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'papers_forgotten'), 'off') = 'on'
    and n.status in ('open', 'submitted')
    and greatest(n.created_at, n.sent_at, n.submitted_at, n.reviewed_at, n.declined_at) <= p_now - interval '1 hour'
    and app_private.proof_guard_daytime(p_now) = p_now
    and exists (select 1 from jsonb_array_elements(app_private.papers_items(p_papers, array['missing', 'not_enough'])) x
                where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(n.items) = 'array' then n.items else '[]'::jsonb end) i
                                  where app_private.paper_of_item(i) = app_private.paper_of_item(x)));
$$;
revoke all on function app_private.papers_forgotten(public.proof_requests, jsonb, timestamptz) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.papers_ask(p_user uuid, p_reason text, p_pre_screening uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_papers jsonb;
  v_items jsonb;
  v_waiting jsonb;
  v_keep jsonb;
  v_new jsonb;
  v_told text[];
  v_parks boolean;
  v_own boolean;
  v_id uuid;
  v_labels text;
  n public.proof_requests;   -- their newest link
  t public.proof_requests;   -- the open link to use again
  v_forgot boolean := false; -- a person's link is the newest, and it never named a paper that is still missing
begin
  -- Two requests at the same moment must not make two asks.
  perform pg_advisory_xact_lock(hashtextextended('papers_rule:' || p_user::text, 0));
  select * into n from public.proof_requests p where p.user_id = p_user
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  v_parks := app_private.papers_link_parks(p_user);
  -- The request already waits on their newest link, and that one is a person's: sent and not looked at yet, or the
  -- team's own ask. The papers are looked at again when it is reviewed (no second message next to the team's).
  if v_parks and not app_private.papers_own_link(n) then
    if n.papers is not null then
      v_papers := app_private.paper_states(p_user, p_reason);
      update public.proof_requests p set papers = v_papers where p.id = n.id and p.papers is distinct from v_papers;
    end if;
    v_forgot := p_pre_screening is null and app_private.papers_forgotten(n, app_private.paper_states(p_user, p_reason), now());
    if not v_forgot then return null; end if;
  end if;
  if p_pre_screening is not null and exists (select 1 from public.proof_requests p where p.pre_screening_id = p_pre_screening) then
    return null;
  end if;
  -- ("Fund anyway" was for that one loan, papers_recheck: a later request is asked like anyone's.)
  -- Each paper with its state: one with nothing sent for it (or a send that is not enough) is asked; one that was sent
  -- and a person has to look at is NOT asked again: the request waits for a person, with no message to them.
  v_papers := app_private.paper_states(p_user, p_reason);
  v_items := app_private.papers_items(v_papers, array['missing', 'not_enough']);
  v_waiting := app_private.papers_items(v_papers, array['reading', 'waiting_team'], true);

  if jsonb_array_length(v_items) > 0 then
    -- Never a second link next to an open one. The newest open link; or, while their request waits on it, the newest
    -- link that ran out with one of these papers on it: opened again, so they are not told about the same paper twice.
    select p.id into v_id from public.proof_requests p
    where p.user_id = p_user
      and ((p.status = 'open' and p.expires_at > now())
           -- the rule's own "sent" link (only waiting papers on it) whose papers turned out not to be enough: open again
           or (p.status = 'submitted' and app_private.papers_own_link(p))
           or (p.status = 'open' and p.id = n.id
               and exists (select 1 from jsonb_array_elements(p.items) i cross join jsonb_array_elements(v_items) x
                           where app_private.paper_of_item(i) = app_private.paper_of_item(x))
               and exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.loan_status = 'Requested' and l.on_hold_reason = 'awaiting_proof')))
    -- Two open ones (the team made one next to the rule's): the one that already asks for most of these papers.
    order by (select count(*) from jsonb_array_elements(v_items) x
              where exists (select 1 from jsonb_array_elements(p.items) i where app_private.paper_of_item(i) = app_private.paper_of_item(x))) desc,
             coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
    if v_id is not null then
      select * into t from public.proof_requests p where p.id = v_id for update skip locked;
      if not found then return null; end if;                        -- they are sending it right now: the next look settles it
      v_own := app_private.papers_own_link(t);
      -- The papers it lacks, by paper (cf_bank on a team link is the history). On the rule's own link a paper that came
      -- in since is taken off, so they are not stopped by something we have.
      select t.told_papers || coalesce(array_agg(app_private.paper_of_item(i)) filter (where app_private.paper_of_item(i) is not null and i->>'waiting' is distinct from 'true'), '{}') into v_told
      from jsonb_array_elements(t.items) i;
      if t.funded_anyway_loan is not null and not v_parks then v_told := '{}'; end if;
      t.items := (select coalesce(jsonb_agg(i - 'waiting' order by o), '[]'::jsonb) from jsonb_array_elements(t.items) with ordinality a(i, o));
      select coalesce(jsonb_agg(case when app_private.paper_of_item(x) = any(v_told) then x else x || jsonb_build_object('added_at', now()) end
                                || case when v_forgot and t.id = n.id then '{"forgot": true}'::jsonb else '{}'::jsonb end order by o), '[]'::jsonb)
        into v_new
      from jsonb_array_elements(v_items) with ordinality a(x, o)
      where not exists (select 1 from jsonb_array_elements(t.items) i where app_private.paper_of_item(i) = app_private.paper_of_item(x));
      select coalesce(jsonb_agg(case when app_private.paper_of_item(i) is null or app_private.paper_of_item(i) = any(v_told) then i
                                     else i || jsonb_build_object('added_at', now()) end order by o), '[]'::jsonb) into v_keep
      from (select app_private.papers_item_fresh(z.i, v_items) as i, z.o from jsonb_array_elements(t.items) with ordinality z(i, o)) a
      where (not v_own
             or exists (select 1 from jsonb_array_elements(v_items) x where app_private.paper_of_item(x) = app_private.paper_of_item(i)))
        -- one item per id: the bill of an earlier request gives way to the prescription of this one
        and not exists (select 1 from jsonb_array_elements(v_new) x where x->>'id' = i->>'id');
      select 'Please send: ' || string_agg(x->>'label', ', ' order by o) || '.' into v_labels
      from jsonb_array_elements(v_new) with ordinality a(x, o) where x ? 'added_at';
      v_items := v_keep || v_new;
      if v_items is distinct from t.items or t.status <> 'open' or not v_parks or t.expires_at <= now() then
        update public.proof_requests p
        set items = v_items, papers = v_papers, status = 'open', submitted_at = case when t.status = 'open' then p.submitted_at end,
            told_papers = array(select distinct unnest(v_told || array(select app_private.paper_of_item(x) from jsonb_array_elements(v_items) x
                                                                       where app_private.paper_of_item(x) is not null))),
            pre_screening_id = coalesce(p.pre_screening_id, p_pre_screening),
            sent_at = case when v_parks and t.status = 'open' and t.id = n.id then p.sent_at
                           when v_parks and t.status = 'open' and not v_forgot then p.sent_at else now() end,
            next_to = case when v_forgot and n.status = 'submitted' then n.id else p.next_to end,
            -- "Asked again" shows its note in place of the list (the link, their home screen): it must name what is added.
            review_note = case when p.review = 'ask_again' and v_labels is not null
                               then concat_ws(' ', nullif(left(btrim(coalesce(p.review_note, '')), greatest(0, 499 - length(v_labels))), ''), v_labels)
                               else p.review_note end,
            expires_at = greatest(p.expires_at, now() + interval '7 days')
        where p.id = t.id;
      elsif t.papers is distinct from v_papers then
        update public.proof_requests p set papers = v_papers where p.id = t.id;
      end if;
      -- Told only about what is new (proofRequests.ts names the items added since it was last sent).
      if exists (select 1 from jsonb_array_elements(v_items) x where not app_private.paper_of_item(x) = any(v_told)) then perform app_private.proof_request_call('proof_request_send', t.id); end if;
      return t.id;
    end if;
    insert into public.proof_requests (user_id, items, created_by, papers, pre_screening_id, told_papers, next_to)
    values (p_user, v_items, 'Papers rule', v_papers, p_pre_screening, array(select app_private.paper_of_item(x) from jsonb_array_elements(v_items) x),
            case when v_forgot then n.id end)
    returning id into v_id;
    perform app_private.proof_request_call('proof_request_send', v_id);
    return v_id;
  end if;

  if jsonb_array_length(v_waiting) = 0 or v_parks then return null; end if;
  -- Everything not done was sent (the loan form, a team link, "paid in cash"); a person looks. "Submitted" = the proof
  -- guard parks the request (awaiting_proof); the team is told now, nothing is sent to them.
  insert into public.proof_requests (user_id, items, created_by, papers, pre_screening_id, status, submitted_at, sent_at)
  values (p_user, v_waiting, 'Papers rule', v_papers, p_pre_screening, 'submitted', now(), now())
  returning id into v_id;
  perform app_private.proof_request_call('papers_waiting', v_id);
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION app_private.proof_came_in(p_link uuid, p_loan uuid, p_sent boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from (select p.*, l.created_at as loan_at, l.on_hold_since as held_at, greatest(case when p.review = 'ask_again' then p.reviewed_at end, p.declined_at) as no_at
          from public.proof_requests p
          join public.loans l on l.id = p_loan or (l.borrower_user_id = p.user_id and l.loan_status = 'Requested'
                                                   and l.on_hold_reason = 'awaiting_proof' and l.created_at > now() - interval '7 days')
          where p.id = p_link) k
    cross join lateral (select greatest(least(coalesce(k.sent_at, k.created_at), greatest(k.created_at, k.loan_at)), k.no_at) as at) since
    where app_private.proof_sent_elsewhere(k.user_id, since.at)
       or exists (select 1 from public.messenger_attachments m where m.user_id = k.user_id and coalesce(m.sent_at, m.created_at) > since.at)
       or exists (select 1 from public.borrower_statements b where b.user_id = k.user_id and b.submitted_at > since.at)
       or exists (select 1 from public.evidence_card_attempts e where e.user_id = k.user_id and e.created_at > since.at)
       or exists (select 1 from public.proof_requests q where q.user_id = k.user_id
                  and (q.submitted_at > since.at
                       or (q.id <> k.id and q.review = 'ok' and q.reviewed_at > since.at and coalesce(q.reviewed_by, '') not like 'Papers %')))
       or exists (select 1 from public.income_documents d where d.user_id = k.user_id
                  and (d.password_at > since.at
                       or (d.decision = 'approved' and d.decided_at > since.at and coalesce(d.decided_by, 'auto') not like 'auto%')
                       or (d.created_at > k.no_at - interval '14 days'
                           and (d.analyzed_at > k.no_at or (d.decision is null and (d.status <> 'done' or d.verdict = 'needs_review'))))))
       or not p_sent and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end) i
                  where (i->>'added_at')::timestamptz > greatest(k.held_at, k.no_at)
                    -- added to a person's link that is still open: that link's reminders go on, its 24 hours start again
                    and not i ? 'forgot'
                    and not exists (select 1 from public.loans x where x.borrower_user_id = k.user_id and x.on_hold_since = (i->>'added_at')::timestamptz)
                    and not (i->>'id' = 'papers_bill' and k.papers @> '[{"id": "papers_bill", "state": "missing"}]'
                             and not exists (select 1 from public.evidence_card_attempts e where e.user_id = k.user_id and e.card = 'bill' and e.created_at > now() - interval '30 days')))
       -- What they sent on a person's link waits for us to look: never removed for being slow meanwhile.
       or (not p_sent and exists (select 1 from public.proof_requests q where q.id = k.next_to and q.status = 'submitted'))
       or (not p_sent and k.no_at is null and k.held_at > k.loan_at and k.items @> '[{"id": "papers_pay_lands"}]' and k.items->1 is null));
$function$;

CREATE OR REPLACE FUNCTION app_private.proof_request_syncs_holds()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  back uuid[];
begin
  begin
    -- This ask went out next to a person's link nobody had looked at. It is settled now, so that link is the newest again:
    -- the request waits on it, and the team is reminded of it, until a person looks.
    if new.status = 'reviewed' and new.next_to is not null then
      update public.proof_requests q set sent_at = now()
      where q.id = new.next_to and q.status = 'submitted' and coalesce(q.sent_at, q.created_at) < coalesce(new.sent_at, new.created_at);
    end if;
    back := app_private.sync_proof_holds(new.user_id);
    -- Reviewed OK: whoever funds is told it is back on the board.
    if new.status = 'reviewed' and cardinality(back) > 0 then perform app_private.proof_request_call('proof_back_on_board', new.id); end if;
  exception when others then
    raise warning 'proof hold sync failed: %', sqlerrm;
  end;
  return new;
end;
$function$;

-- The button's new link: the same, next to the link they sent back.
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
    insert into public.proof_requests (user_id, items, message, created_by, sent_at, told_papers, next_to)
    values (p_user, v_items, v_msg, coalesce(v_who, 'admin'), now(), array(select app_private.paper_of_item(x) from jsonb_array_elements(v_items) x),
            case when n.status = 'submitted' then n.id end)
    returning id, token into v_id, v_token;
  end if;
  perform app_private.proof_request_call('proof_request_send', v_id);
  return jsonb_build_object(
    'id', v_id, 'token', v_token, 'asked', v_labels, 'same_link', n.id is not distinct from v_id,
    -- When the proof guard takes the request off if nothing comes (null: it doesn't, a person decides).
    'remove_at', (select min(g.remove_at) from app_private.proof_guard_rows(now()) g where g.proof_id = v_id and g.kind = 'request'));
end;
$$;
