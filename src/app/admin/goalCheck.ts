// Goals, evidence, answer: what the team reads under a pre-screening (src/app/admin/PreScreeningSection.tsx).
// Worked out on the server (supabase/functions/_shared/goalCheck.ts); this only says it. Pure.

type Side = { where: string; says: string };
export type GoalCheck = {
   goals?: Array<{ goal: string; result: 'proven' | 'contradicted' | 'unclear' | 'missing'; because: string }> | null;
   problems?: Array<{ id: string; one: Side; other: Side; could_be: string; ruling: 'upheld' | 'not_upheld' | 'cant_tell'; why: string; ask: string | null }> | null;
   looked_again?: string[] | null;
   challenger?: 'deepseek' | 'gemini' | null;
   failed?: string | null;
};
export type GoalCheckView = {
   failed: boolean;
   /** The other AI was down: the one that wrote the evidence down also looked for problems in it. */
   oneAi: boolean;
   goals: Array<{ key: string; line: string }>;
   problems: Array<{ key: string; line: string; fine: boolean }>;
};

const GOAL: Record<string, string> = {
   who: 'Who they are',
   work: 'Their work',
   income: 'Income each month',
   spending: 'Where the money goes',
   repay: 'How they repay'
};
const RESULT = { proven: '✅ proven', contradicted: '❌ does not fit', unclear: '❓ not clear', missing: '➖ not shown' } as const;
const RULING = { upheld: '❌ Does not fit', not_upheld: '✅ Checked, it fits', cant_tell: '❓ Not clear' } as const;
const PLACE: Record<string, string> = { typed: 'typed', video: 'video', camera: 'on camera', photo: 'photo', account: 'account' };
const place = (where: string) => (where === 'paper' ? 'paper' : where.startsWith('paper') ? 'paper, read again' : (PLACE[where.split(':')[0]] ?? where));

/** Null = this person was not checked this way. */
export const goalCheckView = (c: GoalCheck | null | undefined): GoalCheckView | null => {
   if (!c) return null;
   if (c.failed) return { failed: true, oneAi: false, goals: [], problems: [] };
   return {
      failed: false,
      oneAi: c.challenger === 'gemini',
      goals: (c.goals ?? []).map((g) => ({ key: g.goal, line: `${GOAL[g.goal] ?? g.goal}: ${RESULT[g.result]}. ${g.because}` })),
      problems: (c.problems ?? []).map((p) => ({
         key: p.id,
         fine: p.ruling === 'not_upheld',
         line: [
            `${RULING[p.ruling]}: “${p.one.says}” (${place(p.one.where)}) and “${p.other.says}” (${place(p.other.where)}).`,
            p.why,
            p.ruling === 'cant_tell' && p.could_be ? `Could be: ${p.could_be}` : '',
            p.ask ? `Ask: ${p.ask}` : ''
         ]
            .filter(Boolean)
            .join(' ')
      }))
   };
};
