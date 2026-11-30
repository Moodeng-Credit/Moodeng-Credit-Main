// Two accounts, one person (support case 2026-11-30: one account made in Messenger's browser, another with a
// phone number; the $15 was on the phone one). The server (public.my_other_account, migration
// 20261130190000) says whether this person has ANOTHER account, proven by an identifier both accounts
// verified (same Messenger, WhatsApp, sign-in phone or ID), and returns only how it signs in, the last 4
// digits of its phone and the money waiting there. Switch: telegram_bot_settings.duplicate_account_help
// (off = the server always says no, so every screen stays exactly as it was).
//
// Words: few, plain, kind. English + Filipino (Taglish). FILIPINO IS A DRAFT: needs a native check
// (OTHER_ACCOUNT_FIL_STATUS). Never: wallet, tier, score, rejected.
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export const OTHER_ACCOUNT_FIL_STATUS = 'needs native check';

export type OtherAccountMethod = 'phone' | 'facebook' | 'google' | 'telegram' | 'tiktok' | 'line' | 'email';
export type OtherAccountContext = 'signup' | 'cashout';
export type OtherAccountLang = 'en' | 'fil';

export interface OtherAccount {
   hasOther: boolean;
   method: OtherAccountMethod | null;
   phoneLast4: string | null;
   amountUsdc: number;
}

export const NO_OTHER_ACCOUNT: OtherAccount = { hasOther: false, method: null, phoneLast4: null, amountUsdc: 0 };

const METHODS: readonly OtherAccountMethod[] = ['phone', 'facebook', 'google', 'telegram', 'tiktok', 'line', 'email'];

/** Reads the RPC's answer defensively: anything odd is "no other account". Pure. */
export function parseOtherAccount(raw: unknown): OtherAccount {
   if (!raw || typeof raw !== 'object') return NO_OTHER_ACCOUNT;
   const r = raw as Record<string, unknown>;
   if (r.has_other !== true) return NO_OTHER_ACCOUNT;
   const method = METHODS.includes(r.method as OtherAccountMethod) ? (r.method as OtherAccountMethod) : 'email';
   const last4 = typeof r.phone_last4 === 'string' && /^\d{4}$/.test(r.phone_last4) ? r.phone_last4 : null;
   const amount = Number(r.amount_usdc);
   return {
      hasOther: true,
      method,
      phoneLast4: method === 'phone' ? last4 : null,
      amountUsdc: Number.isFinite(amount) && amount > 0 ? amount : 0
   };
}

/** Never throws: a failed check is "no other account" (the screen stays as it was). */
export async function fetchOtherAccount(context: OtherAccountContext): Promise<OtherAccount> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('my_other_account' as never, { p_context: context } as never);
      if (error) return NO_OTHER_ACCOUNT;
      return parseOtherAccount(data);
   } catch {
      return NO_OTHER_ACCOUNT;
   }
}

/** "This isn't me": the team hears, the card goes. Never throws. */
export async function sayNotMe(): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('duplicate_account_not_me' as never);
      return !error && (data as { ok?: boolean } | null)?.ok === true;
   } catch {
      return false;
   }
}

/** Where "Sign in to that account" goes after signing this one out. Pure. */
export function otherSignInPath(method: OtherAccountMethod | null): string {
   if (method === 'phone') return '/sign-in?with=phone';
   if (method === 'facebook') return '/sign-in?with=facebook';
   return '/sign-in';
}

/** $15, $12.50. Pure. */
export function formatOtherAmount(usdc: number): string {
   const rounded = Math.round(usdc * 100) / 100;
   return Number.isInteger(rounded) ? `$${rounded}` : `$${rounded.toFixed(2)}`;
}

type Words = { en: string; fil: string };

export const OTHER_ACCOUNT_STRINGS = {
   signupTitle: { en: 'You already have a Moodeng account', fil: 'May Moodeng account ka na' },
   signupWhich: { en: 'It’s the one {how}.', fil: 'Ito yung {how}.' },
   cashoutTitle: { en: 'Your {amount} is on your other account', fil: 'Nasa isa mong account ang {amount} mo' },
   cashoutHow: { en: 'Sign in {how} to cash out.', fil: 'Mag-sign in {how} para mag-cash out.' },
   signIn: { en: 'Sign in to that account', fil: 'Mag-sign in sa account na iyon' },
   notMe: { en: 'This isn’t me', fil: 'Hindi ako ito' },
   busy: { en: 'One moment…', fil: 'Sandali lang…' },
   openChrome: { en: 'Open in Chrome', fil: 'Buksan sa Chrome' },
   iosHint: { en: 'Tip: open moodeng.app in Safari or Chrome.', fil: 'Tip: buksan ang moodeng.app sa Safari o Chrome.' }
} satisfies Record<string, Words>;

const HOW: Record<OtherAccountMethod, Words> = {
   phone: { en: 'with your phone number', fil: 'gamit ang phone number mo' },
   facebook: { en: 'with Facebook', fil: 'gamit ang Facebook' },
   google: { en: 'with Google', fil: 'gamit ang Google' },
   telegram: { en: 'with Telegram', fil: 'gamit ang Telegram' },
   tiktok: { en: 'with TikTok', fil: 'gamit ang TikTok' },
   line: { en: 'with LINE', fil: 'gamit ang LINE' },
   email: { en: 'with your email', fil: 'gamit ang email mo' }
};

/** "with your phone number ••••1234" / "with Facebook". Pure. */
export function howItSignsIn(info: Pick<OtherAccount, 'method' | 'phoneLast4'>, lang: OtherAccountLang): string {
   const base = HOW[info.method ?? 'email'][lang];
   return info.method === 'phone' && info.phoneLast4 ? `${base} ••••${info.phoneLast4}` : base;
}

/** One string, with {how} / {amount} filled in. Pure. */
export function otherAccountText(
   key: keyof typeof OTHER_ACCOUNT_STRINGS,
   lang: OtherAccountLang,
   info: Pick<OtherAccount, 'method' | 'phoneLast4' | 'amountUsdc'> = NO_OTHER_ACCOUNT
): string {
   return OTHER_ACCOUNT_STRINGS[key][lang]
      .replace('{how}', howItSignsIn(info, lang))
      .replace('{amount}', formatOtherAmount(info.amountUsdc));
}
