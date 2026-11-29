// "Your credit limit went up" — the words for the Messenger + WhatsApp note a borrower gets whenever
// users.cs goes up (repayment level-up, the admin ±1 level button, or a hand edit). Sent by
// admin-messenger { action: 'limit_up' }, which the DB trigger private.notify_limit_up calls via pg_net.
// Pure, so it can be tested.

export type LimitUpLang = 'en' | 'fil';

export const limitUpLang = (preferredLocale: string | null | undefined): LimitUpLang =>
   /^(fil|tl)/i.test(preferredLocale ?? '') ? 'fil' : 'en';

export const limitUpFirstName = (u: { display_name?: string | null; facebook_name?: string | null; username?: string | null }) =>
   (u.display_name?.trim() || u.facebook_name?.trim() || u.username?.trim() || 'there').split(/\s+/)[0];

const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** Messenger free text (only lands inside Meta's 24h window). */
export const limitUpMessengerText = (name: string, from: number, to: number, lang: LimitUpLang) =>
   lang === 'fil'
      ? `🎉 Congrats, ${name}! Tumaas na ang credit limit mo: ${money(to)} na (dati ${money(from)}). Pwede ka nang humiram hanggang ${money(to)}: https://moodeng.app`
      : `🎉 Good news, ${name}! Your credit limit is now ${money(to)} (was ${money(from)}). You can borrow up to ${money(to)}: https://moodeng.app`;

/** {{2}} of the approved WhatsApp template moodeng_follow_up ("Hi {{1}}, … an update on your account: {{2}} …"). */
// No "$" here: Meta template params reject it (#1779), so amounts are written as USDC.
const usdc = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2)} USDC`;
export const limitUpWhatsAppLine = (from: number, to: number, lang: LimitUpLang) =>
   lang === 'fil'
      ? `Tumaas na ang credit limit mo: ${usdc(to)} na (dati ${usdc(from)}). Pwede ka nang humiram hanggang ${usdc(to)} sa moodeng.app`
      : `Your credit limit went up from ${usdc(from)} to ${usdc(to)}. You can now borrow up to ${usdc(to)} at moodeng.app`;

// A Limit Spin just raised the limit (opened by app_private.unlock_limit_spins, or applied at repayment):
// "your spin is ready", no amount (the wheel in the app shows it).
export const spinReadyMessengerText = (name: string, lang: LimitUpLang) =>
   lang === 'fil'
      ? `🎡 ${name}, ready na ang spin mo! Buksan ang Moodeng para mag-spin at makita ang susunod mong loan: https://moodeng.app`
      : `🎡 ${name}, your spin is ready! Open Moodeng to spin and see your next loan: https://moodeng.app`;

/** {{2}} of moodeng_follow_up for a spin that just unlocked. */
export const spinReadyWhatsAppLine = (lang: LimitUpLang) =>
   lang === 'fil'
      ? 'Ready na ang spin mo 🎡 Buksan ang moodeng.app para mag-spin at makita kung magkano ang susunod mong loan'
      : 'Your spin is ready 🎡 Open moodeng.app to spin and see how much your next loan can be';

// Spec 6p: a limit increase was EARNED and waits for the borrower's tap. Sent when the row is written
// (app_private.tell_limit_earned -> admin-messenger limit_up with claim: true); nothing is sent on the claim.
// One wording for every borrower: the amount is their own, nothing about tiers, caps or chances.
/** Messenger free text (only lands inside Meta's 24h window). */
export const limitEarnedMessengerText = (name: string, amount: number, lang: LimitUpLang) =>
   lang === 'fil'
      ? `🎁 ${name}, naghihintay ang +${money(amount)} mo. I-tap para i-claim: https://moodeng.app`
      : `🎁 ${name}, your +${money(amount)} is waiting. Tap to claim: https://moodeng.app`;

/** {{2}} of moodeng_follow_up for an earned increase (no "$": Meta template params reject it). */
export const limitEarnedWhatsAppLine = (amount: number, lang: LimitUpLang) =>
   lang === 'fil'
      ? `May naghihintay kang dagdag sa credit limit: ${usdc(amount)}. Buksan ang moodeng.app at i-tap ang Claim`
      : `A credit limit increase of ${usdc(amount)} is waiting for you. Open moodeng.app and tap Claim`;
