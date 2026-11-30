// Loan-timing questions typed to the Page by a known borrower (George 2026-11-20):
//
//   "kailan ko babayaran?" / "can I pay in 1 week?"   → we're not loan sharks: every loan has a set term (theirs),
//                                                       pay in the 2nd half of your loan (since 2026-11-27; was
//                                                       "the last week"), by the due day
//   "I want to repay now" (in the first half)          → please pay in the 2nd half; paying in the first
//                                                       half doesn't help your limit
//   "can I borrow again?" / 2 loans in one month        → we're for long-term credit builders; fast
//                                                       borrow-repay loops to push the limit don't work
//   "what are the steps to repay?" / "paano magbayad?"   → (2026-11-30) what they owe + by when, the Repay
//                                                       screen's steps, a Repay button. Never "send USDC to an
//                                                       address": vault / shared-wallet loans must go through the app
//
// A cheap word check first, then Gemini says which one it is (no AI answer → a person handles it). Early repays
// and quick re-borrows are flagged to the team (⚠️ may be gaming the limit). Every message still becomes
// a support ticket; extension / can't-pay / problems aren't answered here at all.
import { countsFromAt, getCreditTrack, LOW_INCOME_CEILING, secondHalfStartAt, INCOME_LADDER_FROM, limitSpinUnlockAt } from './creditAndPoints.ts';
import { GEMINI_MODEL } from './geminiPreScreen.ts';
import { isIdTrackUser } from './idTrack.ts';
import { getAdminChatId } from './loanAccess.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type TimingIntent = 'term' | 'early' | 'again' | 'how' | 'other';
export type Locale = 'en' | 'fil';

const DAY = 86_400_000;
/** Fallback when a loan has no funding time: the 2nd half of a 30-day loan. */
export const REPAY_WINDOW_DAYS = 15;
export const LOAN_TERM_DAYS = 31;

/** Worth asking the AI about at all? Pure. */
export const mentionsLoanTiming = (text: string) =>
   /\b(pay|repay|repayment|repayments|payment|payments|paying|bayad|bayaran|magbayad|babayaran|balik|ibalik|due|deadline|kailan|when|days?|araw|week|linggo|month|buwan|early|maaga|agad|now|ngayon|borrow|hiram|utang|loan|pautang|again|ulit)\b/i.test(text);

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

export type OpenLoan = {
   funded_at: string | null;
   due_date: string | null;
   due_timezone: string | null;
   owed: number;
   /** Income ceiling $35 (Track B): pay anytime (loans from 2026-11-28); the spin unlocks on day 3. */
   low_income?: boolean;
};

export const fmtDate = (iso: string, tz: string | null, locale: Locale) =>
   new Intl.DateTimeFormat(locale === 'fil' ? 'fil-PH' : 'en-US', { month: 'short', day: 'numeric', timeZone: tz || 'Asia/Manila' }).format(new Date(iso));

/**
 * The first of the best days to pay, same as the app's "Your next loan" card: the 2nd half of the loan (the
 * low-income spin ladder: right away, they can pay anytime). Pure.
 */
export const payFromAt = (loan: Pick<OpenLoan, 'funded_at' | 'due_date' | 'due_timezone' | 'low_income'> | null): Date | null => {
   if (!loan?.due_date) return null;
   if (loan.low_income) {
      const from = countsFromAt(loan.funded_at, loan.due_date, loan.due_timezone, { lowIncome: true });
      if (from) return from;
   }
   return secondHalfStartAt(loan.funded_at, loan.due_date, loan.due_timezone) ?? new Date(Date.parse(loan.due_date) - REPAY_WINDOW_DAYS * DAY);
};

/**
 * Paying now wouldn't grow the limit — the SAME rule the server uses (countsFromAt): loans funded before
 * 2026-11-27 keep the 48-hour rule, low income counts any time, everyone else the 2nd half. Pure.
 */
export const isEarly = (loan: OpenLoan | null, now: number) => {
   if (!loan?.due_date) return false;
   const from = countsFromAt(loan.funded_at, loan.due_date, loan.due_timezone, { lowIncome: Boolean(loan.low_income) });
   return from !== null && now < from.getTime();
};

/** Low-income ladder (income ceiling $35, Track B). Unknown (lookup failed) → the normal rule. */
export const isLowIncomeBorrower = async (svc: Svc, userId: string, joinedAt: string | null): Promise<boolean> => {
   const { data, error } = await svc.rpc('limit_ceiling_for', { p_user: userId });
   const ceiling = Number((data as { ceiling?: number | string } | null)?.ceiling ?? 0);
   return !error && ceiling > 0 && ceiling <= LOW_INCOME_CEILING && getCreditTrack(joinedAt) === 'B';
};

