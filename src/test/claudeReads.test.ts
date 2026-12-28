// @vitest-environment jsdom
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ClaudeRead } from '@/app/admin/claudeReads/claudeReadsModel';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));

const { default: ClaudeReadsSection } = await import('@/app/admin/claudeReads/ClaudeReadsSection');
const { betLooks, decidePath, geminiSaid, inOrder, missedBet, papersLine, tally, teamSaid } =
   await import('@/app/admin/claudeReads/claudeReadsModel');

// Admin → All tools → Claude's answers. Made-up people.
const row = (id: string, more: Partial<ClaudeRead> = {}): ClaudeRead => ({
   id,
   batch_at: '2026-12-27T12:00:00Z',
   user_id: `u-${id}`,
   pre_screening_id: null,
   name: `Person ${id}`,
   covers: [{ kind: 'income', id: `d-${id}`, at: '2026-12-27T09:00:00Z' }],
   outcome: 'lend',
   repay_chance: 88,
   read: {
      papers: [{ sent_as: 'income', type: 'payslip', from_who: 'ABC', name: 'P', from: null, to: null, readable: true, problem: null }],
      monthly_income: 18400,
      good: [{ sign: 'Pay lands twice a month', proof: '15 Nov +9,250' }],
      bad: [],
      why: 'Steady pay from one employer.',
      questions: []
   },
   main_ai: [{ kind: 'income', id: `d-${id}`, says: 'looks_good' }],
   judged: null,
   right_outcome: null,
   judged_note: null,
   judged_by: null,
   judged_at: null,
   team: [],
   ...more
});

