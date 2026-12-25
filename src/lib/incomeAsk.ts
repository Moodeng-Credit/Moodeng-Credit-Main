// "Show your income" prompts (2026-11-28): a borrower whose limit ceiling rests only on their sign-up
// answer is invited to send proof of income — a light card on the dashboard, a fuller step on the loan
// request. Everything that decides WHO is asked lives here, pure, so it can be tested as a table. The
// prompts never say or imply that anyone else gets different rules: each borrower only sees their own.

/**
 * The loan-request step is an invitation by default ("Not now, send my request" continues as before).
 * Flip to true to make proof of income required before a request can be sent: the skip link goes and
 * the copy says the request can be sent right after uploading. One switch, nothing else to change.
 */
export const INCOME_ASK_REQUIRED = false;

/**
 * Owner decision 2026-11-28: borrowers who joined before this are exceptions and are never asked
 * (users.created_at, Asia/Bangkok midnight).
 */
export const INCOME_ASK_JOINED_FROM = Date.parse('2026-09-01T00:00:00+07:00');

/**
 * A send still "checking" or "in review" after this long no longer counts as waiting (owner 2026-12-01): the
 * team never decided it, so the borrower is asked again and /documents opens on "send a document".
 */
export const INCOME_ASK_REVIEW_STALE_MS = 3 * 86_400_000;

/** Sent (ms, or an ISO date) more than INCOME_ASK_REVIEW_STALE_MS ago. Unknown or unreadable = not stale. Pure. */
export const isStaleIncomeReview = (sentAt: string | number | null | undefined, now: number = Date.now()): boolean => {
   if (sentAt == null || sentAt === '') return false;
   const at = typeof sentAt === 'number' ? sentAt : Date.parse(sentAt);
   return Number.isFinite(at) && now - at > INCOME_ASK_REVIEW_STALE_MS;
};

/** "Later" on the dashboard card hides it for this long. The loan-request step has no snooze. */
export const INCOME_ASK_SNOOZE_MS = 7 * 86_400_000;

/**
 * What we know about their latest proof of income:
 * none = never sent; waiting = sent, being read or with the team; approved = the team said yes;
 * redo = sent back to fix or declined (they can send another).
 */
export type IncomeAskDocStatus = 'none' | 'waiting' | 'approved' | 'redo';

/**
 * `known: false` while the ceiling is loading or could not be read: never ask on a guess.
 * `hasProof`: the server says they have shown their income (my_limit_ceiling `has_proof`: an approved
 * document or AI-read evidence, not expired). The `source` alone cannot tell: an AI-read payslip is
 * reported as 'sign_up'.
 * `incomeAsk`: the server switch for these prompts (my_limit_ceiling `income_ask`). Anything but true,
 * a missing key included, means nobody is asked: deploying the website alone never turns the prompts on.
 */
export type IncomeAskCeiling = { known: false } | { known: true; source: string; answered: boolean; hasProof: boolean; incomeAsk: boolean };

export type IncomeAskInput = {
   signedIn: boolean;
   verified: boolean;
   inPhilippines: boolean;
   /** users.created_at. Missing = ask (every new account has one). */
   joinedAt?: string | number | Date | null;
   ceiling: IncomeAskCeiling;
   /** null = not read yet (loading or failed): never ask on a guess. */
   docStatus: IncomeAskDocStatus | null;
   /** undefined = not known yet (loading or failed): never ask on a guess. */
   hasOpenOverdueLoan: boolean | undefined;
   /** When they last tapped "Later" on the dashboard card (ms), or null. */
   lastAskedAt?: number | null;
   now?: number;
   /**
    * Proof freshness (income_refresh_state, switch income_refresh_days; data first 2026-11-30): stale = their
    * newest approved / AI-read proof is older than N days and nothing newer is being read. Missing, loading
    * or failed = not stale (the usual rule decides).
    */
   refresh?: { stale: boolean } | null;
};

