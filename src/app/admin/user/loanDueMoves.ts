// "Move my due date" on the person page: under a loan's due day, one line per move the borrower made themselves
// ("Due date moved by the borrower: +5 days · pay is late · 20 Dec · move 1 of 2"). Read from loan_due_moves through
// admin_loan_due_moves (admins only; migration 20261220210000). Nothing is read for anyone else; [] when none.
// "Paid extension" (migration 20261221220000): the same list also carries each paid week / month (paid: true, kind,
// fee, by_team): "Due date extended 1 week by the borrower · fee $1 · emergency · 30 Dec".
import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type LoanDueMove = {
   loanId: string;
   days: number;
   reason: string | null;
   /** The new due day, as the reminders name it ('YYYY-MM-DD'). */
   to: string;
   moveNo: number;
   maxMoves: number;
   /** A paid extension: its fee, and whether the team gave it. Absent for a free move. */
   paid?: { fee: number; byTeam: boolean; kind: 'week' | 'month' | null };
};

const REASONS: Record<string, string> = {
   pay_late: 'pay is late',
   emergency: 'emergency',
   lost_job: 'lost their job',
   other: 'something else'
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The RPC's array; anything odd is left out. Pure. */
export const dueMovesFrom = (v: unknown): LoanDueMove[] =>
   (Array.isArray(v) ? v : []).flatMap((raw) => {
      const m = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
      if (!m || typeof m.loan_id !== 'string' || typeof m.to !== 'string' || !ISO_DAY.test(m.to)) return [];
      const days = Number(m.days);
      if (m.paid === true) {
         const fee = Number(m.fee);
         if (!Number.isInteger(days) || days < 1 || !Number.isFinite(fee) || fee < 0) return [];
         return [
            {
               loanId: m.loan_id,
               days,
               reason: typeof m.reason === 'string' ? m.reason : null,
               to: m.to,
               moveNo: 0,
               maxMoves: 0,
               paid: { fee, byTeam: m.by_team === true, kind: m.kind === 'week' || m.kind === 'month' ? m.kind : null }
            }
         ];
      }
      const moveNo = Number(m.move_no);
      if (!Number.isInteger(days) || days < 1 || !Number.isInteger(moveNo) || moveNo < 1) return [];
      const max = Number(m.max_moves);
      return [
         {
            loanId: m.loan_id,
            days,
            reason: typeof m.reason === 'string' ? m.reason : null,
            to: m.to,
            moveNo,
            maxMoves: Number.isInteger(max) && max >= moveNo ? max : moveNo
         }
      ];
   });

/** "Due date moved by the borrower: +5 days · pay is late · 20 Dec · move 1 of 2". Pure. */
export const dueMoveLine = (m: LoanDueMove): string => {
   const day = new Date(`${m.to}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
   const reason = m.reason ? ` · ${REASONS[m.reason] ?? m.reason}` : '';
   if (m.paid) {
      const span =
         m.paid.kind === 'week' && m.days === 7 ? '1 week' : m.paid.kind !== 'week' && m.days === 30 ? '1 month' : `${m.days} days`;
      const fee = `$${Number.isInteger(m.paid.fee) ? m.paid.fee : m.paid.fee.toFixed(2)}`;
      return `Due date extended ${span} by ${m.paid.byTeam ? 'the team' : 'the borrower'} · fee ${fee}${reason} · ${day}`;
   }
   return `Due date moved by the borrower: +${m.days} day${m.days === 1 ? '' : 's'}${reason} · ${day} · move ${m.moveNo} of ${m.maxMoves}`;
};

export async function loadLoanDueMoves(userId: string): Promise<LoanDueMove[]> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('admin_loan_due_moves' as never, { p_user: userId } as never);
      return error ? [] : dueMovesFrom(data);
   } catch {
      return [];
   }
}

/** The moves of one person, by loan id. Empty until loaded (and when the function is not there yet). */
export const useLoanDueMoves = (userId: string): Record<string, LoanDueMove[]> => {
   const [byLoan, setByLoan] = useState<Record<string, LoanDueMove[]>>({});
   useEffect(() => {
      let live = true;
      setByLoan({});
      void loadLoanDueMoves(userId).then((moves) => {
         if (!live) return;
         const next: Record<string, LoanDueMove[]> = {};
         for (const m of moves) (next[m.loanId] ??= []).push(m);
         setByLoan(next);
      });
      return () => {
         live = false;
      };
   }, [userId]);
   return byLoan;
};
