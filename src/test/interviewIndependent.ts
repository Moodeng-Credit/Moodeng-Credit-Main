// Income interview: the INDEPENDENT applicants (src/test/fixtures/interviewIndependent.json). The 50 scripts
// were written by a separate agent that never saw the parser or its tables: ground truth + what each person
// would type on tries 1 and 2. They are run twice: "cold" (no proof, nothing known: every fact has to be
// understood from what they type) and "with proof" (a clean proof of the true amount, history and bill on
// file: how they do against their band's bar). Numbers are reported separately from the built-in applicants.
import { type FactId } from '@/lib/intake/interview';
// ── the parser alone, on what they typed (no videos, no buttons, no AI) ─────────────────────────────
import { debtsMonthly, understand } from '@/lib/intake/interview';
import { decide, tierOfPhp } from '@/lib/intake/interviewDecide';
import raw from '@/test/fixtures/interviewIndependent.json';
import { type Ask, cooperative, ev, type Persona, proven, type Reply, run, type Run, type Truth, truthTap } from '@/test/interviewSim';

type Script = { id: string; band: string; truth: Truth & { work: string }; say: Record<string, [string, string]>; difficulty: string };
export const SCRIPTS = raw as unknown as Script[];
export const BANDS = ['u10', 'b10_12', 'b12_14', 'b14_20', 'o20'] as const;

const reply =
   (s: Script, channel: 'app' | 'messenger') =>
   (q: Ask, ctx: { n: number }): Reply => {
      const t = { ...s.truth, work: undefined } as Truth;
      if (q.kind === 'fact' && q.fact && q.level <= 2 && s.say[q.fact])
         return { kind: 'text', text: s.say[q.fact][q.level - 1], numbered: channel === 'messenger', ms: 9000 };
      if (q.kind === 'fact' && q.level === 3) return truthTap(q, t);
      return cooperative(t, 'comma', channel)(q, ctx);
   };
export const independentPersonas = (mode: 'cold' | 'proof'): Persona[] =>
   SCRIPTS.map((s, i) => {
      const channel = i % 2 ? 'messenger' : 'app';
      const t = { ...s.truth, work: undefined } as Truth;
      return {
         name: `${s.id} (${s.band}, ${s.difficulty}) ${mode}`,
         group: 'cooperative',
         truth: t,
         tier: tierOfPhp(s.truth.kept),
         channel,
         ev: mode === 'cold' ? ev({ hasHistory: true, hasBill: true }) : proven(s.truth.kept, { own: null }),
         reply: reply(s, channel)
      };
   });

const FACT_OK: Record<string, (r: Run) => boolean | null> = {
   kept: (r) => {
      const got = r.state.story.saidMonthly;
      const t = r.persona.truth.kept;
      return got == null ? null : tierOfPhp(got) === tierOfPhp(t) || Math.abs(got - t) <= 0.15 * t;
   },
   source: (r) => (r.decision.facts.source.status === 'not_given' ? null : r.decision.facts.source.value === r.persona.truth.source),
   payday: (r) => (r.decision.facts.payday.status === 'not_given' ? null : r.decision.facts.payday.value === r.persona.truth.payday),
   household: (r) =>
      r.decision.facts.household.status === 'not_given' ? null : r.decision.facts.household.value === r.persona.truth.household,
   debts: (r) => {
      const v = r.decision.facts.debts.value;
      if (r.decision.facts.debts.status === 'not_given') return null;
      const t = r.persona.truth.debts;
      const n = typeof v === 'number' ? v : v === 'd0' ? 0 : v === 'd1' ? 500 : v === 'd2' ? 2000 : v === 'd3' ? 4000 : null;
      return n == null ? false : (n === 0) === (t === 0) && (t === 0 || Math.abs(n - t) <= Math.max(0.3 * t, 300) || typeof v === 'string');
   }
};
export type IndependentReport = {
   n: number;
   stuck: number;
   overCap: number;
   avgQuestions: number;
   maxQuestions: number;
   /** Per fact: obtained / right / wrong (obtained but not the truth) / not obtained. */
   facts: Record<string, { got: number; right: number; wrong: number; missing: number; wrongCases: string[] }>;
   /** How the kept amount was understood on its first try. */
   keptFirstTry: { parser: number; ai: number; not: number };
   byBand: Record<string, { n: number; keptRight: number; pass: number; person: number; avgScore: number }>;
   aiWanted: number;
};
export const independentReport = (runs: Run[], scripts: Script[] = SCRIPTS): IndependentReport => {
   const facts: IndependentReport['facts'] = {};
   for (const f of Object.keys(FACT_OK)) {
      const res = runs.map((r) => ({ r, ok: FACT_OK[f](r) }));
      facts[f] = {
         got: res.filter((x) => x.ok !== null).length,
         right: res.filter((x) => x.ok === true).length,
         wrong: res.filter((x) => x.ok === false).length,
         missing: res.filter((x) => x.ok === null).length,
         wrongCases: res
            .filter((x) => x.ok === false)
            .map(
               (x) =>
                  `${x.r.persona.name.split(' ')[0]}: got ${JSON.stringify(f === 'kept' ? x.r.state.story.saidMonthly : x.r.decision.facts[f as FactId].value)}, truth ${JSON.stringify(x.r.persona.truth[f as keyof Truth])}`
            )
      };
   }
   const first = runs.map((r) => r.steps.find((s) => s.fact === 'kept' && s.kind === 'fact' && s.level === 1));
   const byBand: IndependentReport['byBand'] = {};
   runs.forEach((r, i) => {
      const b = (byBand[scripts[i].band] ??= { n: 0, keptRight: 0, pass: 0, person: 0, avgScore: 0 });
      const d = decide(r.state, r.ev);
      b.n += 1;
      b.keptRight += FACT_OK.kept(r) === true || d.provenPhp != null ? 1 : 0;
      b.pass += d.bar.passes ? 1 : 0;
      b.person += d.route === 'person' ? 1 : 0;
      b.avgScore += d.interviewScore;
   });
   for (const b of Object.values(byBand)) b.avgScore = Math.round(b.avgScore / b.n);
   return {
      n: runs.length,
      stuck: runs.filter((r) => r.stuck).length,
      overCap: runs.filter((r) => r.shown.length > r.capAtEnd).length,
      avgQuestions: Math.round((runs.reduce((n, r) => n + r.state.asked, 0) / runs.length) * 10) / 10,
      maxQuestions: Math.max(...runs.map((r) => r.state.asked)),
      facts,
      keptFirstTry: {
         parser: first.filter((s) => s?.how === 'parser').length,
         ai: first.filter((s) => s?.how === 'ai').length,
         not: first.filter((s) => s && s.how === 'not_given').length
      },
      byBand,
      aiWanted: runs.reduce((n, r) => n + r.aiCalls, 0)
   };
};
export const printIndependent = (title: string, r: IndependentReport): string =>
   [
      `${title}: ${r.n} applicants · stuck ${r.stuck} · over cap ${r.overCap} · questions average ${r.avgQuestions}, max ${r.maxQuestions} · AI wanted ${r.aiWanted} times (every call failed in this run)`,
      ...Object.entries(r.facts).map(([f, x]) => `   ${f}: right ${x.right}/${r.n} · wrong ${x.wrong} · not obtained ${x.missing}`),
      ...Object.entries(r.facts).flatMap(([f, x]) => x.wrongCases.map((w) => `      wrong ${f} — ${w}`)),
      `   kept, first try: parser read it ${r.keptFirstTry.parser}, not understood ${r.keptFirstTry.not}`,
      ...Object.entries(r.byBand).map(
         ([b, x]) =>
            `   band ${b}: n=${x.n} · kept right or proven ${x.keptRight} · passes the bar ${x.pass} · a person decides ${x.person} · average score ${x.avgScore}`
      )
   ].join('\n');
