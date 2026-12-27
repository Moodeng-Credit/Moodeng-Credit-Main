// One answer per area, as a test beside today's rules (George, 2026-12-28). What public.admin_area_test returns, and the
// words the page shows. The rule itself runs in the database (20261228070000_area_answers_test.sql). Pure.

/** fine | missing = ask them | ours = a paper waits for our look | odd = a person looks at this | no | reading | later. */
export type AreaAnswer = 'fine' | 'missing' | 'ours' | 'odd' | 'no' | 'reading' | 'later';
/** The next step. `call` only exists in today's rules. */
export type Step = 'no' | 'ask' | 'look' | 'call' | 'wait' | 'loan';
export type Area = { key: string; label: string; answer: AreaAnswer; why: string; also?: string };
export type AreaPerson = {
   userId: string;
   name: string;
   score: number | null;
   today: Step;
   todayText: string;
   next: Step;
   nextText: string;
   differs: boolean;
   areas: Area[];
   notCounted: string[];
   todayWhy: string | null;
};

const ANSWERS: readonly AreaAnswer[] = ['fine', 'missing', 'ours', 'odd', 'no', 'reading', 'later'];
const STEPS: readonly Step[] = ['no', 'ask', 'look', 'call', 'wait', 'loan'];

export const ANSWER_WORD: Record<AreaAnswer, string> = {
   fine: 'fine',
   missing: 'missing',
   ours: 'we must look',
   odd: 'odd',
   no: 'no',
   reading: 'being read',
   later: 'not yet known'
};
export const STEP_WORD: Record<Step, string> = {
   no: 'No',
   ask: 'Ask them',
   look: 'A person looks',
   call: 'Call',
   wait: 'We are still checking',
   loan: 'Loan, no call'
};

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Rows we cannot read are left out, never guessed. */
export function parseAreaTest(raw: unknown): AreaPerson[] {
   return list(raw).flatMap((r) => {
      const o = (r ?? {}) as Record<string, unknown>;
      const today = text(o.today) as Step;
      const next = text(o.new) as Step;
      if (!text(o.user_id) || !STEPS.includes(today) || !STEPS.includes(next)) return [];
      const areas = list(o.areas).flatMap((a) => {
         const x = (a ?? {}) as Record<string, unknown>;
         const answer = text(x.answer) as AreaAnswer;
         if (!text(x.key) || !ANSWERS.includes(answer)) return [];
         return [{ key: text(x.key), label: text(x.label) || text(x.key), answer, why: text(x.why), ...(text(x.also) ? { also: text(x.also) } : {}) }];
      });
      return [
         {
            userId: text(o.user_id),
            name: text(o.name) || 'No name',
            score: typeof o.score === 'number' ? o.score : null,
            today,
            todayText: text(o.today_text),
            next,
            nextText: text(o.new_text),
            differs: o.differs === true,
            areas,
            notCounted: list(o.not_counted).map(text).filter(Boolean),
            todayWhy: text(o.today_why) || null
         }
      ];
   });
}

/** Why the two ways differ, in one plain line. Empty when they agree. */
export function differenceLine(p: AreaPerson): string {
   if (!p.differs) return '';
   if (p.today === 'call' && p.next === 'ask') return 'Today they get a call. By area, a paper is asked for first.';
   if (p.today === 'call' && p.next === 'loan') return 'Today they get a call. By area, nothing is open: no call needed.';
   if (p.today === 'call' && p.next === 'no') return 'Today they get a call. By area, the answer is already no.';
   if (p.today === 'look' && p.next === 'ask') return 'Today they wait for us. By area, they are asked for what is missing.';
   if (p.today === 'look' && p.next === 'loan')
      return `Today a person must decide${p.todayWhy ? ` (${p.todayWhy})` : ''}. By area, nothing is open.`;
   if (p.today === 'look' && p.next === 'wait') return 'Today a person must decide. By area, our own check has to finish first.';
   if (p.today === 'ask' && p.next === 'look') return 'Today we wait for them. By area, everything asked for is in: a person looks.';
   if (p.next === 'no') return 'Today they are still waiting. By area, the answer is no.';
   return `Today: ${STEP_WORD[p.today].toLowerCase()}. By area: ${STEP_WORD[p.next].toLowerCase()}.`;
}

export type AreaTestCount = { people: number; differ: number; kinds: Array<{ line: string; count: number }>; notCounted: Array<{ words: string; count: number }> };

/** How many differ, the kinds of difference, and which warnings stop people today but fit no area. Most common first. */
export function countAreaTest(people: AreaPerson[]): AreaTestCount {
   const tally = (items: string[]) => {
      const m = new Map<string, number>();
      for (const i of items) m.set(i, (m.get(i) ?? 0) + 1);
      return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
   };
   const differ = people.filter((p) => p.differs);
   return {
      people: people.length,
      differ: differ.length,
      // The reason in brackets is one person's own: left out so the same kind adds up.
      kinds: tally(differ.map((p) => differenceLine({ ...p, todayWhy: null }))).map(([line, count]) => ({ line, count })),
      notCounted: tally(people.flatMap((p) => [...new Set(p.notCounted)])).map(([words, count]) => ({ words, count }))
   };
}

/** The database does not have the test yet (website went live first). */
export const isAreaTestMissing = (error: unknown): boolean => {
   const e = (error ?? {}) as { code?: string; message?: string };
   if (e.code === 'PGRST202') return true;
   return /admin_area_test/.test(e.message ?? '') && (e.code === '42883' || /could not find the function|does not exist/i.test(e.message ?? ''));
};
