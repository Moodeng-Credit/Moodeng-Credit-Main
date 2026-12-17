// Switch signup_full_list OFF (rules.full_list not stamped): the cards, the end (tier, group, start, holds, flags,
// left over, call lines) and the interview's evidence, limits and first question are exactly what they were on
// origin/staging 9f7e544ef, before the full-list code existed. fixtures/signup-full-list-off.json was captured there
// from the made-up states in signupFullListStates.ts (GOLDEN_WRITE=1 writes it again: only ever on that commit).
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { firstOpenCard, visibleCards } from '@/lib/intake/cards';
import { evaluateIntake } from '@/lib/intake/evaluate';
import { evidenceOf, limitsOf, nextQuestion, seedState } from '@/lib/intake/interview';
import { type State, STATES } from '@/test/signupFullListStates';

import * as srvCards from '../../supabase/functions/_shared/intakeCards';
import * as srvEval from '../../supabase/functions/_shared/intakeEvaluate';
import * as srvInterview from '../../supabase/functions/_shared/intakeInterview';

const FILE = 'src/test/fixtures/signup-full-list-off.json';
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

type Snap = { name: string; cards: string[]; first: string | null; result: unknown; interview: unknown };
const snap = ({ name, a, r }: State): Snap => {
   const ev = evidenceOf(a, r);
   const s = seedState(a, ev);
   const q = nextQuestion(s, ev);
   return plain({
      name,
      cards: visibleCards(a, r).map((c) => c.id),
      first: firstOpenCard(a, r)?.id ?? null,
      result: evaluateIntake(a, r),
      interview: { ev, limits: limitsOf(s, ev), next: q.done ? { done: true, why: q.why } : { id: q.id, progress: q.progress } }
   });
};
const srvSnap = ({ name, a, r }: State): Snap => {
   const ev = srvInterview.evidenceOf(a, r);
   const s = srvInterview.seedState(a, ev);
   const q = srvInterview.nextQuestion(s, ev);
   return plain({
      name,
      cards: srvCards.visibleCards(a, r).map((c) => c.id),
      first: srvCards.firstOpenCard(a, r)?.id ?? null,
      result: srvEval.evaluateIntake(a, r),
      interview: {
         ev,
         limits: srvInterview.limitsOf(s, ev),
         next: q.done ? { done: true, why: q.why } : { id: q.id, progress: q.progress }
      }
   });
};

if (process.env.GOLDEN_WRITE === '1') writeFileSync(FILE, `[\n${STATES.map((s) => JSON.stringify(snap(s))).join(',\n')}\n]\n`);
const BASELINE = JSON.parse(readFileSync(FILE, 'utf8')) as Snap[];

describe('signup_full_list off: everything as on origin/staging', () => {
   it('covers the whole table (every work type, band, proof read and purpose, with and without the statement rule)', () => {
      expect(BASELINE.length).toBeGreaterThanOrEqual(450);
      expect(BASELINE.map((b) => b.name)).toEqual(STATES.map((s) => s.name));
      const outcomes = new Set(BASELINE.map((b) => (b.result as { outcome: string }).outcome));
      expect([...outcomes].sort()).toEqual(['held', 'not_yet', 'result']);
      const holds = new Set(BASELINE.flatMap((b) => (b.result as { holds: string[] }).holds));
      for (const h of ['costs', 'bet', 'late', 'unproven', 'incomplete', 'tier1_pass', 'tier1_not_now']) expect(holds, h).toContain(h);
   });
   it.each(STATES.map((s, i) => [s.name, i] as const))('%s: phone copy', (_name, i) => {
      expect(snap(STATES[i])).toEqual(BASELINE[i]);
   });
   it.each(STATES.map((s, i) => [s.name, i] as const))('%s: server copy', (_name, i) => {
      expect(srvSnap(STATES[i])).toEqual(BASELINE[i]);
   });
});
