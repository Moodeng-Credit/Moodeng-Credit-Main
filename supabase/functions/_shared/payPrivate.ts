// SIGN-UP PAYROLL PATH, review R5: the pay check's details and the AI's notes are kept where no borrower-callable function
// returns them: the column pre_screenings.intake_pay (migration 20261220180000 section 8, written only by the service-role
// function intake_pay_put and the two narrow saves). intake_reads, which the anon start functions return whole
// (pre_screening_start, pre_screening_interview_start), keeps only what the phone shows: the history's pay_view (the "Your
// pay" card's view and whether the AI chat is skipped), pay_key and abroad_key (which files). A client abroad's history
// lines (abroad_check) are kept there too (review P6). The server puts the two back together before any
// rule runs (withPayPrivate); a reader that does not gets no check at all, so the pay waits for a person (not_read),
// never the ✅.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type AbroadCheck, type IntakeRead, type IntakeReads, payrollPath, type PayrollCheck } from './intakeCards.ts';

export type SlipCheck = { ok: boolean; why: string[] };
export type PayPrivate = {
   /**
    * The history card's check, for the read whose first file is path and whose files are files_key; for a client abroad
    * (review P6) the history lines near the days they said (abroad), for the read whose abroad_key is files_key.
    */
   gcash?: { path: string; files_key?: string | null; check?: PayrollCheck; abroad?: AbroadCheck };
   /** The payslip card's paper check, for the read whose first file is path. */
   proof?: { path: string; slip_check: SlipCheck };
   /** Review P12 / R10: "add the history that shows …" was asked on this row: never asked again, whatever comes in between. */
   asked?: boolean;
};

export const payPrivateOf = (v: unknown): PayPrivate => (v && typeof v === 'object' && !Array.isArray(v) ? (v as PayPrivate) : {});

/**
 * The reads with the private parts put back, for the server only: the history's check on the history card when it is
 * for that very read (its first file and its files), the payslip's paper check on the payslip card when it is for that
 * read. "Asked" is the row's. A check saved in intake_reads before this change stays as it is. Pure.
 */
export const withPayPrivate = (reads: IntakeReads | null | undefined, pay: unknown): IntakeReads => {
   const p = payPrivateOf(pay);
   const out: IntakeReads = { ...(reads ?? {}) };
   const g = out.gcash;
   // The very read: its first file AND its files (a read with the same first file and no files key is another read,
   // e.g. "add another screenshot" that could not be read: no check, a person looks).
   if (g && p.gcash?.check && p.gcash.path === g.path && g.pay_key != null && g.pay_key === p.gcash.files_key)
      out.gcash = { ...g, payroll_check: p.asked ? { ...p.gcash.check, asked: true } : p.gcash.check };
   else if (g?.payroll_check && p.asked) out.gcash = { ...g, payroll_check: { ...g.payroll_check, asked: true } };
   // A CLIENT ABROAD (review P6): the lines near their days, for that very read too (first file and files).
   const g2 = out.gcash;
   if (g2 && p.gcash?.abroad && p.gcash.path === g2.path && g2.abroad_key != null && g2.abroad_key === p.gcash.files_key)
      out.gcash = { ...g2, abroad_check: p.gcash.abroad };
   const pr = out.proof;
   if (pr && p.proof?.slip_check && p.proof.path === pr.path) out.proof = { ...pr, slip_check: p.proof.slip_check };
   return out;
};

/**
 * The row's private part, in its own query and only for a row stamped with the payroll rule (rows off the path: no
 * query, so the column not existing yet changes nothing for them). An error = none (the check then waits for a
 * person). Never throws.
 */
export async function loadPayPrivate(svc: Pick<SupabaseClient, 'from'>, id: string, reads: unknown): Promise<unknown> {
   if (!payrollPath(reads as IntakeReads | null)) return null;
   try {
      const { data, error } = await svc.from('pre_screenings').select('intake_pay').eq('id', id).maybeSingle();
      return error ? null : ((data as { intake_pay?: unknown } | null)?.intake_pay ?? null);
   } catch {
      return null;
   }
}

/**
 * A read as it may be saved in intake_reads and sent to the phone: never the pay check, never the paper check, never a
 * client abroad's history lines (review P6). Pure.
 */
export const publicRead = <R extends IntakeRead>(read: R): R => {
   const { payroll_check: _c, slip_check: _s, abroad_check: _a, ...rest } = read;
   return rest as R;
};

/**
 * Saves one card's private part (intake_pay_put): only while the card still holds the read with that first file (the
 * read is saved first). asked = the view sent with it is the one "add the history" ask (kept on the row for good).
 * false = not saved (the check then waits for a person). Never throws.
 */
export async function savePayPart(
   svc: Pick<SupabaseClient, 'rpc'>,
   id: string,
   card: 'gcash' | 'proof',
   path: string,
   value: Record<string, unknown> | null,
   asked = false
): Promise<boolean> {
   try {
      const { data, error } = await svc.rpc('intake_pay_put', { p_id: id, p_card: card, p_path: path, p_value: value, p_asked: asked });
      if (error) console.warn('intake pay: save failed', error.message);
      return !error && data === true;
   } catch (err) {
      console.warn('intake pay: save failed', err instanceof Error ? err.message : err);
      return false;
   }
}
