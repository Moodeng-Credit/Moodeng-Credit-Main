import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pipelineRow } from '@/app/admin/requestPipeline';
import { PIPELINE_FIXTURES } from '@/app/admin/requestPipelineFixtures';
import { type Branch, layoutMap } from '@/app/admin/rulesMap/mapLayout';
import { EFFECT, GROUPS, groupsOf, OTHER, ruleForLine, ruleOn, RULES, rulesOf, say } from '@/app/admin/rulesMap/rulesCatalog';
import { requestMap, signupMap, type SignupRow } from '@/app/admin/rulesMap/rulesMatch';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loadRules = vi.fn();
const loadSignup = vi.fn();
const loadPapers = vi.fn();
vi.mock('@/app/admin/rulesMap/mapData', () => ({
   loadRules: (...a: unknown[]) => loadRules(...a),
   loadSignup: (...a: unknown[]) => loadSignup(...a),
   loadPapers: (...a: unknown[]) => loadPapers(...a)
}));
const { default: RulesMap } = await import('@/app/admin/rulesMap/RulesMap');

// Made-up people.
const person = (more: Partial<SignupRow> = {}): SignupRow => ({
   name: 'Test Person',
   score: 49,
   questions: [
      { id: 'intro', text: 'Introduce yourself' },
      { id: 'job', text: 'What is your job?' }
   ],
   answers: [
      { q: 'intro', video: 'v.webm' },
      { q: 'job', text: 'Shop keeper' }
   ],
   income_files: [{ name: 'a.pdf' }],
   grade: {
      gambling: { count: 3, names: [{ name: 'Lucky Reels', count: 3 }] },
      goal_check: {
         goals: [
            { goal: 'repay', result: 'missing', because: 'No pay is shown.' },
            { goal: 'who', result: 'proven', because: 'Same name.' }
         ]
      },
      flags: ['Income mismatch: says 40,000, shows 9,000', 'something nobody wrote a rule for'],
      income: { score: 4, note: 'Weak.', read: { doc_type: 'gcash_history', monthly_in: 9000 } }
   },
   team_decision: 'not_fit',
   team_decided_by: 'auto: gambling in their history',
   team_reason: 'Lucky Reels in their money history',
   ...more
});

