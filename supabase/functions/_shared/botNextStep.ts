// "✅ How do I verify?" in the Messenger bot menu: instead of one fixed text, tell each person the
// next thing THEY need to do, read from their account. The SendPulse flow posts
// {"action":"next_step","psid":"{{contact_id}}"} to sendpulse-messenger-verify, which loads the stage
// here and sends the reply itself (the text, then a card with the link buttons).
//
// Stages mirror the app's journey (src/lib/verificationJourney.ts + src/lib/verificationUiState.ts):
//   not linked to an account → how to sign up (and how to link an account they already have)
//   wallet → Messenger → about you → book call → call booked   (onboarding, the pre-KYC gate)
//   apply → ID check (processing / review / unfinished / declined / duplicate) → verified
import { APPLY_URL, CONNECT_URL, SITE_URL } from './loanAccess.ts';
import { type BotLocale, borrowCardImage, signUpUrl, toBotLocale } from './messengerSupport.ts';
import { bookingBotAnswers, loadBookingBotMode } from './bookingBotSwitch.ts';
import { loadInterviewWait } from './interviewWait.ts';
import { loadWalletLast } from './walletLast.ts';
import { isKycVerified, kycTriesLeft, needsPreKycGate } from './preKycGate.ts';
import { borrowerOwes } from './feeDiscountAmount.ts';
import { withFeeDiscounts } from './feeDiscountRows.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type BotStage =
   | 'unlinked'
   | 'lender'
   | 'rejected'
   | 'wallet'
   | 'messenger'
   | 'about'
   | 'answers_wait'
   | 'book_call'
   | 'call_booked'
   | 'apply'
   | 'id_processing'
   | 'id_review'
   | 'id_unfinished'
   | 'id_declined'
   | 'id_no_tries'
   | 'id_duplicate'
   | 'verified';

export type BotUserRow = {
   user_role?: string | null;
   wallet_address?: string | null;
   messenger_verified_at?: string | null;
   whatsapp_verified_at?: string | null;
   income_type?: string | null;
   loan_access_status?: string | null;
   is_didit?: string | null;
   is_world_id?: string | null;
   is_world_id_passport?: string | null;
   didit_id_status?: string | null;
   didit_submitted_at?: string | null;
};

// Same order as getJourney() in the app, so the bot and the app's "next step" bar always agree.
// `walletLast` (walletLast.ts): no wallet is not a step, she is where she would be with one.
// `answersWait` (interviewWait.ts): her interview is with the team. Before the wallet and the call, as in the app.
export const botStage = (user: BotUserRow | null, gated: boolean, triesLeft: number, walletLast = false, answersWait = false): BotStage => {
   if (!user) return 'unlinked';
   // Rejected (or ghosted) borrowers get no borrower steps: the bot used to send them "Tell us about you".
   if (user.user_role !== 'lender' && user.loan_access_status === 'rejected') return 'rejected';
   if (isKycVerified(user)) return 'verified';
   if (user.user_role === 'lender') return 'lender';
   const hasContact = Boolean(user.messenger_verified_at || user.whatsapp_verified_at);
   if (gated && answersWait && hasContact && user.loan_access_status !== 'pending') return 'answers_wait';
   if (!walletLast && !user.wallet_address?.trim()) return 'wallet';
   if (gated) {
      if (user.loan_access_status === 'pending') return 'call_booked';
      if (!hasContact) return 'messenger';
      if (!user.income_type) return 'about';
      return 'book_call';
   }
   const raw = user.didit_id_status?.toLowerCase() ?? '';
   if (raw === 'duplicate') return 'id_duplicate';
   if (raw.includes('review')) return 'id_review';
   if (raw === 'declined') return triesLeft > 0 ? 'id_declined' : 'id_no_tries';
   if (['abandoned', 'expired', 'not started', 'in progress'].includes(raw)) return 'id_unfinished';
   if (user.didit_submitted_at) return 'id_processing';
   return 'apply';
};

type Button = { title: string; url: string };
// Sent as the text, then (when there are buttons) a small card titled `cardTitle` holding them.
export type NextStepReply = { text: string; cardTitle: string; buttons: Button[] };

