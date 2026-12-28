-- "Who invited you?" moved from the first screen of sign-up to the loan form (George, 2026-12-28). A friend's code was
-- refused once an account was 14 days old, so someone who asks for their first loan later could not give it any more.
-- Now it works until their first request, like a team code (redeem_referral_code). Everything else stays: one inviter
-- per person, never your own code, blocked codes, and nothing once a loan row exists.
-- Patched in place from the live text; stops if the lines are not there.
do $patch$
declare
  v_def text := pg_get_functiondef('public.redeem_friend_invite(text)'::regprocedure);
  v_old constant text := ' or v_created_at < now() - interval ''14 days''';
  v_new text;
begin
  if position(v_old in v_def) > 0 then
    v_new := replace(v_def, v_old, '');
    if length(v_def) - length(v_new) <> 2 * length(v_old) then
      raise exception 'redeem_friend_invite changed, patch by hand';
    end if;
    execute v_new;
  elsif v_def like '%14 days%' then
    raise exception 'redeem_friend_invite changed, patch by hand';
  end if;
end;
$patch$;
