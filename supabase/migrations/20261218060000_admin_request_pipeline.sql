-- Admin → Requests as a pipeline (George, 2026-12-18: "We don't know what the requests are… We need an actual
-- visualization, like a pipeline, of each piece of information that goes through and where they're stuck").
--
-- 1) public.admin_request_pipeline(p_days): one row per person with a request in motion: a form started and not sent,
--    a request sent and still waiting (any age: stale ones stay visible), one funded or removed in the last p_days.
--    Per person: what they typed, the request, each paper the form wants (same chain as public.my_papers, read with
--    the request's reason), the team's proof link (asked, opened, sent, looked at), the pass, a loan still out.
--    Read only, admins only. Where they are stuck is worked out in the app (src/app/admin/requestPipeline.ts).
--
-- 2) public.admin_request_approve(p_user, p_reason): the Approve button. Before this, Approve only gave the papers pass,
--    and a request parked for a team proof link stayed parked (checked on live 12-18 in a rolled-back transaction: the
--    pass alone released 0 of 3; "Looks good" on the link released 2; pass + "Looks good" released all 3). Now, as one
--    step: the pass when a paper is still not done (public.papers_pass_set: one loan, 7 days, the reason), "Looks good"
--    on every link still open or sent (public.review_proof_request, with the admin's name), then the hold is checked
--    again. A request still held after that (a missed call, a rejected account) stays held and the answer says so.
--    The borrower is not messaged by this.
--
-- ROLLBACK: drop function public.admin_request_pipeline(integer), public.admin_request_approve(uuid, text);

create or replace function public.admin_request_pipeline(p_days integer default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 30)));
  v_rule boolean;
  v_park boolean;
  out jsonb := '[]'::jsonb;
  u public.users;
  v_draft jsonb;
  v_req jsonb;
  v_reason text;
  v_papers jsonb;
  v_pass jsonb;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  v_rule := coalesce(app_private.papers_rule_on(), false);
  v_park := coalesce((select s.is_on from app_private.proof_guard_settings() s), false);

  for u in
    select x.* from public.users x
    where not coalesce(x.is_test, false) and x.id in (
      select d.user_id from public.loan_request_drafts d where d.sent_at is null and d.updated_at >= v_since
      union select l.borrower_user_id from public.loans l where l.loan_status = 'Requested' and not coalesce(l.is_test, false)
      union select l.borrower_user_id from public.loans l where l.funded_at >= v_since and not coalesce(l.is_test, false)
      union select a.target_user_id from public.admin_audit_logs a where a.action = 'loan_request_removed' and a.created_at >= v_since
    )
    limit 300
  loop
    -- A form started and not sent, unless a loan came after its last change (the same rule as the old list).
    select jsonb_build_object('amount', d.amount, 'repay', d.repay, 'reason', d.reason, 'due_date', d.due_date,
             'stopped_at', d.stopped_at, 'started_at', d.started_at, 'updated_at', d.updated_at)
      into v_draft
      from public.loan_request_drafts d
      where d.user_id = u.id and d.sent_at is null and d.updated_at >= v_since
        and not exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.created_at >= d.updated_at);

    select jsonb_build_object('id', l.id, 'amount', l.loan_amount, 'repay', l.total_repayment_amount, 'reason', l.reason,
             'due_date', l.due_date, 'created_at', l.created_at, 'hold', l.on_hold_reason, 'hold_since', l.on_hold_since),
           l.reason
      into v_req, v_reason
      from public.loans l
      where l.borrower_user_id = u.id and l.loan_status = 'Requested' and not coalesce(l.is_test, false)
      order by l.created_at desc limit 1;
    if v_req is null then v_reason := v_draft->>'reason'; end if;

    select jsonb_build_object('reason', p.reason, 'ends_at', p.ends_at,
             'by', (select coalesce(g.display_name, g.username) from public.users g where g.id = p.given_by))
      into v_pass
      from public.paper_passes p
      where p.user_id = u.id and p.cancelled_at is null and now() < p.ends_at
      order by p.created_at desc limit 1;

    v_papers := null;
    if (v_req is not null or v_draft is not null) and v_rule and v_pass is null and u.market is distinct from 'ID' then
      begin
        v_papers := app_private.papers_with_names(u.id,
          app_private.papers_with_questions(u.id, app_private.paper_states(u.id, coalesce(v_reason, ''))));
      exception when others then
        raise warning 'admin_request_pipeline(%): %', u.id, sqlerrm;
        v_papers := null;
      end;
    end if;

    out := out || jsonb_build_array(jsonb_build_object(
      'user_id', u.id,
      'username', u.username,
      'name', nullif(btrim(coalesce(u.display_name, '')), ''),
      'access', u.loan_access_status,
      'limit', u.cs,
      'market', u.market,
      'rule_on', v_rule,
      'park', v_park,
      'pass', v_pass,
      'papers', v_papers,
      'draft', v_draft,
      'request', v_req,
      'link', (select jsonb_build_object('id', pr.id, 'status', pr.status, 'review', pr.review, 'created_at', pr.created_at,
                 'sent_at', pr.sent_at, 'opened_at', pr.opened_at, 'submitted_at', pr.submitted_at, 'reviewed_at', pr.reviewed_at,
                 'reviewed_by', pr.reviewed_by, 'reminded_at', pr.reminded_at, 'declined_at', pr.declined_at,
                 'removed_at', pr.loan_removed_at, 'items', jsonb_array_length(coalesce(pr.items, '[]'::jsonb)))
               from public.proof_requests pr
               where pr.user_id = u.id and pr.created_at >= now() - interval '30 days'
               order by pr.created_at desc limit 1),
      'funded', (select jsonb_build_object('id', l.id, 'amount', l.loan_amount, 'created_at', l.created_at, 'funded_at', l.funded_at)
                 from public.loans l
                 where l.borrower_user_id = u.id and l.funded_at >= v_since and not coalesce(l.is_test, false)
                 order by l.funded_at desc limit 1),
      'removed', (select jsonb_build_object('at', a.created_at, 'amount', a.metadata->>'loan_amount',
                    'why', a.metadata->>'reason_label', 'via', a.metadata->>'via')
                  from public.admin_audit_logs a
                  where a.action = 'loan_request_removed' and a.target_user_id = u.id and a.created_at >= v_since
                  order by a.created_at desc limit 1),
      'out', (select jsonb_build_object('id', l.id, 'amount', l.loan_amount, 'repay', l.total_repayment_amount, 'due_date', l.due_date)
              from public.loans l
              where l.borrower_user_id = u.id and l.funded_at is not null and l.repaid_at is null
                and l.repayment_status is distinct from 'Paid' and not coalesce(l.is_test, false)
              order by l.created_at desc limit 1)
    ));
  end loop;
  return out;