/** The reply text. Pure. */
export const timingReply = (intent: Exclude<TimingIntent, 'other' | 'how'>, loan: OpenLoan | null, locale: Locale, now: number): string => {
   const fil = locale === 'fil';
   const due = loan?.due_date ? fmtDate(loan.due_date, loan.due_timezone, locale) : null;
   const fromAt = payFromAt(loan);
   const from = fromAt ? fmtDate(fromAt.toISOString(), loan?.due_timezone ?? null, locale) : null;
   // Terms differ per loan (mostly ~30 days, some shorter): quote theirs, never one fixed number.
   const termDays = loan?.funded_at && loan.due_date ? Math.round((Date.parse(loan.due_date) - Date.parse(loan.funded_at)) / DAY) : null;
   const notShark = fil
      ? `Hindi kami loan shark 🙂 May takdang haba ang bawat Moodeng loan${termDays ? ` (ang sa iyo ay ${termDays} araw)` : ` (kadalasan mga isang buwan, hanggang ${LOAN_TERM_DAYS} araw)`}, at sumusunod kami sa patakaran para sa mga nagpapautang.`
      : `We're not a loan shark 🙂 Every Moodeng loan has a set term${termDays ? ` (yours is ${termDays} days)` : ` (usually about a month, up to ${LOAN_TERM_DAYS} days)`}, and we follow the rules for lenders.`;
   // Low income on the spin ladder (loans from INCOME_LADDER_FROM): pay anytime, the spin unlocks on day 3.
   const fundedMs = loan?.funded_at ? Date.parse(loan.funded_at) : Number.NaN;
   const spinLoan = Boolean(loan?.low_income) && Number.isFinite(fundedMs) && fundedMs >= INCOME_LADDER_FROM;
   const unlockAt = spinLoan ? limitSpinUnlockAt(loan?.funded_at) : null;
   const unlock = unlockAt && unlockAt.getTime() > now ? fmtDate(unlockAt.toISOString(), loan?.due_timezone ?? null, locale) : null;
   const window = due
      ? spinLoan
         ? fil
            ? `Ang due date mo ay ${due}. Puwede kang magbayad anumang oras bago noon, at may spin ka 🎡 ${unlock ? `na magbubukas sa ${unlock}` : 'pagkabayad mo'}.`
            : `Your due date is ${due}. You can pay anytime before then, and paying back earns a spin 🎡 ${unlock ? `that unlocks ${unlock}` : 'right away'}.`
         : loan?.low_income
         ? fil
            ? `Ang due date mo ay ${due}. Pinakamainam magbayad mula ${from} hanggang ${due}.`
            : `Your due date is ${due}. The best time to pay is ${from} to ${due}.`
         : fil
           ? `Ang due date mo ay ${due}. Pinakamainam magbayad sa 2nd half ng loan mo: ${from} hanggang ${due}.`
           : `Your due date is ${due}. The best time to pay is the 2nd half of your loan: ${from} to ${due}.`
      : fil
        ? 'Pinakamainam magbayad sa 2nd half ng loan mo, hanggang sa due date.'
        : 'The best time to pay is the 2nd half of your loan, by your due date.';
   const builder = spinLoan
      ? fil
         ? 'Ganito tumataas ang limit mo: hiramin ang buong limit mo at bayaran ito. Bawat loan na nabayaran ay may spin para sa +$2 hanggang +$5.'
         : 'This is how your limit grows: borrow your full limit and pay it back. Every loan you pay back earns a spin for +$2 to +$5.'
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
      loan?.due_date ? window : fil ? 'Pinakamainam magbayad sa 2nd half ng loan mo, hanggang sa due date.' : 'The best time to pay is the 2nd half of your loan, by your due date.'
   ].join('\n\n');
};

/**
 * "How do I repay?": what they owe and by when, the Repay screen's steps (the screen picks the top-up app: PDAX
 * while Coins.ph is paused, GCrypto), and a Repay button. Never "send USDC to this address" — vault and shared-wallet
 * loans must be paid through the app. Asked in the first half: the best-time window too, but no team flag.
 * `noFacts` (two-payment loan, or more than one open loan): steps only. Pure.
 */
export const howToRepayReply = (loan: OpenLoan, locale: Locale, now: number, noFacts = false): string => {
   const fil = locale === 'fil';
   const due = !noFacts && loan.due_date ? fmtDate(loan.due_date, loan.due_timezone, locale) : null;
   const owed = !noFacts && loan.owed > 0 ? `$${loan.owed.toFixed(2)}` : null;
   const fromAt = due && isEarly(loan, now) ? payFromAt(loan) : null;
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
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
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
                        '"other" (anything else, INCLUDING an app error or cooldown, uploading documents, asking for a higher limit, a limit that went down, vouchers or rewards, asking for more time, an extension, saying they cannot pay, a payment problem, a payment that failed or does not show, saying they already paid, or a complaint)}.'
                  }
               ]
            },
            contents: [{ role: 'user', parts: [{ text }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 1000, thinkingConfig: { thinkingLevel: 'low' } }
         })
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
      const out = (json.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
      const intent = (JSON.parse(out || '{}') as { intent?: string }).intent;
      return intent === 'term' || intent === 'early' || intent === 'again' || intent === 'how' || intent === 'other' ? intent : null;
   } catch {
      return null;
   }
}

