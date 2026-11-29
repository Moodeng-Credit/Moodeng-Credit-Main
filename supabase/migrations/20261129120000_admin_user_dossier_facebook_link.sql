-- admin_user_dossier: + messenger_psid (SendPulse contact id, for the Messenger chat link) and
-- facebook_code (their MDNG-XXXXXX Messenger confirm code) so Admin → user page can link to them on
-- Facebook. Patched in place (adds two keys to the user object) so the rest of the function is untouched.

do $patch$
declare
  def text := pg_get_functiondef('public.admin_user_dossier(uuid)'::regprocedure);
  anchor text := '''journey_videos_watched'', u.journey_videos_watched';
begin
  if position('''facebook_code''' in def) > 0 then
    return; -- already patched
  end if;
  if position(anchor in def) = 0 then
    raise exception 'admin_user_dossier: anchor not found';
  end if;
  def := replace(def, anchor, anchor || ',
        ''messenger_psid'', u.messenger_psid,
        ''facebook_code'', (
          select c.code from public.contact_verification_codes c
          where c.user_id = u.id and c.channel = ''messenger''
          order by c.verified_at desc nulls last, c.created_at desc limit 1
        )');
  execute def;
end
$patch$;
