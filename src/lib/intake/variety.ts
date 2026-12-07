// EVIDENCE sign-up variety (switch evidence_signup; owner 2026-12-07: "if everything is similar people will think they'll
// never reach the end"). The phone only, pure, no I/O. Two things:
//   1. Parts. Sign-up is shown as up to three parts — "About you" (the tap questions), "Your papers" (uploads, their reads
//      and questions), "A few photos" (the business photos and the apps recording, put last by ui.ts flowCards). A part
//      never goes back: a tap question after the first paper is in "Your papers". Between two parts one short "part done"
//      screen. It is never a card: not in the trail, never saved, never an answer, never seen by evaluate or the server.
//   2. Pictures. Every kind of step gets its own scene and Moodeng pose (existing art only), so no two screens in a row
//      look the same. The switch-off table (pictures.ts INTAKE_PICTURES) is never changed: these apply only when on.
// src/test/intakeVariety.test.ts walks made-up borrowers' screens and fails on two in a row with the same scene and pose.
import { type BizPhoto, bizPhotoFor } from '@/lib/intake/business';
import { type CardDef, type CardId, type IntakeAnswers, type IntakeReads } from '@/lib/intake/cards';
import type { ExactKind } from '@/lib/intake/evidence';
import type { AskKind } from '@/lib/intake/followups';
import { INTAKE_PICTURES, type IntakePicture } from '@/lib/intake/pictures';
import { cardAfter, flowCards, inPhotoGroup } from '@/lib/intake/ui';

// ── Parts ───────────────────────────────────────────────────────────────────────────────────────────
export type PartId = 'about' | 'papers' | 'photos';
const PART_ORDER: readonly PartId[] = ['about', 'papers', 'photos'];
/** The business photo cards that count as "Photo i of N" (the permit photo and the cash notebook are not counted). */
const TYPE_PHOTO_CARDS: readonly CardId[] = ['biz0', 'biz1', 'biz2', 'biz3'];

// The GScore screenshot sits with the tap questions about GCash (it shows only for some answers there): it stays in
// "About you", so the number of parts can't change while they answer that part. "Your papers" starts at the proof.
const kindRank = (c: CardDef, answers: IntakeAnswers): number =>
   inPhotoGroup(c.id, answers) ? 2 : c.kind === 'upload' && c.id !== 'gscore' ? 1 : 0;
/** The part of every card in the list shown, in order (a part never goes back). */
export const partsOf = (list: readonly CardDef[], answers: IntakeAnswers): PartId[] => {
   let rank = 0;
   return list.map((c) => {
      rank = Math.max(rank, kindRank(c, answers));
      return PART_ORDER[rank];
   });
};

/** "Photo i of N": the business photos for their kind of business (no video, no permit, no cash notebook). */
export const typePhotos = (biztype: unknown): BizPhoto[] =>
   TYPE_PHOTO_CARDS.map((c) => bizPhotoFor(c, biztype)).filter((p): p is BizPhoto => Boolean(p && p.how !== 'video'));
/** "Photo 2 of 4" on a business photo card, or null (a video, the permit photo, the cash notebook). */
export const photoNumberOf = (card: CardId, biztype: unknown): { i: number; n: number } | null => {
   const photo = bizPhotoFor(card, biztype);
   if (!photo || photo.how === 'video' || !TYPE_PHOTO_CARDS.includes(card)) return null;
   const list = typePhotos(biztype);
   const i = list.findIndex((p) => p.id === photo.id);
   return i < 0 ? null : { i: i + 1, n: list.length };
};

export type PartDone = {
   /** How many parts are done (1 or 2). */
   done: number;
   /** The parts this person has, in order (2 or 3). */
   parts: PartId[];
   /** The part that starts next. */
   next: PartId;
   /** The photo part: how many business photos ("Next: 3 photos"), and whether it is a short video instead. */
   photos: number;
   video: boolean;
};

/**
 * The "part done" screen due when they leave `from` (just answered) for the next card, or null (same part, the end,
 * or the switch off). Worked out from the same order the cards are shown in.
 */
export const partDoneAfter = (from: CardId, answers: IntakeAnswers, reads: IntakeReads): PartDone | null => {
   if (reads.rules?.evidence !== true) return null;
   const next = cardAfter(from, answers, reads);
   if (!next) return null;
   const list = flowCards(answers, reads);
   const parts = partsOf(list, answers);
   const i = list.findIndex((c) => c.id === from);
   const j = list.findIndex((c) => c.id === next);
   if (i < 0 || j < 0 || PART_ORDER.indexOf(parts[j]) <= PART_ORDER.indexOf(parts[i])) return null;
   const present = PART_ORDER.filter((p) => parts.includes(p));
   const typeCards = list.filter((c) => TYPE_PHOTO_CARDS.includes(c.id));
   return {
      done: present.indexOf(parts[i]) + 1,
      parts: present,
      next: parts[j],
      photos: typeCards.length ? typePhotos(answers.biztype).length : 0,
      video: typeCards.some((c) => bizPhotoFor(c.id, answers.biztype)?.how === 'video')
   };
};

// ── Pictures (switch on) ────────────────────────────────────────────────────────────────────────────
const p = (scene: IntakePicture['scene'], pose: string): IntakePicture => ({ scene, pose });

