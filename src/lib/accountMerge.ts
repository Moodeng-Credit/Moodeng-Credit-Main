// Move Facebook to the account that matters (migration 20261202010000, switch telegram_bot_settings.account_merge).
// Support cases 2026-11-30 / 2026-12-01: approved on the phone-number account, then "Continue with Facebook" made
// a second, empty account, so "Request my loan" bounced them to the home page.
//
//   Card 1, on the empty Facebook account: "Already have a Moodeng account?" → a one-time ticket for THIS browser
//   (localStorage only, never a URL), sign out, sign in to the other account.
//   Card 2, on the other account: "Use Facebook for this account?" → the server frees Facebook from the empty
//   account, then Supabase's own linkIdentity trip attaches it here (lib/facebookConnect).
//
// Words: few, plain, kind. English + Filipino (Taglish). FILIPINO IS A DRAFT: needs a native check.
import type { LocaleCode } from '@/i18n/translations';
import { getAuthRedirectUrl } from '@/lib/authRedirect';
import { markFacebookConnectPending, takeFacebookConnectResult } from '@/lib/facebookConnect';
import { howItSignsIn, type OtherAccountLang, type OtherAccountMethod } from '@/lib/otherAccount';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export const ACCOUNT_MERGE_FIL_STATUS = 'needs native check';

/** Kept through sign-out (lib/authSessionCleanup PRESERVED_LOCAL_KEYS). */
export const ACCOUNT_MERGE_KEY = 'moodeng:account-merge';
/** The server's ticket lives 30 minutes; the browser gives up a little earlier. */
export const ACCOUNT_MERGE_TTL_MS = 25 * 60 * 1000;

export interface MergeOffer {
   offer: boolean;
   method: OtherAccountMethod | null;
   phoneLast4: string | null;
}
export const NO_MERGE_OFFER: MergeOffer = { offer: false, method: null, phoneLast4: null };

export interface MergeTicket {
   ticket: string;
   from: string;
   at: number;
}

const METHODS: readonly OtherAccountMethod[] = ['phone', 'facebook', 'google', 'telegram', 'tiktok', 'line', 'email'];

/** Reads account_merge_offer() defensively: anything odd is "no offer". Pure. */
export function parseMergeOffer(raw: unknown): MergeOffer {
   if (!raw || typeof raw !== 'object') return NO_MERGE_OFFER;
   const r = raw as Record<string, unknown>;
   if (r.offer !== true) return NO_MERGE_OFFER;
   const method = METHODS.includes(r.method as OtherAccountMethod) ? (r.method as OtherAccountMethod) : null;
   const last4 = method === 'phone' && typeof r.phone_last4 === 'string' && /^\d{4}$/.test(r.phone_last4) ? r.phone_last4 : null;
   return { offer: true, method, phoneLast4: last4 };
}

const TICKET_RE = /^[0-9a-f]{48}$/;

/** A stored ticket that is well-formed and fresh, else null. Pure (now is passed in). */
export function parseMergeTicket(raw: string | null, now: number): MergeTicket | null {
   if (!raw) return null;
   try {
      const t = JSON.parse(raw) as Partial<MergeTicket>;
      if (typeof t.ticket !== 'string' || !TICKET_RE.test(t.ticket)) return null;
      if (typeof t.from !== 'string' || !t.from) return null;
      if (typeof t.at !== 'number' || now - t.at > ACCOUNT_MERGE_TTL_MS || t.at > now + 60_000) return null;
      return { ticket: t.ticket, from: t.from, at: t.at };
   } catch {
      return null;
   }
}

export function readMergeTicket(): MergeTicket | null {
   try {
      const t = parseMergeTicket(window.localStorage.getItem(ACCOUNT_MERGE_KEY), Date.now());
      if (!t) window.localStorage.removeItem(ACCOUNT_MERGE_KEY);
      return t;
   } catch {
      return null;
   }
}

export function saveMergeTicket(ticket: string, from: string): void {
   try {
      window.localStorage.setItem(ACCOUNT_MERGE_KEY, JSON.stringify({ ticket, from, at: Date.now() }));
   } catch {
      // Storage blocked: they still reach the other account, just without card 2.
   }
}

export function clearMergeTicket(): void {
   try {
      window.localStorage.removeItem(ACCOUNT_MERGE_KEY);
   } catch {
      // ignore
   }
}

type Rpc = (name: string, args?: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
const rpc: Rpc = async (name, args) => {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(name as never, (args ?? {}) as never);
      if (error || !data || typeof data !== 'object') return null;
      return data as Record<string, unknown>;
   } catch {
      return null;
   }
};

/** Never throws: a failed check is "no offer". */
export async function fetchMergeOffer(): Promise<MergeOffer> {
   return parseMergeOffer(await rpc('account_merge_offer'));
}

/** The ticket for this browser, or null. */
export async function startMerge(): Promise<string | null> {
   const r = await rpc('account_merge_start');
   return r?.ok === true && typeof r.ticket === 'string' && TICKET_RE.test(r.ticket) ? r.ticket : null;
}

/** "No, this is my only account". */
export async function declineMerge(): Promise<boolean> {
   return (await rpc('account_merge_decline'))?.ok === true;
}

