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

/** Takes whatever sits after "#" on /company out of the address bar. True when it was a link's secret. */
const take = (): boolean => {
   if (!PATH.test(window.location.pathname)) return false;
   const secret = window.location.hash.replace(/^#/, '');
   if (!secret) return false;
   // Whatever came after "#", it leaves the address bar before anything can record it.
   window.history.replaceState(window.history.state, '', '/company');
   if (!SECRET.test(secret)) return false;
   inMemory = secret;
   try {
      sessionStorage.setItem(KEY, secret);
   } catch {
      // No storage: the copy in memory opens the page this once.
   }
   return true;
};

const CHANGED = 'moodeng:company-link';
let listening = false;

export const stashCompanyLink = (): void => {
   if (typeof window === 'undefined') return;
   if (!listening) {
      listening = true;
      // A link pasted into a tab that already shows /company changes only the part after "#": the page does not
      // load again, so main.tsx does not run again. This listener is added before analytics start, so it runs first.
      window.addEventListener('hashchange', () => {
         if (take()) window.dispatchEvent(new Event(CHANGED));
      });
   }
   take();
};

/** Tells the open page that a new link arrived in this tab. Returns the function that stops listening. */
export const onCompanyLink = (heard: () => void): (() => void) => {
   window.addEventListener(CHANGED, heard);
   return () => window.removeEventListener(CHANGED, heard);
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
