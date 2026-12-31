// "Your request": the one card that tells a borrower where their request is, whose move it is and what is missing
// (George, 2026-12-21). Facts: public.my_request_status (migration 20261221170000, switch request_status_card),
// public.my_papers and public.my_info_needed. This file is the pure part: reading the answer and choosing the ONE state.
// The words: @/lib/requestStatusCopy. The card: @/views/dashboard/components/RequestStatusCard.
import { CLEARER_PROOF, type InfoNeeded, infoNeededCount } from '@/lib/infoNeeded';
import { PICK_MAX_DAYS, PICK_MIN_DAYS } from '@/lib/loanPricing';
import { NO_DUE_MAX_MOVE_DAYS } from '@/lib/paydayDates';
import type { LoanRequestDraft, LoanRequestTerms } from '@/lib/loanRequestDraft';
import { type MyPapers, type Paper, paperMustAnswer, paperOnlySaid, papersCanSend, papersStillReading } from '@/lib/papersStep';
import type { AppliedReferralCode } from '@/views/dashboard/components/LoanRequestModal';

export type RequestHold = 'info' | 'amount' | 'call' | 'missed_call' | 'checking';
const HOLDS: readonly RequestHold[] = ['info', 'amount', 'call', 'missed_call', 'checking'];

type RequestBase = { amount: number; repay: number | null; reason: string; at: string };
/** Filled in, stopped on the papers or the video questions: it is not on the board and nobody else sees it. */
export type DraftRequest = RequestBase & { stage: 'draft'; dueDate: string | null; step: 'papers' | 'video_answers' } & DraftKept;
/**
 * What the team's copy keeps besides the terms (migration 20261231083000), for a phone that has no copy of its own. An older database
 * sends none of it. `payInParts` null = not known.
 */
type DraftKept = {
   payInParts?: boolean | null;
   referral?: AppliedReferralCode | null;
   stepsDone?: { contacts?: boolean; video_call?: boolean; about_you?: boolean };
};
/** An unsent request that stopped on any other screen: no card, only to compare with before a kept one goes out by itself. */
export type UnshownDraft = Omit<DraftRequest, 'step'>;
/** Sent, waiting for a moo-lender or for one of our checks. */
export type SentRequest = RequestBase & {
   stage: 'sent';
   loanId: string;
   hold: RequestHold | null;
   /** Held only because we have not read their papers yet: our turn, and it goes up by itself (migration 20261231235500). */
   reading?: true;
};
export type RequestInMotion = DraftRequest | SentRequest;
/** off: the card does not exist for them and every screen is as before. */
/** `unshown` is next to `request`, never in it, so everything that shows a card sees nothing new. */
export type MyRequestStatus = { on: false } | { on: true; request: RequestInMotion | null; unshown?: UnshownDraft };

const amountOf = (v: unknown): number | null => {
   const n = v == null || v === '' ? Number.NaN : Number(v);
   return Number.isFinite(n) && n > 0 ? n : null;
};
const textOf = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

const draftKept = (r: Record<string, unknown>): DraftKept => {
   const c = r.referral && typeof r.referral === 'object' ? (r.referral as Record<string, unknown>) : null;
   const s = r.steps_done && typeof r.steps_done === 'object' ? (r.steps_done as Record<string, unknown>) : {};
   const done = {
      ...(s.contacts === true ? { contacts: true } : {}),
      ...(s.video_call === true ? { video_call: true } : {}),
      ...(s.about_you === true ? { about_you: true } : {})
   };
   return {
      ...(typeof r.pay_in_parts === 'boolean' ? { payInParts: r.pay_in_parts } : {}),
      ...(c && textOf(c.id) && textOf(c.code)
         ? { referral: { id: textOf(c.id), code: textOf(c.code), boostAmount: Number(c.boost_amount) || 0 } }
         : {}),
      ...(Object.keys(done).length ? { stepsDone: done } : {})
   };
};

/** The server's answer, or null when it can't be read (keep what is on the screen). Pure. */
export function parseMyRequestStatus(raw: unknown): MyRequestStatus | null {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
   const r = raw as Record<string, unknown>;
   if (r.on === false) return { on: false };
   if (r.on !== true) return null;
   const amount = amountOf(r.amount);
   if (r.stage == null || amount === null) return { on: true, request: null };
   const base: RequestBase = { amount, repay: amountOf(r.repay), reason: textOf(r.reason), at: textOf(r.at) };
   if (r.stage === 'draft') {
      const draft: UnshownDraft = { ...base, stage: 'draft', dueDate: textOf(r.due_date) || null, ...draftKept(r) };
      return r.card !== false && (r.stopped_at === 'papers' || r.stopped_at === 'video_answers')
         ? { on: true, request: { ...draft, step: r.stopped_at } }
         : r.card === false
           ? { on: true, request: null, unshown: draft }
           : { on: true, request: null };
   }
   if (r.stage === 'sent' && textOf(r.loan_id)) {
      const hold = r.hold == null ? null : (HOLDS as readonly unknown[]).includes(r.hold) ? (r.hold as RequestHold) : 'checking';
      return {
         on: true,
         request: { ...base, stage: 'sent', loanId: textOf(r.loan_id), hold, ...(hold === 'info' && r.reading === true ? { reading: true } : {}) }
      };
   }
   return { on: true, request: null };
}

