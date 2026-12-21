// What a borrower sent back after their call (asked-for proof on the link, proof of income on the page or
// Messenger), and which of it this browser hasn't looked at yet. Shared by the calls list badge and the
// call sheet's "Since the call" card.

/** A little before the booked start, so proof sent while the call was running counts too. */
export const SENT_BACK_LEAD_MS = 60 * 60 * 1000;
/** No call time (opened from a link, rejected list): the last few days instead. */
export const SENT_BACK_FALLBACK_MS = 3 * 24 * 60 * 60 * 1000;

/** Where "since the call" starts (ms), and whether it is the no-call-time fallback. */
export function sentBackWindowStart(callStartsAt: string | null, now: number): { start: number; fallback: boolean } {
   const call = callStartsAt ? Date.parse(callStartsAt) : NaN;
   if (Number.isNaN(call)) return { start: now - SENT_BACK_FALLBACK_MS, fallback: true };
   return { start: call - SENT_BACK_LEAD_MS, fallback: false };
}

export interface SentBackEvent {
   userId: string;
   /** When it reached us (link sent back, or proof of income sent). */
   at: string;
}

export interface SentBackSummary {
   /** Everything sent since the call. */
   total: number;
   /** Of those, sent after this browser last opened their call sheet. */
   unseen: number;
   latestAt: string;
}

/** Per person: what came in since their window start, and how much is newer than when their sheet was last opened. */
export function summarizeSentBack(
   events: SentBackEvent[],
   windowStart: Map<string, number>,
   seenAt: (userId: string) => number
): Map<string, SentBackSummary> {
   const out = new Map<string, SentBackSummary>();
   for (const e of events) {
      const start = windowStart.get(e.userId);
      const at = Date.parse(e.at);
      if (start === undefined || Number.isNaN(at) || at < start) continue;
      const prev = out.get(e.userId) ?? { total: 0, unseen: 0, latestAt: e.at };
      out.set(e.userId, {
         total: prev.total + 1,
         unseen: prev.unseen + (at > seenAt(e.userId) ? 1 : 0),
         latestAt: Date.parse(prev.latestAt) >= at ? prev.latestAt : e.at
      });
   }
   return out;
}

const SEEN_KEY = 'moodeng.callSheetSeen.';

/** When this browser last opened their call sheet (0 = never). */
export function readSheetSeen(userId: string): number {
   try {
      const v = Number(window.localStorage.getItem(SEEN_KEY + userId));
      return Number.isFinite(v) ? v : 0;
   } catch {
      return 0;
   }
}

export function markSheetSeen(userId: string, at = Date.now()): void {
   try {
      window.localStorage.setItem(SEEN_KEY + userId, String(at));
   } catch {
      // Private mode: the badge just stays on.
   }
}
