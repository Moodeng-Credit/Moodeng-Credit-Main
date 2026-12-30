import type { NextStepCard, NextStepKey, NextStepStage } from '@/lib/nextStepModel';

// The little race track on the home screen (George, 2026-12-29): the whole way to a first loan on one line, and Moodeng
// at the stop where this person really is. It reads the same answer as the "next step" card under it, so the two can
// never disagree. The pure part: which stop, how she rests there, and how she gets there. The picture:
// @/components/track/ApplicationTrack.
//
// What it may never do: show a percent or a tick, move while it is our turn, run backwards, or say anything about
// someone the card has no words for (then there is no track and no empty room either).

export const TRACK_STOPS = ['messenger', 'interview', 'check', 'call', 'loan'] as const;
export type TrackStop = (typeof TRACK_STOPS)[number];

/** Where she is: -1 = the start line, before the first stop; 0 to 4 = TRACK_STOPS. */
export type TrackPlace = -1 | 0 | 1 | 2 | 3 | 4;
/** go = their move: she stands ready. wait = nothing for them to do now: she sits. */
export type TrackRest = 'go' | 'wait';
export type TrackState = {
   stop: TrackPlace;
   rest: TrackRest;
   /** We are working on it (not only waiting for the time of their call). */
   ours: boolean;
};

const STAGE_STOP: Record<NextStepStage, TrackPlace | null> = {
   signup: -1,
   contact: 0,
   interview_start: 1,
   interview_open: 1,
   grading: 2,
   decision: 2,
   asked: 2,
   book_call: 3,
   call: 3,
   form: 4,
   papers: 4,
   team_check: 4,
   board: null,
   active: null,
   closed: null
};

/**
 * The stop a step belongs to. 'stage' = we asked them something (or they can't get it): she stays where she is, never a
 * step back. null = no track: closed, asked after a no, or a request on the board, which has a picture of its own.
 */
const STEP_STOP: Record<NextStepKey, TrackPlace | 'stage' | null> = {
   finish_signup: -1,
   connect: 0,
   start_interview: 1,
   finish_interview: 1,
   reading: 2,
   answer: 'stage',
   answer_chat: 'stage',
   answer_again: null,
   answers_in: 2,
   book_call: 3,
   rebook_call: 3,
   call_released: 3,
   call_again: 3,
   call_booked: 3,
   call_done: 3,
   call_over: 3,
   request: 4,
   request_ended: 4,
   finish_request: 4,
   send_papers: 4,
   papers_check: 4,
   cannot_get: 'stage',
   team_check: 4,
   on_board: null,
   closed: null
};

/** They can be invited to a call from the loan form too: a call step counts as the call there. */
const CALL_STAGES: ReadonlySet<NextStepStage> = new Set<NextStepStage>(['book_call', 'call', 'form']);

/**
 * The track for the card that is on the home screen, or null = no track.
 * `verified`: they have a limit already, and the track is the way to a first loan. Pure.
 */
export function trackState(card: NextStepCard | null, opts: { verified?: boolean } = {}): TrackState | null {
   if (!card || opts.verified) return null;
   const at = STAGE_STOP[card.stage];
   const wanted = STEP_STOP[card.step];
   if (at === null || wanted === null) return null;
   let stop: TrackPlace;
   if (wanted === 'stage') {
      if (at < 2) return null;
      stop = at;
   } else if (wanted === 3 ? CALL_STAGES.has(card.stage) : wanted === at) stop = wanted;
   // The stage and the step say two different things: rather nothing than a wrong place.
   else return null;
   if (card.turn === 'you') {
      // Their call is booked and has not started: nothing to do now but wait for it.
      const waitsForCall = card.step === 'call_booked' && !card.callNow;
      return { stop, rest: waitsForCall ? 'wait' : 'go', ours: false };
   }
   return card.turn === 'us' ? { stop, rest: 'wait', ours: true } : null;
}

export type TrackSeen = { stop: TrackPlace; rest: TrackRest };
/** run = forward to a new stop. place = simply there (also when the new stop is behind the old one). */
export type TrackMove = 'run' | 'place';

/** How she gets to her place, from what this phone showed last. Pure. */
export const trackMove = (seen: TrackSeen | null, now: TrackSeen): TrackMove => (seen && now.stop > seen.stop ? 'run' : 'place');

/** How long the run takes: a little longer for each stop, never long. Pure. */
export const trackRunMs = (from: TrackPlace, to: TrackPlace): number => Math.min(1700, 600 + 350 * Math.max(0, to - from));

/** Middle of a stop on the line, in percent of its width. The start line is at the left edge. Pure. */
export const trackAt = (stop: TrackPlace): number => (stop < 0 ? 4 : 10 + stop * 20);

const keyOf = (userId: string) => `moodeng:track:${userId}`;

/** What this phone showed this person last, or null (first look, storage blocked, or a broken value). */
export function readTrackSeen(userId: string | null | undefined): TrackSeen | null {
   if (!userId) return null;
   try {
      const raw = JSON.parse(window.localStorage.getItem(keyOf(userId)) ?? 'null') as { stop?: unknown; rest?: unknown } | null;
      const stop = raw?.stop;
      if (typeof stop !== 'number' || !Number.isInteger(stop) || stop < -1 || stop > 4) return null;
      return { stop: stop as TrackPlace, rest: raw?.rest === 'wait' ? 'wait' : 'go' };
   } catch {
      return null;
   }
}

export function writeTrackSeen(userId: string | null | undefined, seen: TrackSeen): void {
   if (!userId) return;
   try {
      window.localStorage.setItem(keyOf(userId), JSON.stringify({ stop: seen.stop, rest: seen.rest }));
   } catch {
      // Storage blocked: she is simply at her place next time too.
   }
}
