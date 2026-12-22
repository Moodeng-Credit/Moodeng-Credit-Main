// Goals, evidence, answer: what the team reads under a pre-screening (src/app/admin/PreScreeningSection.tsx).
// Worked out on the server (supabase/functions/_shared/goalCheck.ts); this only says it. Pure.

type Side = { where: string; says: string };
export type GoalCheck = {
   goals?: Array<{ goal: string; result: 'proven' | 'contradicted' | 'unclear' | 'missing'; because: string }> | null;
   problems?: Array<{ id: string; one: Side; other: Side; could_be: string; ruling: 'upheld' | 'not_upheld' | 'cant_tell'; why: string; ask: string | null }> | null;
   looked_again?: string[] | null;
   challenger?: 'deepseek' | 'gemini' | null;
   papers_read_twice?: boolean | null;
   heard_first?: Record<string, string> | null;
   /** Money that does not look like pay: the best guess and the question that settles it. */
   money?: { kind: string; line: string; ask: string | null } | null;
   failed?: string | null;
};
export type GoalCheckView = {
   failed: boolean;
   /** Which AI looked for problems, and if it is the one that wrote the evidence down (always Gemini). */
   aiLine: string | null;
   /** What was not checked twice, and what was heard before the second listen. */
   notes: string[];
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
const AI_LINE = {
   gemini: 'Gemini did all of this check: it read the evidence and looked for problems in it. No second AI.',
   deepseek: 'Gemini read the evidence, DeepSeek looked for problems in it.'
} as const;
const RESULT = { proven: '✅ proven', contradicted: '❌ does not fit', unclear: '❓ not clear', missing: '➖ not shown' } as const;
const RULING = { upheld: '❌ Does not fit', not_upheld: '✅ Checked, it fits', cant_tell: '❓ Not clear' } as const;
const PLACE: Record<string, string> = { typed: 'typed', video: 'video', camera: 'on camera', photo: 'photo', account: 'account' };
const place = (where: string) => (where === 'paper' ? 'paper' : where.startsWith('paper') ? 'paper, read again' : (PLACE[where.split(':')[0]] ?? where));

/** Null = this person was not checked this way. */
export const goalCheckView = (c: GoalCheck | null | undefined): GoalCheckView | null => {
   if (!c) return null;
   if (c.failed) return { failed: true, aiLine: null, notes: [], goals: [], problems: [] };
   return {
      failed: false,
      aiLine: c.challenger ? AI_LINE[c.challenger] : null,
      notes: [
         c.money ? `🧭 ${c.money.line} A best guess from the lines of their history.${c.money.ask ? ` Ask: ${c.money.ask}` : ''}` : '',
         c.papers_read_twice === false ? 'The papers were read once only.' : '',
         ...Object.entries(c.heard_first ?? {}).map(([q, words]) => `Heard again (${q}). The first time it heard: “${words}”`)
      ].filter(Boolean),
      goals: (c.goals ?? []).map((g) => ({ key: g.goal, line: `${GOAL[g.goal] ?? g.goal}: ${RESULT[g.result]}. ${g.because}` })),
      problems: (c.problems ?? []).map((p) => ({
         key: p.id,
         fine: p.ruling === 'not_upheld',
         line: [
            `${p.other.where === 'paper, second reading' && p.ruling !== 'not_upheld' ? '👀 Two readings of the paper differ, look yourself' : RULING[p.ruling]}: “${p.one.says}” (${place(p.one.where)}) and “${p.other.says}” (${place(p.other.where)}).`,
            p.why,
            p.ruling === 'cant_tell' && p.could_be ? `Could be: ${p.could_be}` : '',
            p.ask ? `Ask: ${p.ask}` : ''
         ]
            .filter(Boolean)
            .join(' ')
      }))
   };
};
