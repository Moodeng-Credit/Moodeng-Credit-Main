// "Your next step": the one card that tells a borrower where they are and the ONE next thing, from sign-up to a
// request on the board (George, 2026-12-25: "the user seems confused on what they're stuck on").
// Facts: public.my_next_step (migration 20261225212000, switch next_step_card), which reads app_private.person_stage
// and hands over only what a borrower may see. This file is the pure part: reading the answer and choosing what the
// card is. The words: @/lib/nextStepCopy. The card: @/components/NextStepCard.

/** The stages of app_private.person_stage (the shared contract). */
export const NEXT_STEP_STAGES = [
   'signup',
   'contact',
   'interview_start',
   'interview_open',
   'grading',
   'decision',
   'asked',
   'book_call',
   'call',
   'form',
   'papers',
   'team_check',
   'board',
   'active',
   'closed'
] as const;
export type NextStepStage = (typeof NEXT_STEP_STAGES)[number];
export type NextStepWhose = 'them' | 'us' | 'system' | 'nobody';

/** What the card has words for. One step = one sentence and at most one button. */
export const NEXT_STEP_KEYS = [
   'finish_signup',
   'connect',
   'start_interview',
   'finish_interview',
   'reading',
   'answer',
   'answer_chat',
   'answer_again',
   'answers_in',
   'book_call',
   'rebook_call',
   'call_released',
   'call_again',
   'call_booked',
   'call_done',
   'call_over',
   'request',
   'request_ended',
   'finish_request',
   'send_papers',
   'papers_check',
   'cannot_get',
   'team_check',
   'on_board',
   'closed'
] as const;
export type NextStepKey = (typeof NEXT_STEP_KEYS)[number];

/** A named thing we wait for. kind 'question' = they type an answer; 'pdf_password'; anything else = a paper or photo. */
export type NextStepItem = { label: string; kind: string | null; hint: string | null };
/** A paper of theirs that needs nothing more from them: here, or with us to check. */
export type NextStepHave = { label: string; state: 'done' | 'checking' };
/** Which closed words fit (closedWords.ts). 'unknown' = true for everyone. */
export type ClosedKind = 'repaid' | 'owing' | 'old_loan' | 'applied' | 'unknown';

export type NextStep = {
   stage: NextStepStage;
   whose: NextStepWhose | null;
   /** null = nothing to say (funded, nothing to do). */
   step: NextStepKey | null;
   since: string | null;
   items: NextStepItem[];
   have: NextStepHave[];
   callAt: string | null;
   amount: number | null;
   /** A page of ours ("/screen"), or 'messenger' = our chat. */
   link: string | null;
   /** Measured on the server: how long a decision usually takes, in whole days. null = say nothing about time. */
   usualDays: number | null;
   progress: { done: number; total: number } | null;
   closedKind: ClosedKind | null;
   retryAt: string | null;
   /** Only for our own measuring, and only their own missing step (never a reason of ours). */
   blocker: string | null;
};
/** off: the card does not exist for them and every screen is as before. */
export type MyNextStep = { on: false } | ({ on: true } & NextStep);

const textOf = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const dateOf = (v: unknown): string | null => {
   const t = textOf(v);
   return t && !Number.isNaN(Date.parse(t)) ? t : null;
};
const wholeOf = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => ((list as readonly unknown[]).includes(v) ? (v as T) : null);

/** Only our own pages (one leading slash, no host) or our chat. Anything else is dropped. Pure. */
export const safeNextStepLink = (v: unknown): string | null => {
   const t = textOf(v);
   if (t === 'messenger') return t;
   return /^\/(?!\/)[A-Za-z0-9/_\-?=&%.~]*$/.test(t) ? t : null;
};

/**
 * An address with a private key in it (their proof link, a send link, their interview, a chat link with a code). It never
 * goes in an href: Clarity records every link on the page. Pure.
 */
export const isPrivateNextStepLink = (link: string): boolean =>
   /^\/(proof|send|screen-interview)\/./.test(link) || /[?&](t|token|code|key|ref)=/.test(link);

const MAX_ITEMS = 30;

