// The loan form's proof-of-income check and the server's (app_private.income_gate, migration 20261231235500) are the same rule:
// one table of cases, tried here and by supabase/tests/sent_before_we_read.sh. Change one, change both.
import { describe, expect, it } from 'vitest';

import { type IncomeDocFacts, incomeDocGate, parseSteps } from '@/lib/incomeDocSteps';

import cases from '../../supabase/tests/income_gate_cases.json';

const NOW = Date.parse('2026-12-31T12:00:00Z');
const ago = (minutes: number) => NOW - minutes * 60_000;
const factsOf = (c: (typeof cases)[number], holdUnread: boolean): IncomeDocFacts => ({
   steps: parseSteps(c.tiers),
   doc: c.doc ? { createdAt: ago(c.doc.age_min), months: c.doc.months, read: c.doc.read, approved: false } : null,
   latest: c.latest ? { id: 'made-up', createdAt: ago(c.latest.age_min), ...c.latest } : null,
   lastFundedAt: c.funded_min === null ? null : ago(c.funded_min),
   holdUnread
});

describe('the proof of income check, browser and server alike', () => {
   it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
      const gate = incomeDocGate(c.amount, factsOf(c, false), NOW);
      expect(gate.ok ? 'ok' : gate.missing).toBe(c.want);
   });

   it('with the server holding it, only a paper WE have not read lets the request go', () => {
      for (const c of cases) {
         const gate = incomeDocGate(c.amount, factsOf(c, true), NOW);
         const ours = c.want === 'waiting' || c.want === 'reading';
         expect(gate.ok, c.name).toBe(c.want === 'ok' || ours);
         expect(gate.ok && gate.held === true, c.name).toBe(ours);
         if (!gate.ok) expect(gate.missing, c.name).toBe(c.want);
      }
   });
});