// Every link carries the language, so the site opens in it (the app reads ?lang=).
export const withLang = (url: string, locale: BotLocale) => `${url}${url.includes('?') ? '&' : '?'}lang=${locale}&utm_source=messenger&utm_medium=bot_menu`;

const BACK = { en: 'Type "menu" to go back.', fil: 'I-type ang "menu" para bumalik.' };
// When the Messenger booking bot answers this person (bookingBotSwitch.ts): they can book the call right here.
const BOOK_HERE = { en: '💬 Or book it right here in this chat: just type BOOK.', fil: '💬 O mag-book dito mismo sa chat: i-type lang ang BOOK.' };
/** A "book your call" reply plus the BOOK line, just above "Type menu to go back". */
export const withBookHere = <R extends { text: string }>(reply: R, locale: BotLocale): R => ({
   ...reply,
   text: reply.text.includes(BACK[locale]) ? reply.text.replace(BACK[locale], `${BOOK_HERE[locale]}\n\n${BACK[locale]}`) : `${reply.text}\n\n${BOOK_HERE[locale]}`
});
const BROWSER = {
   en: 'Open it in Chrome or Safari, not inside Facebook or Messenger.',
   fil: 'Buksan sa Chrome o Safari, hindi sa loob ng Facebook o Messenger.'
};

