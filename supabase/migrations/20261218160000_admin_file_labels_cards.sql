-- Admin, "Files they sent" and the Requests page: also list the bill and GScore photos sent from the loan form.
--
-- A bill photo the AI read has a copy in document_scans, so it is already listed. A GScore photo has none, and a photo
-- the AI could not get through may have none either: both were saved in storage (bucket income-docs) and shown to nobody.
-- public.admin_file_labels now also returns them as `cards`: path, card (bill / gscore), readable, failed, at.
--
-- Read only, admins only, nothing else changes: `checks` and `sent_for` are as before (20261216210000).
-- Edge functions: none. Safe to run twice.
-- ROLLBACK: run the admin_file_labels part of 20261216210000_file_label_checks.sql again.
-- Tests: supabase/tests/file_label_checks.test.sql

create or replace function public.admin_file_labels(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'checks', (
      select coalesce(jsonb_agg(jsonb_build_object('path', c.path, 'shown', c.shown, 'verdict', c.verdict, 'correct', c.correct,
               'by', coalesce(u.display_name, u.username), 'at', c.checked_at) order by c.checked_at desc), '[]'::jsonb)
        from public.file_label_checks c left join public.users u on u.id = c.checked_by
       where c.user_id = p_user_id),
    'sent_for', (
      select coalesce(jsonb_object_agg(s.doc_id, s.paper), '{}'::jsonb) from public.paper_sends s where s.user_id = p_user_id),
    'cards', (
      select coalesce(jsonb_agg(jsonb_build_object('path', a.path, 'card', a.card, 'readable', a.readable, 'failed', a.failed,
               'at', a.created_at) order by a.created_at desc), '[]'::jsonb)
        from public.evidence_card_attempts a where a.user_id = p_user_id and a.path is not null)
  );
end;
$$;

revoke all on function public.admin_file_labels(uuid) from public, anon;
grant execute on function public.admin_file_labels(uuid) to authenticated;
