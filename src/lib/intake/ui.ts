// Income questions on the phone: the small pure pieces the screens use (src/app/screen/intake/). Kept here
// so they are tested without a browser (src/test/intakeUi.test.ts).
import { bizAskFor, type BizSlotCard } from '@/lib/intake/business';
import {
   type CardDef,
   type CardId,
   firstOpenCard,
   type IntakeAnswers,
   type IntakeReads,
   isAnswered,
   visibleCards
} from '@/lib/intake/cards';

// ── Peso boxes ──────────────────────────────────────────────────────────────────────────────────────
export type PesoHint = 'numbers' | 'big' | null;
/**
 * What a peso box holds: ₱, spaces and thousands separators (",") are dropped; a "." with 0–2 digits at the
 * end is centavos (dropped: "12,000.50" → 12000; "12.000" is twelve thousand). A minus sign or a letter makes it invalid ("Numbers
 * only"); more than 7 digits is invalid ("Too big"). Empty → null with no hint.
 */
export const parsePeso = (raw: string): { value: number | null; hint: PesoHint } => {
   const s = raw.replace(/[₱\s]/g, '');
   if (!s) return { value: null, hint: null };
   if (/[^0-9.,]/.test(s)) return { value: null, hint: 'numbers' };
   // Centavos, also while they are being typed ("12,000." / "12,000.5"). A "," is never centavos: the box
   // writes the commas itself, so deleting a digit from "1,200" leaves "1,20", which is 120.
   const whole = s.replace(/\.\d{0,2}$/, '');
   const digits = whole.replace(/[.,]/g, '').replace(/^0+(?=\d)/, '');
   if (!digits) return { value: null, hint: null };
   if (digits.length > 7) return { value: null, hint: 'big' };
   return { value: Number(digits), hint: null };
};
/** 12000 → "12,000" for the box. */
export const formatPeso = (n: number | null | undefined) => (typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('en-US') : '');
/**
 * One keystroke in a peso box: what the box shows and the amount. Centavos being typed stay on screen
 * ("12,000.5") but never count; a bad key keeps the old text (text null) and gives the hint.
 */
export const pesoKeystroke = (raw: string): { text: string | null; value: number | null; hint: PesoHint } => {
   const r = parsePeso(raw);
   if (r.hint) return { text: null, value: null, hint: r.hint };
   const cents = r.value != null ? (raw.replace(/[₱\s]/g, '').match(/\.\d{0,2}$/)?.[0] ?? '') : '';
   return { text: `${formatPeso(r.value)}${cents}`, value: r.value, hint: null };
};

// ── The input lock ──────────────────────────────────────────────────────────────────────────────────
/** After every screen change, taps and keys are ignored this long so a double tap can't answer the next screen. */
export const INPUT_LOCK_MS = 350;
/** One-tap options: the picked one is highlighted this long, then the next card opens. */
export const AUTO_ADVANCE_MS = 250;
export const createInputLock = (ms = INPUT_LOCK_MS) => {
   let until = 0;
   return {
      lock: (now: number) => {
         until = now + ms;
      },
      isLocked: (now: number) => now < until,
      until: () => until
   };
};

// ── Moving between cards ────────────────────────────────────────────────────────────────────────────
/** `trail` = the cards they have seen, in order; the last one is on screen. Answers are never dropped. */
export type IntakeNav = { trail: CardId[]; done: boolean };
export type NavAction =
   | { type: 'next'; answers: IntakeAnswers; reads: IntakeReads }
   | { type: 'back' }
   | { type: 'resume'; answers: IntakeAnswers; reads: IntakeReads };

/**
 * EVIDENCE (switch evidence_signup; the phone only, the server never orders cards): the "A few photos" group — the
 * business photos, the permit and cash-notebook photos and the apps recording — comes last, after the papers, so
 * sign-up reads as three parts (src/lib/intake/variety.ts). A business question goes with the photos only when it asks
 * about a figure read from them (its `figure`); a plain question stays with the taps. No card left in place reads an
 * answer of a moved card.
 */
