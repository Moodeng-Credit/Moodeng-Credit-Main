// Dev previews: ?row=<name> puts one made-up row of their list behind another door (/documents, a proof link, Home). The rows are the loan
// form's own preview rows (papersFaultStates.ts, heldMonthStates.ts, payslipsBeforeStates.ts).
import type { MyPapers, Paper } from '@/lib/papersStep';
import { HELD_STATES } from '@/views/dashboard-v2/heldMonthStates';
import { FAULT_STATES } from '@/views/dashboard-v2/papersFaultStates';
import { BEFORE_STATES } from '@/views/dashboard-v2/payslipsBeforeStates';

export const doorRow = (name: string | null): Paper | null =>
   (name && (FAULT_STATES[name]?.paper ?? HELD_STATES[name] ?? BEFORE_STATES[name]?.paper)) || null;
export const doorPapers = (name: string | null): MyPapers | undefined => {
   const row = doorRow(name);
   return row ? { on: true, park: true, papers: [{ ...row, doc: 'preview' }] } : undefined;
};