/** The server's answer, or null when it can't be read (keep what is on the screen). Pure. */
export function parseMyNextStep(raw: unknown): MyNextStep | null {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
   const r = raw as Record<string, unknown>;
   if (r.on === false) return { on: false };
   if (r.on !== true) return null;
   const stage = oneOf(NEXT_STEP_STAGES, r.stage);
   // A stage this build doesn't know (a newer server): no card rather than a wrong one.
   if (!stage) return { on: false };
   const step = r.step == null ? null : oneOf(NEXT_STEP_KEYS, r.step);
   if (r.step != null && !step) return { on: false };
   const items = (Array.isArray(r.items) ? r.items : []).slice(0, MAX_ITEMS).flatMap((item: unknown): NextStepItem[] => {
      const i = (item ?? {}) as Record<string, unknown>;
      const label = textOf(i.label);
      return label ? [{ label, kind: textOf(i.kind) || null, hint: textOf(i.hint) || null }] : [];
   });
   // A state this build doesn't know is left out, never shown as done.
   const have = (Array.isArray(r.have) ? r.have : []).slice(0, MAX_ITEMS).flatMap((row: unknown): NextStepHave[] => {
      const h = (row ?? {}) as Record<string, unknown>;
      const label = textOf(h.label);
      const state = oneOf(['done', 'checking'] as const, h.state);
      return label && state ? [{ label, state }] : [];
   });
   const amount = r.amount == null || r.amount === '' ? Number.NaN : Number(r.amount);
   const usual = wholeOf(r.usual_days);
   const p = (r.progress ?? null) as { done?: unknown; total?: unknown } | null;
   const done = wholeOf(p?.done);
   const total = wholeOf(p?.total);
   return {
      on: true,
      stage,
      whose: oneOf(['them', 'us', 'system', 'nobody'] as const, r.whose),
      step,
      since: dateOf(r.since),
      items,
      have,
      callAt: dateOf(r.call_at),
      amount: Number.isFinite(amount) && amount > 0 ? amount : null,
      link: safeNextStepLink(r.link),
      usualDays: usual && usual <= 5 ? usual : null,
      progress: done !== null && total !== null && total > 0 && done <= total ? { done, total } : null,
      closedKind: oneOf(['repaid', 'owing', 'old_loan', 'applied', 'unknown'] as const, r.closed_kind),
      retryAt: dateOf(r.retry_at),
      blocker: /^[a-z0-9_]{1,40}$/.test(textOf(r.blocker)) ? textOf(r.blocker) : null
   };
}

/** Whose move the card shows. lenders = on the board, with moo-lenders. none = closed: no move at all. */
export type NextStepTurn = 'you' | 'us' | 'lenders' | 'none';

const TURN: Record<NextStepKey, NextStepTurn> = {
   finish_signup: 'you',
   connect: 'you',
   start_interview: 'you',
   finish_interview: 'you',
   reading: 'us',
   answer: 'you',
   answer_chat: 'you',
   answer_again: 'you',
   answers_in: 'us',
   book_call: 'you',
   rebook_call: 'you',
   call_released: 'you',
   call_again: 'you',
   call_booked: 'you',
   call_done: 'us',
   call_over: 'us',
   request: 'you',
   request_ended: 'you',
   finish_request: 'you',
   send_papers: 'you',
   papers_check: 'us',
   cannot_get: 'us',
   team_check: 'us',
   on_board: 'lenders',
   closed: 'none'
};

/** Where the button goes when the server sent no usable link. Their turn always has a button. */
const FALLBACK_LINK: Partial<Record<NextStepKey, string>> = {
   finish_signup: '/continue?via=next_step',
   connect: '/onboarding/connect',
   start_interview: '/screen',
   finish_interview: '/screen',
   answer: '/screen',
   answer_chat: 'messenger',
   answer_again: 'messenger',
   // No step named: the page first asks what is still missing, and opens the calendar when nothing is.
   book_call: '/onboarding/connect',
   rebook_call: '/onboarding/connect',
   call_released: '/onboarding/connect',
   call_again: '/onboarding/connect',
   call_booked: '/onboarding/connect',
   request: '/request-board?applyLoan=1',
   request_ended: '/request-board?applyLoan=1',
   finish_request: '/request-board?applyLoan=1',
   send_papers: '/documents?again=1'
};