export const PHOTO_GROUP: readonly CardId[] = ['biz0', 'biz1', 'biz2', 'biz3', 'bizq0', 'bizq1', 'bizp', 'bizc', 'apps'];
/** Is this card in the "A few photos" group for these answers? */
export const inPhotoGroup = (id: CardId, answers: IntakeAnswers): boolean => {
   if (!(PHOTO_GROUP as readonly string[]).includes(id)) return false;
   if (id === 'bizq0' || id === 'bizq1') return Boolean(bizAskFor(id, answers.biztype)?.figure);
   return true;
};
/** The cards in the order they are shown. Switch off (no rules.evidence): visibleCards exactly. */
export const flowCards = (answers: IntakeAnswers, reads: IntakeReads = {}): CardDef[] => {
   const list = visibleCards(answers, reads);
   if (reads.rules?.evidence !== true) return list;
   return [...list.filter((c) => !inPhotoGroup(c.id, answers)), ...list.filter((c) => inPhotoGroup(c.id, answers))];
};
/** The first card still to answer, in the order shown. Switch off: firstOpenCard exactly. */
const flowFirstOpen = (answers: IntakeAnswers, reads: IntakeReads): CardDef | null =>
   reads.rules?.evidence !== true
      ? firstOpenCard(answers, reads)
      : (flowCards(answers, reads).find((c) => !isAnswered(c, answers, reads)) ?? null);

/** The card after `current` in the list worked out now (so a changed answer re-routes), or null at the end. */
export const cardAfter = (current: CardId | null, answers: IntakeAnswers, reads: IntakeReads): CardId | null => {
   const list = flowCards(answers, reads).map((c) => c.id);
   if (!current) return list[0] ?? null;
   const i = list.indexOf(current);
   if (i < 0) return flowFirstOpen(answers, reads)?.id ?? null;
   return list[i + 1] ?? null;
};

export const navReducer = (nav: IntakeNav, action: NavAction): IntakeNav => {
   if (action.type === 'back') {
      if (nav.done) return { ...nav, done: false };
      return nav.trail.length > 1 ? { trail: nav.trail.slice(0, -1), done: false } : nav;
   }
   if (action.type === 'resume') {
      // A reload or another phone: every visible card up to the first open one, so Back still walks them.
      const list = flowCards(action.answers, action.reads).map((c) => c.id);
      const open = flowFirstOpen(action.answers, action.reads)?.id ?? null;
      if (!open) return { trail: list.length ? list : [], done: list.length > 0 };
      return { trail: list.slice(0, list.indexOf(open) + 1), done: false };
   }
   const current = nav.trail[nav.trail.length - 1] ?? null;
   const next = cardAfter(current, action.answers, action.reads);
   if (!next) return { ...nav, done: true };
   // Back then a different answer: the trail is cut where the new route parts from the old one.
   const at = nav.trail.indexOf(next);
   return { trail: at >= 0 ? nav.trail.slice(0, at + 1) : [...nav.trail, next], done: false };
};

// ── The progress bar ────────────────────────────────────────────────────────────────────────────────
/** Before the proof is read the route can still change: one plain line, no count. After: one segment per card. */
export const progressOf = (current: CardId | null, answers: IntakeAnswers, reads: IntakeReads) => {
   const list = flowCards(answers, reads).map((c) => c.id);
   const at = current ? Math.max(0, list.indexOf(current)) : 0;
   // Plain up to and on the proof card (read or not: a timeout or a skip must not keep it plain forever).
   const proofAt = list.indexOf('proof');
   if (proofAt < 0 || at <= proofAt)
      return { plain: true as const, percent: Math.min(90, Math.round((at / Math.max(list.length, 12)) * 100)) };
   return { plain: false as const, segments: list.length, done: at };
};

/**
 * The cards that send files: the income cards, the GScore screenshot, the business photo cards and the apps recording
 * and its screenshots (EVIDENCE).
 */
export type IntakeUploadCard = 'proof' | 'bill' | 'gcash' | 'extra' | 'gscore' | BizSlotCard | 'apps' | 'appsshots';
// ── Upload file names ───────────────────────────────────────────────────────────────────────────────
// EVIDENCE business branch: the "Something else" video (the bucket takes these three).
const EXT: Record<string, string> = {
   'application/pdf': 'pdf',
   'image/png': 'png',
   'image/webp': 'webp',
   'video/mp4': 'mp4',
   'video/webm': 'webm',
   'video/quicktime': 'mov'
};
/** Where an intake upload goes in the pre-screenings bucket (the database only takes this folder + prefix). */
export const intakeUploadPath = (token: string, card: IntakeUploadCard, mime: string, id: string) =>
   `${token}/intake-${card}-${id}.${EXT[mime] ?? 'jpg'}`;
