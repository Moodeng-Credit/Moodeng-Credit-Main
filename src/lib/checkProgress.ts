import type { NextStepCard } from '@/lib/nextStepModel';

/** What the picture may show while an interview is with us, and which of Sent, Reading, Deciding is now (null: no row). */
export type CheckProgress = { film: 'read' | 'decide'; now: 1 | 2 | null };

/**
 * Only what the server's own stage says: `card` is its card, never the plain "just sent" one a screen shows before it
 * has asked. Their turn, no turn, a call that may not have happened, or any stage we don't name here: null, and the
 * screen looks as it always did. Pure.
 */
export function checkProgress(card: NextStepCard | null): CheckProgress | null {
   if (card?.turn !== 'us') return null;
   // The call took place, the word is still to come. The steps are about the interview, so no row.
   if (card.step === 'call_done') return { film: 'decide', now: null };
   // An answer of theirs came in and nobody has read it yet: "Reading" done would not be true.
   if (card.step === 'answers_in') return { film: 'read', now: null };
   if (card.step !== 'reading') return null;
   if (card.stage === 'grading') return { film: 'read', now: 1 };
   if (card.stage === 'decision') return { film: 'decide', now: 2 };
   return null;
}