describe('the list of rules', () => {
   it('has one home for every rule and plain words for all of it', () => {
      expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
      expect(groupsOf('new').length + groupsOf('loan').length).toBe(GROUPS.length);
      for (const g of GROUPS) expect(rulesOf(g.id).length, g.id).toBeGreaterThan(0);
      for (const r of RULES) {
         expect(
            GROUPS.some((g) => g.id === r.group),
            r.id
         ).toBe(true);
         for (const words of [r.name, say(r.when, null), say(r.then, null)]) {
            expect(words, r.id).toBeTruthy();
            expect(words, r.id).not.toMatch(/undefined|NaN|\[object|—/);
         }
      }
   });

   it('does not guess whether a rule is on when the switches could not be read', () => {
      const switched = RULES.filter((r) => r.on);
      expect(switched.length).toBeGreaterThan(0);
      for (const r of switched) expect(ruleOn(r, null)).toBeNull();
   });

   it('puts the lines the AI really writes under the right rule', () => {
      const of = (line: string) => ruleForLine(line, 'new').id;
      expect(of('no proof of income provided')).toBe('noproof');
      expect(of('🎰 Gambling in their statement: Lucky Reels (1 line)')).toBe('bet');
      expect(of('🎰 Small betting in their statement: Lucky Reels (1 line, ₱10)')).toBe('betsmall');
      expect(of('🎰 Betting in their statement: Lucky Reels (3 lines, amount not read)')).toBe('betsmall');
      expect(of('money doesn’t fit them: frequent gambling transactions'.replace('’', "'"))).toBe('betai');
      expect(of("money doesn't fit them: high inflow for a small shop")).toBe('bigmoney');
      expect(of('says ₱20,000, document shows about ₱150,000 monthly in')).toBe('mismatch');
      expect(of('photo 2 of 3 cannot be read (blurry). Nothing was counted: ask for it again.')).toBe('oneunread');
      expect(of('income proof not readable')).toBe('unreadable');
      expect(of('a sentence no rule knows')).toBe(OTHER.new.id);
   });
});

describe('one person', () => {
   it('shows what they sent, the rules it set off and the rule that ended it', () => {
      const map = signupMap(person());
      expect(map.sent.map((s) => s.id)).toEqual(['video', 'answers', 'proof']);
      const hit = (id: string) => map.hits.find((h) => h.rule.id === id);
      expect(hit('bet')).toMatchObject({ from: 'proof', lines: ['Lucky Reels (3 lines)'] });
      expect(hit('goal_repay')?.lines).toEqual(['Not shown: No pay is shown.']);
      expect(hit('goal_who')).toBeUndefined();
      expect(hit(OTHER.new.id)?.lines).toEqual(['something nobody wrote a rule for']);
      expect(map.outcome).toMatchObject({ words: 'No, by a rule', by: 'rule', ruleIds: ['bet'] });
   });

   it('does not blame a rule for what a person decided', () => {
      const map = signupMap(person({ team_decided_by: 'George (via Claude)', team_reason: 'Not now' }));
      expect(map.outcome).toMatchObject({ words: 'No, by a person', by: 'person', ruleIds: [] });
   });

   it('says the same line once, whatever signs are around it', () => {
      const map = signupMap(
         person({
            auto_check: { flags: ['job photo #1: skipped (ran out of time)'] },
            grade: { flags: ['📸 job photo 1: skipped (ran out of time)'] }
         })
      );
      expect(map.hits.find((h) => h.rule.id === 'jobphoto')?.lines).toHaveLength(1);
   });

   it('every request in the made-up set gets a map whose deciding rules are on it', () => {
      for (const f of PIPELINE_FIXTURES) {
         const map = requestMap(f, [], [], pipelineRow(f, Date.now()).headline);
         const drawn = new Set(map.hits.map((h) => h.rule.id));
         for (const id of map.outcome.ruleIds) expect(drawn.has(id), `${f.user_id} ${id}`).toBe(true);
         for (const h of map.hits)
            expect(
               map.sent.some((s) => s.id === h.from),
               h.from
            ).toBe(true);
      }
   });

   it('a request a rule turned down reads as turned down, not as on the board', () => {
      const f = structuredClone(PIPELINE_FIXTURES.find((x) => x.request)!);
      f.request!.hold = 'not_sent';
      const row = pipelineRow(f, Date.now());
      expect(row.stage).toBe('our_check');
      expect(row.headline).toContain('a rule turned it down');
      const map = requestMap(
         f,
         [],
         [{ user_id: f.user_id, reasons: ['gambling'], mode: 'on', created_at: f.request!.created_at }],
         row.headline
      );
      expect(map.outcome).toMatchObject({ words: 'Turned down by a rule', ruleIds: ['d_bet'] });
   });
});

describe('the drawing', () => {
   const size = { w: 100, h: 40, gapX: 20, gapY: 10 };
   const tree = (groups: number, each: number): Branch => ({
      id: 'root',
      children: Array.from({ length: groups }, (_, g) => ({
         id: `g${g}`,
         children: Array.from({ length: each + (g % 3) }, (_, r) => ({ id: `g${g}r${r}` }))
      }))
   });
   it.each([
      [tree(1, 1), {}],
      [tree(7, 0), {}],
      [tree(11, 6), { bothSides: true }],
      [tree(5, 4), { end: { id: 'end', from: ['g0r0'] } }]
   ])('no box covers another and nothing falls outside', (root, opts) => {
      const map = layoutMap(root, size, opts);
      const all = [...map.spots.values()];
      all.forEach((a, i) => {
         expect(a.x).toBeGreaterThanOrEqual(0);
         expect(a.y).toBeGreaterThanOrEqual(0);
         expect(a.x + size.w).toBeLessThanOrEqual(map.width);
         expect(a.y + size.h).toBeLessThanOrEqual(map.height + 0.01);
         for (const b of all.slice(i + 1)) expect(Math.abs(a.x - b.x) >= size.w || Math.abs(a.y - b.y) >= size.h).toBe(true);
      });
      for (const l of map.links) expect(map.spots.has(l.from) && map.spots.has(l.to)).toBe(true);
   });
});

describe('on the page', () => {
   let root: Root;
   let host: HTMLDivElement;
   const button = (words: string) => {
      const hit = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(words));
      if (!hit) throw new Error(`no button: ${words}`);
      return hit;
   };
   const tap = (words: string) => act(async () => button(words).click());
   const pick = (id: string) =>
      act(async () => {
         const select = host.querySelector('select')!;
         select.value = id;
         select.dispatchEvent(new Event('change', { bubbles: true }));
      });
   beforeEach(async () => {
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
      loadRules.mockReset().mockResolvedValue({ switches: { goal_check: 'on' }, declines: [] });
      loadSignup.mockReset().mockResolvedValue(person());
      loadPapers.mockReset().mockResolvedValue([]);
      await act(async () => root.render(createElement(RulesMap, { side: 'new', people: [{ id: 'p1', name: 'Test Person', note: 'no' }] })));
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      host.remove();
   });

   it('loads nothing until it is opened', async () => {
      expect(loadRules).not.toHaveBeenCalled();
      expect(host.querySelector('select')).toBeNull();
      await tap('Show the map');
      await vi.waitFor(() => expect(host.querySelector('select')).not.toBeNull());
      expect(loadRules).toHaveBeenCalledTimes(1);
   });

   it('opens a group, then a rule, then a person', async () => {
      await tap('Show the map');
      await vi.waitFor(() => expect(host.querySelector('select')).not.toBeNull());
      const group = groupsOf('new')[0];
      const rule = rulesOf(group.id)[0];
      expect(host.textContent).not.toContain(rule.name);
      await tap(group.name);
      await tap(rule.name);
      expect(host.textContent).toContain('Goes off when');
      await tap(EFFECT.no.name);
      expect(host.textContent).toContain(RULES.find((r) => r.effect === 'no' && groupsOf('new').some((g) => g.id === r.group))!.name);
      await pick('p1');
      expect(host.textContent).toContain('No, by a rule');
      expect(host.textContent).toContain('This one decided');
      await tap('This one decided');
      expect(host.textContent).toContain('Lucky Reels (3 lines)');
   });

   it('still works when the switches cannot be read', async () => {
      loadRules.mockRejectedValue(new Error('down'));
      await tap('Show the map');
      await vi.waitFor(() => expect(host.querySelector('[role=alert]')?.textContent).toContain('Could not read which rules are on'));
      expect(host.textContent).toContain(groupsOf('new')[0].name);
   });
});
