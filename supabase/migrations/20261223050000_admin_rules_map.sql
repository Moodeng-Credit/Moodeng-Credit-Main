-- Admin: the rules map (George, 2026-12-22: "list all the rules we have as visualizations … make it interactable with
-- what the person sent"). The list and the drawing are in the app (src/app/admin/rulesMap). This gives it the two
-- things an admin's browser cannot read by itself:
--   switches: the live value of each rule's switch or number, so a rule that is off says so. A fixed list of keys:
--             telegram_bot_settings also holds secrets, and none of those can come out here.
--   declines: loan requests a rule turned down (public.request_declines) for the people asked for, last 30 days.
-- Read only, admins only. ROLLBACK: drop function public.admin_rules_map(uuid[]);
create or replace function public.admin_rules_map(p_users uuid[] default '{}')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'switches', coalesce((
      select jsonb_object_agg(s.key, s.value) from public.telegram_bot_settings s
      where s.key in ('prescreen_auto_good_at', 'prescreen_auto_reject', 'prescreen_auto_reject_at', 'goal_check', 'paper_cut_off',
        'proof_required', 'papers_rule', 'electric_bill_always', 'paper_checks', 'raise_needs_proof', 'request_decline',
        'proof_guard', 'signup_no_papers', 'income_doc_gambling_reject', 'linked_auto_reject', 'linked_auto_block', 'linked_new_hold',
        'unread_photo_blocks')
    ), '{}'::jsonb),
    'declines', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', d.user_id, 'reasons', d.reasons, 'mode', d.mode, 'created_at', d.created_at)
               order by d.created_at desc)
      from public.request_declines d
      where d.user_id = any (coalesce(p_users, '{}')) and d.created_at > now() - interval '30 days'
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.admin_rules_map(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_rules_map(uuid[]) to authenticated;