export type IncomeAskDecision = {
   /** The light dashboard card. */
   dashboard: boolean;
   /** The step before a loan request is sent. Ignores the dashboard snooze. */
   loanRequest: boolean;
   /** Only for a stale proof: the loan-request step cannot be skipped. Absent otherwise. */
   required?: true;
   /** Why not, for tests and tracking. */
   reason:
      | 'ask'
      | 'refresh'
      | 'signed_out'
      | 'unverified'
      | 'not_ph'
      | 'joined_early'
      | 'ceiling_unknown'
      | 'switched_off'
      | 'has_evidence'
      | 'income_unanswered'
      | 'doc_unknown'
      | 'doc_waiting'
      | 'doc_approved'
      | 'overdue'
      | 'overdue_unknown';
};

const no = (reason: IncomeAskDecision['reason']): IncomeAskDecision => ({ dashboard: false, loanRequest: false, reason });

/** Who is asked to show their income, and where. Pure. */
export const shouldAskForIncomeProof = (input: IncomeAskInput): IncomeAskDecision => {
   const now = input.now ?? Date.now();
   if (!input.signedIn) return no('signed_out');
   if (!input.verified) return no('unverified');
   // Income documents are read in pesos only.
   if (!input.inPhilippines) return no('not_ph');
   const joined = input.joinedAt == null ? Number.NaN : new Date(input.joinedAt).getTime();
   if (Number.isFinite(joined) && joined < INCOME_ASK_JOINED_FROM) return no('joined_early');
   if (!input.ceiling.known) return no('ceiling_unknown');
   // The server switch (telegram_bot_settings income_ask): off, or not sent at all, asks nobody.
   if (input.ceiling.incomeAsk !== true) return no('switched_off');
   // Proof older than the refresh window (behind the same server switch, checked just above): every tier,
   // whatever the source or has_proof, light on the dashboard, required at the next request.
   // Overdue still comes first (the only thing we ask for then is the repayment).
   if (input.refresh?.stale === true) {
      if (input.hasOpenOverdueLoan) return no('overdue');
      if (input.hasOpenOverdueLoan === undefined) return no('overdue_unknown');
      const snoozedRefresh = input.lastAskedAt != null && now - input.lastAskedAt < INCOME_ASK_SNOOZE_MS;
      return { dashboard: !snoozedRefresh, loanRequest: true, required: true, reason: 'refresh' };
   }
   // A team decision, approved proof or evidence the AI read (the server's own yes / no, since an AI-read
   // payslip is reported with the source 'sign_up'): nothing to ask for.
   if (input.ceiling.source !== 'sign_up' || input.ceiling.hasProof === true) return no('has_evidence');
   // Never answered "How much do you earn a month?": that one-tap card goes first, alone.
   if (!input.ceiling.answered) return no('income_unanswered');
   // Overdue: the only thing we ask for is the repayment.
   if (input.hasOpenOverdueLoan) return no('overdue');
   if (input.hasOpenOverdueLoan === undefined) return no('overdue_unknown');
   if (input.docStatus === null) return no('doc_unknown');
   if (input.docStatus === 'waiting') return no('doc_waiting');
   if (input.docStatus === 'approved') return no('doc_approved');
   const snoozed = input.lastAskedAt != null && now - input.lastAskedAt < INCOME_ASK_SNOOZE_MS;
   return { dashboard: !snoozed, loanRequest: true, reason: 'ask' };
};

/**
 * get_my_income_document's stage → what the prompts need. A send left checking / in review past
 * INCOME_ASK_REVIEW_STALE_MS (`sentAt` = its sent_at) is 'redo': asked again. Pure.
 */
export const incomeAskDocStatus = (stage: string | null | undefined, sentAt?: string | number | null, now?: number): IncomeAskDocStatus =>
   stage === 'checking' || stage === 'in_review'
      ? isStaleIncomeReview(sentAt, now)
         ? 'redo'
         : 'waiting'
      : stage === 'approved'
        ? 'approved'
        : stage === 'resend' || stage === 'declined'
          ? 'redo'
          : 'none';

