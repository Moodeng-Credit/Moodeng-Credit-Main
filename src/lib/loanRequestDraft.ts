// Makes the multi-step loan request resumable across a full page reload.
//
// Why this exists: the Facebook/Messenger contact step sends the borrower out to Facebook's own
// m.me page (and often the Messenger app). On phones — iPhone especially — coming back frequently
// reloads our web app in the same tab, which wipes the modal's in-memory React state. The borrower
// then lands back on step 1 instead of on the Facebook step, even though the bot already verified
// them in the background. We can't stop the reload (the hop is Facebook's), so instead we snapshot
// where they were and restore it on the next load.
//
// This never trusts the snapshot for anything that must be true server-side: whether Messenger is
// actually verified is always re-read from the users table by ContactsStep. The snapshot only puts
// the borrower back on the right screen with the terms they'd already typed, so one tap finishes.
//
// Storage notes: localStorage, not sessionStorage. The whole point is to survive the trip out to
// Facebook and back, and on iPhone that trip often lands the borrower in a *different* browsing
// context — the Facebook/Messenger in-app browser opens m.me in a fresh webview, and a Home-Screen
// PWA can be killed and relaunched — which resets sessionStorage. localStorage carries across those,
// so the resume actually fires where it's needed most. It's kept safe by three guards, not by the
// storage lifetime: the record is scoped to a userId (never resurfaces on the wrong account on a
// shared device), stamped with a time (dropped after the TTL, so stale terms can't reopen), and
// explicitly cleared on submit and on a deliberate close. Every access is wrapped — Safari private
// mode throws on write, reads can come back empty — so a storage failure just means "no resume".

import type { BorrowerContextState } from '@/lib/borrowerContextFit';
import type { AppliedReferralCode } from '@/views/dashboard/components/LoanRequestModal';

const STORAGE_KEY = 'moodeng-loan-request-draft';
const SCHEMA_VERSION = 1;
// Long enough to hop to Messenger, tap around, maybe reinstall the app, and come back; short enough
// that a draft from a much earlier session (with stale terms) never silently reopens.
export const LOAN_REQUEST_DRAFT_TTL_MS = 30 * 60 * 1000;
// A request waiting on the ID check ("Verify ID & send request") can sit through a Didit manual
// review, which takes hours — over a weekend, days. Keep it 3 days; the send re-validates the terms
// (e.g. a due date that has since passed) before anything is created. Same for a request waiting on
// proof of income (sendAfterDocs): the team can take a day to review.
export const SEND_AFTER_VERIFY_TTL_MS = 3 * 24 * 60 * 60 * 1000;
// As long as the "Your request" card shows an unsent request (public.my_request_status).
export const CLOSED_ON_PAPERS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Which screen of the request flow the borrower was on. Mirrors the boolean step flags inside
// LoanRequestModal so restoring is a straight assignment, not a re-derivation.
export interface LoanRequestFlowState {
   showReferralStep: boolean;
   showBorrowerContextStep: boolean;
   bioPage: 1 | 2;
   showContactsStep: boolean;
   showVideoCallStep: boolean;
   contactsStepDone: boolean;
   videoCallStepDone: boolean;
   borrowerContextPromptSeen: boolean;
   /**
    * On the papers step (papers_rule): the form is filled and they are sending papers. To the end of the Manila day a
    * reload from the photo picker, or coming back later that day, opens the step again (nothing is sent by itself:
    * they still tap "Send request"). After that it is kept as if they had closed the form (closedOnPapers), for the
    * same week: the page is often thrown away while they get a paper. Missing on older drafts = no.
    */
   showPapersStep?: boolean;
}

/** What they finished before the ID check (the last step): it stays finished when the request comes back to be sent. */
export type LoanRequestStepsDone = Pick<LoanRequestFlowState, 'contactsStepDone' | 'videoCallStepDone' | 'borrowerContextPromptSeen'>;

export interface LoanRequestTerms {
   loanAmount: string;
   totalRepaymentAmount: string;
   reason: string;
   days: string;
   /** "In 2 parts" picked (loans over $60). Missing on older drafts = all at once. */
   payInParts?: boolean;
}