/** reading: sent, and it waits for the next time we read papers (hours). checking: a read that ends in a moment. */
export type RequestCardKey = 'needs_you' | 'checking' | 'reading' | 'ready' | 'team' | 'amount' | 'call' | 'missed_call' | 'on_board';
/** Papers · Check · On the board · Funded. `now` is the step they are on; everything before it is done. */
export type RequestStepIndex = 0 | 1 | 2 | 3;
/** What we still need, or what a person is looking at: a paper by its server name, or one of these. */
export type RequestItem = { kind: 'paper' | 'info'; label: string } | { kind: 'pdf_password' } | { kind: 'video' } | { kind: 'question' };
export type RequestCard = {
   key: RequestCardKey;
   now: RequestStepIndex;
   /** needs_you: what is missing. team: the papers a person on our team checks. Else empty. */
   items: RequestItem[];
   /** team: they may be told not to send it again (with the proof guard off, the form lets them send it again). */
   noResend?: boolean;
   /** Moo-lenders can see it already: never "Only you see this". */
   seen?: boolean;
};

/** This paper waits for the borrower: nothing sent, one thing to fix, a question from us, or whose bill it is. Pure. */
export const paperNeedsBorrower = (p: Paper, park: boolean): boolean =>
   p.state === 'missing' ||
   p.state === 'not_enough' ||
   paperMustAnswer(p) ||
   Boolean(p.whose && !p.whose.who) ||
   // With the proof guard off, a send we couldn't read has to be sent again (PapersStep heldBack).
   (p.state === 'waiting_team' && !park && !paperOnlySaid(p));

const paperItems = (papers: Paper[]): RequestItem[] => papers.map((p) => ({ kind: 'paper', label: p.label }));
/**
 * Sent, and a person checks it: our reader failed or took too long, a paper check held it, or it is a kind we read by
 * hand. The server doesn't say which, so the card never says "we couldn't read it". "I'm paid in cash" is not a paper. Pure.
 */
const withTeam = (papers: MyPapers | null | undefined): Paper[] =>
   papers?.on ? papers.papers.filter((p) => p.state === 'waiting_team' && !paperOnlySaid(p)) : [];

const teamCard = (papers: MyPapers | null | undefined): RequestCard => {
   const items = paperItems(withTeam(papers));
   return { key: 'team', now: 1, items, ...(items.length && papers?.on && papers.park ? { noResend: true } : {}) };
};

/**
 * The one state of the card, or null while we don't know yet (better no card than a wrong one). `papers` and `info`:
 * undefined = still asking, null = couldn't be read. `asks`: we have a question open about a paper they sent
 * (public.my_paper_questions), null = couldn't be read. `unread`: nobody has read the paper they sent yet, so the form
 * would stop an unsent request at its last check (incomeDocUnread): never "Send my request". Pure.
 */
