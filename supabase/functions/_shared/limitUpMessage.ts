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

// Where the wheel and the Claim card are: the DASHBOARD (moodeng.app itself is the static home page).
export const CLAIM_URL = 'https://moodeng.app/dashboard';

// A Limit Spin just raised the limit (opened by app_private.unlock_limit_spins, or applied at repayment):
// "your spin is ready", no amount (the wheel in the app shows it).
export const spinReadyMessengerText = (name: string, lang: LimitUpLang) =>
   lang === 'fil'
      ? `🎡 ${name}, ready na ang spin mo! Buksan ang Moodeng para mag-spin at makita ang susunod mong loan: ${CLAIM_URL}`
      : `🎡 ${name}, your spin is ready! Open Moodeng to spin and see your next loan: ${CLAIM_URL}`;

/** {{2}} of moodeng_follow_up for a spin that just unlocked. */
export const spinReadyWhatsAppLine = (lang: LimitUpLang) =>
   lang === 'fil'
      ? 'Ready na ang spin mo 🎡 Buksan ang moodeng.app/dashboard para mag-spin at makita kung magkano ang susunod mong loan'
      : 'Your spin is ready 🎡 Open moodeng.app/dashboard to spin and see how much your next loan can be';

/**
 * A limit_up that is not a claim: what may be said (owner, 2026-12-22: no amount before they finished the spin or tapped
 * Claim). A spin they have not watched yet: "your spin is ready", and never the "updated from $X to $Y" template. A
 * raise still waiting for their Claim tap: never that template either. Pure.
 */
export const limitUpNote = ({ spinUnwatched, raiseWaits }: { spinUnwatched: boolean; raiseWaits: boolean }) => ({
   words: spinUnwatched ? ('spin' as const) : ('limit' as const),
   amountTemplate: !spinUnwatched && !raiseWaits
});

// Spec 6p: a limit increase was EARNED and waits for the borrower's tap. Sent when the row is written
// (app_private.tell_limit_earned -> admin-messenger limit_up with claim: true); nothing is sent on the claim.
// NEVER how much (George, 2026-12-17: they find out in the app, when they spin or claim): no amount is passed in
// here, so none can slip into the words. Nothing about tiers, caps or chances either.
// `source` is the claim row's limit_claims.source. 'repay' (an on-time repayment, migration
// 20261206190000) and 'streak' (the every-3rd on-time extra) have their own thank-you words; nothing is ever
// added about what waiting would have given. Any other source (or none): the words as before.
/** Messenger free text (only lands inside Meta's 24h window). */
export const limitEarnedMessengerText = (name: string, lang: LimitUpLang, source?: string | null) => {
   if (source === 'repay')
      return lang === 'fil'
         ? // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
           `🎁 Salamat sa pagbabayad, ${name}! May naghihintay kang dagdag sa credit limit. I-tap para i-claim: ${CLAIM_URL}`
         : `🎁 Thank you for paying, ${name}! A credit limit increase is waiting for you. Tap to claim: ${CLAIM_URL}`;
   if (source === 'streak')
      return lang === 'fil'
         ? // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
           `🎁 3 beses on time, ${name}! May naghihintay kang extra na dagdag sa credit limit. I-tap para i-claim: ${CLAIM_URL}`
         : `🎁 3 on time, ${name}! An extra credit limit increase is waiting for you. Tap to claim: ${CLAIM_URL}`;
   return lang === 'fil'
      ? `🎁 ${name}, may naghihintay kang dagdag sa credit limit. I-tap para i-claim: ${CLAIM_URL}`
      : `🎁 ${name}, a credit limit increase is waiting for you. Tap to claim: ${CLAIM_URL}`;
};

/**
 * {{2}} of moodeng_follow_up for an earned increase. The template
 * already greets them by name ({{1}}), so the 'repay' / 'streak' twins carry the same words without the name,
 * the emoji or the link (moodeng.app/dashboard as the other lines).
 */
