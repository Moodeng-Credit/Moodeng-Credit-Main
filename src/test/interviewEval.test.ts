import { describe, expect, it } from 'vitest';

import { teamCardLines } from '@/lib/intake/interviewDecide';
import { personas, printReport, report, run } from '@/test/interviewSim';

// The evaluation harness as a test (the same run as scripts/interview-eval.ts): simulated applicants with
// ground-truth facts and scripted messy answers; the AI is a table. Targets from spec 3.9:
// everyone reaches a decision, nobody is asked more than their cap, and the key fact is obtained from at
// least 85% of the cooperative-but-messy applicants.
const all = personas();
const runs = all.map((p) => run(p));
const rep = report(runs);
const byName = (part: string) => {
   const r = runs.find((x) => x.persona.name.includes(part));
   if (!r) throw new Error(`no applicant "${part}"`);
   return r;
};

describe('income interview evaluation', () => {
   it('has at least 60 applicants across all five tiers', () => {
      expect(all.length).toBeGreaterThanOrEqual(60);
      expect(Object.keys(rep.byTier).sort()).toEqual(['1', '2', '3', '4', '5']);
      expect(new Set(all.map((p) => p.name)).size).toBe(all.length);
   });
   it('everyone reaches a decision; nobody is over their cap', () => {
      expect(rep.stuck).toEqual([]);
      expect(rep.finished).toBe(rep.applicants);
      expect(rep.overCap).toEqual([]);
      expect(rep.maxQuestions).toBeLessThanOrEqual(12);
      expect(rep.maxNoVideo).toBeLessThanOrEqual(8);
      expect(rep.ai.max).toBeLessThanOrEqual(4);
      expect(rep.videos.max).toBeLessThanOrEqual(7);
      for (const r of runs) {
         expect(r.shown.length, r.persona.name).toBeLessThanOrEqual(r.capAtEnd);
         expect(r.state.follows, r.persona.name).toBeLessThanOrEqual(3);
      }
   });
   it('cooperative-but-messy: the key fact is obtained in at least 85%, and it is the right value', () => {
      expect(rep.cooperative.n).toBeGreaterThanOrEqual(40);
      expect(rep.cooperative.keyFact / rep.cooperative.n).toBeGreaterThanOrEqual(0.85);
      expect(rep.cooperative.keyFactRight / rep.cooperative.n).toBeGreaterThanOrEqual(0.85);
   });
   it('still holds when every AI call fails, and when the AI is never called', () => {
      for (const mode of ['fail', 'none'] as const) {
         const r = report(all.map((p) => run(p, mode)));
         expect(r.stuck, mode).toEqual([]);
         expect(r.overCap, mode).toEqual([]);
         expect(r.cooperative.keyFact / r.cooperative.n, mode).toBeGreaterThanOrEqual(0.85);
      }
   });
   it('each named applicant ends as the spec says', () => {
      for (const r of runs) {
         const e = r.persona.expect;
         if (!e) continue;
         const d = r.decision;
         if (e.route) expect(d.route, r.persona.name).toBe(e.route);
         if (e.tier !== undefined) expect(d.tier, r.persona.name).toBe(e.tier);
         if (e.flag) expect(d.flags, r.persona.name).toContain(e.flag);
         if (e.unresolved) expect(d.unresolved.join(' | '), r.persona.name).toMatch(e.unresolved);
         if (e.why) expect(d.personWhy.join(' | '), r.persona.name).toMatch(e.why);
      }
   });
   it('uncooperative applicants end with a person deciding, never a guess', () => {
      for (const r of runs.filter((x) => x.persona.group === 'uncooperative')) expect(r.decision.route, r.persona.name).not.toBe('auto_ok');
   });
   it('₱40,000 said, ₱11,773 shown, "that was sales": tier follows the lower figure', () => {
      const r = byName('"benta yun"');
      expect(r.shown.map((q) => q.id)).toContain('follow:said_vs_shown');
      expect(r.shown.find((q) => q.id === 'follow:said_vs_shown')!.text).toBe(
         'Your proof shows about ₱11,773 a month. You told us ₱40,000. Help us understand.'
      );
      expect(r.decision).toMatchObject({ tier: 2, usedPhp: 11_000, provenPhp: 11_773, saidPhp: 11_000 });
      expect(r.decision.summary[0]).toBe('Keeps about ₱11,000 a month (bank statement).');
      expect(r.decision.summary[2]).toBe('Said ₱40,000 — that was sales.');
   });
   it('the construction case, four endings', () => {
      const foreman = byName('foreman and pay 4 workers');
      const asked = foreman.shown.filter((q) => q.contra === 'lump_vs_rate').map((q) => q.text);
      expect(asked[0]).toBe('You said ₱18,000 a month. The transfer was ₱100,000. Is that pay for more months, or for a whole team?');
      expect(asked[1]).toBe('Are you the foreman who pays others from the ₱100,000? You said ₱18,000 is yours each month.');
      expect(foreman.decision.unresolved).toEqual([]);
      expect(foreman.steps.find((s) => s.contra === 'lump_vs_rate' && s.resolved)).toMatchObject({
         level: 2,
         how: 'parser',
         parsed: 'team'
      });
      expect(foreman.decision.summary[2]).toBe('Big transfer explained: money for a team.');
      const six = byName('it’s 6 months');
      expect(six.state.contras.lump_vs_rate).toMatchObject({ status: 'resolved', answer: '6 months' });
      const dunno = byName('"I don’t know"');
      expect(dunno.decision.unresolved[0]).toBe('₱18,000 × 3 = ₱54,000 ≠ ₱100,000; no clear answer');
      expect(dunno.decision.summary[2]).toBe('Does not add up: ₱18,000 × 3 = ₱54,000 ≠ ₱100,000; no clear answer.');
      const silent = byName('100k — silence');
      expect(silent.decision.ended).toBe('silence');
      expect(silent.decision.route).toBe('person');
   });
   it('video cases: sales by video, no answer twice, pasted text after a failed recording, "show me"', () => {
      const vendor = byName('sales as take-home, by video');
      expect(vendor.steps.find((s) => s.contra === 'sales_vs_keep')).toMatchObject({ how: 'video', resolved: true, retakes: 1 });
      expect(vendor.decision.usedPhp).toBe(9_000);
      const twice = byName('does not answer the question, twice');
      expect(twice.shown.filter((q) => q.video === 'v_work').map((q) => q.level)).toEqual([1, 2]);
      expect(twice.shown.some((q) => q.kind === 'fact' && q.fact === 'source')).toBe(true);
      expect(twice.decision.facts.source.status).toBe('said');
      const pasted = byName('pasted AI-style');
      const cards = pasted.shown.filter((q) => q.video === 'v_work');
      expect(cards.map((q) => q.allowType)).toEqual([false, true]);
      expect(pasted.steps.find((s) => s.typedFallback)).toBeTruthy();
      expect(pasted.state.video.typed).toBe(1);
      const stall = byName('shows her stall');
      expect(stall.state.story).toMatchObject({ showVisible: 'stall', showMatches: true });
      expect(stall.decision.personWhy.join(' ')).not.toMatch(/show me/);
      const desk = byName('office desk');
      expect(desk.decision.unresolved.join(' ')).toContain('Says construction, "show me" video shows an office desk');
   });
   it('3.11: clean vendor, steady worker with betting, pressed applicant', () => {
      const clean = byName('3.11 clean vendor');
      expect(clean.decision.extra).toEqual(['🎲 Betting: none seen', '🧾 Falsehood signals: none', '🌡 calm']);
      const bet = byName('₱3,200 betting on 9 days');
      expect(bet.shown.find((q) => q.contra === 'betting_seen')!.text).toBe(
         'We see about ₱3,200 going out to apps and sites this month. Is that right?'
      );
      expect(bet.decision.betting).toMatchObject({ total: 3_200, days: 9, hold: true, saidLess: true });
      expect(bet.decision.extra[0]).toBe('🎲 Betting: ₱3,200 · 9 days · BingoPlus · said much less');
      expect(bet.decision.extra[1]).toBe('🧾 Falsehood signals: 1 · Said much less betting than the history shows');
      const pressed = byName('two lending apps');
      expect(pressed.decision.desperation).toMatchObject({
         band: 'desperate',
         note: 'If approved: start amount only; pace rules from day one.'
      });
      expect(pressed.decision.extra[2]).toMatch(/^🌡 desperate: /);
      expect(pressed.state.needToday).toBe(true);
      expect(pressed.decision.route).toBe('person');
   });
   it('prints the report', () => {
      const text = printReport(rep);
      expect(text).toContain('Reached a decision');
      expect(teamCardLines(byName('3.11 clean vendor').decision)).toHaveLength(9);
      expect(Object.keys(rep.byBand).length).toBeGreaterThanOrEqual(5);
      console.log(text.split('\n').slice(0, 18).join('\n'));
   });
});