/** Answers loan-timing questions. Always false, so the message still becomes a support ticket for the team. */
export const handleLoanTimingMessage = async (svc: Svc, userId: string, contactId: string, text: string): Promise<boolean> => {
   try {
      if (text.trim().length < 6 || !mentionsLoanTiming(text)) return false;
      const { data: switchRow } = await svc.from('telegram_bot_settings').select('value').eq('key', 'bot_loan_timing').maybeSingle();
      if (String((switchRow as { value?: string } | null)?.value ?? 'on').toLowerCase() === 'off') return false;

      // No AI answer → leave it to a person (the word check alone would swallow real support questions).
      const intent = await askGemini(svc, text);
      if (!intent || intent === 'other') return false;

      const now = Date.now();
      const [{ data: user }, { data: contact }, { data: loans }] = await Promise.all([
         svc.from('users').select('username, display_name, preferred_locale, created_at').eq('id', userId).maybeSingle(),
         svc.from('messenger_contacts').select('locale').eq('contact_id', contactId).maybeSingle(),
         svc
            .from('loans')
            .select('funded_at, due_date, due_timezone, total_repayment_amount, repaid_amount, repayment_status, loan_status, repaid_at, repayment_schedule')
            .eq('borrower_user_id', userId)
            .is('refunded_at', null)
            .order('created_at', { ascending: false })
            .limit(6)
      ]);
      type L = { repayment_schedule?: unknown; funded_at: string | null; due_date: string | null; due_timezone: string | null; total_repayment_amount: number | string | null; repaid_amount: number | string | null; repayment_status: string | null; loan_status: string | null; repaid_at: string | null };
      const rows = (loans ?? []) as L[];
      const openRows = rows.filter((l) => l.loan_status === 'Lent' && l.repayment_status !== 'Paid');
      const openRow = openRows[0];
      const split = Boolean(openRow?.repayment_schedule);
      // "How do I repay?": only with something to pay, and never for Indonesia (other apps; Telegram + Bahasa).
      if (intent === 'how' && (!openRow || (await isIdTrackUser(svc, userId)))) return false;
      // Two-payment loans have their own part dates: a person answers those (the "how" steps leave dates out).
      if (split && intent !== 'how') return false;
      const open: OpenLoan | null = openRow
         ? {
              funded_at: openRow.funded_at,
              due_date: openRow.due_date,
              due_timezone: openRow.due_timezone,
              owed: Math.max(0, Number(openRow.total_repayment_amount ?? 0) - Number(openRow.repaid_amount ?? 0)),
              low_income: await isLowIncomeBorrower(svc, userId, (user as { created_at?: string | null } | null)?.created_at ?? null)
           }
         : null;
      // "early" with nothing open to pay: answer the timing rules instead.
      const asked: Exclude<TimingIntent, 'other'> = intent === 'early' && !open ? 'term' : intent;
      const locale: Locale = ((contact as { locale?: string } | null)?.locale ?? user?.preferred_locale) === 'fil' ? 'fil' : 'en';
      const reply =
         asked === 'how' ? (open ? howToRepayReply(open, locale, now, split || openRows.length > 1) : null) : timingReply(asked, open, locale, now);
      if (!reply) return false;
      const res = await sendMessengerMessage(contactId, {
         text: reply,
         card:
            asked === 'how' || (asked === 'early' && open && !isEarly(open, now))
               ? { title: 'Repay on Moodeng Credit', button: { title: 'Repay', url: 'https://moodeng.app/repay' } }
               : undefined
      });
      if (!res.ok) {
         console.error('messenger-loan-timing: send failed', res.reason);
         return false; // let it become a ticket so a person answers
      }

      // ⚠️ Possible limit-gaming: wants to repay well before the last week, or another loan soon after one.
      const recentRepaid = rows.filter((l) => l.repaid_at && now - Date.parse(l.repaid_at) < 30 * DAY).length;
      const gaming = (asked === 'early' && isEarly(open, now)) || (asked === 'again' && recentRepaid > 0);
      if (gaming) {
         const who = user?.username ? `@${user.username}` : (user?.display_name ?? userId);
         const fundedDays = open?.funded_at ? Math.floor((now - Date.parse(open.funded_at)) / DAY) : null;
         const why =
            asked === 'early'
               ? `wants to repay now${fundedDays != null ? `, ${fundedDays} day${fundedDays === 1 ? '' : 's'} after funding` : ''}${open?.due_date ? ` (due ${fmtDate(open.due_date, open.due_timezone, 'en')})` : ''}`
               : `asks for another loan — ${recentRepaid} repaid in the last 30 days`;
         const chat = await getAdminChatId(svc);
         if (chat) {
            await sendTelegramMessage(
               chat,
               `⚠️ ${who} ${why}. May be gaming the limit.\nThe bot told them: pay in the last week before the due date; fast borrow-repay doesn't grow the limit.\nThey wrote: “${text.slice(0, 300)}”`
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
