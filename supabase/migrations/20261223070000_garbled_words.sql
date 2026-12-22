-- GARBLED PRINT GETS ITS OWN ASK (George, 2026-12-22; supabase/functions/_shared/garbledWords.ts).
--
-- A paper whose printed words came out wrong ("Unfiorm", "Metocbark") is refused with resend_reason 'garbled_print'.
-- paper_states gives the loan form that code, so its row says "We can't use this photo. Message us on Facebook to
-- continue." and not "We can't read this". An old app that does not know the code shows its default line.
-- admin_rules_map: the switch garbled_words, so the rules map says whether the rule is on.
--
-- The rule itself is OFF until telegram_bot_settings.garbled_words = 'on'. Safe to run twice.
-- ROLLBACK: set garbled_words to 'off'. The extra code line and key do nothing without it.

create or replace function pg_temp.patch(p_fn text, p_old text, p_new text, p_times int default 1)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn::regprocedure);
  n int := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
begin
  if strpos(v_def, p_new) > 0 then return; end if;   -- run twice
  if n <> p_times then raise exception '% has the text % times, not %: %', p_fn, n, p_times, p_old; end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

do $do$
begin
  perform pg_temp.patch('app_private.paper_states(uuid, text)',
    $a$                      when 'cut_off' then 'cut_off'
$a$,
    $b$                      when 'cut_off' then 'cut_off'
                      when 'garbled_print' then 'garbled_print'
$b$);
end;
$do$;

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
        'unread_photo_blocks', 'garbled_words')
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
