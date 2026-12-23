// A photo sent while we wait for proof of income is not always a paper. George, 2026-12-23: a borrower stuck on
// repaying sent her GCrypto screen after "send me a screenshot here" and the bot answered "Got it, we're checking it.
// Next time, add your papers here, not in this chat". She had asked for a bigger limit that morning, so for two days
// every photo counted as a paper.
//
// messengerAttachmentArchive.ts already asks the AI what every photo is. Its word is awaited here, before the reply:
//   screenshot                    an app, an error, a Moodeng page, a chat: a question for the team, whoever sends it
//   wallet_screen, payment_proof  GCash, GCrypto, a transfer: help with paying back or cashing out when they have a
//                                 loan. Without one they are applying, and are told what to send instead, as before
//   anything else                 a paper: the usual reply
// A question gets no "add your papers here". It goes to the team's support ticket at once, and the income AI still reads
// it quietly ('unasked'), so a real paper with the wrong label is not lost.
import { sourceKey } from './messengerAttachmentArchive.ts';
import type { IntakeReason } from './messengerPhotoIntake.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

/** What the AI called a photo; null = it could not say (yet). */
export type PhotoLabel = string | null;

const NO_WORD = new Set(['unchecked', 'unsorted']);
const MONEY_SCREENS = new Set(['wallet_screen', 'payment_proof']);
const isPaper = (label: PhotoLabel) => label !== null && label !== 'screenshot' && !MONEY_SCREENS.has(label);

/** How long the reply waits for the AI's word. One photo usually takes 5 to 15 seconds. */
export const LABEL_WAIT_MS = 30_000;
/** A receipt sent just after the loan closed is still about that loan. */
const JUST_REPAID_MS = 3 * 86_400_000;

/** Collects the AI's word on each photo of one message, as the archive gets it. */
export const photoLabels = (urls: string[]) => {
   const keys = [...new Set(urls.map(sourceKey))];
   const got = new Map<string, PhotoLabel>();
   let finish = () => {};
   const finished = new Promise<void>((resolve) => (finish = resolve));
   return {
      /** The archive calls this for every photo it names. */
      add: (url: string, category: string | null) => {
         const label = category && !NO_WORD.has(category) ? category : null;
         got.set(sourceKey(url), label);
         // One paper settles it: a long history does not wait for its last page.
         if (isPaper(label) || keys.every((k) => got.has(k))) finish();
      },
      /** The archive is done (or off, or failed): nothing more is coming. */
      done: () => finish(),
      wait: async (ms = LABEL_WAIT_MS): Promise<PhotoLabel[]> => {
         let timer: ReturnType<typeof setTimeout> | undefined;
         await Promise.race([finished, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
         clearTimeout(timer);
         return keys.map((k) => got.get(k) ?? null);
      }
   };
};

/**
 * Is this message a question for the team, not a paper? One paper among the photos makes it a paper. A photo the AI has
 * no word for counts as a question only when they have a loan. Pure.
 */
export const asksForHelp = (labels: PhotoLabel[], reason: IntakeReason, hasLoan: boolean): boolean =>
   labels.length > 0 &&
   labels.every((label) => {
      if (isPaper(label)) return false;
      // We asked for a screenshot of the chat their payslip came in: that is what this is.
      if (reason === 'payslip_screenshot' && !(label && MONEY_SCREENS.has(label))) return false;
      return label === 'screenshot' || hasLoan;
   });

type LoanRow = { loan_status: string | null; repayment_status: string | null; repaid_at: string | null; refunded_at: string | null };

/** A loan to pay back, or one closed in the last days. Pure. */
export const loanInPlay = (loans: LoanRow[], now: number): boolean =>
   loans.some(
      (l) => l.loan_status === 'Lent' && !l.refunded_at && (l.repayment_status !== 'Paid' || (l.repaid_at !== null && now - Date.parse(l.repaid_at) < JUST_REPAID_MS))
   );

/**
 * Has the person in this chat a loan? Every account on the chat counts: the borrower above has two, and the bot
 * answered as the one without the loan. Can't be read = no (the usual reply).
 */
export const chatHasLoan = async (svc: Svc, contactId: string, userId: string, now = Date.now()): Promise<boolean> => {
   const { data: users } = await svc.from('users').select('id').eq('messenger_psid', contactId);
   const ids = [...new Set([userId, ...((users ?? []) as Array<{ id: string }>).map((u) => u.id)])];
   const { data: loans } = await svc.from('loans').select('loan_status, repayment_status, repaid_at, refunded_at').in('borrower_user_id', ids);
   return loanInPlay((loans ?? []) as LoanRow[], now);
};

/** The whole question, for sendpulse-events. Never throws: when in doubt, the usual reply. */
export const isHelpScreen = async (
   svc: Svc,
   o: { contactId: string; userId: string; reason: IntakeReason; labels: ReturnType<typeof photoLabels> }
): Promise<boolean> => {
   try {
      const labels = await o.labels.wait();
      if (asksForHelp(labels, o.reason, false)) return true;
      return asksForHelp(labels, o.reason, true) && (await chatHasLoan(svc, o.contactId, o.userId));
   } catch (err) {
      console.error('messenger screen help failed', err instanceof Error ? err.message : err);
      return false;
   }
};
