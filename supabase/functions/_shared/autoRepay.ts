// Auto-pay: the pure parts (what counts as a deposit, how much to pay, the words). Side effects are in
// autoRepayRun.ts; the why is in migration 20261202013000_auto_repay.sql.

export type AutoRepayLang = 'en' | 'fil';

export const autoRepayLang = (preferredLocale: string | null | undefined): AutoRepayLang =>
   /^(fil|tl)/i.test(preferredLocale ?? '') ? 'fil' : 'en';

export const MICRO = 1_000_000n;
export const toMicros = (usd: number | string | null | undefined): bigint => {
   const n = Number(usd ?? 0);
   return Number.isFinite(n) && n > 0 ? BigInt(Math.round(n * 1e6)) : 0n;
};
export const fromMicros = (m: bigint): number => Number(m) / 1e6;
export const usd = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

export type Inbound = { hash: string; from: string; amount: number; at: string };

/**
 * The newest USDC that THEY put in after the loan was funded: not the loan money (it comes from the vault
 * or the lending wallet), not anything else we sent, and not a deposit we already handled. Null = nothing new.
 */
export const freshDeposit = (
   inbound: Inbound[],
   opts: { fundedAt: string | null; ours: string[]; handled: Set<string> }
): Inbound | null => {
   const ours = new Set(opts.ours.filter(Boolean).map((a) => a.toLowerCase()));
   const after = opts.fundedAt ? Date.parse(opts.fundedAt) : 0;
   const fresh = inbound
      .filter((t) => t.amount > 0 && t.at && Date.parse(t.at) > after)
      .filter((t) => !ours.has(t.from.toLowerCase()))
      .filter((t) => !opts.handled.has(t.hash.toLowerCase()))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
   return fresh[0] ?? null;
};

/**
 * USDC they put in themselves since the loan was funded (not the loan money or anything else of ours), minus
 * what's been repaid on it so far. Auto-pay only ever spends this, capped by the balance: if they never
 * cashed the loan out, that money stays theirs. Micros, never below 0.
 */
export const ownMoney = (inbound: Inbound[], opts: { fundedAt: string | null; ours: string[]; repaid: number }): bigint => {
   const ours = new Set(opts.ours.filter(Boolean).map((a) => a.toLowerCase()));
   const after = opts.fundedAt ? Date.parse(opts.fundedAt) : 0;
   const sent = inbound
      .filter((t) => t.amount > 0 && t.at && Date.parse(t.at) > after && !ours.has(t.from.toLowerCase()))
      .reduce((sum, t) => sum + toMicros(t.amount), 0n);
   const left = sent - toMicros(opts.repaid);
   return left > 0n ? left : 0n;
};

/**
 * Would the Repay screen call this wallet funded for the loan? It counts the WHOLE wallet (Repay.tsx
 * hasEnoughToRepay), while decidePay only gets their own money. Where the two disagree the screen must not say
 * "Auto-pay is paying it…" (Dec 2026: cash-out leftover + their deposit covered the loan, their deposit alone
 * didn't, and the card waited for a payment that never came). One micro of slack, like the screen.
 */
export const screenSaysFunded = (walletBalance: bigint, owed: bigint): boolean => owed > 0n && walletBalance + 1n >= owed;

export type PayDecision =
   { kind: 'pay'; micros: bigint; full: boolean } | { kind: 'wait'; micros: bigint } | { kind: 'short' } | { kind: 'settled' };

/**
 * How much to pay from their wallet. Never more than they have, owe, or the vault says is left.
 * - Covers everything and it's their window (not too early for their limit): pay it all.
 * - Covers the current part of a two-payment loan: pay that part (instalments aren't held back).
 * - Covers everything but it's too early: wait for the window (we pay then).
 * - Otherwise: short.
 */
export const decidePay = (p: { balance: bigint; owed: bigint; partLeft: bigint | null; early: boolean }): PayDecision => {
   if (p.owed <= 0n) return { kind: 'settled' };
   const part = p.partLeft !== null && p.partLeft > 0n && p.partLeft < p.owed ? p.partLeft : null;
   if (p.balance >= p.owed && !p.early) return { kind: 'pay', micros: p.owed, full: true };
   if (part !== null && p.balance >= part) return { kind: 'pay', micros: part, full: false };
   if (p.balance >= p.owed) return { kind: 'wait', micros: p.owed };
   return { kind: 'short' };
};

