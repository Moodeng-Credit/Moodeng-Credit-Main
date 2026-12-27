-- MOODENG.APP/PAPERS ASKS FOR EVERY PAPER STILL MISSING, ALSO WHEN OUR TEAM SENT THEM A LINK (George, 2026-12-27: "Yes, fix it").
-- With a link of our team open, the page opened that link as it was. When another paper was missing too, they had just been
-- told about it and found no place to send it.
-- Now the page first puts what is missing on that link, and then opens it. One link, never a second one next to it
-- (app_private.papers_ask adds to a team link the same way). What our team asked stays as it was, and comes first.
--   * Which papers: app_private.owed_papers, as for the link this function makes itself.
--   * Not on a link about betting, a promise to sign, an agent's proof, or with only our own question on it: those are read
--     in their own way.
--   * Not while a request of theirs waits: the loan form and the papers rule ask for those papers.
--   * Nobody is messaged. told_papers: they see them on the page, so the papers rule does not message them about the same ones.
-- Only when they open moodeng.app/papers themselves. A link opened straight from the chat asks what our team picked.
-- Undo: open_my_papers as in 20261227110000_card_owed_papers.sql.
create or replace function public.open_my_papers()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_card jsonb;
  v_link text;
  v_rows jsonb;
  v_items jsonb;
  v_token text;
  k public.proof_requests;
begin
  if v_uid is null then return jsonb_build_object('token', null); end if;
  perform pg_advisory_xact_lock(hashtextextended('papers_rule:' || v_uid::text, 0));
  v_card := public.my_next_step();
  v_link := v_card ->> 'link';
  if v_link like '/proof/%' then
    v_token := substr(v_link, 8);
    -- Whatever goes wrong here, they still get to their link.
    begin
      select * into k from public.proof_requests p
       where p.token = v_token and p.user_id = v_uid and p.status = 'open' and p.expires_at > now()
         and v_card ->> 'step' = 'answer' and coalesce(p.created_by, '') <> 'Betting rule' and jsonb_typeof(p.items) = 'array'
         and exists (select 1 from jsonb_array_elements(p.items) i where i ->> 'kind' = 'proof')
         and not exists (select 1 from jsonb_array_elements(p.items) i
                          where i ->> 'kind' = 'promise' or i ->> 'id' in ('bet_promise', 'bet_explain', 'agent_page', 'agent_account', 'applicant_ask'))
         and not exists (select 1 from public.loans l where l.borrower_user_id = v_uid and l.loan_status = 'Requested' and l.funded_at is null
                          and not coalesce(l.is_test, false) and l.created_at > now() - interval '7 days')
         for update;
      if found then
        v_items := app_private.papers_items(app_private.owed_papers(v_uid, app_private.person_papers(v_uid) -> 'rows'), array['missing', 'not_enough']);
        -- By paper, not by id: "wallet" on a team link is the history (app_private.paper_of_item).
        select jsonb_agg(x order by o) into v_items from jsonb_array_elements(v_items) with ordinality t(x, o)
         where not exists (select 1 from jsonb_array_elements(k.items) i
                            where i ->> 'id' = x ->> 'id' or app_private.paper_of_item(i) = app_private.paper_of_item(x));
        if v_items is not null then
          update public.proof_requests p
             set items = k.items || v_items,
                 told_papers = array(select distinct unnest(k.told_papers || array(select coalesce(app_private.paper_of_item(i), i ->> 'id') from jsonb_array_elements(v_items) i)))
           where p.id = k.id;
        end if;
      end if;
    exception when others then
      raise warning 'open_my_papers: %', sqlerrm;
    end;
    return jsonb_build_object('token', v_token);
  end if;
  if v_link is distinct from '/papers' then return jsonb_build_object('token', null); end if;
  v_rows := app_private.person_papers(v_uid) -> 'rows';
  v_items := app_private.papers_items(app_private.owed_papers(v_uid, v_rows), array['missing', 'not_enough']);
  if jsonb_array_length(v_items) = 0 then return jsonb_build_object('token', null); end if;
  insert into public.proof_requests (user_id, items, created_by, papers, told_papers)
  values (v_uid, v_items, 'Papers rule', v_rows, array(select i ->> 'id' from jsonb_array_elements(v_items) i))
  returning token into v_token;
  return jsonb_build_object('token', v_token);
end;
$$;
revoke all on function public.open_my_papers() from public, anon;
grant execute on function public.open_my_papers() to authenticated;