export const nextStepReply = (
   stage: BotStage,
   locale: BotLocale,
   firstName: string | null = null,
   triesLeft = 0,
   walletLast = false
): NextStepReply => {
   const fil = locale === 'fil';
   // Without the wallet step there are two: about you (with Messenger), then the call.
   const second = walletLast ? { en: '1 of 2', fil: '1 sa 2' } : { en: '2 of 3', fil: '2 sa 3' };
   const third = walletLast ? { en: '2 of 2', fil: '2 sa 2' } : { en: '3 of 3', fil: '3 sa 3' };
   const hi = firstName ? `Hi ${firstName}! ` : '';
   const connect = withLang(CONNECT_URL, locale);
   const apply = withLang(APPLY_URL, locale);
   const verify = withLang(`${SITE_URL}/verify`, locale);
   const say = (en: string, tl: string) => (fil ? tl : en);
   const reply = (en: string, tl: string, buttons: Button[]): NextStepReply => ({
      text: `${hi}${say(en, tl)}\n\n${BACK[locale]}`,
      cardTitle: say('👇 Your next step', '👇 Ang susunod mong hakbang'),
      buttons
   });

   switch (stage) {
      case 'unlinked':
         return reply(
            '👋 Here\'s how to get verified and borrow:\n\n1. Sign up free (button below).\n2. In the app: ' + (walletLast ? '' : 'set up your wallet → ') + 'connect Messenger → tell us about you → book a 15-min video call.\n3. After the call, ask for your first loan. The ID check is the last step before it\'s sent.\n\nAlready have an account? Open Moodeng and tap "Connect Messenger" so I can show your exact next step.',
            '👋 Ganito ang pag-verify at paghiram:\n\n1. Mag-sign up nang libre (button sa ibaba).\n2. Sa app: ' + (walletLast ? '' : 'i-set up ang wallet → ') + 'i-connect ang Messenger → magkuwento tungkol sa iyo → mag-book ng 15-min video call.\n3. Pagkatapos ng call, humiram ng unang loan mo. Ang ID check ang huling hakbang bago ito ipadala.\n\nMay account ka na? Buksan ang Moodeng at i-tap ang "Connect Messenger" para maipakita ko ang susunod mong hakbang.',
            [
               { title: say('Sign up free', 'Mag-sign up'), url: signUpUrl(locale) },
               { title: say('I have an account', 'May account na ako'), url: connect }
            ]
         );
      case 'rejected':
         return reply(
            'Thank you for your interest in Moodeng 💜 We can\'t offer you a loan. We wish you all the best.',
            'Salamat sa interes mo sa Moodeng 💜 Hindi ka namin mabibigyan ng loan. Hangad namin ang lahat ng mabuti para sa iyo.',
            []
         );
      case 'lender':
         return reply(
            '💜 As a Moo-lender you don\'t need the borrower steps. You can verify your ID anytime from your account.',
            '💜 Bilang Moo-lender, hindi mo kailangan ang mga hakbang ng borrower. Puwede mong i-verify ang ID mo kahit kailan sa account mo.',
            [{ title: say('Verify my ID', 'I-verify ang ID'), url: verify }]
         );
      case 'wallet':
         return reply(
            '📍 Your next step (1 of 3): set up your wallet. It takes a few seconds, and your loan arrives there.',
            '📍 Susunod mong hakbang (1 sa 3): i-set up ang wallet mo. Ilang segundo lang, at doon papasok ang loan mo.',
            [{ title: say('Set up wallet', 'I-set up ang wallet'), url: withLang(`${SITE_URL}/onboarding/wallet`, locale) }]
         );
      case 'messenger':
         return reply(
            `📍 Your next step (${second.en}): connect Messenger in the app, so the team can reach you about your loan.`,
            `📍 Susunod mong hakbang (${second.fil}): i-connect ang Messenger sa app, para ma-message ka ng team tungkol sa loan mo.`,
            [{ title: say('Connect Messenger', 'I-connect'), url: connect }]
         );
      case 'about':
         return reply(
            `📍 Your next step (${second.en}): tell us a little about your work and payday. It takes about a minute. Then you'll book your 15-min video call.`,
            `📍 Susunod mong hakbang (${second.fil}): magkuwento nang kaunti tungkol sa trabaho at sweldo mo. Mga isang minuto lang. Tapos mag-book ka ng 15-min video call.`,
            [{ title: say('Tell us about you', 'Magkuwento'), url: connect }]
         );
      // The app's own words for it (src/lib/verificationJourney.ts 'prescreen_wait').
      case 'answers_wait':
         return reply(
            '👀 The team is looking at your answers. We’ll message you on Messenger, usually within a day.',
            '👀 Tinitingnan na ng team ang mga sagot mo. Ime-message ka namin sa Messenger, kadalasan sa loob ng isang araw.',
            [{ title: say('See your status', 'Tingnan ang status'), url: withLang(`${SITE_URL}/screen`, locale) }]
         );
      case 'book_call':
         return reply(
            `📍 Your next step (${third.en}): book your 15-min video call with George or Emma. Right after the call, you can ask for your first loan. The ID check comes last, when you send it.`,
            `📍 Susunod mong hakbang (${third.fil}): mag-book ng 15-min video call kasama si George o Emma. Pagkatapos ng call, puwede ka nang humiram ng unang loan mo. Ang ID check ay sa huli, kapag ipinadala mo na.`,
            [{ title: say('Book your call', 'Mag-book ng call'), url: connect }]
         );
      case 'call_booked':
         return reply(
            '📅 Your call is booked. See you there! Right after the call, the team unlocks your loan request. You don\'t need to verify your ID yet.',
            '📅 Naka-book na ang call mo. Kita tayo doon! Pagkatapos ng call, bubuksan ng team ang loan request mo. Hindi mo pa kailangang i-verify ang ID mo.',
            [{ title: say('See call details', 'Tingnan ang call'), url: connect }]
         );
      case 'apply':
         return reply(
            `🎉 You're done with onboarding! Next: ask for your loan. Verifying your ID is the last step before it's sent (about 3 minutes):\n\n1. A clear photo of your national ID.\n2. A selfie, in good light.\n\n${BROWSER.en}`,
            `🎉 Tapos ka na sa onboarding! Susunod: humiram ng loan mo. Ang pag-verify ng ID ang huling hakbang bago ito ipadala (mga 3 minuto):\n\n1. Malinaw na litrato ng national ID mo.\n2. Selfie, sa maliwanag na lugar.\n\n${BROWSER.fil}`,
            [{ title: say('Ask for a loan', 'Humiram na'), url: apply }]
         );
      case 'id_processing':
         return reply(
            '⏳ We got your ID and it\'s being checked. Most checks finish in minutes. Nothing to do now, we\'ll message you here when it\'s done.',
            '⏳ Natanggap namin ang ID mo at sinusuri na. Karamihan ay tapos sa loob ng ilang minuto. Wala ka nang gagawin, ime-message ka namin dito kapag tapos na.',
            [{ title: say('See status', 'Tingnan ang status'), url: verify }]
         );
      case 'id_review':
         return reply(
            '👀 A person is reviewing your ID, usually within a few hours. Nothing to do now, we\'ll message you here when it\'s done.',
            '👀 May taong nagre-review ng ID mo, kadalasan sa loob ng ilang oras. Wala ka nang gagawin, ime-message ka namin dito kapag tapos na.',
            [{ title: say('See status', 'Tingnan ang status'), url: verify }]
         );
      case 'id_unfinished':
         return reply(
            `⏸️ You started your ID check but didn't finish. Pick up where you left off (about 3 minutes): a clear photo of your national ID, then a selfie, in good light.\n\n${BROWSER.en}`,
            `⏸️ Sinimulan mo ang ID check pero hindi natapos. Ituloy mo lang (mga 3 minuto): malinaw na litrato ng national ID mo, tapos selfie, sa maliwanag na lugar.\n\n${BROWSER.fil}`,
            [{ title: say('Finish ID check', 'Ituloy ang ID check'), url: verify }]
         );
      case 'id_declined':
         return reply(
            `🔁 Your ID check didn't go through, but you can try again (${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left). Tips: use your real national ID, make sure all 4 corners and the text are sharp, no glare, and take the selfie in good light.\n\n${BROWSER.en}`,
            `🔁 Hindi pumasa ang ID check mo, pero puwede kang sumubok ulit (${triesLeft} pa ang natitira). Tips: gamitin ang totoong national ID mo, kita ang 4 na sulok at malinaw ang text, walang silaw, at mag-selfie sa maliwanag na lugar.\n\n${BROWSER.fil}`,
            [{ title: say('Try again', 'Subukan ulit'), url: verify }]
         );
      case 'id_no_tries':
         return reply(
            '🙏 Your ID check didn\'t go through, and you\'ve used all your tries. Just type your question here and George or Emma will help you sort it out (10 AM–10 PM Thai time).',
            '🙏 Hindi pumasa ang ID check mo, at nagamit mo na lahat ng tries. I-type lang ang tanong mo dito at tutulungan ka nina George o Emma (10 AM–10 PM oras sa Thailand).',
            []
         );
      case 'id_duplicate':
         return reply(
            '⚠️ This face is already registered on another Moodeng account. Just type your question here and the team will help you (10 AM–10 PM Thai time).',
            '⚠️ Naka-register na ang mukhang ito sa ibang Moodeng account. I-type lang ang tanong mo dito at tutulungan ka ng team (10 AM–10 PM oras sa Thailand).',
            []
         );
      case 'verified':
         return reply(
            '✅ You\'re already verified, nothing else to do! Ask for a loan anytime on the Request Board.',
            '✅ Verified ka na, wala ka nang gagawin! Puwede kang humiram kahit kailan sa Request Board.',
            [{ title: say('Ask for a loan', 'Humiram na'), url: apply }]
         );
   }
};