export type NextStepCard = {
   step: NextStepKey;
   stage: NextStepStage;
   whose: NextStepWhose | null;
   turn: NextStepTurn;
   items: NextStepItem[];
   /** What they do not have to do any more, under what we wait for. */
   have: NextStepHave[];
   /** Their turn: where the one button goes. Our turn: none. */
   link: string | null;
   since: string | null;
   callAt: string | null;
   /** The booked call has started and is not over. */
   callNow: boolean;
   /** Our turn, and it has taken longer than it usually does: say so, never repeat "usually". */
   slow: boolean;
   usualDays: number | null;
   progress: { done: number; total: number } | null;
   amount: number | null;
   closedKind: ClosedKind | null;
   retryAt: string | null;
   blocker: string | null;
   /** They had a loan with us before: the button to an unsent request says "Reloan now". */
   again: boolean;
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** The app's own call screen keeps "Join" this long after the start (ConnectStep CALL_OVER_AFTER_MS). */
const CALL_OVER_AFTER_MS = 30 * 60 * 1000;
/** With no measured "usual", this long with us counts as longer than usual. */
const SLOW_AFTER_DAYS = 3;

/** Longer with us than usual: a day past the measured number, and never before two days. Pure. */
export const isNextStepSlow = (since: string | null, usualDays: number | null, now: number): boolean => {
   if (!since) return false;
   const days = (now - Date.parse(since)) / DAY_MS;
   return days > (usualDays === null ? SLOW_AFTER_DAYS : Math.max(2, usualDays + 1));
};

/**
 * The card, or null = no card: off, not known, nothing to do, or the home screen already says it.
 * `verified`: they have a limit, so the dial on home carries "Request a loan" itself: no second button for it.
 * `canRequest`: false = a request would not be taken right now, so nothing sends them to the form.
 * `idWithDidit`: their ID check is in review, unfinished or declined: that comes before any request, and "Get verified" on
 * home opens it, so nothing sends them to the form either.
 * `again`: they had a loan with us before.
 * `papersUnread`: nobody has read the paper they sent yet, so the form would stop their unsent request at the end
 * (incomeDocGate 'waiting'): it is our turn, and no button sends them there. Pure.
 */
export function nextStepCard(
   read: MyNextStep | null | undefined,
   opts: { verified?: boolean; canRequest?: boolean; idWithDidit?: boolean; again?: boolean; papersUnread?: boolean; now?: number } = {}
): NextStepCard | null {
   if (!read?.on || !read.step) return null;
   const now = opts.now ?? Date.now();
   let step = read.step;
   if (step === 'request' && opts.verified) return null;
   const toTheForm = step === 'request' || step === 'request_ended' || step === 'finish_request';
   if (toTheForm && (opts.canRequest === false || opts.idWithDidit)) return null;
   // Everything is sent and waits for us to read it. A paper still missing stays their turn.
   if (step === 'finish_request' && opts.papersUnread && !read.items.length) step = 'papers_check';
   // They had a time and did not say "I'll be there", so it was given back (never one our team cancelled): say so.
   if (step === 'book_call' && read.blocker === 'call_slot_released') step = 'call_released';
   const callMs = read.callAt ? Date.parse(read.callAt) : Number.NaN;
   let callNow = false;
   if (step === 'call_booked') {
      // The time we were told has passed since the read (an open screen). We don't know if they joined.
      if (Number.isNaN(callMs) || now > callMs + CALL_OVER_AFTER_MS) step = 'call_over';
      else callNow = now >= callMs;
   }
   const turn = TURN[step];
   return {
      step,
      stage: read.stage,
      whose: read.whose,
      turn,
      items: step === 'answer' || step === 'answer_again' || step === 'send_papers' || step === 'finish_request' ? read.items : [],
      have: read.have,
      link: turn === 'you' ? (read.link ?? FALLBACK_LINK[step] ?? null) : null,
      since: read.since,
      callAt: step === 'call_booked' ? read.callAt : null,
      callNow,
      slow: turn === 'us' && isNextStepSlow(read.since, step === 'reading' ? read.usualDays : null, now),
      usualDays: step === 'reading' ? read.usualDays : null,
      progress: step === 'finish_interview' ? read.progress : null,
      amount: read.amount,
      closedKind: step === 'closed' ? (read.closedKind ?? 'unknown') : null,
      retryAt: step === 'closed' ? read.retryAt : null,
      blocker: read.blocker,
      again: opts.again === true
   };
}

const plainCard = (
   step: NextStepKey,
   stage: NextStepStage,
   whose: NextStepWhose,
   items: NextStepItem[],
   link: string | null
): NextStepCard => ({
   step,
   stage,
   whose,
   turn: TURN[step],
   items,
   have: [],
   link,
   since: null,
   callAt: null,
   callNow: false,
   slow: false,
   usualDays: null,
   progress: null,
   amount: null,
   closedKind: null,
   retryAt: null,
   blocker: null,
   again: false
});

/** Right after they sent the interview, before any read: with us, nothing to do, and no word about time. Pure. */
export const nextStepJustSent = (): NextStepCard => plainCard('reading', 'grading', 'system', [], null);

/** What the app's own "we need things from you" read says (public.my_info_needed), as the card's items. */
export type WaitingAsk = {
   token: string | null;
   items: Array<{ label: string; hint: string | null; kind?: string }>;
   locked: unknown;
   lockedLink?: { token: string } | null;
};

/**
 * The screen after the interview is sent (/screen "waiting"). It always says something, in the card's own words:
 * an open ask of ours is their turn whatever else the server says (the rows to answer are right there), except when they
 * told us they can't get it; otherwise
 * the server's card; and with no card (off, not read yet, an older server) the plain "with us, nothing to do". Pure.
 */
export function waitingScreenCard(card: NextStepCard | null, ask: WaitingAsk | null): NextStepCard {
   if (card?.step === 'cannot_get') return card;
   const count = ask ? ask.items.length + (ask.locked ? 1 : 0) + (ask.lockedLink ? 1 : 0) : 0;
   if (ask && count) {
      if (card && (card.step === 'answer' || card.step === 'send_papers') && card.items.length) return card;
      const items: NextStepItem[] = ask.items.map((i) => ({ label: i.label, kind: i.kind ?? null, hint: i.hint }));
      if (ask.locked || ask.lockedLink) items.push({ label: 'Help us open your PDF', kind: 'pdf_password', hint: null });
      const token = ask.token ?? ask.lockedLink?.token ?? null;
      return plainCard('answer', card?.stage ?? 'asked', 'them', items, token ? `/proof/${token}` : '/documents?again=1');
   }
   return card ?? nextStepJustSent();
}

/** Every item is a question to answer (nothing to send). Pure. */
export const nextStepOnlyAsks = (card: NextStepCard): boolean => card.items.length > 0 && card.items.every((i) => i.kind === 'question');

/**
 * Home shows ONE status card. "Your request" (public.my_request_status) is the detailed view of a request in motion:
 * when it has something to show, it is the card. Otherwise the next step is. `request`: 'shows' = that card is on the
 * screen; 'put_away' = they put their unsent request away, so nothing nags them to finish it; 'none' = it has nothing
 * to show; undefined = still being asked, and nothing shows for a request stage, so one never flashes before the
 * other. Pure.
 */
export function homeStatusCard(next: NextStepCard | null, request: 'shows' | 'put_away' | 'none' | undefined): 'request' | 'next' | null {
   if (request === 'shows') return 'request';
   if (!next) return null;
   const unsent = next.step === 'finish_request' || (next.step === 'send_papers' && next.link === '/request-board?continue=1');
   const aboutRequest =
      unsent ||
      next.amount !== null ||
      next.step === 'send_papers' ||
      next.step === 'team_check' ||
      next.step === 'on_board' ||
      Boolean(next.link?.startsWith('/request-board?highlight='));
   if (aboutRequest && request === undefined) return null;
   if ((unsent || next.step === 'papers_check' || (next.step === 'cannot_get' && next.amount !== null)) && request === 'put_away')
      return null;
   return 'next';
}

const CALL_STEPS: ReadonlySet<NextStepKey> = new Set<NextStepKey>([
   'book_call',
   'rebook_call',
   'call_released',
   'call_again',
   'call_booked',
   'call_done',
   'call_over'
]);

/** The step is about the call with our team. Pure. */
export const isCallStep = (card: NextStepCard | null): boolean => card !== null && CALL_STEPS.has(card.step);

/**
 * The request board and Repay: this card takes the place of the "Step 2 of 3" words, so every page says the same thing.
 * `onboarding`: not through the gate yet (verificationJourney). Someone past it is only asked while the call still comes
 * first (useNextStepInstead), and only the call shows: for everything else the page stays as it is. Pure.
 */
export const boardStatusCard = (card: NextStepCard | null, onboarding: boolean): NextStepCard | null =>
   onboarding || isCallStep(card) ? card : null;

/** What PostHog gets: where they are and whose move, never a name or an amount. Pure. */
export const nextStepEventProps = (card: NextStepCard, where: string): Record<string, string | number | boolean | null> => ({
   stage: card.stage,
   whose: card.whose,
   step: card.step,
   blocker: card.blocker,
   turn: card.turn,
   items: card.items.length,
   slow: card.slow,
   where
});
