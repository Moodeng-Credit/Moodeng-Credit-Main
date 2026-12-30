// The words of the "next step" card (states: @/lib/nextStepModel). Few words, whose move it is, one thing to tap.
// Never: a promise of a loan, how limits grow, a reason for a decision, "we couldn't read it" (say "Our team will check
// it"), or a time we do not keep. "Usually within N days" appears only with the number the server measured, and is
// dropped the moment their own wait has passed it.
//
// Languages: a sentence with a date in it is written out here in all five (SINCE, CALL_ON). Every other line is plain
// English here, one whole sentence per piece of text, and its translations are in src/i18n/coverage (Filipino: filGaps).
import { closedText } from '@/app/documents/closedAccount';
import { INFO_NEEDED_COPY } from '@/lib/infoNeeded';
import { type NextStepCard, type NextStepItem, nextStepOnlyAsks } from '@/lib/nextStepModel';
import { paperText } from '@/lib/papersStep';
import { REQUEST_COPY } from '@/lib/requestStatusCopy';

export type NextStepLanguage = 'en' | 'fil';
export type NextStepWords = {
   /** "Your turn" / "Our turn" / "With moo-lenders". null = closed: nobody's move. */
   turn: string | null;
   /** One sentence: where they are. */
   title: string;
   /** Our turn: nothing is needed now and what happens next. Their turn: one short why. */
   line?: string;
   /** A second, quieter line (closed accounts only). */
   more?: string;
   /** The one button. */
   action?: string;
   /** "Message us" under it: where they wait on us. */
   help?: boolean;
};

/** The language the dates are written in. */
export type NextStepLocale = 'en' | 'fil' | 'id' | 'th' | 'vi';
/** The site's current language, as the card needs it. Pure. */
export const nextStepLocale = (language: NextStepLanguage, locale?: string | null): NextStepLocale =>
   language === 'fil' ? 'fil' : locale === 'id' || locale === 'th' || locale === 'vi' ? locale : 'en';

// Thai: the everyday calendar in this app is the Gregorian one.
const TAG: Record<NextStepLocale, string> = { en: 'en-US', fil: 'fil-PH', id: 'id-ID', th: 'th-TH-u-ca-gregory', vi: 'vi-VN' };
// FIL, ID, TH, VI: native check
const SINCE: Record<NextStepLocale, (day: string) => string> = {
   en: (day) => `since ${day}`,
   fil: (day) => `mula ${day}`,
   id: (day) => `sejak ${day}`,
   th: (day) => `ตั้งแต่ ${day}`,
   vi: (day) => `từ ${day}`
};
const CALL_ON: Record<NextStepLocale, (when: string) => string> = {
   en: (when) => `Your call is on ${when}`,
   fil: (when) => `Ang call mo: ${when}`,
   id: (when) => `Panggilan kamu: ${when}`,
   th: (when) => `นัดคุยของคุณ: ${when}`,
   vi: (when) => `Cuộc gọi của bạn: ${when}`
};

/** "Tue, Dec 30, 3:00 PM" on their own phone's clock (`timeZone` only for tests and previews). Pure. */
export const nextStepCallTime = (iso: string, locale: NextStepLocale, timeZone?: string): string =>
   new Intl.DateTimeFormat(TAG[locale], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(timeZone ? { timeZone } : {})
   }).format(new Date(iso));

/** "Dec 20". Pure. */
export const nextStepDay = (iso: string, locale: NextStepLocale, timeZone?: string): string =>
   new Intl.DateTimeFormat(TAG[locale], { month: 'short', day: 'numeric', ...(timeZone ? { timeZone } : {}) }).format(new Date(iso));

/** The name of one thing we wait for. Pure. */
export const nextStepItemName = (item: NextStepItem, language: NextStepLanguage, locale?: NextStepLocale): string =>
   item.kind === 'pdf_password' ? REQUEST_COPY[language].pdfPassword : paperText(item.label, language, locale);

/** "since Dec 20", for the small text beside "Our turn". Their turn never gets a date (it reads as a telling-off). Pure. */
export const nextStepSince = (card: NextStepCard, locale: NextStepLocale, timeZone?: string): string | null =>
   card.turn === 'us' && card.since ? SINCE[locale](nextStepDay(card.since, locale, timeZone)) : null;

/** Our turn: nothing to do, and when to expect us, only as far as we measured it. Pure. */
const waitLine = (card: NextStepCard): string => {
   const n = card.usualDays;
   if (card.slow)
      return n
         ? 'This is taking longer than usual. Nothing to do now. We will message you.'
         : 'Sorry for the wait. Nothing to do now. We will message you.';
   if (!n) return 'Nothing to do now. We will message you.';
   return n === 1
      ? 'Nothing to do now. We will message you, usually within a day.'
      : `Nothing to do now. We will message you, usually within ${n} days.`;
};