// No is_world_id_passport: that column isn't on every database (the app reads it defensively), and
// selecting a missing column fails the whole lookup.
const USER_COLUMNS =
   'id, is_test, display_name, user_role, wallet_address, messenger_verified_at, whatsapp_verified_at, income_type, loan_access_status, is_didit, is_world_id, didit_id_status, didit_submitted_at, preferred_locale, market, prescreen_path';

const firstWord = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;

// The account linked to this Messenger contact (users.messenger_psid, or one claimed in
// messenger_contacts), where they are, and what to call them: their name on Moodeng, else their
// Facebook name (so people without an account are greeted too). `locale` from the flow wins.
export const loadPerson = async (svc: Svc, contactId: string, flowLocale?: string | null) => {
   const byPsid = await svc.from('users').select(USER_COLUMNS).eq('messenger_psid', contactId).order('created_at', { ascending: false }).limit(1).maybeSingle(); // newest if they signed up twice
   let user = byPsid.data;
   const { data: contact } = await svc
      .from('messenger_contacts')
      .select('user_id, locale, facebook_name')
      .eq('contact_id', contactId)
      .maybeSingle();
   if (!user && contact?.user_id) {
      user = (await svc.from('users').select(USER_COLUMNS).eq('id', contact.user_id).maybeSingle()).data;
   }
   const locale = toBotLocale(flowLocale || contact?.locale || user?.preferred_locale);
   const gated = user ? await needsPreKycGate(svc, user.id) : false;
   const declined = user?.didit_id_status?.toLowerCase() === 'declined';
   const triesLeft = user && declined ? await kycTriesLeft(svc, user.id) : 0;
   // The Indonesia track keeps its own wallet step, whatever the switch says.
   const walletLast = (await loadWalletLast(svc)) && user?.market !== 'ID';
   const stage = botStage(user ?? null, gated, triesLeft, walletLast, await loadInterviewWait(svc, user, gated));
   const firstName = firstWord(user?.display_name) ?? firstWord(contact?.facebook_name);
   // At "book your call", and only if the booking bot will answer them: "type BOOK" here.
   const bookHere = stage === 'book_call' && !!user && bookingBotAnswers(await loadBookingBotMode(svc), user.is_test);
   return { user, stage, locale, firstName, triesLeft, bookHere, walletLast };
};

