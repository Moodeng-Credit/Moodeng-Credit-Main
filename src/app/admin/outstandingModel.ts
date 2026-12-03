// Pure rules for the two "what's still open" admin tabs (George 2026-12-03: "too hard to figure it out all via
// the pre-screening Telegram"):
//  • Waiting to book — ✅ good fit on pre-screening, not approved or rejected yet, no call on the calendar.
//  • Repaid → next loan — approved borrowers who paid back and have nothing out right now: asked again,
//    started a request and didn't send it, a limit spin or limit raise still waiting, or free to borrow.

const DAY = 86_400_000;

export type BookingScreen = {
   id: string;
   name: string;
   score: number | null;
   userId: string | null;
   decidedAt: string | null;
   decidedBy: string | null;
   createdAt: string;
   bookNudges: number;
   bookNudgedAt: string | null;
};

export type BookingUser = {
   id: string;
   loanAccessStatus: string | null;
   callStartsAt: string | null;
   bookingUid: string | null;
   /** users.video_call_outcome, e.g. 'no_show'. */
   callOutcome: string | null;
   messenger: boolean;
   whatsapp: boolean;
   username: string | null;
};

export type BookingRow = BookingScreen & {
   stage: 'not_booked' | 'call_passed' | 'booked' | 'no_account';
   callStartsAt: string | null;
   callOutcome: string | null;
   messenger: boolean;
   whatsapp: boolean;
   username: string | null;
   waitingDays: number;
};

/** One row per person (their newest ✅), sorted longest-waiting first; booked calls last. */
export function bookingRows(screens: BookingScreen[], users: BookingUser[], now: number): BookingRow[] {
   const userOf = new Map(users.map((u) => [u.id, u]));
   const newest = new Map<string, BookingScreen>();
   for (const s of screens) {
      const key = s.userId ?? `screen:${s.id}`;
      const prev = newest.get(key);
      if (!prev || Date.parse(s.createdAt) > Date.parse(prev.createdAt)) newest.set(key, s);
   }
   const rows: BookingRow[] = [];
   for (const s of newest.values()) {
      const u = s.userId ? userOf.get(s.userId) : undefined;
      if (s.userId && !u) continue;
      if (u && (u.loanAccessStatus === 'approved' || u.loanAccessStatus === 'rejected')) continue;
      const future = !!u?.callStartsAt && Date.parse(u.callStartsAt) > now;
      const booked = future || (!!u?.bookingUid && !u.callStartsAt);
      // A call time in the past and still no approve/reject: missed it (needs to rebook) or waiting for a decision.
      const passed = !!u?.callStartsAt && !future;
      rows.push({
         ...s,
         stage: !u ? 'no_account' : passed ? 'call_passed' : booked ? 'booked' : 'not_booked',
         callStartsAt: u?.callStartsAt ?? null,
         callOutcome: u?.callOutcome ?? null,
         messenger: !!u?.messenger,
         whatsapp: !!u?.whatsapp,
         username: u?.username ?? null,
         waitingDays: Math.max(0, Math.floor((now - Date.parse(s.decidedAt ?? s.createdAt)) / DAY))
      });
   }
   const order = { not_booked: 0, call_passed: 1, no_account: 2, booked: 3 } as const;
   return rows.sort(
      (a, b) =>
         order[a.stage] - order[b.stage] ||
         (a.stage === 'booked'
            ? Date.parse(a.callStartsAt ?? '') - Date.parse(b.callStartsAt ?? '')
            : Date.parse(a.decidedAt ?? a.createdAt) - Date.parse(b.decidedAt ?? b.createdAt))
   );
}

export type NextLoan = {
   id: string;
   userId: string;
   amount: number;
   loanStatus: string;
   repaymentStatus: string | null;
   repaidAt: string | null;
   createdAt: string;
   refundedAt: string | null;
};

export type NextUser = {
   id: string;
   name: string;
   username: string | null;
   cs: number | null;
   paused: boolean;
   accountStatus: string | null;
   market: string | null;
};

export type NextSpin = { userId: string; unlocksAt: string | null; heldReason: string | null; appliedAt: string | null };
export type NextRead = { userId: string; verdict: string; createdAt: string; reasons: string | null };

