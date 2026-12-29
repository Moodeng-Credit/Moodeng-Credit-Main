// Links that borrowers and applicants type, shown on team screens. A tap must only ever open a site we know.
export const FACEBOOK_HOSTS = ['facebook.com', 'fb.com', 'fb.me', 'fb.watch', 'm.me', 'messenger.com'];
export const SOCIAL_HOSTS = [...FACEBOOK_HOSTS, 'tiktok.com', 'instagram.com', 'youtube.com', 'youtu.be'];
export const MEETING_HOSTS = ['zoom.us', 'zoom.com', 'meet.google.com', 'cal.com', 'daily.co', 'teams.microsoft.com', 'teams.live.com'];

/** A link someone else typed, only when it goes to a site we know. Anything else: null, show it as plain text. */
export const knownLink = (raw: string | null | undefined, hosts: readonly string[]): string | null => {
   const v = (raw ?? '').trim();
   if (!v) return null;
   try {
      const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      const host = u.hostname.toLowerCase();
      return hosts.some((h) => host === h || host.endsWith(`.${h}`)) ? u.toString() : null;
   } catch {
      return null;
   }
};
