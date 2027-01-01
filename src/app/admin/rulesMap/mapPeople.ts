import { groupRows, type PipelineFacts, type PipelineRow } from '@/app/admin/requestPipeline';
import type { MapPeople } from '@/app/admin/rulesMap/RulesMap';

// The names in the rules map's list, and what stands next to each.
type NewPeople = Extract<MapPeople, { side: 'new' }>['people'];
type LoanPeople = Extract<MapPeople, { side: 'loan' }>['people'];

const STAGE_NOTE: Record<PipelineRow['stage'], string> = {
   our_check: 'waits for you',
   papers: 'waits for papers',
   not_sent: 'not sent yet',
   call: 'waits for the call',
   board: 'lenders can see it',
   blocked: 'cannot borrow now',
   funded: 'funded',
   removed: 'removed'
};

export type SignupLine = { id: string; name: string; score: number | null; team_decision: 'good' | 'not_fit' | null };
export const newPeople = (rows: SignupLine[]): NewPeople =>
   rows.map((r) => ({
      id: r.id,
      name: r.name,
      note: `${r.team_decision === 'good' ? 'yes' : r.team_decision === 'not_fit' ? 'no' : 'waiting'}${r.score === null ? '' : `, ${r.score} of 100`}`
   }));

/** Whoever still has something open first, then the finished ones. */
export const loanPeople = (facts: PipelineFacts[], rows: PipelineRow[]): LoanPeople =>
   groupRows(rows)
      .flatMap((g) => g.rows)
      .flatMap((r) => {
         const f = facts.find((x) => x.user_id === r.userId);
         return f
            ? [{ id: r.userId, name: r.name, note: r.whose === 'system' ? 'Claude reads their papers' : STAGE_NOTE[r.stage], facts: f }]
            : [];
      });
