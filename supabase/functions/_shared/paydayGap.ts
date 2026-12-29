// Payday-gap pattern on a new loan request (George, 2026-12-01): someone who borrows to get to payday every
// cut-off, repays from the salary and asks again minutes later, for a payment that eats a big part of one
// payday. Our ladder rewards that (on-time repays raise the limit), so the team needs to see it.
//
// Team-only lines on the new-request card (Telegram + Discord). Never blocks, never shown to the borrower
// or to lenders. The pure part (paydayGapLines, perCutoffPhp) is tested; loadPaydayGap reads the data.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { docMonthlyPhp } from './incomeLadder.ts';
import { othersPaper } from './notAddingUp.ts';
import { idNameRows } from './notAddingUpLoad.ts';
import type { PayLine } from './oneTimePay.ts';
import { parseRepaymentSchedule } from './repaymentSchedule.ts';

/** "Waiting for my salary" in the words borrowers use (English, Taglish, Bahasa). */
export const SALARY_GAP_RE = /\b(salary|sal[ae]ry|sweldo|suweldo|sahod|pay ?day|payroll|cut[- ]?off|allowance|baon|next pay|gaji|gajian)\b/i;

/** Asked again this soon after repaying = re-borrowing the money they just paid back. */
export const REBORROW_MINUTES = 60;
/** One payment taking this much of one payday's take-home leaves them short again. */
export const PAYDAY_SHARE = 0.25;
/** Rough peso rate for the team line (it says "about"). */
export const PHP_PER_USD = 58;

export type PaydayGapInput = {
   reason: string | null;
   /** Their earlier requests' reasons, oldest first. */
   pastReasons: Array<string | null>;
   requestedAt: string;
   /** When they last repaid a loan in full (any earlier loan), or null. */
   lastRepaidAt: string | null;
   /** The biggest single payment of this request in USD (the whole repayment, or the bigger part). */
   paymentUsd: number;
   /** Take-home pay per payday in pesos, from their proof of income, or null. */
   perCutoffPhp: number | null;
};

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;

/** The lines for the team card; empty when nothing fits. Pure. */
export const paydayGapLines = (i: PaydayGapInput): string[] => {
   const lines: string[] = [];
   let signals = 0;

   if (i.reason && SALARY_GAP_RE.test(i.reason)) {
      const pastSay = i.pastReasons.filter((r) => r && SALARY_GAP_RE.test(r)).length;
      if (pastSay >= 1) {
         signals++;
         lines.push(`🔁 Borrowing to reach payday again: ${pastSay + 1} of ${i.pastReasons.length + 1} requests say so`);
      }
   }

   if (i.lastRepaidAt) {
      const minutes = (Date.parse(i.requestedAt) - Date.parse(i.lastRepaidAt)) / 60_000;
      if (Number.isFinite(minutes) && minutes >= 0 && minutes <= REBORROW_MINUTES) {
         signals++;
         lines.push(`⚡ Asked again ${Math.max(1, Math.round(minutes))} min after repaying the last loan`);
      }
   }

   if (i.perCutoffPhp && i.perCutoffPhp > 0 && i.paymentUsd > 0) {
      const paymentPhp = i.paymentUsd * PHP_PER_USD;
      const share = paymentPhp / i.perCutoffPhp;
      if (share >= PAYDAY_SHARE) {
         signals++;
         lines.push(`💸 Payment about ${peso(paymentPhp)} = ${Math.round(share * 100)}% of one payday (${peso(i.perCutoffPhp)} take-home per cut-off)`);
      }
   }

   if (signals >= 2) lines.unshift('🪤 PAYDAY GAP: they look short every payday. Check before funding.');
   return lines;
};

type DocRow = {
   extracted: { doc_type?: string | null; currency?: string | null; payslip?: { net_pay?: number | null; one_time_pay?: PayLine[] } | null } | null;
   metrics: { net_pay?: number | null; months_covered?: number | null; regular_deposits?: Array<{ amount: number }> | null; pay?: { monthly?: number | null } | null; monthly_in?: number | null; income_in?: number | null } | null;
};

