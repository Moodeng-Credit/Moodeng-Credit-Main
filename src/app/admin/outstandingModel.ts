// Pure rules for the two "what's still open" admin tabs (George 2026-12-03: "too hard to figure it out all via
// the pre-screening Telegram"):
//  • Waiting to book — ✅ good fit on pre-screening, not approved or rejected yet, no call on the calendar.
//  • Repaid → next loan — approved borrowers who paid back and have nothing out right now: asked again,
//    a limit spin still waiting, or free to borrow and haven't asked.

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
   messenger: boolean;
   whatsapp: boolean;
   username: string | null;
};

export type BookingRow = BookingScreen & {
   stage: 'not_booked' | 'booked' | 'no_account';
   callStartsAt: string | null;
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
      // A call time in the past with no decision = the call happened or was missed; Call approvals has those.
      if (u?.callStartsAt && !future) continue;
      rows.push({
         ...s,
         stage: !u ? 'no_account' : booked ? 'booked' : 'not_booked',
         callStartsAt: u?.callStartsAt ?? null,
         messenger: !!u?.messenger,
         whatsapp: !!u?.whatsapp,
         username: u?.username ?? null,
         waitingDays: Math.max(0, Math.floor((now - Date.parse(s.decidedAt ?? s.createdAt)) / DAY))
      });
   }
   const order = { not_booked: 0, no_account: 1, booked: 2 } as const;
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

export type NextStage = 'asked' | 'spin' | 'ready';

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
   read: { verdict: string; reasons: string | null } | null;
   daysSinceRepaid: number | null;
};

const isOut = (l: NextLoan) => l.loanStatus === 'Lent' && l.repaymentStatus !== 'Paid' && !l.refundedAt;

/** Approved borrowers with at least one repaid loan and nothing out right now. Asked first, then spins, then the rest. */
export function nextLoanRows(users: NextUser[], loans: NextLoan[], spins: NextSpin[], reads: NextRead[], now: number): NextRow[] {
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
      rows.push({
         userId: u.id,
         name: u.name,
         username: u.username,
         market: u.market,
         stage: ask ? 'asked' : spin ? 'spin' : 'ready',
         limit: u.cs,
         paused: u.paused,
         blocked: !!u.accountStatus && u.accountStatus !== 'active',
         repaidCount: repaid.length,
         lastAmount: last.amount,
         lastRepaidAt,
         asked: ask ? { loanId: ask.id, amount: ask.amount, at: ask.createdAt } : null,
         spin: spin ? { unlocksAt: spin.unlocksAt, heldReason: spin.heldReason } : null,
         read: read ? { verdict: read.verdict, reasons: read.reasons } : null,
         daysSinceRepaid: lastRepaidAt ? Math.max(0, Math.floor((now - Date.parse(lastRepaidAt)) / DAY)) : null
      });
   }
   const order: Record<NextStage, number> = { asked: 0, spin: 1, ready: 2 };
   return rows.sort(
      (a, b) =>
         order[a.stage] - order[b.stage] ||
         (a.stage === 'asked'
            ? Date.parse(a.asked?.at ?? '') - Date.parse(b.asked?.at ?? '')
            : Date.parse(b.lastRepaidAt ?? '') - Date.parse(a.lastRepaidAt ?? ''))
   );
}