describe('what each one said', () => {
   it('Gemini: the newest answer of each kind, then the most careful; an automatic yes or no counts, and a no stays', () => {
      expect(geminiSaid(row('1'))).toBe('lend');
      expect(
         geminiSaid(
            row('1', {
               main_ai: [
                  { kind: 'sign_up', id: 'a', says: 'good' },
                  { kind: 'income', id: 'b', says: 'needs_review' }
               ]
            })
         )
      ).toBe('ask');
      expect(geminiSaid(row('1', { main_ai: [{ kind: 'income', id: 'b', says: 'needs_review', auto: 'approved' }] }))).toBe('lend');
      expect(geminiSaid(row('1', { main_ai: [{ kind: 'income', id: 'b', says: 'needs_review', auto: 'declined' }] }))).toBe('reject');
      expect(geminiSaid(row('1', { main_ai: [{ kind: 'proof', id: 'b', says: 'serious' }] }))).toBe('reject');
      expect(geminiSaid(row('1', { main_ai: [] }))).toBeNull();
      const twice = (first: object, second: object) =>
         geminiSaid(
            row('1', {
               main_ai: [
                  { kind: 'income', id: 'b', at: '2026-12-27', says: null, ...second },
                  { kind: 'income', id: 'a', at: '2026-12-25', says: null, ...first }
               ]
            })
         );
      expect(twice({ says: 'resend' }, { says: 'looks_good' })).toBe('lend');
      expect(twice({ says: 'looks_good' }, { says: 'needs_review' })).toBe('ask');
      expect(twice({ auto: 'declined' }, { says: 'looks_good' })).toBe('reject');
   });
   it('says so when our app found betting and Claude did not: a paper Claude missed or never got', () => {
      const app = [
         { kind: 'history' as const, id: 'h', says: null, bet_php: 5790 },
         { kind: 'sign_up' as const, id: 's', says: 'good', bet_php: null }
      ];
      const read = row('1').read;
      expect(missedBet(row('1', { main_ai: app, read: { ...read, betting: { found: false, names: [], total_out: 0 } } }))).toBe(5790);
      expect(
         missedBet(row('1', { main_ai: app, read: { ...read, betting: { found: true, names: ['Bingo Plus'], total_out: 5790 } } }))
      ).toBe(0);
      expect(missedBet(row('1', { main_ai: [] }))).toBe(0);
   });

   it('says agent, gambler or cannot tell from the money, and when that does not fit what they say', () => {
      const bet = { found: true, names: ['Bingo Plus'], total_out: 3977 };
      // An answer from before the label: nothing shown.
      expect(betLooks(bet)).toBeNull();
      expect(betLooks({ ...bet, found: false, looks: 'gambler' })).toBeNull();
      expect(betLooks(null)).toBeNull();
      expect(
         betLooks({
            ...bet,
            came_back: 0,
            from_people: 0,
            people: 0,
            looks: 'gambler',
            they_say: 'for_others',
            looks_why: 'Paid from her own pay. '
         })
      ).toEqual({
         looks: 'a gambler',
         numbers: '₱3,977 to the sites, nothing came back, no money from other people',
         says: 'They say it was for other people.',
         why: 'Paid from her own pay.',
         clash: true
      });
      const agent = betLooks({
         ...bet,
         total_out: 38353,
         came_back: 1200,
         from_people: 41000,
         people: 14,
         looks: 'agent',
         they_say: 'agent'
      });
      expect(agent?.looks).toBe('an agent');
      expect(agent?.numbers).toBe('₱38,353 to the sites, ₱1,200 came back, ₱41,000 came in from 14 other people');
      expect(agent?.clash).toBe(false);
      // Saying "I bet myself" is never a clash, and "can't tell" is never one either.
      expect(betLooks({ ...bet, looks: 'gambler', they_say: 'self' })?.clash).toBe(false);
      expect(betLooks({ ...bet, looks: 'cant_tell', they_say: 'agent' })).toMatchObject({ looks: "can't tell", clash: false });
   });

   it('the team: only what a person decided, never an automatic one', () => {
      const team = (answer: string, by: string | null) => teamSaid(row('1', { team: [{ kind: 'income', answer, by }] }));
      expect(team('declined', 'George')).toBe('reject');
      expect(team('ask_again', 'team')).toBe('ask');
      for (const by of ['auto (AI lend)', 'AI (auto ❌: betting)', 'Papers pass', 'Papers last check'])
         expect(team('approved', by), by).toBeNull();
   });
   it('who was right: only answers a person marked, and Gemini only where it had answered', () => {
      const rows = [
         row('1', { judged: 'right', right_outcome: 'lend' }),
         row('2', { judged: 'wrong', right_outcome: 'reject', main_ai: [{ kind: 'proof', id: 'x', says: 'serious' }] }),
         row('3', { judged: 'right', right_outcome: 'lend', main_ai: [] }),
         row('4')
      ];
      expect(tally(rows)).toEqual({ toCheck: 1, judged: 3, claudeRight: 2, geminiJudged: 2, geminiRight: 2, both: 3, same: 2 });
   });
   it('not checked first, then where the two differ', () => {
      const rows = [row('done', { judged: 'right', right_outcome: 'lend' }), row('same'), row('differs', { outcome: 'reject' })];
      expect(inOrder(rows).map((r) => r.id)).toEqual(['differs', 'same', 'done']);
   });
   it('names the papers, and opens the page where the team decides', () => {
      const p = row('1').read.papers![0];
      expect(papersLine([p, p, { ...p, type: 'gcash_history' }])).toBe('Payslip (2 files), GCash history');
      expect(decidePath(row('1'))).toBe('/admin/user/u-1');
      expect(decidePath(row('1', { covers: [{ kind: 'sign_up', id: 's1', at: '' }] }))).toBe('/admin/pre-screening?screen=s1');
   });
});