export const loadNextStep = async (svc: Svc, contactId: string, flowLocale?: string | null) => {
   const { stage, locale, firstName, triesLeft, bookHere, walletLast } = await loadPerson(svc, contactId, flowLocale);
   const reply = nextStepReply(stage, locale, firstName, triesLeft, walletLast);
   return { stage, locale, reply: bookHere ? withBookHere(reply, locale) : reply };
};

// ---------------------------------------------------------------------------------------------------
// "📝 How to borrow": the six steps from the How-to-borrow card, ticked off for this person — ✅ done,
// 👉 where they are (with what to do now), ▫️ still ahead — plus a button to their current step.
// People without an account get the card image and a sign-up button instead.

export type LoanState = {
   /** A request on the board, not funded yet. */
   requested: boolean;
   /** The funded loan they're paying back now, if any. */
   active: { owed: number; due: string | null; timeZone: string | null } | null;
   /** Of several funded loans, the one due first (the menu's repay answer). */
   dueFirst?: LoanState['active'];
   /** Loans fully paid back. */
   repaidCount: number;
};

export const NO_LOANS: LoanState = { requested: false, active: null, repaidCount: 0 };

// 1 Sign up · 2 Wallet (not with wallet last) + Messenger + about you · 3 Video call · 4 Ask for a loan (ID last) ·
// 5 A Moo-lender funds you · 6 Repay on time. Returns the step they're on (7 = all done).
export const borrowStep = (stage: BotStage, loans: LoanState): number => {
   if (loans.active) return 6;
   if (loans.requested) return 5;
   switch (stage) {
      case 'wallet':
      case 'messenger':
      case 'about':
      case 'answers_wait':
         return 2;
      case 'book_call':
      case 'call_booked':
         return 3;
      case 'verified':
         return loans.repaidCount > 0 ? 7 : 4;
      default:
         return 4;
   }
};

const STEPS = {
   en: [
      'Sign up',
      'Set up your wallet, connect Messenger, tell us about you',
      '15-min video call with George or Emma',
      'Ask for your first loan (verify your ID as the last step)',
      'A Moo-lender funds you',
      'Repay on time, your limit can grow'
   ],
   fil: [
      'Mag-sign up',
      'I-set up ang wallet, i-connect ang Messenger, magkuwento tungkol sa iyo',
      '15-min video call kasama si George o Emma',
      'Humiram ng unang loan mo (i-verify ang ID sa huling hakbang)',
      'Popondohan ka ng Moo-lender',
      // NEEDS A NATIVE SPEAKER CHECK (2026-11-30)
      'Magbayad sa oras, puwedeng tumaas ang limit mo'
   ]
};

/** Wallet last: the second step without the wallet. */
const SECOND_STEP_NO_WALLET = {
   en: 'Connect Messenger, tell us about you',
   fil: 'I-connect ang Messenger, magkuwento tungkol sa iyo'
};

export const formatDue = (due: string | null, timeZone: string | null, locale: BotLocale) => {
   if (!due) return null;
   try {
      return new Intl.DateTimeFormat(locale === 'fil' ? 'fil-PH' : 'en-US', {
         month: 'short',
         day: 'numeric',
         timeZone: timeZone || 'Asia/Manila'
      }).format(new Date(due));
   } catch {
      return null;
   }
};

