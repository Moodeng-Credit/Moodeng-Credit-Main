// A saved Facebook profile address, as the team sees it. No imports and no Deno here: loanNotifications.ts is also read by the app's tests.

const FACEBOOK_HOSTS = ['facebook.com', 'fb.com', 'fb.me', 'm.me', 'messenger.com'];

// As long as save_my_facebook_profile keeps.
const MAX_LINK = 300;

/** A saved profile address as a parsed https link on Facebook or Messenger; anything else is null. Pure. */
export const facebookProfileLink = (raw: string | null | undefined): string | null => {
   const v = (raw ?? '').trim();
   // The parser drops line breaks by itself, so they are looked for first.
   if (!v || v.length > MAX_LINK || /\s/.test(v)) return null;
   try {
      const u = new URL(v);
      // http is allowed when the profile is saved: the same page, opened over https.
      if (u.protocol === 'http:') u.protocol = 'https:';
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
      if (!FACEBOOK_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`))) return null;
      // A page is its path, or profile.php with a number. The rest of the address can lead on to other sites.
      const id = u.searchParams.get('id');
      u.search = id && /^\d+$/.test(id) ? `?id=${id}` : '';
      u.hash = '';
      if ((!u.search && /\.php\/?$/i.test(u.pathname)) || /^\/l\.php/i.test(u.pathname) || /^lm?\./.test(u.hostname)) return null;
      return u.toString();
   } catch {
      return null;
   }
};