/** my_limit_ceiling's raw answer → what the prompts need. Anything unreadable is "unknown". Pure. */
export const incomeAskCeiling = (raw: unknown): IncomeAskCeiling => {
   if (!raw || typeof raw !== 'object') return { known: false };
   const value = raw as { ceiling?: unknown; source?: unknown; answered?: unknown; has_proof?: unknown; income_ask?: unknown };
   const ceiling = Number(value.ceiling);
   if (!Number.isFinite(ceiling) || ceiling <= 0 || typeof value.source !== 'string') return { known: false };
   // Strict: only the boolean true counts, for both. (A missing `has_proof` reads as "no proof", which alone
   // would ask; a missing `income_ask` reads as off, so an old server answer never asks anybody.)
   return {
      known: true,
      source: value.source,
      answered: value.answered !== false,
      hasProof: value.has_proof === true,
      incomeAsk: value.income_ask === true
   };
};

const laterKey = (userId: string) => `md_income_ask_later:${userId}`;
const laterThisSession = new Map<string, number>();

/** When this borrower last tapped "Later" (ms), or null. */
export const readIncomeAskLater = (userId: string): number | null => {
   const inSession = laterThisSession.get(userId);
   if (inSession != null) return inSession;
   try {
      const stored = Number(window.localStorage.getItem(laterKey(userId)));
      return Number.isFinite(stored) && stored > 0 ? stored : null;
   } catch {
      return null;
   }
};

export const writeIncomeAskLater = (userId: string, at: number = Date.now()) => {
   laterThisSession.set(userId, at);
   try {
      window.localStorage.setItem(laterKey(userId), String(at));
   } catch {
      // Storage blocked: the session map still keeps the card closed for this visit.
   }
};

export type IncomeAskLanguage = 'en' | 'fil';

export const INCOME_ASK_COPY: Record<
   IncomeAskLanguage,
   {
      cardTitle: string;
      cardBody: string;
      cardButton: string;
      cardLater: string;
      stepTitle: string;
      /** The title when their proof is too old (proof freshness). */
      stepTitleFresh: string;
      stepBody: string;
      stepFacts: [string, string, string];
      stepButton: string;
      stepSkip: string;
      stepRequiredNote: string;
   }
> = {
   en: {
      cardTitle: 'Show your income to grow your limit',
      cardBody: 'One payslip or GCash history. Takes a minute.',
      cardButton: 'Show my income',
      cardLater: 'Later',
      stepTitle: 'Before you send: show your income',
      stepTitleFresh: 'Before you send: show your latest income',
      stepBody: 'It helps your limit grow.',
      stepFacts: ['A payslip, or your GCash or Maya history', 'A photo or a screenshot is fine', 'It takes about a minute'],
      stepButton: 'Add it now',
      stepSkip: 'Not now, send my request',
      stepRequiredNote: 'Your request goes out right after.'
   },
   fil: {
      cardTitle: 'Ipakita ang kita mo para lumaki ang limit mo',
      cardBody: 'Isang payslip o GCash history. Isang minuto lang.',
      cardButton: 'Ipakita ang kita ko',
      cardLater: 'Mamaya na',
      stepTitle: 'Bago mo i-send: ipakita ang kita mo',
      // NEEDS A NATIVE SPEAKER CHECK (2026-11-30)
      stepTitleFresh: 'Bago mo i-send: ipakita ang pinakabago mong kita',
      stepBody: 'Makakatulong ito para lumaki ang limit mo.',
      stepFacts: ['Payslip, o GCash o Maya history mo', 'Puwede ang photo o screenshot', 'Mga isang minuto lang'],
      stepButton: 'I-add na ngayon',
      stepSkip: 'Mamaya na, i-send ang request ko',
      stepRequiredNote: 'Mase-send agad ang request mo pagkatapos.'
   }
};
