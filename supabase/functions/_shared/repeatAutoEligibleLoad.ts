// Loads what repeatAutoEligible() needs for one request and returns the team-card lines (2026-11-29):
//   "🕒 Why now: …"                (switch why_now_card = on, when the borrower answered the card)
//   "🤖 Would auto-approve: …"     (switch repeat_autofund = observe | on, borrowers with a funded loan before)
// and saves the verdict in repeat_autofund_verdicts (not on a dry run). Both switches off (or missing)
// → one settings read, no lines, nothing written. 'on' is not implemented: it behaves as observe and
// logs so. Never throws; any failure → no lines, so the card goes out exactly as before.
import { loadLinkedAccounts } from './linkedAccounts.ts';
import type { CapStatus } from './loanCap.ts';
import {
   autoApproveLine,
   type EligLoan,
   isWhyNowCategory,
   lastRepaidLoan,
   paidAtOf,
   parseAutoFundMode,
   repeatAutoEligible,
   type WhyNowCategory,
   whyNowLine
} from './repeatAutoEligible.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

const HOUR = 3_600_000;
// The borrower's "Why now?" answer is saved right after their request is inserted, so it can land a
// moment after this function starts (pg_net fires on commit). Wait this long for it, at most.
const CONTEXT_WAIT_MS = 4000;
const CONTEXT_POLL_MS = 800;

type Ctx = { loan_id: string; category: string; note: string | null; photo_path: string | null };

export const readSwitches = async (svc: Svc) => {
   const { data } = await svc.from('telegram_bot_settings').select('key, value').in('key', ['repeat_autofund', 'why_now_card']);
   const byKey = new Map<string, string>(((data ?? []) as Array<{ key: string; value: string }>).map((r) => [r.key, r.value]));
   return {
      mode: parseAutoFundMode(byKey.get('repeat_autofund')),
      whyNow:
         String(byKey.get('why_now_card') ?? '')
            .trim()
            .toLowerCase() === 'on'
   };
};

export type ObserveDeps = { sleep?: (ms: number) => Promise<void>; linkedBad?: (svc: Svc, userId: string) => Promise<number | null> };

const defaultLinkedBad = async (svc: Svc, userId: string): Promise<number | null> => {
   try {
      return (await loadLinkedAccounts(svc, userId)).filter((a) => a.bad).length;
   } catch (err) {
      console.error('repeat-autofund: linked lookup failed', err instanceof Error ? err.message : err);
      return null;
   }
};

export async function repeatRequestLines(
   svc: Svc,
   loan: { id: string; borrower_user_id: string | null; loan_amount: number | string | null; created_at?: string | null },
   cap: CapStatus | null,
   opts: { dry?: boolean; now?: number } & ObserveDeps = {}
): Promise<string[]> {
   try {
      if (!loan.borrower_user_id) return [];
      const { mode, whyNow } = await readSwitches(svc);
      if (mode === 'off' && !whyNow) return [];
      const uid = loan.borrower_user_id;
      const now = opts.now ?? Date.now();
      const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

      const { data: loanRows, error } = await svc
         .from('loans')
         .select(
            'id, loan_amount, loan_status, repayment_status, created_at, funded_at, due_date, due_timezone, repaid_at, updated_at, refunded_at, is_test'
         )
         .eq('borrower_user_id', uid);
      if (error) throw new Error(error.message);
      const loans = (loanRows ?? []) as EligLoan[];
      const last = lastRepaidLoan(loans.filter((l) => l.id !== loan.id));

      // Why-now answers (all of theirs: the streak rule reads earlier requests too).
      const loadContext = async () => {
         const { data } = await svc
            .from('loan_request_context')
            .select('loan_id, category, note, photo_path')
            .eq('user_id', uid)
            .order('created_at', { ascending: false })
            .limit(20);
         return (data ?? []) as Ctx[];
      };
      let contexts = await loadContext();
      const repaidRecently = last && now - Date.parse(paidAtOf(last)!) < 48 * HOUR;
      if (whyNow && repaidRecently && !contexts.some((c) => c.loan_id === loan.id)) {
         for (let waited = 0; waited < CONTEXT_WAIT_MS && !contexts.some((c) => c.loan_id === loan.id); waited += CONTEXT_POLL_MS) {
            await sleep(CONTEXT_POLL_MS);
            contexts = await loadContext();
         }
      }
      const mine = contexts.find((c) => c.loan_id === loan.id);
      const lines: string[] = [];
      if (whyNow && mine) lines.push(whyNowLine(mine));

      if (mode === 'off') return lines;
      if (mode === 'on') console.log('repeat-autofund: "on" is not implemented yet, behaving as observe');
      // Only repeat borrowers (a funded loan before this one).
      if (!loans.some((l) => l.id !== loan.id && l.funded_at && !l.is_test)) return lines;

      const [{ data: read, error: readError }, { data: flags, error: flagsError }, linkedBad] = await Promise.all([
         last ? svc.from('repay_next_loan_reads').select('verdict').eq('loan_id', last.id).maybeSingle() : Promise.resolve({ data: null }),
         svc.from('loan_timing_flags').select('created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(20),
         (opts.linkedBad ?? defaultLinkedBad)(svc, uid)
      ]);
      const context: Record<string, WhyNowCategory | undefined> = {};
      for (const c of contexts) if (isWhyNowCategory(c.category)) context[c.loan_id] = c.category;

      const result = repeatAutoEligible({
         now,
         request: { id: loan.id, loan_amount: loan.loan_amount, created_at: loan.created_at ?? null },
         loans,
         cap: cap ? { capped: cap.capped, soft: cap.soft, over: cap.over, cap: cap.cap } : null,
         linkedBad,
         lastRead: (read as { verdict: string | null } | null) ?? null,
         timingFlagsAt: ((flags ?? []) as Array<{ created_at: string }>).map((f) => f.created_at),
         failed: { read: Boolean(readError), flags: Boolean(flagsError) },
         context
      });
      lines.push(autoApproveLine(result));
      if (!opts.dry) {
         const { error: saveError } = await svc.from('repeat_autofund_verdicts').upsert({
            loan_id: loan.id,
            user_id: uid,
            mode: 'observe',
            eligible: result.eligible,
            reasons: result.reasons,
            created_at: new Date(now).toISOString()
         });
         if (saveError) console.error('repeat-autofund: verdict not saved', saveError.message);
      }
      return lines;
   } catch (err) {
      console.error('repeat-autofund: skipped', loan.id, err instanceof Error ? err.message : err);
      return [];
   }
}
