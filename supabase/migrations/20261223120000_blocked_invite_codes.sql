-- Invite codes that must never credit anyone again (George 2026-12-22, the MAHJID case: "anything Mahjid related, ban and
-- stop"). The team code MAHJID was already off (is_active = false); his two accounts' personal codes still worked.
-- A code in this table: no suggestion while typing, no inviter name on /invite, and no credit, even if the team code is
-- switched back on by mistake. The app shows a scam warning for the same codes (src/lib/blockedInvite.ts).
-- UNDO one code: delete from app_private.blocked_invite_codes where code = '…';
-- ROLLBACK: re-create the four functions without the blocked_invite_codes lines, then drop the table and the helper.
set lock_timeout = '5s';

create table if not exists app_private.blocked_invite_codes (
  code text primary key check (code = upper(btrim(code)) and code <> ''),
  reason text not null,
  created_at timestamptz not null default now()
);
alter table app_private.blocked_invite_codes enable row level security;
revoke all on app_private.blocked_invite_codes from public, anon, authenticated;

insert into app_private.blocked_invite_codes (code, reason) values
  ('MAHJID', 'scammer, banned 2026-12-22'),
  ('MMYMTN27537', 'scammer, banned 2026-12-22 (personal code)'),
  ('FHSUWU03816', 'scammer, banned 2026-12-22 (personal code, second account)')
on conflict (code) do nothing;

create or replace function app_private.invite_code_is_blocked(p_code text)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select exists (select 1 from app_private.blocked_invite_codes b where b.code = upper(btrim(coalesce(p_code, ''))));
$function$;
revoke all on function app_private.invite_code_is_blocked(text) from public, anon, authenticated;

-- The four functions that read a code, patched in place from their live text; stops if a line to patch is not there.
do $patch$
declare
  v_def text;
  v_new text;
begin
  -- Personal and team codes added after sign-up.
  v_def := pg_get_functiondef('public.redeem_friend_invite(text)'::regprocedure);
  if v_def not like '%invite_code_is_blocked%' then
    v_new := replace(v_def,
      E'  select user_id into v_referrer from public.borrower_invite_codes where code = v_code;',
      E'  if app_private.invite_code_is_blocked(v_code) then\n    return ''invalid_code'';\n  end if;\n\n  select user_id into v_referrer from public.borrower_invite_codes where code = v_code;');
    if v_new = v_def then raise exception 'redeem_friend_invite changed, patch by hand'; end if;
    execute v_new;
  end if;

  -- Team codes.
  v_def := pg_get_functiondef('public.redeem_referral_code(text)'::regprocedure);
  if v_def not like '%invite_code_is_blocked%' then
    v_new := replace(v_def,
      E'  where public.referral_codes.code = clean_code\n',
      E'  where public.referral_codes.code = clean_code\n    and not app_private.invite_code_is_blocked(clean_code)\n');
    if v_new = v_def then raise exception 'redeem_referral_code changed, patch by hand'; end if;
    execute v_new;
  end if;

  -- "You're invited by …" on /invite/CODE.
  v_def := pg_get_functiondef('public.get_invite_inviter(text)'::regprocedure);
  if v_def not like '%invite_code_is_blocked%' then
    v_new := replace(v_def,
      E'c.code = upper(trim(p_code))',
      E'c.code = upper(trim(p_code)) and not app_private.invite_code_is_blocked(p_code)');
    if v_new = v_def then raise exception 'get_invite_inviter changed, patch by hand'; end if;
    execute v_new;
  end if;

  -- The code that finishes itself while they type.
  v_def := pg_get_functiondef('public.suggest_invite_code(text)'::regprocedure);
  if v_def not like '%invite_code_is_blocked%' then
    v_new := replace(replace(v_def,
      E'      where c.code = v_text;',
      E'      where c.code = v_text and not app_private.invite_code_is_blocked(c.code);'),
      E'      and rc.is_active = true\n',
      E'      and rc.is_active = true\n      and not app_private.invite_code_is_blocked(rc.code)\n');
    if v_new = v_def then raise exception 'suggest_invite_code changed, patch by hand'; end if;
    execute v_new;
  end if;
end;
$patch$;
