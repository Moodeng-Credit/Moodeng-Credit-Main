// "Money arrived, tap Repay" (George, 2026-12-01). Borrowers send USDC from GCrypto / PDAX into their
// Moodeng wallet and think that IS the repayment, then ask us to confirm. It isn't: the loan is only paid
// when they tap Repay in the app. So when money lands in the wallet of someone who still
// owes, we tell them right away, with a Repay button.
//
// The watch reads balances (eth_call), not transfer logs, like oldWalletWatch.ts / vaultWatch.ts: free Base
// RPC plans cap eth_getLogs. Each run compares every owing borrower's USDC balance with the one we saw last
// time (public.wallet_arrival_watch). A rise of ARRIVAL_MIN_USD or more is an arrival.
//
// Pure (no Deno.* or URL imports) so vitest covers it (src/test/walletArrival.test.ts); the reads, sends
// and DB work are in walletArrivalRun.ts.

export type ArrivalLang = 'en' | 'fil';

/** Exchange dust and rounding never count: only a real top-up. */
export const ARRIVAL_MIN_USD = 1;
/** A balance we saw longer ago than this is stale (the job was off or failing): start over, say nothing. */
export const BASELINE_STALE_MS = 30 * 60_000;
/** Their loan money landing in the wallet is not a top-up: a loan funded this recently only resets the baseline. */
export const FUNDING_GRACE_MS = 2 * 60 * 60_000;
/** At most one message per person per hour (two top-ups in a row: the second waits, the team still hears). */
export const MESSAGE_GAP_MS = 60 * 60_000;

export type ArrivalDecision =
   | { kind: 'baseline'; reason: 'first_look' | 'stale' | 'went_down' | 'same' | 'loan_payout' | 'dust' }
   | { kind: 'arrived'; amount: number };

/** What a new balance reading means. Pure. */
export const decideArrival = (a: {
   previous: { balance: number; seenAt: string } | null;
   balance: number;
   now: number;
   lastFundedAt: string | null;
}): ArrivalDecision => {
   if (!a.previous) return { kind: 'baseline', reason: 'first_look' };
   if (a.now - Date.parse(a.previous.seenAt) > BASELINE_STALE_MS) return { kind: 'baseline', reason: 'stale' };
   const delta = Math.round((a.balance - a.previous.balance) * 1e6) / 1e6;
   if (delta < 0) return { kind: 'baseline', reason: 'went_down' };
   if (delta === 0) return { kind: 'baseline', reason: 'same' };
   if (a.lastFundedAt && a.now - Date.parse(a.lastFundedAt) < FUNDING_GRACE_MS) return { kind: 'baseline', reason: 'loan_payout' };
   if (delta < ARRIVAL_MIN_USD) return { kind: 'baseline', reason: 'dust' };
   return { kind: 'arrived', amount: delta };
};

export const arrivalLang = (preferredLocale: string | null | undefined): ArrivalLang =>
   /^(fil|tl)/i.test(preferredLocale ?? '') ? 'fil' : 'en';

export const arrivalFirstName = (u: { display_name?: string | null; facebook_name?: string | null; username?: string | null }) =>
   (u.display_name?.trim() || u.facebook_name?.trim() || u.username?.trim() || 'there').split(/\s+/)[0];

/** "16.96 USDC" / "15 USDC". Rounded DOWN to cents for a balance, so we never promise more than is there. */
export const usdcText = (n: number) => {
   const cents = Math.floor(n * 100 + 1e-6) / 100;
   return `${Number.isInteger(cents) ? cents : cents.toFixed(2)} USDC`;
};

export type ArrivalFacts = {
   name: string;
   amount: number; // what just arrived
   balance: number; // what's in the wallet now
   payNow: number; // what Repay asks for now (the next part on a two-payment loan)
   /** Paying now wouldn't grow their limit: the first good day, already formatted ("Dec 2"). Null = pay now. */
   bestDay: string | null;
};