/**
 * Take-home per payday from one read document: a payslip covering about half a month is one payday as it
 * is; anything else is its monthly amount split over two paydays (PH pays the 15th and 30th). Pure.
 */
export const perCutoffPhp = (row: DocRow | null): number | null => {
   if (!row?.extracted) return null;
   const e = row.extracted;
   const m = row.metrics ?? {};
   // The payslip's own number only without a 13th month on it: with one, the metrics hold the normal pay, or none (oneTimePay.ts).
   const net = Number(m.net_pay ?? (e.payslip?.one_time_pay?.length ? null : e.payslip?.net_pay) ?? 0);
   const months = Number(m.months_covered ?? 0);
   if ((e.currency ?? 'PHP').toUpperCase() !== 'PHP') return null;
   if (e.doc_type === 'payslip' && net > 0 && months > 0 && months <= 0.6) return Math.round(net);
   const monthly = docMonthlyPhp({ currency: e.currency, doc_type: e.doc_type, net_pay: net || null, months_covered: months || null, regular_deposits: m.regular_deposits, pay: m.pay, income_in: m.income_in, monthly_in: m.monthly_in });
   return monthly && monthly > 0 ? Math.round(monthly / 2) : null;
};

type LoanLike = { id: string; reason?: string | null; created_at: string; borrower_user_id?: string | null; total_repayment_amount?: number | string | null; repayment_schedule?: unknown; market?: string | null };

/** Reads their past requests and latest proof of income; [] on any failure (a team hint, never a blocker). */
export const loadPaydayGap = async (supabase: SupabaseClient, loan: LoanLike): Promise<string[]> => {
   if (!loan.borrower_user_id) return [];
   try {
      const [{ data: past }, { data: docs }, ids] = await Promise.all([
         supabase
            .from('loans')
            .select('id, reason, created_at, repaid_at, repayment_status')
            .eq('borrower_user_id', loan.borrower_user_id)
            .neq('id', loan.id)
            .lt('created_at', loan.created_at)
            .order('created_at', { ascending: true })
            .limit(30),
         supabase
            .from('income_documents')
            .select('doc_type, extracted, metrics, decision, created_at')
            .eq('user_id', loan.borrower_user_id)
            .eq('status', 'done')
            .gte('created_at', new Date(Date.now() - 120 * 86_400_000).toISOString())
            .order('created_at', { ascending: false })
            .limit(5),
         idNameRows(supabase, loan.borrower_user_id)
      ]);
      const rows = (past ?? []) as Array<{ reason: string | null; repaid_at: string | null; repayment_status: string | null }>;
      const lastRepaidAt =
         rows
            .filter((r) => r.repayment_status === 'Paid' && r.repaid_at)
            .map((r) => r.repaid_at as string)
            .sort()
            .pop() ?? null;
      const idName = (ids as Array<{ full_name: string | null }> | null)?.[0]?.full_name ?? null;
      // Somebody else's payslip says nothing about what this payment leaves them.
      const doc =
         ((docs ?? []) as Array<DocRow & { doc_type: string | null; decision: string | null }>).find(
            (d) => d.decision !== 'declined' && !othersPaper(d, idName) && perCutoffPhp(d) != null
         ) ?? null;
      const parts = parseRepaymentSchedule(loan.repayment_schedule);
      const paymentUsd = parts ? Math.max(...parts.map((p) => p.amount)) : Number(loan.total_repayment_amount ?? 0);
      return paydayGapLines({
         reason: loan.reason ?? null,
         pastReasons: rows.map((r) => r.reason),
         requestedAt: loan.created_at,
         lastRepaidAt,
         paymentUsd,
         perCutoffPhp: loan.market === 'ID' ? null : perCutoffPhp(doc)
      });
   } catch (err) {
      console.error('payday gap lookup failed', err instanceof Error ? err.message : err);
      return [];
   }
};
