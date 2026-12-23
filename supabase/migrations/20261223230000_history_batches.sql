-- A history sent in batches (George, 2026-12-23: "they add 10, and they add 10, and then processes, and then offers them
-- finished or add more"). The loan form takes up to 20 files and sends them 10 at a time, one right after the other.
--
-- 1. paper_states looked at the newest send only: it could say "not enough" while the batch before it was still being
--    read, and never named a blurry photo or a locked PDF in an earlier batch. Now it looks at all batches of one sitting.
-- 2. 10 sends a day, not 5: a history alone can be 2 to 4, and payslips and the pay account come on top.
-- Undo: take the history_batch call out of paper_states, "10 then" back to "5 then" in submit_income_document.

-- The batches of one sitting = sends of this history within 2 minutes before the newest one (the form uploads everything
-- first, then sends the batches back to back). Still being read = wait. A fault in an earlier batch is named instead of
-- only "days missing". Anything else stays as the newest send says.
create or replace function app_private.history_batch(p_user uuid, p_doc uuid, p_state text, p_code text)
returns table(state text, code text, doc uuid)
language plpgsql stable security definer set search_path to '' as $$
declare
  v_last timestamptz;
  f record;
begin
  state := p_state; code := p_code; doc := p_doc;
  select s.created_at into v_last from public.paper_sends s where s.doc_id = p_doc and s.user_id = p_user;
  if v_last is not null then
    if exists (select 1 from public.paper_sends s join public.income_documents i on i.id = s.doc_id
               where s.user_id = p_user and s.paper = 'papers_history' and s.doc_id <> p_doc
                 and s.created_at between v_last - interval '2 minutes' and v_last
                 and i.status in ('pending', 'processing') and i.created_at > now() - interval '3 minutes') then
      state := 'reading'; code := null;
    elsif p_state = 'not_enough' and p_code in ('short_history', 'old_history') then
      select i.id, i.resend_reason, coalesce(i.extracted->>'readable', 'true') = 'false' as blurry into f
      from public.paper_sends s join public.income_documents i on i.id = s.doc_id
      where s.user_id = p_user and s.paper = 'papers_history' and s.doc_id <> p_doc
        and s.created_at between v_last - interval '2 minutes' and v_last
        and i.decision is null and i.status not in ('pending', 'processing')
        and ((i.verdict = 'resend' and i.resend_reason in ('password_protected', 'cut_off', 'garbled_print', 'unreadable'))
             or coalesce(i.extracted->>'readable', 'true') = 'false')
      order by (i.resend_reason = 'password_protected') desc nulls last, s.created_at desc limit 1;
      if found then
        doc := f.id;
        code := case f.resend_reason when 'password_protected' then 'locked_pdf' when 'cut_off' then 'cut_off'
                                     when 'garbled_print' then 'garbled_print' else 'unreadable' end;
      end if;
    end if;
  end if;
  return next;
end;
$$;
revoke all on function app_private.history_batch(uuid, uuid, text, text) from public, anon, authenticated;

do $do$
declare
  v_def text := pg_get_functiondef('app_private.paper_states(uuid,text)'::regprocedure);
  v_old text := $o$      if v_state in ('missing', 'not_enough') then v_link := app_private.paper_link_state(p_user, x->>'id'); end if;$o$;
begin
  if position('history_batch(' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then raise exception 'paper_states is not as expected'; end if;
  execute replace(v_def, v_old, $n$      -- Sent in batches: all of them read first, and a fault in an earlier one is named (history_batch).
      if x->>'id' = 'papers_history' and v_doc is not null and v_state <> 'done' then
        select b.state, b.code, b.doc into v_state, v_code, v_doc from app_private.history_batch(p_user, v_doc, v_state, v_code) b;
      end if;
$n$ || v_old);
end
$do$;

do $do$
declare
  v_def text := pg_get_functiondef('public.submit_income_document(jsonb,text,numeric,numeric)'::regprocedure);
  v_old text := $o$interval '1 day') >= 5 then$o$;
begin
  if position($n$interval '1 day') >= 10 then$n$ in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then raise exception 'submit_income_document is not as expected'; end if;
  execute replace(v_def, v_old, $n$interval '1 day') >= 10 then$n$);
end
$do$;
