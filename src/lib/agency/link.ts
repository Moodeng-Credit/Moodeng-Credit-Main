/**
 * A company contact opens their page with a private link: moodeng.app/company#SECRET. The secret is the only
 * key to the page, so it must never reach analytics: Clarity and PostHog record the page address. It sits in
 * the part after "#", which browsers never send to a server, and main.tsx calls stashCompanyLink() before
 * analytics start: it moves the secret into sessionStorage (so a reload still opens the page) and cleans the
 * address bar to /company. The page reads it with readCompanyLink().
 */

const KEY = 'moodeng.companyLink';
const PATH = /^\/company\/?$/;
const SECRET = /^[A-Za-z0-9]{32,128}$/;

/** Kept here when the browser has no storage (private mode): the page still opens, a reload does not. */
let inMemory: string | null = null;

export const stashCompanyLink = (): void => {
   if (typeof window === 'undefined' || !PATH.test(window.location.pathname)) return;
   const secret = window.location.hash.replace(/^#/, '');
   if (!secret) return;
   // Whatever came after "#", it leaves the address bar before anything can record it.
   window.history.replaceState(window.history.state, '', '/company');
   if (!SECRET.test(secret)) return;
   inMemory = secret;
   try {
      sessionStorage.setItem(KEY, secret);
   } catch {
      // No storage: the copy in memory opens the page this once.
   }
};

/** The link's secret for this tab, or null (the page then shows "This link is not open."). */
export const readCompanyLink = (): string | null => {
   if (inMemory) return inMemory;
   try {
      const stored = sessionStorage.getItem(KEY);
      return stored && SECRET.test(stored) ? stored : null;
   } catch {
      return null;
   }
};

/** The link the team copies for a contact (shown once in Admin). */
export const companyLink = (secret: string, origin = 'https://moodeng.app'): string => `${origin}/company#${secret}`;

/** For tests. */
export const forgetCompanyLink = (): void => {
   inMemory = null;
   try {
      sessionStorage.removeItem(KEY);
   } catch {
      // nothing to forget
   }
};
