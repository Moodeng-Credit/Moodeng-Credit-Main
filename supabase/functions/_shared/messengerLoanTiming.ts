// Loan-timing questions typed to the Page by a known borrower (George 2026-11-20):
//
//   "kailan ko babayaran?" / "can I pay in 1 week?"   → we're not loan sharks: every loan has a set term (theirs),
//                                                       pay in the 2nd half of your loan (since 2026-11-27; was
//                                                       "the last week"), by the due day
//   "I want to repay now" (in the first half)          → please pay in the 2nd half; paying in the first
//                                                       half doesn't help your limit
//   The answer follows the borrower's OWN rule for that loan (creditAndPoints growthRuleFor): 2nd half for
//   the +$10 ladder AND on the tier rule (the five tiers of 2026-11-30: the sure raise needs the 2nd half, on
//   time); "pay any time, paying back earns a spin" only on the first spin ladder (loans funded before the switch). Never another rule's amounts, and never a
//   spin date worked out here (the app shows when a spin opens: spins are spaced 3 days apart).
//   "can I borrow again?" / 2 loans in one month        → we're for long-term credit builders; fast
//                                                       borrow-repay loops to push the limit don't work
//   "what are the steps to repay?" / "paano magbayad?"   → (2026-11-30) what they owe + by when, the Repay
//                                                       screen's steps, a Repay button. Never "send USDC to an
//                                                       address": vault / shared-wallet loans must go through the app
//   "how can I increase my limit?" / "pwede bang taasan?" → (2026-12-02) how their limit grows (their rule), and
//                                                       "send your proof of income here in this chat"; their
//                                                       photos for the next 2 days go straight to the AI read
//                                                       (users.messenger_photo_intake_until, messengerPhotoIntake)
//
//   "let's proceed to repay" / "sorry for the delay"     → (2026-12-29) with an open loan: the repay steps, never "We're
//                                                       not an illegal OLA". No open loan: no answer here, the team
//                                                       replies. An old loan we closed for them (oldLoanLeft) has no
//                                                       due date any more, so those people get no dates at all from us.
//                                                       Which answer fits: answerFor. In code, not in the AI's words:
//                                                       the same sentence came back "how" once and "early" the next time.
//
// A cheap word check first, then Gemini says which one it is (no AI answer → a person handles it). Early repays
// and quick re-borrows are flagged to the team (⚠️ may be gaming the limit). Every message still becomes
// a support ticket; extension / can't-pay / problems aren't answered here at all.
//
// The same answer once a day, and none at all while the team is in the chat (George, 2026-12-27: one borrower got the
// limit answer four times in 17 minutes, in between George's own replies). The team still gets the ticket and the flag.
import { countsFromAt, fullRaiseFromAt, growthRuleFor, isEarlyRuleForAll, ladderGroup, secondHalfStartAt } from './creditAndPoints.ts';
import type { GrowthRule } from './creditAndPoints.ts';
import { borrowerOwes, type FeeDiscountLoan } from './feeDiscountAmount.ts';
import { DEFAULT_TIMEZONE, loanTimezone, nextDayStartAt, pastDueAt } from './loanDeadline.ts';
import { rewardDueDate } from './rewardDueDate.ts';
import { withFeeDiscounts } from './feeDiscountRows.ts';
import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { GEMINI_MODEL, geminiFetch } from './geminiModel.ts';
import { isIdTrackUser } from './idTrack.ts';
import { getAdminChatId, oldLoanLeft } from './loanAccess.ts';
import { DAY_MIN, sayOnce, unsay } from './sayOnce.ts';
import { sendLinkFor } from './sendLink.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

/**
 * What the borrower still owes on their open loan, as the bot tells it: total − repaid, less an attached fee
 * discount (feeDiscountAmount.ts). With no discount on the loan this is exactly total − repaid, as before.
 */
export const openLoanOwed = (loan: FeeDiscountLoan): number => borrowerOwes(loan);

export type TimingIntent = 'term' | 'early' | 'again' | 'how' | 'limit' | 'other';
export type Locale = 'en' | 'fil';

const DAY = 86_400_000;
/** Fallback when a loan has no funding time: the 2nd half of a 30-day loan. */
export const REPAY_WINDOW_DAYS = 15;
export const LOAN_TERM_DAYS = 31;

