// Auto-pay: the pure parts (what counts as a deposit, how much to pay, the words). Side effects are in
// autoRepayRun.ts; the why is in migration 20261202010000_auto_repay.sql.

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

export type ScheduleItem = { due: string; amount: number };

/**
 * What's left on the part they're on now (two-payment loans), from the schedule and what's been repaid.
 * Null when there's no schedule or they're on the last part (then "the part" is everything left).
 */
export const currentPartLeft = (schedule: unknown, repaid: number): number | null => {
   if (!Array.isArray(schedule) || schedule.length < 2) return null;
   const parts = (schedule as ScheduleItem[]).map((p) => Number(p?.amount ?? 0)).filter((a) => a > 0);
   let cum = 0;
   for (let i = 0; i < parts.length; i++) {
      cum += parts[i];
      if (cum - repaid > 0.000001) return i === parts.length - 1 ? null : Math.round((cum - repaid) * 1e6) / 1e6;
   }
   return null;
};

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

/** We paid. */
export const paidText = (name: string, paid: number, left: number, lang: AutoRepayLang) => {
   if (lang === 'fil')
      return left > 0.005
         ? `✅ Hi ${name}! Natanggap namin ang pera mo at nabayaran na ang ${usd(paid)} ng Moodeng loan mo mula sa Moodeng wallet mo. Natitira: ${usd(left)}.`
         : `✅ Hi ${name}! Natanggap namin ang pera mo at bayad na ang buong Moodeng loan mo (${usd(paid)}) mula sa Moodeng wallet mo. Salamat! 🎉`;
   return left > 0.005
      ? `✅ Hi ${name}! Your money arrived and we paid ${usd(paid)} of your Moodeng loan from your Moodeng wallet. Left to pay: ${usd(left)}.`
      : `✅ Hi ${name}! Your money arrived and your Moodeng loan (${usd(paid)}) is fully paid from your Moodeng wallet. Thank you! 🎉`;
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
