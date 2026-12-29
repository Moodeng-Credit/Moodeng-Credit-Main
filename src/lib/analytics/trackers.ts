import { startClarity, stopClarity } from '@/lib/analytics/clarity';
import { holdsKey, holdsKeyOrContact } from '@/lib/analytics/secretAddress';

// Microsoft Clarity and the Meta pixels note the address of the page they run on, and the page before it, by themselves:
// nothing can be cleaned on the way out as for PostHog (secretAddress.ts). So they are kept away from those pages:
// - an address that is a key (/proof/TOKEN, /auth/confirm?code=…): Clarity and the pixels are not loaded there, and start on
//   the first page after it. Clarity already running (the ?fbcode= steps) is stopped before the address changes.
// - an address with an email or phone number (the sign-in page's links with ?email=): the pixels wait too. Clarity still runs
//   there. The code screen carries neither any more (authPaths.ts).
// - from both, the next page gets only "moodeng.app" as the page before it.
// The pixels no longer follow the address on their own (public/meta-pixel.js): the PageView of each screen is sent from here.

type PixelWindow = Window & {
   moodengPixelStart?: () => boolean;
   moodengPixelFlush?: () => void;
   fbq?: (...args: unknown[]) => void;
};

const pixel = (): PixelWindow => window;

let lastPage = '';
let waiting: Array<() => void> = [];

const pageOf = (href: string) => href.split('#')[0];

/** The page after this one is told only where it came from (moodeng.app), never this page's address. */
const hideReferrer = () => {
   if (document.querySelector('meta[name="referrer"]')) return;
   const meta = document.createElement('meta');
   meta.name = 'referrer';
   meta.content = 'strict-origin';
   document.head.appendChild(meta);
};

/**
 * The Back button can bring such a page back, and then Clarity notes the address before anyone can stop it. So when one stays
 * behind in this tab's history (a new page put on top of it), Clarity is not started in this tab.
 */
const KEY_BEHIND = 'moodeng_key_behind';
let keyBehind = false;
const isKeyBehind = (): boolean => {
   try {
      return keyBehind || window.sessionStorage.getItem(KEY_BEHIND) === '1';
   } catch {
      return keyBehind;
   }
};
const leaveKeyBehind = () => {
   keyBehind = true;
   try {
      window.sessionStorage.setItem(KEY_BEHIND, '1');
   } catch {
      // Storage blocked: this page still knows.
   }
};

/** Before the address changes to this one: whatever must not see it stops. */
const before = (href: string) => {
   if (holdsKeyOrContact(href)) hideReferrer();
   if (holdsKey(href)) stopClarity();
};

/** The address is this one now: what may see it starts or goes on. */
const after = () => {
   const href = window.location.href;
   // The page before is a key (a page from before 2026-12-25): both note that one too, so not in this load.
   if (!holdsKey(href) && !holdsKey(document.referrer) && !isKeyBehind()) startClarity();
   if (holdsKeyOrContact(href)) return;
   const page = pageOf(href);
   pixel().moodengPixelFlush?.();
   const started = pixel().moodengPixelStart?.() === true; // its first PageView goes with it
   if (!started && page !== lastPage) pixel().fbq?.('track', 'PageView');
   lastPage = page;
   const ready = waiting;
   waiting = [];
   ready.forEach((send) => send());
};

/** Runs now, or on the first page whose address the pixels may see. */
export const whenAddressIsClean = (send: () => void): void => {
   if (typeof window !== 'undefined' && holdsKeyOrContact(window.location.href)) waiting.push(send);
   else send();
};

const safely = (work: () => void) => {
   try {
      work();
   } catch {
      // Analytics never blocks a page change.
   }
};

let watching = false;

/** Call once at start-up, before anything else that follows the address. */
export const watchAddress = (): void => {
   if (watching || typeof window === 'undefined') return;
   watching = true;
   for (const name of ['pushState', 'replaceState'] as const) {
      const change = window.history[name].bind(window.history);
      window.history[name] = (state: unknown, title: string, url?: string | URL | null) => {
         if (url != null)
            safely(() => {
               if (name === 'pushState' && holdsKey(window.location.href)) leaveKeyBehind();
               before(new URL(url, window.location.href).href);
            });
         change(state, title, url);
         if (url != null) safely(after);
      };
   }
   // Back and forward: the address has changed already. Clarity listens after us, so it is stopped before it looks.
   window.addEventListener('popstate', () => {
      safely(() => before(window.location.href));
      safely(after);
   });
   lastPage = holdsKeyOrContact(window.location.href) ? '' : pageOf(window.location.href);
   safely(() => before(window.location.href));
   safely(after);
};
