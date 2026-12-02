// What to show, and where, for the "It must be Base" lessons (spec: docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md 6l final).
//
// First-timers get three lessons, each once, stored per account on the server (public.my_base_lessons()):
//   1. lesson + 3-question check: before the first cash-out or the first repayment, whichever comes first
//      (at repay: also for people who cashed out before launch, and never skippable);
//   2. pinball: before the first cash-out, and again before the first repayment;
//   3. push-into-basket: before the first repayment shows the pay-to address (right after the pinball).
// Returning borrowers: a single tick box at cash-out ("I chose Base") and a one-tap "Base only" reminder at
// repay. The cash-out check is that one tick box: nothing brings the pinball back (the old "pinball again
// after a wrong pick" rule is gone; the column base_lesson_progress.pinball_again stays, unused).
// Nothing in the loan application. Anything unknown (switch off, loading, error, missing RPC) = nothing,
// so money movement never waits on a lesson.
//
// "Returning" also covers people who cashed out / repaid before they ever met the lessons (pre-launch
// history: history_cashout / history_repay from the server). They get the tick and the reminder only.

export type BaseLessonsServerState = {
   enabled: boolean;
   lesson_passed_at: string | null;
   pinball_done_at: string | null;
   basket_done_at: string | null;
   history_cashout: boolean;
   history_repay: boolean;
};

export type BaseWhere = 'cashout' | 'repay';
export type BaseStep = 'lesson' | 'pinball' | 'basket' | 'tick' | 'reminder';
export type QueryStatus = 'pending' | 'error' | 'success';

/** Steps for this moment, in order. Blocking steps (lesson, pinball, basket) come before the flow;
 * 'tick' and 'reminder' sit inside it (before the address field unlocks / the address shows). */
export function decideBaseLessons(input: {
   where: BaseWhere;
   status: QueryStatus;
   state: BaseLessonsServerState | null | undefined;
}): BaseStep[] {
   const { where, status, state } = input;
   if (status !== 'success' || !state || state.enabled !== true) return [];
   if (where !== 'cashout' && where !== 'repay') return []; // e.g. the loan application: never
   const lessonDue = !state.lesson_passed_at && !state.history_cashout && !state.history_repay;
   if (where === 'cashout') {
      const firstPinball = !state.pinball_done_at && !state.history_cashout;
      if (firstPinball) return lessonDue ? ['lesson', 'pinball'] : ['pinball'];
      return ['tick'];
   }
   // Repay (owner 2026-12-02, after a borrower who had cashed out before the lessons sent USDC from GCrypto on
   // Ethereum): the quiz is due for anyone who never passed it and never repaid before, even if they cashed out
   // before launch, and it has no "Skip for now". The first repayment then gets two games in a row: pinball,
   // then the basket (which ends on the pay-to address). Quiz still not passed after the games = quiz + reminder.
   const quizDue = !state.lesson_passed_at && !state.history_repay;
   const firstRepay = !state.basket_done_at && !state.history_repay;
   const steps: BaseStep[] = quizDue ? ['lesson'] : [];
   if (firstRepay) steps.push('pinball', 'basket');
   else steps.push('reminder');
   return steps;
}

export const isBlockingStep = (s: BaseStep) => s === 'lesson' || s === 'pinball' || s === 'basket';

/** Normalise whatever the RPC returned (it may be missing fields, or not an object at all). */
export function readServerState(raw: unknown): BaseLessonsServerState | null {
   if (!raw || typeof raw !== 'object') return null;
   const r = raw as Record<string, unknown>;
   const ts = (v: unknown) => (typeof v === 'string' && v ? v : null);
   return {
      enabled: r.enabled === true,
      lesson_passed_at: ts(r.lesson_passed_at),
      pinball_done_at: ts(r.pinball_done_at),
      basket_done_at: ts(r.basket_done_at),
      history_cashout: r.history_cashout === true,
      history_repay: r.history_repay === true
   };
}

/** Exchange → lesson variant. Only GCrypto and PDAX have lessons; anything else = no lesson. */
export function cashoutVariant(provider: string): 'GCrypto' | 'PDAX' | null {
   return provider === 'gcash' ? 'GCrypto' : provider === 'pdax' ? 'PDAX' : null;
}
export function repayVariant(sourceId: string): 'GCrypto' | 'PDAX' | null {
   return sourceId === 'gcrypto' ? 'GCrypto' : sourceId === 'pdax' ? 'PDAX' : null;
}
