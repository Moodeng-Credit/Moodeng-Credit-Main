// Where they are inside the "Read this once" lesson, so a reloaded page carries on instead of starting at card 1.
// GCash and PDAX are other apps: the phone drops our page while they are away (Dec 2026: one borrower started the
// lesson 8 times in 14 minutes before she saw her address; in two weeks 65 lessons were left against 23 finished).
//
// Nothing is skipped: every card is still held and every question still has to be answered right once. Typing "Base"
// is never saved; a reload there asks the last question again. Forgotten once the lesson is finished, and after two
// hours, so the next repayment starts from the first card (owner 2026-12-03: the quiz on EVERY repayment).
import { clearStep, readStep, writeStep } from '@/lib/stepMemory';
import type { BaseApp } from '@/views/baseLessons/networks';
import type { BaseWhere } from '@/views/baseLessons/placement';

export type LessonSpot = {
   app: BaseApp;
   /** Cards read so far, in order. */
   cards: number;
   /** The question they are on (0-2), or null while still reading. */
   question: number | null;
};

const MAX_AGE_MS = 2 * 60 * 60 * 1000;
export const QUESTIONS = 3;
const keyOf = (where: BaseWhere) => `base_lesson_spot:${where}`;
const whole = (v: unknown, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : null);

/** The saved spot for this app, or null. Anything odd is ignored: the lesson then starts from the first card. */
export function readLessonSpot(where: BaseWhere, app: BaseApp | null, cardCount: number): LessonSpot | null {
   const saved = readStep<Partial<LessonSpot>>(keyOf(where), MAX_AGE_MS);
   if (!app || !saved || saved.app !== app) return null;
   const cards = whole(saved.cards, cardCount);
   if (cards === null) return null;
   // The questions only open once every card is read.
   const question = cards === cardCount ? whole(saved.question, QUESTIONS - 1) : null;
   return { app, cards, question };
}

export const saveLessonSpot = (where: BaseWhere, spot: LessonSpot) => writeStep(keyOf(where), spot);
export const clearLessonSpot = (where: BaseWhere) => clearStep(keyOf(where));
