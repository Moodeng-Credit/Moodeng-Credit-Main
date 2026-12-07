// "Your approval chances" meter (proof required at registration, 2026-12-01). Pure (src/test/proofMeter.test.ts).
//
// HONEST BY RULE: it is built only from facts the server's decision really uses, and never shows a number.
//   ZONE (what decides): readable proof is required to send the application at all (the submit gate,
//     migration 20261202070000_proof_required.sql), so
//       - no readable proof yet (nothing, a wrong document, a skip, a Messenger photo still being read) → LOW,
//         always: without proof an approval is impossible;
//       - readable proof (an income document read readable, or a 30-day history with days counted)    → OK;
//       - a history that covers the whole window (≥ min days, the statement's "complete")              → GOOD.
//   A MISS STILL OPEN (the last thing was a skip, a wrong document or a silent video, not yet made good): one
//     zone lower (good → okay, okay → low) until it is put right, so "went down" always shows on the bar.
//   PLACE INSIDE THE ZONE (how far along): each answered income card moves it up a little; each skip,
//     wrong document or "I don't have one" moves it down a step. It never leaves its zone that way.
//     EVIDENCE cards (switch evidence_signup only; off = the fields are absent and the maths is exactly as above):
//     job start, where pay lands and GCredit answered, a GScore screen read, and "Here is what I see" → OK each move
//     it up one answer step; a GScore left for the call ("I can't", or 3 reads that were not a GScore screen) and an
//     open "This is wrong" move it down half a step. Counted per card, never per tap; never a zone change, never a
//     miss still open.
import type { IntakeAnswers, IntakeReads } from '@/lib/intake/cards';

export type MeterZone = 'low' | 'ok' | 'good';
export type MeterFacts = {
   /** Income cards answered so far. */
   answered: number;
   /** Readable proof seen (an income document, or a history with days counted). */
   proof: boolean;
   /** Days of the last 30 the history covers (0 = none read). */
   days: number;
   /** The statement's "complete" threshold (my_statement_state min_days). */
   minDays: number;
   /** Skips of the proof ("Can't add a file", "I don't have one", "I can't do this"). */
   skips: number;
   /** Wrong documents sent (read as not a list of money in and out / not proof). */
   wrong: number;
   /** The last thing was a miss not yet put right (a required answer still missing): one zone lower. */
   pending?: boolean;
   /** EVIDENCE (switch on only; absent = off): evidence cards that move it up one answer step each (evidenceMeterOf). */
   evidenceUp?: number;
   /** EVIDENCE (switch on only; absent = off): evidence cards that move it down half an answer step each. */
   evidenceDown?: number;
};
/** 'less': an evidence card moved it down a little (not a miss: no zone change). */
export type MeterEvent = 'skip' | 'wrong' | 'silent' | 'proof' | 'answer' | 'less' | null;

const ZONES: Record<MeterZone, [number, number]> = { low: [0.04, 0.32], ok: [0.36, 0.64], good: [0.68, 0.98] };
const ANSWER_STEP = 0.06;
const MISS_STEP = 0.22;
/** EVIDENCE: a GScore left for the call, an open "This is wrong": clearly smaller than a miss. */
const EVIDENCE_DOWN_STEP = ANSWER_STEP / 2;

export const meterZone = (f: MeterFacts): MeterZone => {
   const proof = f.proof || f.days > 0;
   const zone: MeterZone = !proof ? 'low' : f.days >= f.minDays ? 'good' : 'ok';
   if (!f.pending) return zone;
   return zone === 'good' ? 'ok' : 'low';
};
/** The last meter event was a miss (not yet put right by readable proof or a heard answer). Pure. */
export const isMiss = (e: MeterEvent | undefined) => e === 'skip' || e === 'wrong' || e === 'silent';

/** 0..1, for the bar's width only (never shown as a number). Pure. */
export const meterFill = (f: MeterFacts): number => {
   const [lo, hi] = ZONES[meterZone(f)];
   // EVIDENCE: absent → + 0 and - 0, so the switch off is today's number exactly.
   const up = (f.evidenceUp ?? 0) * ANSWER_STEP;
   const down = (f.evidenceDown ?? 0) * EVIDENCE_DOWN_STEP;
   const along = Math.min(1, 0.35 + Math.min(f.answered, 10) * ANSWER_STEP + up) - (f.skips + f.wrong) * MISS_STEP - down;
   return Math.round((lo + Math.max(0, Math.min(1, along)) * (hi - lo)) * 1000) / 1000;
};

/** Facts → zone, fill, and whether the last change was down or up. Pure. */
export const meterOf = (f: MeterFacts, before?: MeterFacts | null) => {
   const fill = meterFill(f);
   const prev = before ? meterFill(before) : null;
   return { zone: meterZone(f), fill, move: prev === null || prev === fill ? null : fill < prev ? ('down' as const) : ('up' as const) };
};

export const NO_FACTS: MeterFacts = { answered: 0, proof: false, days: 0, minDays: 28, skips: 0, wrong: 0 };

/** Readable proof among the income cards' reads (the server's prescreen_proof rule, app side). Pure. */
export const readsHaveProof = (reads: IntakeReads) =>
   (['proof', 'extra'] as const).some((k) => reads[k]?.readable === true && reads[k]?.doc_type !== 'other') ||
   (reads.gcash?.readable === true && (reads.gcash?.statement === true || /history|statement/.test(String(reads.gcash?.doc_type ?? ''))));

// ── EVIDENCE sign-up cards (switch evidence_signup) ────────────────────────────────────────────────
/** "Here is what I see" on the proof card: not answered yet, OK, or "This is wrong" (open until they send again). */
export type SeenAnswer = 'none' | 'ok' | 'wrong';
/**
 * What the evidence cards add to the meter: cards answered, not taps (changing an answer adds nothing). Up: job start,
 * where pay lands, GCredit, a GScore screen read, "Here is what I see" → OK. Down (half a step): a GScore left for the
 * call ("cant" after 3 reads, "call" after "I can't"), an open "This is wrong". Pure.
 */
export const evidenceMeterOf = (answers: IntakeAnswers, seen: SeenAnswer = 'none'): Required<Pick<MeterFacts, 'evidenceUp' | 'evidenceDown'>> => {
   const gscore = answers.gscore?.status;
   const taps = (['jobstart', 'lands', 'gcredit'] as const).filter((k) => typeof answers[k] === 'string').length;
   return {
      evidenceUp: taps + (gscore === 'read' ? 1 : 0) + (seen === 'ok' ? 1 : 0),
      evidenceDown: (gscore === 'cant' || gscore === 'call' ? 1 : 0) + (seen === 'wrong' ? 1 : 0)
   };
};