describe('the page', () => {
   let root: Root;
   let box: HTMLDivElement;
   const open = () => act(async () => root.render(createElement(MemoryRouter, null, createElement(ClaudeReadsSection))));
   const button = (name: string) => [...box.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(name));
   const tap = (name: string) => act(async () => button(name)!.click());
   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
      rpc.mockReset();
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      box.remove();
   });

   it('shows the answer with its proof next to Gemini’s, and says nothing here decides', async () => {
      rpc.mockResolvedValue({
         data: [row('1', { outcome: 'ask', read: { ...row('1').read, questions: ['Who sent the ₱5,000?'] } })],
         error: null
      });
      await open();
      const text = box.textContent!;
      for (const words of [
         'Person 1',
         'ClaudeAsk first',
         'GeminiLend',
         'Proof: 15 Nov +9,250',
         'About ₱18,400 a month',
         'Who sent the ₱5,000?',
         'Nothing here approves'
      ])
         expect(text).toContain(words);
      // Names, pay and papers: never in a recording.
      expect(box.querySelector('section')!.classList.contains('ph-no-capture')).toBe(true);
   });
   it('right is one tap; it only marks the answer, no approval call', async () => {
      rpc.mockResolvedValue({ data: [row('1')], error: null });
      await open();
      rpc.mockResolvedValue({ data: null, error: null });
      await tap('Claude is right');
      expect(rpc.mock.calls.map((c) => c[0])).toEqual(['admin_claude_reads', 'admin_judge_claude_read']);
      expect(rpc.mock.calls[1][1]).toEqual({ p_id: '1', p_judged: 'right', p_right_outcome: null, p_note: null });
      expect(box.textContent).toContain('All checked');
   });
   it('wrong asks for the right answer first, never the same one', async () => {
      rpc.mockResolvedValue({ data: [row('1')], error: null });
      await open();
      await tap('Claude is wrong');
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(button('Lend')).toBeUndefined();
      rpc.mockResolvedValue({ data: null, error: null });
      await tap('Reject');
      expect(rpc.mock.calls[1][1]).toMatchObject({ p_judged: 'wrong', p_right_outcome: 'reject' });
   });
   it('a failed read says so, never "no answers"', async () => {
      rpc.mockResolvedValue({ data: null, error: { message: 'no network' } });
      await open();
      expect(box.textContent).toContain('Couldn’t load the answers');
      expect(box.textContent).not.toContain('No answers yet');
   });
   it('a mark that did not save says so and keeps the buttons', async () => {
      rpc.mockResolvedValue({ data: [row('1')], error: null });
      await open();
      rpc.mockResolvedValue({ data: null, error: { message: 'no network' } });
      await tap('Claude is right');
      expect(box.textContent).toContain('Not saved');
      expect(button('Claude is right')).toBeTruthy();
   });
   it('with betting: its own list, a pill for each label, and says when there is no label yet', async () => {
      const bet = (id: string, looks?: 'agent' | 'gambler' | 'cant_tell') =>
         row(id, { read: { ...row(id).read, betting: { found: true, names: ['Bingo Plus'], total_out: 3977, looks } } });
      rpc.mockResolvedValue({
         data: [
            row('plain'),
            bet('a', 'agent'),
            bet('g', 'gambler'),
            bet('c', 'cant_tell'),
            { ...bet('n'), judged: 'right', right_outcome: 'lend' }
         ],
         error: null
      });
      await open();
      const chip = button('With betting')!;
      expect(chip.textContent).toBe('With betting 4');
      expect(chip.getAttribute('aria-pressed')).toBe('false');
      await tap('With betting');
      expect(button('With betting')!.getAttribute('aria-pressed')).toBe('true');
      const cards = [...box.querySelectorAll('[data-testid="claude-read"]')];
      expect(cards).toHaveLength(4);
      const card = (id: string) => cards.find((c) => c.querySelector('h2')!.textContent === `Person ${id}`)!;
      const pill = (id: string, words: string) =>
         [...card(id).querySelectorAll('.bento-state[data-pill]')].find((p) => p.textContent === words)?.getAttribute('data-tone');
      expect(pill('a', 'Looks like an agent')).toBe('warn');
      expect(pill('g', 'Looks like a gambler')).toBe('bad');
      expect(pill('c', "Can't tell")).toBe('plain');
      const NO_LABEL = 'Agent or gambler: no label yet. Claude writes it from the next batch on.';
      expect(cards.filter((c) => c.textContent!.includes(NO_LABEL))).toEqual([card('n')]);
      // The sentence with the numbers stays under it.
      expect(card('g').textContent).toContain('From the money, this looks like: a gambler. ₱3,977 to the sites');
   });
   it('nobody with betting: the list says so, not "all checked"', async () => {
      rpc.mockResolvedValue({ data: [row('1')], error: null });
      await open();
      expect(box.textContent).not.toContain('no label yet');
      await tap('With betting');
      expect(box.textContent).toContain('Claude found no betting in the last 30 days.');
   });
});
