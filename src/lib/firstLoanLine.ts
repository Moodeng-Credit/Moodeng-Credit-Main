// The small loan line on the two sign-up screens where people used to stop (Connect Messenger, the first record screen):
// what a first loan usually is, before they are asked to do anything. The numbers live in dealCopy.ts (FIRST_LOAN),
// the full card with the fee and the signing comes later (FirstLoanDeal). Shown only when the server says this
// person never had a loan (first_loan_agreement_state, read only).
import { useCallback, useEffect, useRef, useState } from 'react';

/** What the line needs from the server's answer. undefined = not known yet, null = nothing to show. */
export type LoanLineDeal = { rate: number | null };
export type LoanLineAnswer = LoanLineDeal | null | undefined;

/** none = no line and no room kept · hold = room kept, nothing shown · show = the line. */
export type LoanLineView = 'none' | 'hold' | 'show';

/** The made-up rate the dev previews use. */
export const SAMPLE_RATE = 58.5;

/** Connect Messenger shows it at sign-up only: not after a missed call, not when the call comes first. Pure. */
export const signupLoanDeal = (
   who: { context: 'loan' | 'kyc'; missedCall: boolean; callFirst: boolean },
   deal: LoanLineAnswer
): LoanLineAnswer => (who.context === 'kyc' && !who.missedCall && !who.callFirst ? deal : null);

/**
 * Pure. `roomKept` is decided once, when the screen is first drawn: the answer was there, or still on its way.
 * A late answer then fills the room that was kept; a slow or failed one leaves it empty. Nothing below ever moves.
 */
export const loanLineView = (roomKept: boolean, deal: LoanLineAnswer): LoanLineView => (!roomKept ? 'none' : deal ? 'show' : 'hold');

/** Is room kept for the line? Pure: only a known "nothing to show" keeps none. */
export const keepsLoanLineRoom = (dealAtFirst: LoanLineAnswer): boolean => dealAtFirst !== null;

export function useLoanLineView(deal: LoanLineAnswer): LoanLineView {
   // Decided once, when the screen is first drawn.
   const roomKept = useRef<boolean | null>(null);
   if (roomKept.current === null) roomKept.current = keepsLoanLineRoom(deal);
   return loanLineView(roomKept.current, deal);
}

/** How long the screen waits for the answer before it is drawn without it. Most answers are back well before. */
export const LOAN_LINE_WAIT_MS = 700;

/**
 * True when the screen may be drawn: the answer is back (yes or no), or the short wait is over. A quick "no" then
 * draws the usual full screen with no empty room; only an answer slower than the wait leaves room to fill.
 */
export function useLoanAnswerSoon(asked: boolean, answer: LoanLineAnswer, waitMs: number = LOAN_LINE_WAIT_MS): boolean {
   const [waited, setWaited] = useState(false);
   useEffect(() => {
      if (!asked) return;
      const timer = window.setTimeout(() => setWaited(true), waitMs);
      return () => window.clearTimeout(timer);
   }, [asked, waitMs]);
   return !asked || answer !== undefined || waited;
}

/**
 * Counts "this screen was seen" once, when the answer is settled, so what it says about the amount is final.
 * Tapping or leaving first counts it right then: call the returned function. It runs one tick late on purpose,
 * after the page's own "which screen" count, so the two arrive in the order people see them.
 */
export function useSeenOnce(on: boolean, settled: boolean, send: () => void): () => void {
   const live = useRef({ on, send, sent: false });
   useEffect(() => {
      live.current.on = on;
      live.current.send = send;
   });
   const countNow = useCallback(() => {
      const now = live.current;
      if (!now.on || now.sent) return;
      now.sent = true;
      now.send();
   }, []);
   useEffect(() => {
      if (!on || !settled) return;
      const timer = window.setTimeout(countNow, 0);
      return () => window.clearTimeout(timer);
   }, [on, settled, countNow]);
   useEffect(() => {
      if (!on) return;
      window.addEventListener('pagehide', countNow);
      return () => window.removeEventListener('pagehide', countNow);
   }, [on, countNow]);
   return countNow;
}

/** Dev previews: ?amount=0 hides it, ?amount=wait keeps the empty room, ?amount=norate shows no pesos. */
export const previewLoanDeal = (param: string | null): LoanLineAnswer =>
   param === '0' ? null : param === 'wait' ? undefined : { rate: param === 'norate' ? null : SAMPLE_RATE };