export function requestCard(
   request: RequestInMotion,
   papers: MyPapers | null | undefined,
   info: InfoNeeded | null | undefined,
   asks: boolean | null = false,
   unread = false
): RequestCard | null {
   if (request.stage === 'draft') {
      // The one thing that says what is missing: without it, nothing true can be said.
      if (!papers) return null;
      if (papers.on) {
         const missing = papers.papers.filter((p) => paperNeedsBorrower(p, papers.park));
         if (missing.length) return { key: 'needs_you', now: 0, items: paperItems(missing) };
         if (papersStillReading(papers)) return { key: 'checking', now: 1, items: [] };
         if (unread || !papersCanSend(papers)) return teamCard(papers);
      }
      if (request.step === 'video_answers') return { key: 'needs_you', now: 0, items: [{ kind: 'video' }] };
      // A paper our team still checks: "Check" isn't done, or the row would step back once it is sent.
      const teamChecks = papers.on && papers.papers.some((p) => p.state === 'waiting_team');
      return { key: 'ready', now: teamChecks ? 1 : 2, items: [] };
   }
   // Whatever else waits, an open question from us means it isn't complete (George, 2026-12-24): their turn, on the Check
   // step. Not over a call: that card has its own thing to tap, and the question keeps its own card.
   const asked: RequestCard = { key: 'needs_you', now: 1, items: [{ kind: 'question' }], ...(request.hold === null ? { seen: true } : {}) };
   switch (request.hold) {
      case null:
         return asks ? asked : { key: 'on_board', now: 3, items: [] };
      case 'info': {
         // Before anything else is asked: the server looked at everything, and nobody has to do anything.
         if (request.reading) return { key: 'reading', now: 1, items: [] };
         // Unread: the board falls back to the plain "paused" line rather than guess whose move it is.
         if (!info) return null;
         if (infoNeededCount(info)) {
            const items: RequestItem[] = info.items.map((i) => ({ kind: 'info', label: i.label }));
            if (info.locked) items.push({ kind: 'pdf_password' });
            if (info.lockedLink) items.push({ kind: 'pdf_password' });
            if (info.income) items.push({ kind: 'info', label: CLEARER_PROOF });
            if (asks) items.push({ kind: 'question' });
            return { key: 'needs_you', now: 0, items };
         }
         // Everything is sent and we asked something about it: their turn, on the Check step.
         if (asks) return asked;
         // Couldn't look: "Our turn" could be wrong.
         if (asks === null || papers === undefined) return null;
         if (papersStillReading(papers)) return { key: 'checking', now: 1, items: [] };
         return teamCard(papers);
      }
      case 'call':
      case 'missed_call':
         return { key: request.hold, now: 1, items: [] };
      case 'amount':
         return asks ? asked : { key: 'amount', now: 1, items: [] };
      default:
         return asks ? asked : { key: 'team', now: 1, items: [] };
   }
}

/** The tap opens our question too, not only the things to send. Pure. */
export const cardAsks = (card: RequestCard | null): boolean => card?.items.some((i) => i.kind === 'question') ?? false;
/** Nothing to send, only our question to answer. Pure. */
export const cardOnlyAsks = (card: RequestCard | null): boolean => cardAsks(card) && card!.items.length === 1;

/** Keep looking by itself only while our reader is on it; everything else changes when they come back. Pure. */
export const requestCardPolls = (card: RequestCard | null): boolean => card?.key === 'checking';

/** The day they picked can still be sent: as many days from today (Manila) as the form lets them pick. Pure. */
const dueStillFits = (day: string, now: number): boolean => {
   const due = /^\d{4}-\d{2}-\d{2}/.exec(day)?.[0];
   if (!due) return false;
   const today = new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
   const ahead = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
   // Up to a week later than usual when their payday asks for it, and a few days more past a holiday (lastPickDay): the form
   // knows their paydays and those days, and looks again.
   return ahead >= PICK_MIN_DAYS && ahead <= PICK_MAX_DAYS + PICK_MIN_DAYS + NO_DUE_MAX_MOVE_DAYS;
};

/**
 * Before a kept request goes out by itself: what the team's copy says when it was changed on another phone or in another
 * browser, or this same request was sent there. Null = nothing we know of (also when the answer did not come). A copy that
 * stopped on another screen counts only when it is newer than this phone's (`keptAt`): this phone writes its own on the way out
 * to the ID check, and when that write is lost the older one there is not a change. Pure.
 */
export function changedElsewhere(
   status: MyRequestStatus | null,
   mine: LoanRequestTerms,
   keptAt: number | null = null
): LoanRequestTerms | null {
   const newer = status?.on && status.unshown && keptAt !== null && Date.parse(status.unshown.at) > keptAt ? status.unshown : null;
   const request = status?.on ? (status.request ?? newer) : null;
   if (!request) return null;
   const isSameRequest = request.amount === Number(mine.loanAmount) && request.reason === mine.reason.trim();
   if (request.stage === 'sent') return isSameRequest ? mine : null;
   const isSameRepay = request.repay === null || Math.abs(request.repay - Number(mine.totalRepaymentAmount)) < 0.005;
   const isSameDay = !request.dueDate || request.dueDate.slice(0, 10) === mine.days.slice(0, 10);
   const isSameParts = typeof request.payInParts !== 'boolean' || request.payInParts === Boolean(mine.payInParts);
   if (isSameRequest && isSameRepay && isSameDay && isSameParts) return null;
   const parts = request.payInParts ?? (request.amount === Number(mine.loanAmount) && mine.payInParts);
   return {
      loanAmount: String(request.amount),
      totalRepaymentAmount: request.repay === null ? mine.totalRepaymentAmount : String(request.repay),
      reason: request.reason || mine.reason,
      days: request.dueDate || mine.days,
      ...(parts ? { payInParts: true } : {})
   };
}