/** Everything the card says in one state. Pure. */
export function nextStepWords(
   card: NextStepCard,
   language: NextStepLanguage,
   timeZone?: string,
   locale: NextStepLocale = language
): NextStepWords {
   const c = REQUEST_COPY[language];
   const n = card.items.length;
   switch (card.step) {
      case 'finish_signup':
         return {
            turn: c.you,
            title: 'Finish signing up',
            line: 'A few short questions about you.',
            action: 'Continue'
         };
      case 'connect':
         return {
            turn: c.you,
            title: 'Connect Messenger so we can reach you',
            line: 'Our team sends you your next steps there.',
            action: 'Connect Messenger'
         };
      case 'start_interview':
         return {
            turn: c.you,
            title: 'Next: your short interview',
            line: 'A few videos and questions about your work.',
            action: 'Start'
         };
      case 'finish_interview': {
         const p = card.progress;
         return {
            turn: c.you,
            title: 'Finish your interview',
            line: p ? `${p.done} of ${p.total} done. Continue where you stopped.` : 'Continue where you stopped.',
            action: 'Continue'
         };
      }
      case 'reading':
         return {
            turn: c.us,
            title: 'We got your answers. Our team is looking at them.',
            line: waitLine(card),
            help: true
         };
      case 'answer': {
         const asks = nextStepOnlyAsks(card);
         return {
            turn: c.you,
            title: asks ? 'We have a question for you' : INFO_NEEDED_COPY[language].title(n),
            line: 'Your application is waiting, not rejected.',
            action: asks ? 'Answer it' : n === 1 ? 'Send it' : 'Send them'
         };
      }
      // Our team asked them after a no: never "waiting, not rejected", and no word about a result.
      case 'answer_again':
         return {
            turn: c.you,
            title: nextStepOnlyAsks(card) ? 'We have a question for you' : INFO_NEEDED_COPY[language].title(n),
            action: nextStepOnlyAsks(card) ? 'Answer it' : n === 1 ? 'Send it' : 'Send them'
         };
      case 'answers_in':
         return {
            turn: c.us,
            title: 'We got your answers.',
            line: 'Nothing to do now.',
            help: true
         };
      case 'answer_chat':
         return {
            turn: c.you,
            title: 'We asked you a question on Messenger',
            line: 'Please answer there, so our team can decide.',
            action: 'Open Messenger'
         };
      case 'book_call':
         return {
            turn: c.you,
            title: 'Pick a time for your call',
            line: 'A short video call with our team.',
            action: 'Pick a time'
         };
      case 'rebook_call':
         return {
            turn: c.you,
            title: 'We missed you on the call',
            line: 'Pick a new time to keep going.',
            action: 'Pick a new time'
         };
      case 'call_released':
         return {
            turn: c.you,
            title: 'Your call time was not confirmed',
            line: 'Pick a new time to keep going.',
            action: 'Pick a new time'
         };
      // The time passed over a day ago and nobody wrote down if they joined: nobody "missed" anybody.
      case 'call_again':
         return {
            turn: c.you,
            title: 'The time of your call has passed',
            line: 'Pick a new time to keep going.',
            action: 'Pick a new time'
         };
      case 'call_booked': {
         if (card.callNow)
            return {
               turn: c.you,
               title: 'Your call is on now',
               action: 'Join the call'
            };
         const when = card.callAt ? nextStepCallTime(card.callAt, locale, timeZone) : '';
         return {
            turn: c.you,
            title: CALL_ON[locale](when),
            line: 'Your phone’s time. Join here when it is time.',
            action: 'See my call'
         };
      }
      case 'call_done':
         return {
            turn: c.us,
            title: 'Thanks for joining the call. Our team is deciding.',
            line: waitLine(card),
            help: true
         };
      // The time passed and nobody has written down if they joined: say only that.
      case 'call_over':
         return {
            turn: c.us,
            title: 'The time of your call has passed',
            line: waitLine(card),
            help: true
         };
      case 'request':
         return {
            turn: c.you,
            title: 'You can request now',
            action: 'Request a loan'
         };
      case 'request_ended':
         return {
            turn: c.you,
            title: 'Your last request has ended',
            line: 'A request stays open for 7 days. You can send a new one.',
            action: 'Request a loan'
         };
      case 'finish_request':
         return {
            turn: c.you,
            title: 'You started a request but did not send it',
            // The form may open empty (an old one is not kept): never "continue where you stopped".
            // Someone who had a loan before looks for "reloan" (George, 2026-12-29): that word is on the button, and no
            // line sends them to a button with another name.
            line: card.again
               ? n
                  ? 'Have these ready. Then send your request.'
                  : undefined
               : n
                 ? 'Have these ready. Then open the form and send your request.'
                 : 'Open the form and send it.',
            action: card.again ? 'Reloan now' : 'Open the form'
         };
      case 'send_papers':
         return {
            turn: c.you,
            title: n ? INFO_NEEDED_COPY[language].title(n) : 'Your request needs your papers',
            line:
               n === 1
                  ? 'Moo-lenders can’t see your request until you send it.'
                  : 'Moo-lenders can’t see your request until you send them.',
            action: 'Send papers'
         };
      case 'papers_check':
         return {
            turn: c.us,
            title: 'We are checking your papers',
            line: waitLine(card),
            help: true
         };
      // They told us they can't get any of what we asked: not asked for again here.
      case 'cannot_get':
         return {
            turn: c.us,
            title: 'You told us you can’t get a paper',
            line: 'Our team will tell you what to do.',
            help: true
         };
      case 'team_check':
         return {
            turn: c.us,
            // 'system' = no person has it, our own check is still running.
            title: card.whose === 'system' ? 'We are checking your request' : 'Our team is checking your request',
            line: waitLine(card),
            help: true
         };
      case 'on_board':
         return {
            turn: c.lenders,
            title: 'Moo-lenders can see your request',
            line: 'We’ll tell you if a moo-lender funds it.'
         };
      case 'closed': {
         // The words agreed for every closed account (closedWords.ts): thank them, "we can't offer", never why.
         const { title, answer, next } = closedText({ kind: card.closedKind ?? 'unknown', retryAt: card.retryAt });
         return { turn: null, title, line: answer, more: next };
      }
   }
}
