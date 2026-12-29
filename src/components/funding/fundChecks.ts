import { type FundingLink, getLoanCapStatus, getLoanFundingLinks, getLoanRiskVerdict, type LoanCapStatus, type RiskVerdict } from '@/lib/loanNotes/api';

// The three looks the Fund window waits for: the risk check, other accounts, the cap. They are asked for when the team opens
// a request's details, so they are ready (and the server is awake) by the time "Send Your Help" is pressed. George,
// 2026-12-29: "it works but it's slow". It was 18 seconds.

export interface FundChecks {
   risk: Promise<RiskVerdict | null>;
   links: Promise<FundingLink[]>;
   cap: Promise<LoanCapStatus>;
}

/** An early answer older than this is asked again when the window opens. */
export const EARLY_OK_MS = 2 * 60_000;

const ask = (loanId: string): FundChecks => ({
   risk: getLoanRiskVerdict(loanId, { quick: true }),
   links: getLoanFundingLinks(loanId),
   cap: getLoanCapStatus(loanId)
});

let early: { loanId: string; at: number; checks: FundChecks } | null = null;

/** Ask now, for a window that is about to be opened. */
export const startFundChecks = (loanId: string, now = Date.now()): void => {
   if (early?.loanId === loanId && now - early.at < EARLY_OK_MS) return;
   const checks = ask(loanId);
   early = { loanId, at: now, checks };
   // A failed one is asked again by the window, which is where a failure is shown.
   for (const one of Object.values(checks)) one.catch(() => undefined);
};

/** The checks for the window that opens now. An early answer is used once: the next opening asks again. */
export const takeFundChecks = (loanId: string, now = Date.now()): FundChecks => {
   const mine = early?.loanId === loanId && now - early.at < EARLY_OK_MS ? early.checks : null;
   early = null;
   if (!mine) return ask(loanId);
   return {
      risk: mine.risk.catch(() => getLoanRiskVerdict(loanId, { quick: true })),
      links: mine.links.catch(() => getLoanFundingLinks(loanId)),
      cap: mine.cap.catch(() => getLoanCapStatus(loanId))
   };
};