/** What no longer holds, so the form opens on it first: over their limit today, or a pay-back day they can't pick any more. */
export type ContinueCheck = { amount?: true; date?: true };

/**
 * What the form opens with when they tap the card of an unsent request. Amount, pay back, reason and day: the team's copy,
 * which every phone writes; this phone's only where that has none. Parts (only for the same amount), referral and the steps they
 * finished: this phone's own copy, else the team's, so nothing is asked twice; a step done on either phone is done. "About you"
 * is only on this phone, and asked again on another one unless the account has it. `check`: they look at that first, with what
 * they had still in it, and the papers come after. limit = what they can borrow today (null = not known). Pure.
 */
export function continueRequest(
   request: DraftRequest,
   local: LoanRequestDraft | null,
   now = Date.now(),
   limit: number | null = null
): { terms: LoanRequestTerms; draft: LoanRequestDraft; check: ContinueCheck | null } {
   const isSameAmount = local !== null && Number(local.terms.loanAmount) === request.amount;
   const days = request.dueDate || local?.terms.days || '';
   const terms: LoanRequestTerms = {
      loanAmount: String(request.amount),
      totalRepaymentAmount: request.repay !== null ? String(request.repay) : isSameAmount ? local.terms.totalRepaymentAmount : '',
      reason: request.reason || local?.terms.reason || '',
      days,
      ...((isSameAmount ? (local.terms.payInParts ?? request.payInParts) : request.payInParts) ? { payInParts: true } : {})
   };
   const isOver = limit !== null && limit > 0 && request.amount > limit;
   const isDueFine = dueStillFits(days, now);
   const check: ContinueCheck | null =
      isOver || !isDueFine ? { ...(isOver ? { amount: true } : {}), ...(isDueFine ? {} : { date: true }) } : null;
   const flow = {
      showReferralStep: false,
      showBorrowerContextStep: false,
      bioPage: 1,
      showContactsStep: false,
      showVideoCallStep: false,
      contactsStepDone: Boolean(local?.flow.contactsStepDone || request.stepsDone?.contacts),
      videoCallStepDone: Boolean(local?.flow.videoCallStepDone || request.stepsDone?.video_call),
      // The answers are on the account as soon as the step is finished (LoanRequestModal), and the form skips the step when they are there.
      // "about_you" alone is not enough: if that save did not get through, the send would stop on "Your info is missing". So another
      // phone goes by the account, and asks only when it has none.
      borrowerContextPromptSeen: local?.flow.borrowerContextPromptSeen ?? false,
      showPapersStep: check === null
   } as const;
   return {
      terms,
      draft: {
         terms,
         referral: local?.referral ?? request.referral ?? null,
         flow,
         borrowerContext: local?.borrowerContext ?? { incomeSetup: '', paydayWindow: '', cashGaps: [] },
         profileName: local?.profileName ?? ''
      },
      check
   };
}

/** The card of one request on the board, or null: not theirs, not known yet, or the card is off. Pure. */
export function sentRequestCard(
   read: { request: RequestInMotion | null; papers: MyPapers | null; info: InfoNeeded | null; asks?: boolean | null } | null,
   loanId: string
): RequestCard | null {
   const request = read?.request;
   return read && request?.stage === 'sent' && request.loanId === loanId ? requestCard(request, read.papers, read.info, read.asks) : null;
}

/**
 * The popup right after Send. Held but the reason couldn't be read: still never "moo-lenders can see it". Null = the
 * plain popup (card off, or this request isn't in the read). Pure.
 */
export function sentPopupCard(read: Parameters<typeof sentRequestCard>[0], loanId: string): RequestCard | null {
   const request = read?.request;
   if (request?.stage !== 'sent' || request.loanId !== loanId) return null;
   // On the board = "Moo-lenders can see it now", also with a question open: the card behind the popup asks it.
   return sentRequestCard(read && request.hold === null ? { ...read, asks: false } : read, loanId) ?? { key: 'team', now: 1, items: [] };
}

// Closed with the ✕ (they changed their mind): that one stays away, a later change to it or a new one shows again.
const DISMISSED_KEY = 'moodeng-request-card-dismissed';
export const requestCardId = (request: DraftRequest): string => `${request.at}|${request.amount}`;
export function dismissedRequestCard(): string | null {
   try {
      return window.localStorage.getItem(DISMISSED_KEY);
   } catch {
      return null;
   }
}
export function dismissRequestCard(request: DraftRequest): string {
   const id = requestCardId(request);
   try {
      window.localStorage.setItem(DISMISSED_KEY, id);
   } catch {
      // Private mode: it stays away until the next load.
   }
   return id;
}