export const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, '')}`;

export type BorrowReply = NextStepReply & { imageUrl?: string };

export const borrowReply = (
   stage: BotStage,
   loans: LoanState,
   locale: BotLocale,
   firstName: string | null = null,
   triesLeft = 0,
   walletLast = false
): BorrowReply => {
   const fil = locale === 'fil';
   const say = (en: string, tl: string) => (fil ? tl : en);
   const hi = firstName ? `Hi ${firstName}! ` : '';
   const back = BACK[locale];
   const cardTitle = say('👇 Your next step', '👇 Ang susunod mong hakbang');

   // Rejected: no steps, no buttons, just the kind no.
   if (stage === 'rejected' && !loans.active) return nextStepReply(stage, locale, firstName, triesLeft);

   if (stage === 'unlinked' || stage === 'lender') {
      return {
         text: `${hi}${say(
            "📝 Here's how your first loan works, step by step. Your first loan is small. Sign up free to start 👇",
            '📝 Ganito gumagana ang unang loan mo, hakbang-hakbang. Maliit ang unang loan mo. Mag-sign up nang libre para magsimula 👇'
         )}\n\n${back}`,
         cardTitle: say('Your first loan in 6 steps', 'Unang loan mo sa 6 na hakbang'),
         imageUrl: borrowCardImage(locale),
         buttons: [{ title: say('Start now', 'Simulan na'), url: signUpUrl(locale) }]
      };
   }

   const step = borrowStep(stage, loans);
   const now = nextStepReply(stage, locale, null, triesLeft, walletLast);
   // What to do at their current step, in one line.
   let doNow: string;
   let buttons: Button[];
   if (step === 6 && loans.active) {
      const due = formatDue(loans.active.due, loans.active.timeZone, locale);
      doNow = say(
         `pay back ${money(loans.active.owed)}${due ? ` by ${due}` : ''}. Pay on time and your limit can grow.`,
         `bayaran ang ${money(loans.active.owed)}${due ? ` bago mag-${due}` : ''}. Kapag on time, mas mataas ang limit mo sa susunod.`
      );
      buttons = [{ title: say('Repay', 'Magbayad'), url: withLang(`${SITE_URL}/repay`, locale) }];
   } else if (step === 5) {
      doNow = say(
         "your request is on the board, waiting for a Moo-lender. We'll message you here when it's funded.",
         'nasa board na ang request mo, naghihintay ng Moo-lender. Ime-message ka namin dito kapag napondohan na.'
      );
      buttons = [{ title: say('See my request', 'Tingnan ang request'), url: withLang(`${SITE_URL}/request-board`, locale) }];
   } else {
      // Onboarding and the ID check: the verify button's buttons, with a one-line summary here.
      const NOW: Partial<Record<BotStage, [string, string]>> = {
         wallet: ['set up your wallet. It takes a few seconds.', 'i-set up ang wallet mo. Ilang segundo lang.'],
         messenger: ['connect Messenger in the app.', 'i-connect ang Messenger sa app.'],
         about: ['tell us a little about your work and payday (about a minute).', 'magkuwento tungkol sa trabaho at sweldo mo (mga isang minuto).'],
         answers_wait: ['the team is looking at your answers. We’ll message you on Messenger, usually within a day.', 'tinitingnan na ng team ang mga sagot mo. Ime-message ka namin sa Messenger, kadalasan sa loob ng isang araw.'],
         book_call: ['book your 15-min video call.', 'mag-book ng 15-min video call.'],
         call_booked: ["your call is booked. See you there! Right after it, you can ask for your loan.", 'naka-book na ang call mo. Kita tayo! Pagkatapos nito, puwede ka nang humiram.'],
         apply: ['ask for your loan. The ID check (about 3 minutes) is the last step before it\'s sent. Use Chrome or Safari.', 'humiram ng loan mo. Ang ID check (mga 3 minuto) ang huling hakbang bago ipadala. Gamitin ang Chrome o Safari.'],
         id_processing: ["we're checking your ID. Nothing to do, we'll message you here.", 'sinusuri namin ang ID mo. Wala ka nang gagawin, ime-message ka namin dito.'],
         id_review: ["a person is reviewing your ID, usually within a few hours. We'll message you here.", 'may nagre-review ng ID mo, kadalasan ilang oras lang. Ime-message ka namin dito.'],
         id_unfinished: ['finish your ID check (about 3 minutes). Use Chrome or Safari.', 'tapusin ang ID check mo (mga 3 minuto). Gamitin ang Chrome o Safari.'],
         id_declined: [`try your ID check again (${triesLeft} left). Sharp photo, no glare, good light.`, `subukan ulit ang ID check (${triesLeft} pa). Malinaw na litrato, walang silaw, maliwanag.`],
         id_no_tries: ['type your question here and the team will help with your ID.', 'i-type ang tanong mo dito at tutulungan ka ng team sa ID mo.'],
         id_duplicate: ['type your question here and the team will help.', 'i-type ang tanong mo dito at tutulungan ka ng team.'],
         verified: ["you're verified! Ask for your first loan.", 'verified ka na! Humiram ng unang loan mo.']
      };
      const line = NOW[stage] ?? NOW.apply!;
      doNow = say(line[0], line[1]);
      buttons = now.buttons;
   }

   if (step === 7) {
      return {
         text: `${hi}${say(
            `🎉 You've done all 6 steps and repaid ${loans.repaidCount} ${loans.repaidCount === 1 ? 'loan' : 'loans'}. Ask for your next one anytime. Pay on time and your limit can grow, little by little.`,
            `🎉 Natapos mo na ang 6 na hakbang at nabayaran ang ${loans.repaidCount} loan. Humiram ulit kahit kailan, tumataas ang limit mo bawat beses.`
         )}\n\n${back}`,
         cardTitle,
         buttons: [{ title: say('Ask for a loan', 'Humiram na'), url: withLang(APPLY_URL, locale) }]
      };
   }

   const list = STEPS[locale]
      .map((words, i) => {
         const n = i + 1;
         const label = walletLast && n === 2 ? SECOND_STEP_NO_WALLET[locale] : words;
         if (n < step) return `✅ ${label}`;
         if (n === step) return `👉 ${n}. ${label}`;
         return `▫️ ${n}. ${label}`;
      })
      .join('\n');
   const header = say(`📝 Here's where you are (step ${step} of 6):`, `📝 Nandito ka na (hakbang ${step} sa 6):`);
   const nowLine = say(`Now: ${doNow}`, `Ngayon: ${doNow}`);
   return { text: `${hi}${header}\n\n${list}\n\n${nowLine}\n\n${back}`, cardTitle, buttons };
};

