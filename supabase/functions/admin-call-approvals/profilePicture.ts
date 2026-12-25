// Where sign-in providers keep profile pictures. A new provider host has to be added here, else the team sees the initial.
const PICTURE_HOSTS = ['lh3.googleusercontent.com', 'platform-lookaside.fbsbx.com', 't.me'];
const PICTURE_HOST_ENDS = ['.fbcdn.net', '.line-scdn.net', '.tiktokcdn.com'];

const knownPicture = (raw: unknown, ownHost: string): string | null => {
   if (typeof raw !== 'string') return null;
   try {
      const u = new URL(raw);
      if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
      const host = u.hostname;
      if (ownHost && host === ownHost) return u.pathname.startsWith('/storage/v1/object/public/avatars/') ? u.href : null;
      return PICTURE_HOSTS.includes(host) || PICTURE_HOST_ENDS.some((end) => host.endsWith(end)) ? u.href : null;
   } catch {
      return null;
   }
};

/** The picture a sign-in provider gave us, or the avatar they uploaded. Only from places we know, else null. */
export const profilePicture = (meta: Record<string, unknown> | null | undefined, supabaseUrl: string): string | null => {
   const ownHost = URL.canParse(supabaseUrl) ? new URL(supabaseUrl).hostname : '';
   for (const key of ['avatar_url', 'picture', 'photo_url']) {
      const picture = knownPicture(meta?.[key], ownHost);
      if (picture) return picture;
   }
   return null;
};