/** Worth asking the AI about at all? Pure. */
export const mentionsLoanTiming = (text: string) =>
   /\b(pay|repay|repayment|repayments|payment|payments|paying|bayad|bayaran|magbayad|babayaran|balik|ibalik|due|deadline|kailan|when|days?|araw|week|linggo|month|buwan|early|maaga|agad|now|ngayon|borrow|hiram|utang|loan|pautang|again|ulit|limit|increase|taas|taasan|dagdag|higher|bigger|laki|lakihan)\b/i.test(text);

/** Word-check fallback when the AI isn't available. Pure. */
export const guessIntent = (text: string): TimingIntent => {
   const t = text.toLowerCase();
   if (/\b(extend|extension|late|delay|hindi ko kaya|can'?t pay|cannot pay|walang pambayad|palugit)\b/.test(t)) return 'other';
   // "How do I repay" (not "how long"): before early, so "how can I pay now" gets the steps.
   if (/\b(how (do|can|to|should|will)|paano|steps?|saan|where)\b/.test(t) && /\b(pay|repay|repayment|payment|bayad|bayaran|magbayad|balik)\b/.test(t)) return 'how';
   if (/\b(borrow|hiram|loan|utang|pautang)\b.*\b(again|ulit|another|isa pa|next)\b|\b(again|ulit|another|isa pa)\b.*\b(borrow|hiram|loan|utang)\b/.test(t)) return 'again';
   if (/\b(early|maaga|agad|now|ngayon|today|bukas|tomorrow)\b/.test(t) && /\b(pay|repay|bayad|bayaran|magbayad|balik)\b/.test(t)) return 'early';
   if (/\b(kailan|when|how long|ilang araw|how many days|deadline|due)\b/.test(t)) return 'term';
   return 'other';
};

const SORRY = /\b(sorry|apolog(y|ies|ise|ize)|pasens[iy]a|paumanhin)\b/i;
const READY_TO_REPAY = /\b(let['’]?s|proceed|ready)\b.*\b(re)?pay(ing|ment)?\b|\b(handa|ready)\b.*\b(mag-?bayad|bayaran)\b/i;
/** They come to repay, or say sorry: not a question about how loans work. "I want to repay now" stays "early". Pure. */
export const comesToRepay = (text: string) => SORRY.test(text) || READY_TO_REPAY.test(text);

/** The whole message is "sorry for the delay". "Sorry for the late reply" and "sorry for the delay, my son is ill" are not. Pure. */
export const isBareApology = (text: string) =>
   /^\W*((i['’]?m|i am|so|very|po) )*(sorry|pasens[iy]a)( na)?( po)? (for|sa|about)( the| my| this)? (delay|late)( po| sir| ma['’]?am)*\W*$/i.test(text);

/** "How long is a loan?", from anybody. Not "how long do I have to pay my loan": that is about one they have. Pure. */
export const asksLoanLength = (text: string) =>
   /\b(how long|how many (days|weeks|months)|ilang (araw|linggo|buwan|days|weeks|months)|gaano (katagal|kahaba)|terms?)\b/i.test(text) &&
   !/\b(my|aking) (?!(next|new|first) )(\w+ )?(loan|utang)\b|\b(loan|utang) ko\b/i.test(text);

/**
 * Which answer goes out, once their loans are known. Null = none, a person answers (George, 2026-12-29: somebody with no
 * open loan wrote "let's proceed to repay my loan" and was told "we're not an illegal OLA ... pay by your due date").
 * `oldLoan` = an old loan we closed for them is still being paid off (or that couldn't be read): no dates. Pure.
 */
export const answerFor = (
   intent: Exclude<TimingIntent, 'other' | 'limit'>,
   text: string,
   { open, oldLoan }: { open: boolean; oldLoan: boolean }
): Exclude<TimingIntent, 'other' | 'limit'> | null => {
   if (open) {
      if (intent === 'how' || (intent !== 'again' && comesToRepay(text))) return 'how';
      return oldLoan ? null : intent;
   }
   if (oldLoan || comesToRepay(text)) return null;
   return intent === 'again' || (intent === 'term' && asksLoanLength(text)) ? intent : null;
};

export type OpenLoan = {
   funded_at: string | null;
   due_date: string | null;
   due_timezone: string | null;
   /** "Move my due date": days the borrower moved it themselves (loans.due_moved_days); the reward day leaves them out. */
   due_moved_days?: number | null;
   owed: number;
   /** This loan's growth rule (loanRuleFor). Missing = 'step': pay in the 2nd half. */
   rule?: GrowthRule;
   /** The borrower's tier (loanTimingFor), for "the last four days" (tiers 4 and 5 only). Missing = not on it. */
   group?: string | null;
};

export const fmtDate = (iso: string, tz: string | null, locale: Locale) =>
   new Intl.DateTimeFormat(locale === 'fil' ? 'fil-PH' : 'en-US', { month: 'short', day: 'numeric', timeZone: tz || 'Asia/Manila' }).format(new Date(iso));

/**
 * The first of the best days to pay, same as the app's "Your next loan" card: the 2nd half of the loan. On a
 * monthly budget that is the day from which paying earns the full raise for the month (they may pay sooner).
 * On the first spin ladder: right away. Pure.
 */
export const payFromAt = (
   loan: Pick<OpenLoan, 'funded_at' | 'due_date' | 'due_timezone' | 'due_moved_days' | 'rule' | 'group'> | null,
   now: number = Date.now()
): Date | null => {
   if (!loan?.due_date) return null;
   // "Move my due date": the 2nd half counts from the date before the borrower's own moves.
   const rewardDue = rewardDueDate(loan.due_date, loan.due_moved_days, loan.due_timezone);
   // Early repay = play to grow (20261202080000): paid from the cutover, nothing counts before 7 days after
   // funding. That moment has a time of day, and the replies print a date alone: the day after it, then.
   const day7 = (at: Date) => (isEarlyRuleForAll(now) ? new Date(nextDayStartAt(at.getTime(), loan.due_timezone)) : at);
   if (loan.rule === 'old_spin') {
      const from = countsFromAt(loan.funded_at, rewardDue, loan.due_timezone, { lowIncome: true, at: now });
      if (from) return day7(from);
   }
   // Tiers 4 and 5 on "the last four days" (20261215100000): the full raise starts 4 days before the due day.
   const halfAt =
      loan.rule === 'budget'
         ? fullRaiseFromAt(loan.funded_at, rewardDue, loan.due_timezone, loan.group ?? null)
         : secondHalfStartAt(loan.funded_at, rewardDue, loan.due_timezone);
   const half = halfAt ?? new Date(Date.parse(rewardDue) - REPAY_WINDOW_DAYS * DAY);
   const counts = countsFromAt(loan.funded_at, rewardDue, loan.due_timezone, { at: now });
   return isEarlyRuleForAll(now) && counts && counts.getTime() > half.getTime() ? day7(counts) : half;
};

/**
 * Paying now wouldn't grow the limit — the SAME rule the server uses (countsFromAt): loans funded before
 * 2026-11-27 keep the 48-hour rule, pay-any-time loans (monthly budget, first spin ladder) always count,
 * everyone else the 2nd half. Pure.
 */
export const isEarly = (loan: OpenLoan | null, now: number) => {
   if (!loan?.due_date) return false;
   // The tier rule ('budget', the five tiers of 2026-11-30) grows the limit for sure only in the 2nd half,
   // like the step rule: the bot gives the same advice for both. Only the first spin ladder paid any time.
   const rewardDue = rewardDueDate(loan.due_date, loan.due_moved_days, loan.due_timezone);
   const from = countsFromAt(loan.funded_at, rewardDue, loan.due_timezone, { lowIncome: loan.rule === 'old_spin', at: now });
   return from !== null && now < from.getTime();
};

/**
 * The growth rule for one of this borrower's loans, from their ladder group (app_private.limit_ceiling) and
 * when the loan was funded. Null when the group can't be read: the caller then says nothing about timing
 * rather than describe a rule that may not be theirs.
 */
export const loanRuleFor = async (svc: Svc, userId: string, fundedAt: string | null, now: number = Date.now()): Promise<GrowthRule | null> =>
   (await loanTimingFor(svc, userId, fundedAt, now))?.rule ?? null;

/** loanRuleFor plus the borrower's tier, which "the last four days" needs (payFromAt). One read. */
export const loanTimingFor = async (
   svc: Svc,
   userId: string,
   fundedAt: string | null,
   now: number = Date.now()
): Promise<{ rule: GrowthRule; group: string | null } | null> => {
   const { data, error } = await svc.rpc('limit_ceiling_for', { p_user: userId });
   const info = (data ?? null) as { ceiling?: number | string; group?: string | null; old_rule?: string } | null;
   if (error || !info || !(Number(info.ceiling ?? 0) > 0) || !Object.prototype.hasOwnProperty.call(info, 'group')) return null;
   const group = ladderGroup(info.group)?.id ?? null;
   return { rule: growthRuleFor({ group, oldRule: info.old_rule === 'spin' ? 'spin' : 'step' }, fundedAt, now), group };
};

/** The reply text. Pure. */
export const timingReply = (intent: Exclude<TimingIntent, 'other' | 'how'>, loan: OpenLoan | null, locale: Locale, now: number): string => {
   const fil = locale === 'fil';
   const due = loan?.due_date ? fmtDate(loan.due_date, loan.due_timezone, locale) : null;
   const fromAt = payFromAt(loan, now);
   const from = fromAt ? fmtDate(fromAt.toISOString(), loan?.due_timezone ?? null, locale) : null;
   // First spin ladder, paid from the early-rule cutover (20261202080000): the spin counts from day 7, not any time.
   const spinFromDay7 = isEarlyRuleForAll(now);
   // Terms differ per loan (mostly ~30 days, some shorter): quote theirs, never one fixed number.
   const termDays = loan?.funded_at && loan.due_date ? Math.round((Date.parse(loan.due_date) - Date.parse(loan.funded_at)) / DAY) : null;
   const notShark = fil
      ? `Hindi kami illegal OLA 🙂 May takdang haba ang bawat Moodeng loan${termDays ? ` (ang sa iyo ay ${termDays} araw)` : ` (kadalasan mga isang buwan, hanggang ${LOAN_TERM_DAYS} araw)`}, at sumusunod kami sa patakaran para sa mga nagpapautang.`
      : `We're not an illegal OLA 🙂 Every Moodeng loan has a set term${termDays ? ` (yours is ${termDays} days)` : ` (usually about a month, up to ${LOAN_TERM_DAYS} days)`}, and we follow the rules for lenders.`;
   // Their own rule for this loan. Monthly budget: pay any time; from the 2nd half the repayment earns the
   // full raise for the month. First spin ladder: pay any time, paying back earns a spin. No amounts: the
   // app shows theirs, and when a spin opens.
   // The tier rule reads like the step rule here (2nd half, on time); only the first spin ladder differs.
   const rule: 'old_spin' | 'step' = loan?.rule === 'old_spin' ? 'old_spin' : 'step';
   const window = due
      ? rule === 'old_spin'
           ? spinFromDay7
              ? fil
                 ? // NEEDS A NATIVE SPEAKER CHECK (2026-12-01)
                   `Ang due date mo ay ${due}. Kapag nagbayad ka mula ${from}, may spin ka 🎡. Makikita sa Moodeng app kung kailan ito magbubukas.`
                 : `Your due date is ${due}. Paying back from ${from} earns a spin 🎡. Your Moodeng app shows when it opens.`
              : fil
                ? `Ang due date mo ay ${due}. Puwede kang magbayad anumang oras bago noon, at may spin ka 🎡 pagkabayad mo. Makikita sa Moodeng app kung kailan ito magbubukas.`
                : `Your due date is ${due}. You can pay any time before then, and paying back earns a spin 🎡. Your Moodeng app shows when it opens.`
           : fil
             ? `Ang due date mo ay ${due}. Pinakamainam magbayad sa 2nd half ng loan mo: ${from} hanggang ${due}.`
             : `Your due date is ${due}. The best time to pay is the 2nd half of your loan: ${from} to ${due}.`
      : rule === 'step'
        ? fil
           ? 'Pinakamainam magbayad sa 2nd half ng loan mo, hanggang sa due date.'
           : 'The best time to pay is the 2nd half of your loan, by your due date.'
        : fil
          ? 'Puwede kang magbayad anumang oras, hanggang sa due date.'
          : 'You can pay any time, by your due date.';
   const builder =
      rule === 'old_spin'
           ? fil
              ? 'Ganito tumataas ang limit mo: hiramin ang buong limit mo at bayaran ito. May spin ka pagkabayad ng loan na ito.'
              : 'This is how your limit grows: borrow your full limit and pay it back. Paying this loan back earns a spin.'
           : fil
             ? 'Para kami sa mga gustong bumuo ng credit nang pangmatagalan. Ganito tumataas ang limit mo: hiramin ang buong limit mo, at bayaran sa 2nd half ng loan.'
             : "We're here for long-term credit builders. This is how your limit grows: borrow your full limit, and pay it back in the 2nd half of the loan.";

   if (intent === 'term') return [notShark, window, builder].join('\n\n');
   if (intent === 'early') {
      if (!isEarly(loan, now)) {
         return fil
            ? `Salamat! Tamang oras na para magbayad. ${due ? `Due date: ${due}.` : ''} I-tap ang Repay sa ibaba.`
            : `Thank you! This is a good time to pay. ${due ? `Due date: ${due}.` : ''} Tap Repay below.`;
      }
      return [
         fil ? 'Salamat sa gustong magbayad agad! 🙏' : 'Thanks for wanting to pay early! 🙏',
         window,
         fil
            ? 'Puwede ka pa ring magbayad ngayon kung gusto mo. Ang pagbayad sa unang kalahati ng loan ay hindi nakakatulong sa limit mo, at puwede kang hindi makakuha ng rewards. Hindi rin namin tinatanggap ang paghiram at pagbayad nang mabilis para lang tumaas ang limit.'
            : "You can still pay now if you want. Paying in the first half of your loan doesn't help your limit, and you can miss rewards. Borrowing and repaying fast just to push your limit up doesn't work here.",
         builder
      ].join('\n\n');
   }
   // again
   return [
      fil
         ? 'Puwede kang humiram ulit, pero hindi maganda ang 2 loan sa isang buwan para sa credit mo. Tinatanggap namin ito, pero hindi kung para lang i-game ang system.'
         : "You can borrow again, but 2 loans in one month isn't good for your credit. We can accept it, just not when it's to game the system.",
      builder,
      window
   ].join('\n\n');
};

/**
 * "How can I increase my limit?": how their limit grows (their own rule, like timingReply's last line) and where to
 * send proof of income. Never amounts or tiers (those differ per borrower and are never told). Pure.
 */
export const limitReply = (rule: GrowthRule, locale: Locale, url: string | null = null): string => {
   const fil = locale === 'fil';
   const grows =
      rule === 'old_spin'
         ? fil
            ? 'Tumataas ang limit mo kapag hiniram mo ang buong limit mo at binayaran ito sa tamang oras. 🦛'
            : 'Your limit goes up when you borrow your full limit and pay it back on time. 🦛'
         : fil
           ? 'Tumataas ang limit mo kapag hiniram mo ang buong limit mo at binayaran ito sa 2nd half ng loan, sa tamang oras. 🦛'
           : 'Your limit goes up when you borrow your full limit and pay it back in the 2nd half of the loan, on time. 🦛';
   // NEEDS A NATIVE SPEAKER CHECK (2026-12-02): the Tagalog lines.
   const proof = url
      ? fil
         ? `Para mas tumaas pa, i-add dito ang proof of income mo 👉 ${url}\n\nPayslip, COE, o GCash o bank history mo sa nakaraang buwan. Kami na ang magche-check.`
         : `To go higher, add your proof of income here 👉 ${url}\n\nA payslip, COE, or your GCash or bank history for the last month. We check it automatically.`
      : fil
      ? 'Para mas tumaas pa, ipadala dito sa chat ang proof of income mo: payslip, COE, o GCash o bank history mo sa nakaraang buwan. Pindutin ang 📷 o + sa baba at piliin ang mga photo. Kami na ang magche-check.'
      : 'To go higher, send your proof of income here in this chat: a payslip, COE, or your GCash or bank history for the last month. Tap 📷 or + below and pick the photos. We check them automatically.';
   return `${grows}\n\n${proof}`;
};

/**
 * "How do I repay?": what they owe and by when, the Repay screen's steps (the screen picks the top-up app: PDAX
 * while Coins.ph is paused, GCrypto), and a Repay button. Never "send USDC to this address" — vault and shared-wallet
 * loans must be paid through the app. Asked in the first half: the best-time window too, but no team flag.
 * `noFacts` (two-payment loan, more than one open loan, or an old loan we closed for them): steps only. Pure.
 */
export const howToRepayReply = (loan: OpenLoan, locale: Locale, now: number, noFacts = false): string => {
   const fil = locale === 'fil';
   const due = !noFacts && loan.due_date ? fmtDate(loan.due_date, loan.due_timezone, locale) : null;
   const owed = !noFacts && loan.owed > 0 ? `$${loan.owed.toFixed(2)}` : null;
   const fromAt = due && isEarly(loan, now) ? payFromAt(loan, now) : null;
   const from = fromAt ? fmtDate(fromAt.toISOString(), loan.due_timezone, locale) : null;
   const facts = fil
      ? [owed && due ? `Ang babayaran mo ay ${owed}, due sa ${due}.` : due ? `Due date: ${due}.` : '', from ? `Pinakamainam magbayad sa 2nd half ng loan mo: ${from} hanggang ${due}.` : '']
      : [owed && due ? `You owe ${owed}, due ${due}.` : due ? `Due date: ${due}.` : '', from ? `The best time to pay is the 2nd half of your loan: ${from} to ${due}.` : ''];
   const head = [fil ? 'Puwede kang magbayad diretso sa app.' : 'You can pay right in the app.', ...facts].filter(Boolean).join(' ');
   const steps = fil
      ? [
           '1. I-tap ang Repay sa ibaba at piliin ang loan mo.',
           '2. Wala ka pang USDC? Ituturo ng Repay screen kung paano mag-top up mula sa PDAX o GCrypto (GCash), hakbang-hakbang.',
           '3. Piliin kung magkano ang babayaran at i-confirm. Puwede ring paunti-unti.'
        ]
      : [
           '1. Tap Repay below and pick your loan.',
           '2. No USDC yet? The Repay screen walks you through topping up from PDAX or GCrypto (GCash), step by step.',
           '3. Choose how much to pay and confirm. Paying in parts is fine.'
        ];
   return `${head}\n\n${steps.join('\n')}`;
};

async function askGemini(svc: Svc, text: string): Promise<TimingIntent | null> {
   try {
      const { data: key } = await svc.rpc('gemini_api_key');
      if (typeof key !== 'string' || !key) return null;
      const res = await geminiFetch(key, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         signal: AbortSignal.timeout(8000),
         body: JSON.stringify({
            systemInstruction: {
               parts: [
                  {
                     text:
                        'A borrower of a small-loan app (Philippines, English/Tagalog/Taglish) messaged the support page. Classify the message. ' +
                        'Return JSON {"intent": one of "term" (asks how long the loan is / when they must pay back / how many days), ' +
                        '"how" (asks HOW or WHERE to pay back / the steps to repay / what to do to pay — even if they also say now or early), ' +
                        '"early" (wants to pay back now or early, soon after borrowing, without asking how), "again" (ONLY a plain question whether or when they can borrow again / take a second loan this month), ' +
                        '"limit" (asks how to get a higher or bigger limit / borrow a bigger amount / increase their limit or loan), ' +
                        '"other" (anything else, INCLUDING an app error or cooldown, trouble uploading documents, a limit that went down, vouchers or rewards, asking for more time, an extension, saying they cannot pay, a payment problem, a payment that failed or does not show, saying they already paid, or a complaint)}.'
                  }
               ]
            },
            contents: [{ role: 'user', parts: [{ text }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 1000, thinkingConfig: { thinkingLevel: 'low' } }
         })
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
      logAiUsage('messenger_loan_timing', GEMINI_MODEL, geminiTokens(json));
      const out = (json.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
      const intent = (JSON.parse(out || '{}') as { intent?: string }).intent;
      return intent === 'term' || intent === 'early' || intent === 'again' || intent === 'how' || intent === 'limit' || intent === 'other' ? intent : null;
   } catch {
      return null;
   }
}

/** A person on the team wrote in the chat this recently: they are answering, the bot is not. */
const TEAM_QUIET_MS = 2 * 60 * 60 * 1000;

/** Loaded only when asked: that file brings the whole papers reader with it. */
const teamStepIn = async (svc: Svc, contactId: string, since: string): Promise<boolean> =>
   (await import('./messengerIncomeDocReply.ts')).teamStepIn(svc, contactId, since);

const real = { classify: askGemini, teamStepIn, send: sendMessengerMessage, link: sendLinkFor, adminChat: getAdminChatId, telegram: sendTelegramMessage };
export type TimingDeps = typeof real;

/** Answers loan-timing questions. Always false, so the message still becomes a support ticket for the team. */
export const handleLoanTimingMessage = async (svc: Svc, userId: string, contactId: string, text: string, deps: TimingDeps = real): Promise<boolean> => {
   try {
      const sorry = isBareApology(text);
      if (!sorry && (text.trim().length < 6 || !mentionsLoanTiming(text))) return false;
      const { data: switchRow } = await svc.from('telegram_bot_settings').select('value').eq('key', 'bot_loan_timing').maybeSingle();
      if (String((switchRow as { value?: string } | null)?.value ?? 'on').toLowerCase() === 'off') return false;

      // No AI answer → leave it to a person (the word check alone would swallow real support questions).
      const intent = sorry ? 'how' : await deps.classify(svc, text);
      if (!intent || intent === 'other') return false;

      const now = Date.now();
      const [{ data: user }, { data: contact }, { data: loans }] = await Promise.all([
         svc.from('users').select('username, display_name, preferred_locale, loan_access_status').eq('id', userId).maybeSingle(),
         svc.from('messenger_contacts').select('locale').eq('contact_id', contactId).maybeSingle(),
         svc
            .from('loans')
            .select('*' /* the fee discount is merged on below (loan_fee_discounts) */)
            .eq('borrower_user_id', userId)
            .is('refunded_at', null)
            .order('created_at', { ascending: false })
            .limit(6)
      ]);
      type L = { repayment_schedule?: unknown; funded_at: string | null; due_date: string | null; due_timezone: string | null; due_moved_days?: number | null; total_repayment_amount: number | string | null; repaid_amount: number | string | null; repayment_status: string | null; loan_status: string | null; repaid_at: string | null };
      const rows = await withFeeDiscounts(svc, (loans ?? []) as L[]);
      const openRows = rows.filter((l) => l.loan_status === 'Lent' && l.repayment_status !== 'Paid');
      const openRow = openRows[0];
      const split = Boolean(openRow?.repayment_schedule);
      // "How can I increase my limit?": how theirs grows, and send proof of income here (not Indonesia: Telegram).
      if (intent === 'limit') {
         // Turned down: never asked for papers (closedWords.ts); a person answers.
         if ((user as { loan_access_status?: string | null } | null)?.loan_access_status === 'rejected') return false;
         if (await isIdTrackUser(svc, userId)) return false;
         const limitRule = await loanRuleFor(svc, userId, openRow?.funded_at ?? null, now);
         if (!limitRule) return false;
         const limitLocale: Locale = ((contact as { locale?: string } | null)?.locale ?? user?.preferred_locale) === 'fil' ? 'fil' : 'en';
         if (await deps.teamStepIn(svc, contactId, new Date(now - TEAM_QUIET_MS).toISOString())) return false;
         if (!(await sayOnce(svc, contactId, 'loan_limit', DAY_MIN))) return false;
         // Their photos for the next 2 days are proof: straight to the AI read with "got it ✅" (opted_in).
         await svc
            .from('users')
            .update({ messenger_photo_intake_until: new Date(now + 2 * DAY).toISOString() })
            .eq('id', userId);
         const sent = await deps.send(contactId, { text: limitReply(limitRule, limitLocale, await deps.link(svc, userId)), answers: true });
         if (!sent.ok) {
            console.error('messenger-loan-timing: limit reply failed', sent.reason);
            await unsay(svc, contactId, 'loan_limit');
         }
         return false; // still a ticket
      }
      // "Sorry for the delay" and nothing else: about repaying only when the loan is late (else a late reply, a paper).
      const late = openRows.some((l) => l.due_date && now >= pastDueAt(l.due_date, loanTimezone(l, DEFAULT_TIMEZONE)).getTime());
      if (sorry && !late) return false;
      const oldLoan = (await oldLoanLeft(svc, userId)) !== false;
      let asked = answerFor(intent, text, { open: Boolean(openRow), oldLoan });
      // The repay steps are never for Indonesia (other apps; Telegram + Bahasa).
      if (asked === 'how' && (await isIdTrackUser(svc, userId))) asked = null;
      // Two-payment loans have their own part dates: a person answers those (the "how" steps leave dates out).
      if (split && asked !== 'how') return false;
      // Their rule for the open loan (or, with none open, for a loan taken today). Not readable: say nothing
      // here and let a person answer, rather than describe a rule that may not be theirs.
      const timing = await loanTimingFor(svc, userId, openRow?.funded_at ?? null, now);
      const rule = timing?.rule ?? null;
      if (!rule) return false;
      const open: OpenLoan | null = openRow
         ? {
              funded_at: openRow.funded_at,
              due_date: openRow.due_date,
              due_timezone: openRow.due_timezone,
              due_moved_days: openRow.due_moved_days ?? 0,
              owed: openLoanOwed(openRow),
              rule,
              group: timing?.group ?? null
           }
         : null;
      const locale: Locale = ((contact as { locale?: string } | null)?.locale ?? user?.preferred_locale) === 'fil' ? 'fil' : 'en';
      // No loan out: the rules they'd get on a loan taken today (only the rule matters to the reply).
      const reply =
         asked === null
            ? null
            : asked === 'how'
              ? open && howToRepayReply(open, locale, now, split || oldLoan || openRows.length > 1)
              : timingReply(asked, open ?? { funded_at: null, due_date: null, due_timezone: null, owed: 0, rule }, locale, now);
      // Quiet = no answer to them; the flag for the team below does not depend on it.
      const key = `loan_${asked}`;
      const answers = reply !== null && !(await deps.teamStepIn(svc, contactId, new Date(now - TEAM_QUIET_MS).toISOString())) && (await sayOnce(svc, contactId, key, DAY_MIN));
      if (reply && answers) {
         const res = await deps.send(contactId, {
            text: reply,
            card:
               asked === 'how' || (asked === 'early' && open && !isEarly(open, now))
                  ? { title: 'Repay on Moodeng Credit', button: { title: 'Repay', url: 'https://moodeng.app/repay' } }
                  : undefined,
            answers: true
         });
         if (!res.ok) {
            console.error('messenger-loan-timing: send failed', res.reason);
            await unsay(svc, contactId, key);
            return false; // let it become a ticket so a person answers
         }
      }

      // ⚠️ Possible limit-gaming: wants to repay well before the last week, or another loan soon after one.
      const recentRepaid = rows.filter((l) => l.repaid_at && now - Date.parse(l.repaid_at) < 30 * DAY).length;
      const gaming = (intent === 'early' && !split && isEarly(open, now)) || (intent === 'again' && recentRepaid > 0);
      if (gaming) {
         const who = user?.username ? `@${user.username}` : (user?.display_name ?? userId);
         const fundedDays = open?.funded_at ? Math.floor((now - Date.parse(open.funded_at)) / DAY) : null;
         const why =
            intent === 'early'
               ? `wants to repay now${fundedDays != null ? `, ${fundedDays} day${fundedDays === 1 ? '' : 's'} after funding` : ''}${open?.due_date ? ` (due ${fmtDate(open.due_date, open.due_timezone, 'en')})` : ''}`
               : `asks for another loan — ${recentRepaid} repaid in the last 30 days`;
         // Stored too (2026-11-29): the repeat-request check (repeatAutoEligible) reads it. Never blocks the alert.
         await Promise.resolve(svc.from('loan_timing_flags').insert({ user_id: userId, kind: intent, detail: why.slice(0, 300) }))
            .then((r: { error?: { message: string } | null }) => r?.error && console.error('messenger-loan-timing: flag not stored', r.error.message))
            .catch(() => undefined);
         const chat = await deps.adminChat(svc);
         if (chat) {
            await deps.telegram(
               chat,
               `⚠️ ${who} ${why}. May be gaming the limit.\n${answers ? 'The bot told them their own rule' : `The bot stayed quiet this time (${reply ? 'the team is in the chat, or it told them already' : 'this one is for a person to answer'}). Their rule`} (${rule === 'old_spin' ? 'first spin ladder: pay any time, paying back earns a spin' : 'pay in the 2nd half; fast borrow-repay does not grow the limit'}).\nThey wrote: “${text.slice(0, 300)}”`
            ).catch(() => undefined);
         }
      }
      // Still a support ticket: the team sees the question and the bot's answer never hides a real problem.
      return false;
   } catch (err) {
      console.error('messenger-loan-timing: failed', err instanceof Error ? err.message : err);
      return false;
   }
};