/** The cards whose picture changes with the switch on; every other card keeps its INTAKE_PICTURES one. */
export const VARIETY_PICTURES: Partial<Record<CardId, IntakePicture>> = {
   // "About you": the tap questions move between places too, not only poses.
   payday: p('lantern', 'h-calendar'),
   worktime: p('home', 'h-clock'),
   sales: p('home', 'h-grow'),
   side: p('hill', 'h-grow'),
   lands: p('bay', 'h-piggy'),
   gscore: p('steps', 'h-camera'),
   mismatch2: p('home', 'h-think'),
   g2: p('bay', 'h-think'),
   biztype: p('lantern', 'h-job'),
   permit: p('home', 'h-paper'),
   bizq0: p('earn', 'h-income'),
   bizq1: p('earn', 'h-think'),
   bizp: p('lantern', 'h-paper'),
   bizc: p('steps', 'h-note'),
   apps: p('bay', 'h-apps')
};

/**
 * The business photos, by the table's photo id (src/lib/intake/business.ts stays mirrored with the server: the pictures
 * live here, on the phone only). A kind of business's photos never repeat one another one after the other.
 */
export const BIZ_PHOTO_PICTURES: Record<string, IntakePicture> = {
   menu: p('earn', 'h-list'),
   kitchen: p('home', 'h-camera'),
   food: p('lantern', 'h-heart'),
   receipt: p('steps', 'h-paper'),
   shelves: p('earn', 'h-list'),
   utang: p('home', 'h-note'),
   stall: p('earn', 'h-camera'),
   ticket: p('steps', 'h-paper'),
   dashboard: p('bay', 'h-phone'),
   orders: p('home', 'h-list'),
   stock: p('earn', 'h-camera'),
   earnings: p('steps', 'h-phone'),
   vehicle: p('earn', 'h-camera'),
   licence: p('home', 'h-paper'),
   workarea: p('home', 'h-camera'),
   tools: p('earn', 'h-job'),
   prices: p('lantern', 'h-list'),
   messages: p('bay', 'h-phone'),
   land: p('hill', 'h-camera'),
   buyer_receipt: p('steps', 'h-paper'),
   video: p('earn', 'h-camera')
};

/** A step inside one card: the read recap, the other payslip half, the GScore and apps fallbacks. */
export type ScreenSub = 'seen' | 'half' | 'photo' | 'call' | 'shots';
const SUB_PICTURES: Record<string, IntakePicture> = {
   'proof:seen': p('home', 'h-read'),
   'proof:half': p('lantern', 'h-paper'),
   'gscore:photo': p('home', 'h-listen'),
   'gscore:call': p('lantern', 'h-calm'),
   'apps:shots': p('bay', 'h-camera'),
   'apps:call': p('lantern', 'h-calm')
};
/** The "part done" screens; the last one is never shown (what follows sign-up is unchanged). */
export const PART_PICTURES: Record<number, IntakePicture> = { 1: p('fiesta', 'h-clap'), 2: p('fiesta', 'h-thanks') };

/** One card's picture with the switch on (sub = the step on screen inside the card, if any). */
export const varietyPicture = (
   card: CardId,
   opts: { sub?: ScreenSub | null; biztype?: unknown; exact?: ExactKind | null } = {}
): IntakePicture => {
   if (opts.sub && SUB_PICTURES[`${card}:${opts.sub}`]) return SUB_PICTURES[`${card}:${opts.sub}`];
   const photo = bizPhotoFor(card, opts.biztype);
   if (photo && (TYPE_PHOTO_CARDS as readonly string[]).includes(card) && BIZ_PHOTO_PICTURES[photo.id]) return BIZ_PHOTO_PICTURES[photo.id];
   // The exact-action proof card shows the app's steps: her phone; a payslip keeps the paper.
   if (card === 'proof' && opts.exact && opts.exact !== 'payslip') return p('steps', 'h-phone');
   return VARIETY_PICTURES[card] ?? INTAKE_PICTURES[card];
};

/** The read-then-ask questions: an evening thinking scene, the pose by the kind of question (first that differs). */
const ASK_POSES: Record<AskKind, readonly string[]> = {
   sender: ['h-think', 'h-listen', 'h-calm'],
   cash_in: ['h-income', 'h-piggy', 'h-think'],
   deduct: ['h-piggy', 'h-note', 'h-think'],
   lump: ['h-note', 'h-piggy', 'h-think']
};
const same = (a: IntakePicture | null | undefined, b: IntakePicture | null | undefined) =>
   Boolean(a && b && a.scene === b.scene && a.pose === b.pose);
/**
 * The pictures of a run of follow-up questions: never the same as the screen before (`before`), the question before, or
 * — for the last one — the screen after (`after`).
 */
export const askPictures = (kinds: readonly AskKind[], before: IntakePicture | null, after: IntakePicture | null): IntakePicture[] => {
   const out: IntakePicture[] = [];
   kinds.forEach((k, i) => {
      const prev = i === 0 ? before : out[i - 1];
      const last = i === kinds.length - 1;
      const pick = ASK_POSES[k].map((pose) => p('dusk', pose)).find((c) => !same(c, prev) && !(last && same(c, after)));
      out.push(pick ?? p('dusk', 'h-calm'));
   });
   return out;
};