const fmtDay = (iso: string, tz: string | null, lang: AutoRepayLang) =>
   new Intl.DateTimeFormat(lang === 'fil' ? 'fil-PH' : 'en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: tz || 'Asia/Manila'
   }).format(new Date(iso));

export const REPAY_LINK = 'moodeng.app/repay';

/**
 * We paid. `walletLeft` = what's still in their Moodeng wallet afterwards (their extra money): when it's 10
 * cents or more we tell them it's theirs to cash out or keep for the next payment.
 */
export const paidText = (name: string, paid: number, left: number, lang: AutoRepayLang, walletLeft = 0) => {
   const extra = walletLeft >= 0.1;
   if (lang === 'fil') {
      const main =
         left > 0.005
            ? `✅ Hi ${name}! Natanggap namin ang pera mo at nabayaran na ang ${usd(paid)} ng Moodeng loan mo mula sa Moodeng wallet mo. Natitira: ${usd(left)}.`
            : `✅ Hi ${name}! Natanggap namin ang pera mo at bayad na ang buong Moodeng loan mo (${usd(paid)}) mula sa Moodeng wallet mo. Salamat! 🎉`;
      return extra
         ? `${main} May ${usd(walletLeft)} ka pang natira sa Moodeng wallet mo. Sa iyo iyon: i-cash out mo sa moodeng.app/withdraw o itabi para sa susunod mong bayad.`
         : main;
   }
   const main =
      left > 0.005
         ? `✅ Hi ${name}! Your money arrived and we paid ${usd(paid)} of your Moodeng loan from your Moodeng wallet. Left to pay: ${usd(left)}.`
         : `✅ Hi ${name}! Your money arrived and your Moodeng loan (${usd(paid)}) is fully paid from your Moodeng wallet. Thank you! 🎉`;
   return extra
      ? `${main} You still have ${usd(walletLeft)} left in your Moodeng wallet. It's yours: cash it out at moodeng.app/withdraw or keep it for your next payment.`
      : main;
};

/** Too early for their limit: we'll pay on the day. */
export const waitText = (name: string, deposit: number, payFromIso: string, tz: string | null, lang: AutoRepayLang) =>
   lang === 'fil'
      ? `✅ Hi ${name}! Dumating na ang ${usd(deposit)} sa Moodeng wallet mo. Kami na ang magbabayad ng loan mo sa ${fmtDay(payFromIso, tz, lang)}, ang pinakamagandang araw para tumaas ang limit mo. Wala ka nang kailangang gawin.`
      : `✅ Hi ${name}! Your ${usd(deposit)} arrived in your Moodeng wallet. We'll pay your loan for you on ${fmtDay(payFromIso, tz, lang)}, the best day for your limit. Nothing else to do.`;

/**
 * No auto-pay on this loan: tell them it's there and to tap Repay. Too early for their limit: name the
 * first good day instead of "now".
 */
export const nudgeText = (
   name: string,
   deposit: number,
   lang: AutoRepayLang,
   payFromIso: string | null = null,
   tz: string | null = null
) => {
   const when = payFromIso ? fmtDay(payFromIso, tz, lang) : null;
   if (lang === 'fil')
      return `✅ Hi ${name}! Dumating na ang ${usd(deposit)} sa Moodeng wallet mo. Isang hakbang na lang: buksan ang ${REPAY_LINK} at i-tap ang Repay${when ? ` simula ${when} (pinakamaganda para sa limit mo)` : ''} para mabayaran ang loan mo. Hangga't hindi mo ito ginagawa, hindi pa bayad ang loan.`;
   return `✅ Hi ${name}! Your ${usd(deposit)} arrived in your Moodeng wallet. One step left: open ${REPAY_LINK} and tap Repay${when ? ` from ${when} (best for your limit)` : ''} to pay your loan. Until you tap it, your loan isn't paid yet.`;
};

/** The WhatsApp follow-up template's free line (no newlines, it's a template param). */
export const whatsAppLine = (text: string) =>
   text
      .replace(/^✅\s*Hi [^!]*!\s*/, '')
      .replace(/\s+/g, ' ')
      .trim();