/** Card 2: may THIS account take the ticket's Facebook? Changes nothing. */
export async function checkMerge(ticket: string): Promise<{ ok: boolean; facebookName: string | null }> {
   const r = await rpc('account_merge_check', { p_ticket: ticket });
   const name = typeof r?.facebook_name === 'string' && r.facebook_name.trim() ? r.facebook_name.trim() : null;
   return { ok: r?.ok === true, facebookName: name };
}

/**
 * [Connect Facebook]: the server frees Facebook from the empty account, then Supabase attaches it here (the page
 * leaves for Facebook and comes back through /auth/confirm; the dashboard's Connect Facebook card shows the result).
 * Resolves false if it never left the page.
 */
export async function finishMerge(ticket: string): Promise<boolean> {
   const r = await rpc('account_merge_finish', { p_ticket: ticket });
   clearMergeTicket();
   if (r?.ok !== true) return false;
   markFacebookConnectPending();
   try {
      const { error } = await getSupabaseBrowserClient().auth.linkIdentity({
         provider: 'facebook',
         options: { redirectTo: getAuthRedirectUrl(), scopes: 'email,public_profile' }
      });
      if (!error) return true;
   } catch {
      // falls through
   }
   takeFacebookConnectResult();
   return false;
}

type Words = { en: string; fil: string };

export const ACCOUNT_MERGE_STRINGS = {
   offerTitle: { en: 'Already have a Moodeng account?', fil: 'May Moodeng account ka na ba?' },
   offerHow: {
      en: 'If you signed up before {how}, sign in to it once. After that, Facebook opens that account.',
      fil: 'Kung nag-sign up ka na dati {how}, mag-sign in doon nang isang beses. Pagkatapos, yun na ang bubuksan ng Facebook.'
   },
   offerAny: {
      en: 'If you signed up before, sign in to that account once. After that, Facebook opens it.',
      fil: 'Kung nag-sign up ka na dati, mag-sign in doon nang isang beses. Pagkatapos, yun na ang bubuksan ng Facebook.'
   },
   offerButton: { en: 'Sign in to my other account', fil: 'Mag-sign in sa isa kong account' },
   offerNo: { en: 'No, this is my only account', fil: 'Wala, ito lang ang account ko' },
   moveTitle: { en: 'Use Facebook for this account?', fil: 'Gamitin ang Facebook sa account na ito?' },
   moveBodyNamed: {
      en: 'From now on, Facebook ({name}) opens this account, not the empty one.',
      fil: 'Mula ngayon, ang Facebook ({name}) ang magbubukas ng account na ito, hindi na yung walang laman.'
   },
   moveBody: {
      en: 'From now on, Facebook opens this account, not the empty one.',
      fil: 'Mula ngayon, ang Facebook ang magbubukas ng account na ito, hindi na yung walang laman.'
   },
   moveButton: { en: 'Connect Facebook', fil: 'I-connect ang Facebook' },
   moveNo: { en: 'Not now', fil: 'Hindi muna' },
   busy: { en: 'One moment…', fil: 'Sandali lang…' },
   failed: {
      en: 'That didn’t work. Message us on Messenger and we’ll fix it.',
      fil: 'Hindi gumana. I-message kami sa Messenger at aayusin namin.'
   }
} satisfies Record<string, Words>;

/** One string with {how} / {name} filled in. Pure. */
export function accountMergeText(
   key: keyof typeof ACCOUNT_MERGE_STRINGS,
   lang: OtherAccountLang,
   fill: { offer?: Pick<MergeOffer, 'method' | 'phoneLast4'>; name?: string | null } = {}
): string {
   const how = fill.offer?.method ? howItSignsIn({ method: fill.offer.method, phoneLast4: fill.offer.phoneLast4 }, lang) : '';
   return ACCOUNT_MERGE_STRINGS[key][lang].replace('{how}', how).replace('{name}', fill.name ?? '');
}

/** Card 1's line: names how the other account signs in when the server knows it. Pure. */
export function offerLine(offer: Pick<MergeOffer, 'method' | 'phoneLast4'>, lang: OtherAccountLang): string {
   return offer.method ? accountMergeText('offerHow', lang, { offer }) : accountMergeText('offerAny', lang);
}

// The page translator can't match a sentence with a person's name in it, so these are written out here.
const MOVE_BODY_NAMED_MORE: Record<Exclude<LocaleCode, OtherAccountLang>, (name: string) => string> = {
   id: (name) => `Mulai sekarang, Facebook (${name}) membuka akun ini, bukan yang kosong.`,
   th: (name) => `จากนี้ไป Facebook (${name}) จะเปิดบัญชีนี้ ไม่ใช่บัญชีที่ว่างเปล่า`,
   vi: (name) => `Từ giờ, Facebook (${name}) sẽ mở tài khoản này, không phải tài khoản trống.`
};

/** Card 2's line. Without a name, Indonesian, Thai and Vietnamese get the English for the page translator. Pure. */
export function moveLine(name: string | null, locale: LocaleCode): string {
   if (locale === 'en' || locale === 'fil') {
      return name ? accountMergeText('moveBodyNamed', locale, { name }) : accountMergeText('moveBody', locale);
   }
   return name ? MOVE_BODY_NAMED_MORE[locale](name) : accountMergeText('moveBody', 'en');
}