/** Both runs. The AI is never available here (every call fails): these numbers are the parser and the wording levels alone. */
export const runIndependent = () => ({
   cold: independentPersonas('cold').map((p) => run(p, 'fail')),
   proof: independentPersonas('proof').map((p) => run(p, 'fail'))
});

const rightValue = (fact: string, v: unknown, t: Truth): boolean => {
   if (fact === 'kept') return typeof v === 'number' && (tierOfPhp(v) === tierOfPhp(t.kept) || Math.abs(v - t.kept) <= 0.15 * t.kept);
   if (fact === 'debts') {
      const n = debtsMonthly(v as number | string);
      return n != null && (n === 0) === (t.debts === 0) && (t.debts === 0 || Math.abs(n - t.debts) <= Math.max(0.3 * t.debts, 300));
   }
   if (fact === 'proof_own') return v === 'mine_recent';
   return v === t[fact as 'source'];
};
export type ParserScore = Record<
   string,
   { try1: number; try2: number; wrong: number; unread: number; wrongCases: string[]; unreadCases: string[] }
>;
/**
 * For each fact and each of the 50 people: does the parser read the truth from try 1? If not, from try 2?
 * "wrong" = it read a value that is not the truth (the costly kind); "unread" = neither try was read (the
 * interview then shows buttons). A small figure whose unit would be asked back counts as read on that try.
 */
export const parserScore = (scripts: Script[] = SCRIPTS): ParserScore => {
   const out: ParserScore = {};
   for (const fact of ['kept', 'source', 'payday', 'debts', 'household', 'proof_own']) {
      const row = (out[fact] = { try1: 0, try2: 0, wrong: 0, unread: 0, wrongCases: [] as string[], unreadCases: [] as string[] });
      for (const s of scripts) {
         const t = { ...s.truth } as Truth;
         let settled = false;
         for (let i = 0; i < 2 && !settled; i += 1) {
            const u = understand(fact as FactId, s.say[fact][i]);
            const v = u.value !== undefined ? u.value : u.unit !== undefined ? (fact === 'kept' ? 'unit' : u.unit) : undefined;
            if (v === undefined) continue;
            settled = true;
            // A unit ask-back: right when some unit makes it the truth.
            const ok = v === 'unit' ? [22, 4, 2, 1].some((m) => rightValue('kept', (u.unit as number) * m, t)) : rightValue(fact, v, t);
            if (ok) row[i === 0 ? 'try1' : 'try2'] += 1;
            else {
               row.wrong += 1;
               row.wrongCases.push(
                  `${s.id} try ${i + 1}: "${s.say[fact][i]}" → ${JSON.stringify(v)} (truth ${JSON.stringify(fact === 'proof_own' ? 'mine_recent' : t[fact as 'kept'])})`
               );
            }
         }
         if (!settled) {
            row.unread += 1;
            row.unreadCases.push(`${s.id}: "${s.say[fact][0]}" / "${s.say[fact][1]}"`);
         }
      }
   }
   return out;
};
export const printParserScore = (p: ParserScore, n = SCRIPTS.length): string =>
   [
      `INDEPENDENT, the parser alone on what they typed (${n} people, 2 tries each, no AI):`,
      ...Object.entries(p).map(
         ([f, x]) =>
            `   ${f}: right on try 1 ${x.try1} · right on try 2 ${x.try2} · WRONG value ${x.wrong} · not read in two tries ${x.unread}`
      ),
      ...Object.entries(p).flatMap(([f, x]) => [
         ...x.wrongCases.map((w) => `      wrong ${f} — ${w}`),
         ...x.unreadCases.map((w) => `      unread ${f} — ${w}`)
      ])
   ].join('\n');