export const loadLoanState = async (svc: Svc, userId: string): Promise<LoanState> => {
   const { data, error } = await svc
      .from('loans')
      .select('*' /* the fee discount is merged on below (loan_fee_discounts) */)
      .eq('borrower_user_id', userId)
      .or('is_test.is.null,is_test.eq.false')
      .order('created_at', { ascending: false });
   if (error || !data) {
      if (error) console.error('[borrow] loans lookup failed', error.message);
      return NO_LOANS;
   }
   const rows = await withFeeDiscounts(svc, data as Array<Record<string, unknown>>);
   const live = rows.filter((l) => !l.refunded_at);
   const open = live.filter((l) => l.funded_at && !l.repaid_at && l.repayment_status !== 'Paid');
   const asOpen = (l: Record<string, unknown>) => ({
      owed: borrowerOwes(l), // total − repaid (− an attached fee discount)
      due: (l.due_date as string | null) ?? null,
      timeZone: (l.due_timezone as string | null) ?? null
   });
   const dueAt = (l: Record<string, unknown>) => Date.parse(String(l.due_date ?? '')) || Infinity;
   const first = [...open].sort((a, b) => (dueAt(a) < dueAt(b) ? -1 : 1))[0];
   return {
      requested: live.some((l) => !l.funded_at && l.loan_status === 'Requested'),
      active: open[0] ? asOpen(open[0]) : null,
      dueFirst: first ? asOpen(first) : null,
      repaidCount: live.filter((l) => l.repaid_at || l.repayment_status === 'Paid').length
   };
};

export const loadBorrowSteps = async (svc: Svc, contactId: string, flowLocale?: string | null) => {
   const { user, stage, locale, firstName, triesLeft, bookHere, walletLast } = await loadPerson(svc, contactId, flowLocale);
   const loans = user ? await loadLoanState(svc, user.id) : NO_LOANS;
   const reply = borrowReply(stage, loans, locale, firstName, triesLeft, walletLast);
   return { stage, locale, reply: bookHere ? withBookHere(reply, locale) : reply };
};