export const limitEarnedWhatsAppLine = (lang: LimitUpLang, source?: string | null) => {
   if (source === 'repay')
      return lang === 'fil'
         ? // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
           `Salamat sa pagbabayad! May naghihintay kang dagdag sa credit limit. Buksan ang moodeng.app/dashboard at i-tap ang Claim`
         : `Thank you for paying! A credit limit increase is waiting for you. Open moodeng.app/dashboard and tap Claim`;
   if (source === 'streak')
      return lang === 'fil'
         ? // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
           `3 beses on time! May naghihintay kang extra na dagdag sa credit limit. Buksan ang moodeng.app/dashboard at i-tap ang Claim`
         : `3 on time! An extra credit limit increase is waiting for you. Open moodeng.app/dashboard and tap Claim`;
   return lang === 'fil'
      ? `May naghihintay kang dagdag sa credit limit. Buksan ang moodeng.app/dashboard at i-tap ang Claim`
      : `A credit limit increase is waiting for you. Open moodeng.app/dashboard and tap Claim`;
};

// ── The raise waits for PROOF (raise_needs_proof, migrations 20261214130000 + 20261214140000) ──
// A borrower whose raise is held until proof is on file must not be told "Tap to claim": there is nothing to tap.
// The message names exactly what is still missing (the same three things as the raise card's buttons), or
// "your income proof" when one proof is asked. `need` comes from public.raise_proof_for_message.
export type ProofPart = 'payslip' | 'earnings' | 'history' | 'bill';
export type ProofNeed = { missing: ProofPart[] };
/** The server's answer -> what to ask for, or null when the raise can be claimed (or the answer is unreadable). Pure. */
export const proofNeedOf = (raw: unknown): ProofNeed | null => {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
   const r = raw as { state?: unknown; parts?: unknown };
   if (r.state !== 'send' && r.state !== 'checking') return null;
   const p = r.parts && typeof r.parts === 'object' && !Array.isArray(r.parts) ? (r.parts as Record<string, unknown>) : null;
   if (!p || typeof p.income !== 'boolean' || typeof p.history !== 'boolean' || typeof p.bill !== 'boolean') return { missing: [] };
   const missing: ProofPart[] = [];
   if (!p.income) missing.push(p.income_kind === 'earnings' ? 'earnings' : 'payslip');
   if (!p.history) missing.push('history');
   if (!p.bill) missing.push('bill');
   return { missing };
};
const PART_WORDS: Record<LimitUpLang, Record<ProofPart, string>> = {
   en: { payslip: 'payslip', earnings: 'earnings screen', history: 'GCash history (1 month)', bill: 'electric bill' },
   fil: { payslip: 'payslip', earnings: 'earnings screen', history: 'GCash history (1 buwan)', bill: 'electric bill' }
};
const listOf = (words: string[], and: string) =>
   words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} ${and} ${words[words.length - 1]}`;
/** "Send your GCash history and electric bill to get it" (no full stop, no link). Pure. */
export const proofAskLine = (need: ProofNeed, lang: LimitUpLang) => {
   const what = need.missing.length
      ? listOf(need.missing.map((part) => PART_WORDS[lang][part]), lang === 'fil' ? 'at' : 'and')
      : lang === 'fil'
        ? 'patunay ng kita'
        : 'income proof';
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
   return lang === 'fil' ? `I-send ang ${what} mo para makuha ito` : `Send your ${what} to get it`;
};
/** Messenger free text for a raise that waits for proof. */
export const limitEarnedProofMessengerText = (name: string, lang: LimitUpLang, need: ProofNeed, source?: string | null) => {
   const ask = `${proofAskLine(need, lang)}: ${CLAIM_URL}`;
   if (source === 'repay')
      return lang === 'fil'
         ? // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
           `🎁 Salamat sa pagbabayad, ${name}! May naghihintay kang dagdag sa credit limit. ${ask}`
         : `🎁 Thank you for paying, ${name}! A credit limit increase is waiting for you. ${ask}`;
   if (source === 'streak')
      return lang === 'fil'
         ? // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
           `🎁 3 beses on time, ${name}! May naghihintay kang extra na dagdag sa credit limit. ${ask}`
         : `🎁 3 on time, ${name}! An extra credit limit increase is waiting for you. ${ask}`;
   return lang === 'fil' ? `🎁 ${name}, may naghihintay kang dagdag sa credit limit. ${ask}` : `🎁 ${name}, a credit limit increase is waiting for you. ${ask}`;
};
/** {{2}} of moodeng_follow_up for a raise that waits for proof (no name, no emoji). */
export const limitEarnedProofWhatsAppLine = (lang: LimitUpLang, need: ProofNeed, source?: string | null) => {
   const ask = `${proofAskLine(need, lang)} ${lang === 'fil' ? 'sa' : 'at'} moodeng.app/dashboard`;
   if (source === 'repay')
      return lang === 'fil'
         ? `Salamat sa pagbabayad! May naghihintay kang dagdag sa credit limit. ${ask}` // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
         : `Thank you for paying! A credit limit increase is waiting for you. ${ask}`;
   if (source === 'streak')
      return lang === 'fil'
         ? `3 beses on time! May naghihintay kang extra na dagdag sa credit limit. ${ask}` // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
         : `3 on time! An extra credit limit increase is waiting for you. ${ask}`;
   return lang === 'fil'
      ? `May naghihintay kang dagdag sa credit limit. ${ask}` // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      : `A credit limit increase is waiting for you. ${ask}`;
};

// ── "Your raise is waiting": ONE channel, ONCE per earned raise (review 2026-11-30, S10) ──
// Messenger when it can be delivered (inside Meta's 24-hour window), else WhatsApp. Never both.
// Our own reading of the window decides the order (`messengerOpen`): open -> Messenger first (WhatsApp only
// if that send is refused); closed -> WhatsApp, and Messenger only as a last try when WhatsApp could not
// carry it (our reading has been wrong before, and a refused send costs nothing). And once per raise: the caller reserves the claim row (limit_claims.told_at, set only where it
// is still null, in one statement) BEFORE anything is sent, so a second call for the same claim id sends
// nothing. When no channel could deliver, the reservation is given back, so a later call can still tell them.
// The senders are passed in, so this can be tested without a network.
export type EarnedSendResult = { ok: boolean; reason?: string };
export type EarnedSendDeps = {
   /** Take the claim row for this message. Anything but 'reserved' = send nothing. */
   reserve: () => Promise<'reserved' | 'already_told' | 'already_claimed' | 'not_found'>;
   /** Give the row back (nothing was delivered). */
   release: () => Promise<void>;
   /** Null = they have no Messenger to try. */
   sendMessenger: (() => Promise<EarnedSendResult>) | null;
   /** Is their 24-hour Messenger window open right now, as far as we can tell? Left out = assume open. */
   messengerOpen?: () => Promise<boolean>;
   /** Null = they have no WhatsApp to try (or turned it off). */
   sendWhatsApp: (() => Promise<EarnedSendResult>) | null;
};
export type EarnedSendOutcome = {
   /** The one channel that carried it, or null. */
   sent: 'messenger' | 'whatsapp' | null;
   /** Why nothing was sent, when nothing was. */
   reason?: 'already_told' | 'already_claimed' | 'not_found' | 'not_delivered';
   /** For the team's log line. */
   messenger: string;
   whatsapp: string;
};
const attempt = async (send: () => Promise<EarnedSendResult>): Promise<EarnedSendResult> => {
   try {
      return await send();
   } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : 'threw' };
   }
};
export const sendLimitEarnedOnce = async (deps: EarnedSendDeps): Promise<EarnedSendOutcome> => {
   const state = await deps.reserve();
   if (state !== 'reserved') return { sent: null, reason: state, messenger: 'not tried', whatsapp: 'not tried' };
   let messenger = 'no Messenger';
   let whatsapp = 'no WhatsApp';
   let messengerTried = false;
   const tryMessenger = async (): Promise<boolean> => {
      messengerTried = true;
      const sent = await attempt(deps.sendMessenger as () => Promise<EarnedSendResult>);
      if (!sent.ok) messenger = `not sent (${sent.reason === 'send_failed' ? 'outside 24h' : (sent.reason ?? 'failed')})`;
      return sent.ok;
   };
   if (deps.sendMessenger) {
      const open = deps.messengerOpen ? await deps.messengerOpen().catch(() => false) : true;
      // Delivered on Messenger: WhatsApp is not used (one message, not two).
      if (open && (await tryMessenger())) return { sent: 'messenger', messenger: 'sent', whatsapp: 'not needed' };
      if (!open) messenger = 'not tried (outside 24h)';
   }
   if (deps.sendWhatsApp) {
      const sent = await attempt(deps.sendWhatsApp);
      if (sent.ok) return { sent: 'whatsapp', messenger, whatsapp: 'sent' };
      whatsapp = `not sent (${sent.reason ?? 'failed'})`;
   }
   // WhatsApp could not carry it and Messenger was held back by our own reading of the window: one last try.
   if (deps.sendMessenger && !messengerTried && (await tryMessenger())) return { sent: 'messenger', messenger: 'sent', whatsapp };
   await deps.release();
   return { sent: null, reason: 'not_delivered', messenger, whatsapp };
};
