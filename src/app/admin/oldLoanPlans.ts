import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Admin → Money → Mahjid program (20261224100000_old_loan_plan.sql): the old loans we close for people whose loan money
// went to a scammer, and the $1 on each new loan that pays us back. Only here is it called by that name: the borrower
// reads "your old loan" (src/lib/oldLoanPlan.ts).

export type OldLoanPlanRow = {
   id: string;
   user_id: string;
   name: string;
   username: string | null;
   /** closed = they repaid the old loan themselves before the plan started. */
   status: 'offered' | 'active' | 'done' | 'closed';
   owed: number;
   paid: number;
   left: number;
   per_loan: number;
   offered_at: string;
   started_at: string | null;
   started_via: 'app' | 'team' | null;
   /** The contract they signed with their full name (20261225130000_old_loan_contract.sql). null = not signed. */
   contract?: { name: string; at: string; lang: string; body: string } | null;
   /** Their account can't send loan requests. */
   blocked: boolean;
   /** Their limit now, before the plan started (null = not started), and where everyone starts. */
   limit?: number;
   limit_before?: number | null;
   start_limit?: number;
   old_loan: { id: string; tracking_id: string | null; amount: number; total: number; due_date: string | null; vault: boolean };
   loans: Array<{ loan_id: string; amount: number; total: number; extra: number; due_date: string | null; funded: boolean; paid: boolean }>;
};

async function call(fn: string, args: Record<string, unknown>): Promise<unknown> {
   const { data, error } = await getSupabaseBrowserClient().rpc(fn as never, args as never);
   if (error) throw new Error((error as { message: string }).message);
   return data;
}

export const loadOldLoanPlans = async (userId?: string): Promise<OldLoanPlanRow[]> => {
   const data = await call('admin_old_loan_plans', { p_user: userId ?? null });
   return Array.isArray(data) ? (data as OldLoanPlanRow[]) : [];
};
export const addOldLoanPlan = (find: string) => call('admin_old_loan_plan_add', { p_find: find });
export const setOldLoanPlan = (id: string, action: 'start' | 'cancel') => call('admin_old_loan_plan_set', { p_plan: id, p_action: action });

export const usd = (n: number) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;
const day = (iso: string | null) =>
   iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' }) : 'no date';

/** Started and not paid off, and no signature yet. Their next request waits for it. */
export const mustSign = (r: OldLoanPlanRow): boolean => r.status === 'active' && !r.contract;

export const planTotals = (rows: OldLoanPlanRow[]) => {
   const started = rows.filter((r) => r.status === 'active' || r.status === 'done');
   const sum = (key: 'owed' | 'paid' | 'left') => started.reduce((total, r) => total + Number(r[key]), 0);
   return {
      people: started.length,
      waiting: rows.filter((r) => r.status === 'offered').length,
      closed: sum('owed'),
      paid: sum('paid'),
      left: sum('left'),
      unsigned: rows.filter(mustSign).length
   };
};

/** "Old loan $15 → $16.50, due 28 Dec" */
export const oldLoanLine = (r: OldLoanPlanRow) =>
   `Old loan ${usd(r.old_loan.amount)} → ${usd(r.old_loan.total)}, due ${day(r.old_loan.due_date)}`;

/** "Limit $25, starts again at $15", "Limit $15, was $25". Starting puts a higher limit back; a lower one stays. */
export const limitLine = (r: OldLoanPlanRow): string | null => {
   if (r.limit === undefined || r.start_limit === undefined || r.status === 'closed') return null;
   if (restarts(r)) return `Limit ${usd(r.limit)}, starts again at ${usd(r.start_limit)}`;
   return `Limit ${usd(r.limit)}${(r.limit_before ?? 0) > r.start_limit ? `, was ${usd(r.limit_before ?? 0)}` : ''}`;
};
/** Their yes will lower their limit. */
export const restarts = (r: OldLoanPlanRow): boolean => r.status === 'offered' && (r.limit ?? 0) > (r.start_limit ?? Infinity);
/** What an undo gives back. null = the limit stays as it is (also when somebody changed it since). */
export const undoLimit = (r: OldLoanPlanRow): number | null =>
   r.status === 'active' && (r.limit_before ?? 0) > (r.start_limit ?? Infinity) && r.limit === r.start_limit
      ? (r.limit_before ?? null)
      : null;

export const planState = (r: OldLoanPlanRow): { tone: 'good' | 'warn' | 'plain'; text: string } => {
   if (r.status === 'offered') return { tone: 'warn', text: `Waiting for their yes since ${day(r.offered_at)}` };
   if (r.status === 'closed') return { tone: 'plain', text: 'They repaid the old loan themselves' };
   if (r.status === 'done') return { tone: 'good', text: `Paid us back ${usd(r.owed)}` };
   return { tone: 'good', text: `${usd(r.left)} of ${usd(r.owed)} left, ${usd(r.per_loan)} a loan` };
};

/** Their mark on the Users list: "Mahjid program, $15.50 left". */
export const planMark = (r: OldLoanPlanRow): string => {
   const where = { offered: 'no yes yet', active: `${usd(r.left)} left`, done: 'all paid back', closed: 'repaid it themselves' };
   return `Mahjid program, ${where[r.status]}`;
};
/** Old loans we closed for them: stored as refunded, so the loan counts leave them out. */
export const closedByUs = (r: OldLoanPlanRow | undefined): number => (r && (r.status === 'active' || r.status === 'done') ? 1 : 0);

/** "Contract signed 25 Dec as “Ana Cruz”" / "Contract not signed yet". null = nothing to say (paid off or never started). */
export const contractLine = (r: OldLoanPlanRow): string | null =>
   r.contract ? `Contract signed ${day(r.contract.at)} as “${r.contract.name}”` : mustSign(r) ? 'Contract not signed yet' : null;

/** "Started 24 Dec, they said yes in the app" */
export const startedLine = (r: OldLoanPlanRow) =>
   r.started_at ? `Started ${day(r.started_at)}, ${r.started_via === 'app' ? 'they said yes in the app' : 'by the team'}` : null;

/** "New loan $15 → $17.50, due 24 Jan: open" */
export const newLoanLine = (l: OldLoanPlanRow['loans'][number]) =>
   `New loan ${usd(l.amount)} → ${usd(l.total)} (${usd(l.extra)} for the old one), due ${day(l.due_date)}: ${
      l.paid ? 'repaid' : l.funded ? 'open' : 'waiting to be funded'
   }`;