export type NextDraft = { userId: string; amount: number | null; updatedAt: string };
export type NextClaim = { userId: string; amount: number | null; earnedAt: string };

export type NextStage = 'asked' | 'draft' | 'spin' | 'claim' | 'ready';

export type NextRow = {
   userId: string;
   name: string;
   username: string | null;
   market: string | null;
   stage: NextStage;
   limit: number | null;
   paused: boolean;
   blocked: boolean;
   repaidCount: number;
   lastAmount: number | null;
   lastRepaidAt: string | null;
   asked: { loanId: string; amount: number; at: string } | null;
   spin: { unlocksAt: string | null; heldReason: string | null } | null;
   /** Started a loan request on the app and didn't send it. */
   draft: { amount: number | null; at: string } | null;
   /** A limit raise they earned and haven't claimed yet. */
   claim: { amount: number | null; at: string } | null;
   read: { verdict: string; reasons: string | null } | null;
   daysSinceRepaid: number | null;
};

const isOut = (l: NextLoan) => l.loanStatus === 'Lent' && l.repaymentStatus !== 'Paid' && !l.refundedAt;

/** Approved borrowers with at least one repaid loan and nothing out right now. Asked first, then spins, then the rest. */
export function nextLoanRows(
   users: NextUser[],
   loans: NextLoan[],
   spins: NextSpin[],
   reads: NextRead[],
   now: number,
   drafts: NextDraft[] = [],
   claims: NextClaim[] = []
): NextRow[] {
   const byUser = new Map<string, NextLoan[]>();
   for (const l of loans) byUser.set(l.userId, [...(byUser.get(l.userId) ?? []), l]);
   const rows: NextRow[] = [];
   for (const u of users) {
      const mine = byUser.get(u.id) ?? [];
      const repaid = mine.filter((l) => l.repaymentStatus === 'Paid' && !l.refundedAt);
      if (!repaid.length || mine.some(isOut)) continue;
      const last = repaid.reduce((a, b) => (Date.parse(b.repaidAt ?? b.createdAt) > Date.parse(a.repaidAt ?? a.createdAt) ? b : a));
      const ask = mine
         .filter((l) => l.loanStatus === 'Requested' && !l.refundedAt)
         .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
      const spin = spins.find((s) => s.userId === u.id && !s.appliedAt) ?? null;
      const read = reads.filter((r) => r.userId === u.id).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
      const lastRepaidAt = last.repaidAt ?? null;
      const draft = drafts.filter((d) => d.userId === u.id).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
      const claim = claims.filter((c) => c.userId === u.id).sort((a, b) => Date.parse(b.earnedAt) - Date.parse(a.earnedAt))[0];
      rows.push({
         userId: u.id,
         name: u.name,
         username: u.username,
         market: u.market,
         stage: ask ? 'asked' : draft ? 'draft' : spin ? 'spin' : claim ? 'claim' : 'ready',
         limit: u.cs,
         paused: u.paused,
         blocked: !!u.accountStatus && u.accountStatus !== 'active',
         repaidCount: repaid.length,
         lastAmount: last.amount,
         lastRepaidAt,
         asked: ask ? { loanId: ask.id, amount: ask.amount, at: ask.createdAt } : null,
         spin: spin ? { unlocksAt: spin.unlocksAt, heldReason: spin.heldReason } : null,
         draft: draft ? { amount: draft.amount, at: draft.updatedAt } : null,
         claim: claim ? { amount: claim.amount, at: claim.earnedAt } : null,
         read: read ? { verdict: read.verdict, reasons: read.reasons } : null,
         daysSinceRepaid: lastRepaidAt ? Math.max(0, Math.floor((now - Date.parse(lastRepaidAt)) / DAY)) : null
      });
   }
   const order: Record<NextStage, number> = { asked: 0, draft: 1, spin: 2, claim: 3, ready: 4 };
   return rows.sort(
      (a, b) =>
         order[a.stage] - order[b.stage] ||
         (a.stage === 'asked'
            ? Date.parse(a.asked?.at ?? '') - Date.parse(b.asked?.at ?? '')
            : Date.parse(b.lastRepaidAt ?? '') - Date.parse(a.lastRepaidAt ?? ''))
   );
}
