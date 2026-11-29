import { toCsv } from '@/app/admin/creditLineModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { manilaDateTime } from '@/lib/loanBehaviour';

// Admin → Loans → "Export CSV" of public.loan_behaviour (data first, spec 6m). One row per loan, ids only:
// the view itself carries no names, phones, emails, wallets, typed notes or photo paths. The server checks
// the caller is an admin (admin_loan_behaviour) and returns everything in one answer ({rows, count,
// truncated}), so nothing is cut silently by the API's row cap.

export type BehaviourExport = { rows: Array<Record<string, unknown>>; count: number; truncated: boolean };

/** {rows, count, truncated} → typed; anything unreadable = no rows. Pure. */
export const parseBehaviourExport = (raw: unknown): BehaviourExport => {
   const v = raw && typeof raw === 'object' ? (raw as Partial<BehaviourExport>) : {};
   const rows = Array.isArray(v.rows) ? v.rows.filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object') : [];
   return { rows, count: Number(v.count ?? rows.length) || 0, truncated: v.truncated === true };
};

/**
 * The CSV: the view's columns in the server's order, plus requested_local / repaid_local (Manila) next to
 * the UTC times. Arrays and objects (auto_approve_reasons) are written as JSON. Pure.
 */
export const behaviourCsv = (rows: Array<Record<string, unknown>>): string => {
   if (!rows.length) return '';
   const columns = Object.keys(rows[0]);
   const header: string[] = [];
   for (const c of columns) {
      header.push(c);
      if (c === 'requested_at') header.push('requested_local');
      if (c === 'repaid_at') header.push('repaid_local');
   }
   const cell = (v: unknown) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v);
   const body = rows.map((r) => {
      const out: unknown[] = [];
      for (const c of columns) {
         out.push(cell(r[c]));
         if (c === 'requested_at') out.push(manilaDateTime(r[c] as string | null));
         if (c === 'repaid_at') out.push(manilaDateTime(r[c] as string | null));
      }
      return out;
   });
   return toCsv([header, ...body]);
};

export const fetchBehaviourExport = async (from: string, to: string): Promise<BehaviourExport> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_loan_behaviour' as never, { p_from: from, p_to: to } as never);
   if (error) throw new Error(error.message);
   return parseBehaviourExport(data);
};