export interface LoanRequestDraft {
   terms: LoanRequestTerms;
   referral: AppliedReferralCode | null;
   flow: LoanRequestFlowState;
   borrowerContext: BorrowerContextState;
   profileName: string;
   /** Set when the borrower tapped "Verify ID & send request": send it once they're back verified. */
   sendAfterVerify?: boolean;
   /**
    * Set when proof of income (the last step) sent them to /documents: every other step is done, so
    * the request goes out by itself once they're back with a document sent (2026-11-15).
    */
   sendAfterDocs?: boolean;
   /**
    * Terms waiting on the ID check that the borrower closed the form on: keep them so the form comes
    * back filled in once they're verified, but let them tap send themselves.
    */
   prefillOnly?: boolean;
   /**
    * Left on the papers step on an earlier day, or closed on it while the "Your request" card is on (@/lib/requestStatus): the form does not open by
    * itself, the card on the board brings them back to the same step. Kept as long as that card shows.
    */
   closedOnPapers?: boolean;
}

interface StoredDraft extends LoanRequestDraft {
   v: number;
   userId: string;
   savedAt: number;
}

/** The end of the Manila day (UTC+8, no daylight saving) that `at` falls on, in ms. Pure. */
export const endOfManilaDay = (at: number): number => {
   const offset = 8 * 60 * 60 * 1000;
   const day = 24 * 60 * 60 * 1000;
   return Math.floor((at + offset) / day) * day + day - offset;
};

const getStore = (): Storage | null => {
   try {
      return typeof window !== 'undefined' ? window.localStorage : null;
   } catch {
      return null;
   }
};

/**
 * Snapshot the in-progress request for `userId`. A no-op (never throws) when storage is unavailable.
 */
export function saveLoanRequestDraft(userId: string, draft: LoanRequestDraft): void {
   const store = getStore();
   if (!store || !userId) return;
   try {
      const record: StoredDraft = { v: SCHEMA_VERSION, userId, savedAt: Date.now(), ...draft };
      store.setItem(STORAGE_KEY, JSON.stringify(record));
   } catch {
      // Private mode / quota: the borrower simply won't get a resume this time.
   }
}

/**
 * Return the saved draft for `userId`, or null when there isn't a valid, fresh, matching one.
 * A draft for a different account, an old schema, or one past its TTL is treated as absent (and
 * cleared), so it can never reopen on the wrong person or with stale terms.
 */
export function loadLoanRequestDraft(userId: string): LoanRequestDraft | null {
   const store = getStore();
   if (!store || !userId) return null;
   let raw: string | null = null;
   try {
      raw = store.getItem(STORAGE_KEY);
   } catch {
      return null;
   }
   if (!raw) return null;

   let record: Partial<StoredDraft> | null = null;
   try {
      record = JSON.parse(raw) as Partial<StoredDraft>;
   } catch {
      clearLoanRequestDraft();
      return null;
   }

   const ttl = record?.closedOnPapers
      ? CLOSED_ON_PAPERS_TTL_MS
      : record?.sendAfterVerify || record?.sendAfterDocs || record?.prefillOnly
        ? SEND_AFTER_VERIFY_TTL_MS
        : LOAN_REQUEST_DRAFT_TTL_MS;
   const savedAt = typeof record?.savedAt === 'number' ? record.savedAt : null;
   const isPast = savedAt === null || Date.now() - savedAt > ttl;
   // Left on the papers step without closing the form: today it opens by itself, after that only their card opens it.
   const leftOnPapers = savedAt !== null && isPast && record?.flow?.showPapersStep === true;
   const isLeftToday = leftOnPapers && Date.now() < endOfManilaDay(savedAt);
   const isLeftBefore = leftOnPapers && !isLeftToday && Date.now() - savedAt <= CLOSED_ON_PAPERS_TTL_MS;
   const isStale = isPast && !isLeftToday && !isLeftBefore;
   if (!record || record.v !== SCHEMA_VERSION || record.userId !== userId || isStale || !record.flow || !record.terms) {
      // A mismatch on account or version is a good moment to drop the dead record; a fresh draft for
      // a *different* signed-in user shouldn't be wiped, so only clear when it isn't a live one.
      if (!record || record.v !== SCHEMA_VERSION || isStale) clearLoanRequestDraft();
      return null;
   }

   return {
      terms: record.terms,
      referral: record.referral ?? null,
      flow: record.flow,
      borrowerContext: record.borrowerContext ?? { incomeSetup: '', paydayWindow: '', cashGaps: [] },
      profileName: record.profileName ?? '',
      ...(record.sendAfterVerify ? { sendAfterVerify: true } : {}),
      ...(record.sendAfterDocs ? { sendAfterDocs: true } : {}),
      ...(record.prefillOnly ? { prefillOnly: true } : {}),
      ...(record.closedOnPapers || isLeftBefore ? { closedOnPapers: true } : {})
   };
}