/** Covers what Repay asks for (half a cent of slack, like the Repay screen). */
export const coversPayment = (f: Pick<ArrivalFacts, 'balance' | 'payNow'>) => f.balance + 0.005 >= f.payNow;

/** The middle line: enough or how much more, and the best day when it's early. Shared by every channel. */
export const arrivalNextStep = (f: ArrivalFacts, lang: ArrivalLang) => {
   const short = Math.max(0, Math.round((f.payNow - f.balance) * 100) / 100);
   if (lang === 'fil') {
      const step = coversPayment(f)
         ? `Isa pang hakbang: i-tap ang Repay para bayaran ang ${usdcText(f.payNow)}. Hindi pa bayad ang loan mo hangga't hindi mo ito ginagawa.`
         : `Kulang pa ng ${usdcText(short)} para sa ${usdcText(f.payNow)} na babayaran mo. Idagdag ang kulang, tapos i-tap ang Repay.`;
      return f.bestDay ? `${step} Tip: magbayad simula ${f.bestDay} para makatulong ito sa pagtaas ng limit mo.` : step;
   }
   const step = coversPayment(f)
      ? `One more step: tap Repay to pay your ${usdcText(f.payNow)}. Your loan isn't paid until you do.`
      : `You need ${usdcText(short)} more for your ${usdcText(f.payNow)} payment. Add the rest, then tap Repay.`;
   return f.bestDay ? `${step} Tip: pay from ${f.bestDay} so it helps your limit grow.` : step;
};

/** Messenger free text (inside Meta's 24h window); sent with the Repay card. */
export const arrivalMessengerText = (f: ArrivalFacts, lang: ArrivalLang) =>
   lang === 'fil'
      ? `✅ Hi ${f.name}! Dumating na ang ${usdcText(f.amount)} sa Moodeng wallet mo. Ligtas ito doon.\n\n${arrivalNextStep(f, lang)}`
      : `✅ Hi ${f.name}! Your ${usdcText(f.amount)} arrived in your Moodeng wallet. It's safe there.\n\n${arrivalNextStep(f, lang)}`;

export const REPAY_CARD = { title: 'Repay on Moodeng Credit', button: { title: 'Repay', url: 'https://moodeng.app/repay' } };

/**
 * {{2}} of the WhatsApp template moodeng_follow_up. One line, no "$" (Meta rejects it in params); the link
 * stands in for the button WhatsApp's template doesn't have.
 */
export const arrivalWhatsAppLine = (f: ArrivalFacts, lang: ArrivalLang) =>
   lang === 'fil'
      ? `Dumating na ang ${usdcText(f.amount)} sa Moodeng wallet mo. ${arrivalNextStep(f, lang)} Repay dito: moodeng.app/repay`
      : `Your ${usdcText(f.amount)} arrived in your Moodeng wallet. ${arrivalNextStep(f, lang)} Repay here: moodeng.app/repay`;

// Page utility template (Messenger outside the 24h window), English only, created 2026-12-01:
// "Hi {{1}}, {{2}} arrived in your Moodeng wallet. Your loan is not paid yet: tap Repay to pay {{3}}. Thank you!"
// + URL button "Repay now" → moodeng.app/repay. Short values only (Meta wants fixed text around them).
export const MONEY_ARRIVED_TEMPLATE = 'moodeng_money_arrived';
export const arrivalTemplateParams = (f: ArrivalFacts) => [f.name, usdcText(f.amount), usdcText(f.payNow)];

/** Team Telegram line. */
export const arrivalTeamLine = (a: {
   who: string;
   amount: number;
   balance: number;
   payNow: number;
   bestDay: string | null;
   told: string; // "Messenger" / "WhatsApp" / "not told (…)"
}) =>
   `💰 Money arrived in a borrower's wallet\n${a.who}: +${usdcText(a.amount)} (wallet now ${usdcText(a.balance)}) · Repay asks ${usdcText(a.payNow)}` +
   `${coversPayment(a) ? '' : ' · not enough yet'}${a.bestDay ? ` · early (best from ${a.bestDay})` : ''}\nTold them to tap Repay: ${a.told}`;