end;
$$;

create or replace function public.admin_request_approve(p_user uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := left(btrim(coalesce(p_reason, '')), 300);
  v_pass_given boolean := false;
  v_links int := 0;
  r record;
  v_req public.loans;
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if char_length(v_reason) < 3 then raise exception 'a reason is needed'; end if;
  if exists (select 1 from public.users u where u.id = p_user and u.loan_access_status is distinct from 'approved') then
    raise exception 'not approved to borrow: decide on their page first';
  end if;

  -- The pass, only when the papers rule would still stop them (a paper not done) and none is running.
  if app_private.papers_rule_on() and not app_private.papers_pass(p_user) and exists (
       select 1 from jsonb_array_elements(coalesce(app_private.paper_states(p_user, coalesce(
         (select l.reason from public.loans l where l.borrower_user_id = p_user and l.loan_status = 'Requested' order by l.created_at desc limit 1),
         (select d.reason from public.loan_request_drafts d where d.user_id = p_user), '')), '[]'::jsonb)) p
       where p->>'state' is distinct from 'done') then
    perform public.papers_pass_set(p_user, v_reason);
    v_pass_given := true;
  end if;

  -- "Looks good" on every team link still waiting (asked and not answered, or answered and not looked at).
  for r in select pr.id from public.proof_requests pr where pr.user_id = p_user and pr.status in ('open', 'submitted') loop
    perform public.review_proof_request(r.id, 'ok', v_reason);
    v_links := v_links + 1;
  end loop;

  perform app_private.sync_proof_holds(p_user);

  select * into v_req from public.loans l
  where l.borrower_user_id = p_user and l.loan_status = 'Requested' order by l.created_at desc limit 1;
  return jsonb_build_object(
    'ok', true,
    'pass_given', v_pass_given,
    'links_ok', v_links,
    'request', case when v_req.id is null then null else jsonb_build_object('id', v_req.id, 'hold', v_req.on_hold_reason) end
  );
end;
$$;

revoke all on function public.admin_request_pipeline(integer), public.admin_request_approve(uuid, text) from public, anon;
grant execute on function public.admin_request_pipeline(integer), public.admin_request_approve(uuid, text) to authenticated;