/** When this phone last kept their draft, or null. For telling which copy is newer (requestStatus.ts changedElsewhere). */
export function loanRequestDraftSavedAt(userId: string): number | null {
   try {
      const record = JSON.parse(getStore()?.getItem(STORAGE_KEY) ?? 'null') as Partial<StoredDraft> | null;
      return record?.userId === userId && typeof record.savedAt === 'number' ? record.savedAt : null;
   } catch {
      return null;
   }
}

/** Drop any saved draft. Called on submit, on close, and on sign-out. Never throws. */
export function clearLoanRequestDraft(): void {
   const store = getStore();
   if (!store) return;
   try {
      store.removeItem(STORAGE_KEY);
   } catch {
      // Nothing more we can do; a stale record will still fail the userId/TTL checks on load.
   }
}

/** A step after the terms is on the screen (not just the filled-in terms, whatever was finished before). */
export const draftShowsAStep = (flow: LoanRequestFlowState): boolean =>
   flow.showReferralStep || flow.showBorrowerContextStep || flow.showContactsStep || flow.showVideoCallStep || flow.showPapersStep === true;

/**
 * True when a draft is worth reopening the modal for: the borrower had actually stepped past the
 * first screen (into bio, contacts, or the video call). A draft that only ever saw the terms screen
 * isn't resumed — reopening the whole modal for an untouched form would be more surprising than
 * helpful — except a request already sent off to the ID check, which must come back to be sent.
 */
export function draftIsResumable(draft: LoanRequestDraft): boolean {
   const { flow } = draft;
   if (draft.closedOnPapers) return false;
   return (
      draft.sendAfterVerify === true ||
      draft.sendAfterDocs === true ||
      draft.prefillOnly === true ||
      flow.showBorrowerContextStep ||
      flow.showContactsStep ||
      flow.showVideoCallStep ||
      flow.contactsStepDone ||
      flow.showPapersStep === true
   );
}

// What the borrower typed on the first screen (amount, repayment, date, reason), kept apart from the
// resumable draft above: a stop in the form (proof of income, connecting Messenger/WhatsApp) can take
// hours, and closing the form drops the draft. The next time the form opens empty it's filled back
// in, so nobody types their request twice (2026-11-15). Same guards: per user, 3 days, cleared on send.
const KEPT_TERMS_KEY = 'moodeng-loan-request-kept-terms';

export function saveKeptLoanTerms(userId: string, terms: LoanRequestTerms): void {
   const store = getStore();
   if (!store || !userId || !terms.loanAmount || !terms.reason.trim()) return;
   try {
      store.setItem(KEPT_TERMS_KEY, JSON.stringify({ userId, savedAt: Date.now(), terms }));
   } catch {
      // Private mode / quota: they type it again.
   }
}

export function loadKeptLoanTerms(userId: string): LoanRequestTerms | null {
   const store = getStore();
   if (!store || !userId) return null;
   try {
      const record = JSON.parse(store.getItem(KEPT_TERMS_KEY) ?? 'null') as { userId?: string; savedAt?: number; terms?: LoanRequestTerms } | null;
      if (!record?.terms || record.userId !== userId) return null;
      if (typeof record.savedAt !== 'number' || Date.now() - record.savedAt > SEND_AFTER_VERIFY_TTL_MS) {
         store.removeItem(KEPT_TERMS_KEY);
         return null;
      }
      const { loanAmount, totalRepaymentAmount, reason, days } = record.terms;
      // A repayment date that has passed since is dropped; the rest still saves typing.
      const dueStillAhead = Boolean(days) && new Date(days).getTime() > Date.now();
      return { loanAmount: String(loanAmount ?? ''), totalRepaymentAmount: String(totalRepaymentAmount ?? ''), reason: String(reason ?? ''), days: dueStillAhead ? days : '' };
   } catch {
      return null;
   }
}

export function clearKeptLoanTerms(): void {
   try {
      getStore()?.removeItem(KEPT_TERMS_KEY);
   } catch {
      // Stale terms still fail the user and age checks on load.
   }
}

/**
 * Signing out wipes this browser. Someone told to sign in again in the middle of sending gets their form back: call this
 * before, and the answer after. Both records carry the account's id, so nobody else who signs in here ever sees them.
 */
export const holdLoanRequestThroughSignOut = (): (() => void) => {
   const store = getStore();
   const held = [STORAGE_KEY, KEPT_TERMS_KEY].map((key) => [key, store?.getItem(key) ?? null] as const);
   return () => held.forEach(([key, value]) => value !== null && store?.setItem(key, value));
};
