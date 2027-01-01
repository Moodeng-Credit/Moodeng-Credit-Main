// @vitest-environment jsdom
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminProofRequest } from '@/app/admin/adminSupabase';
import { countAppLinks, type LinkAnswer, linkLine, linkMove, type MarkedLink, paperState, paperStates } from '@/app/admin/proof/linkMarks';

const { rpc, rows } = vi.hoisted(() => ({ rpc: vi.fn(), rows: { list: [] as unknown[] } }));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      rpc,
      from: (table: string) => {
         const chain: Record<string, unknown> = {};
         const all = () => rows.list as AdminProofRequest[];
         let status: string | null = null;
         for (const m of ['select', 'is', 'neq', 'in', 'order', 'limit']) chain[m] = () => chain;
         chain.eq = (column: string, value: string) => {
            if (column === 'status') status = value;
            return chain;
         };
         chain.then = (done: (got: unknown) => unknown) =>
            Promise.resolve({
               data: table === 'proof_requests' ? all().filter((r) => !status || r.status === status) : [],
               error: null
            }).then(done);
         return chain;
      }
   })
}));
vi.mock('@/app/admin/home/homeWorkStore', () => ({ homeWorkDone: vi.fn() }));
vi.mock('@/app/admin/useAdminLive', () => ({ useAdminLiveReload: vi.fn() }));
vi.mock('@/app/admin/PaperWarnings', () => ({
   PaperWarnings: () => null,
   usePaperWarnings: () => () => ({ loading: false, lines: [], at: null })
}));

const { default: ProofRequestsSection } = await import('@/app/admin/ProofRequestsSection');

// Whose move is a proof link (proof/linkMarks.ts), and what its card shows. Made-up people.
const NOW = Date.parse('2026-12-28T06:00:00Z');
const hoursAgo = (hours: number, now = NOW) => new Date(now - hours * 3_600_000).toISOString();
const link = (more: Partial<MarkedLink> = {}): MarkedLink => ({
   id: 'l1',
   status: 'submitted',
   submitted_at: hoursAgo(3),
   items: [{ id: 'papers_bill', label: 'Electric bill' }],
   ...more
});
const says = (more: Partial<LinkAnswer> = {}): LinkAnswer => ({
   id: 'l1',
   mark: 'person',
   why: null,
   code: null,
   app_asks: 0,
   asks: false,
   closes: false,
   ...more
});
const clean = says({ mark: 'clean', closes: true });
const missing = says({ mark: 'missing', why: 'something missing: Electric bill', code: 'read', asks: true });

describe('one paper', () => {
   it('every mark has its words, and the reason of the read', () => {
      const why = 'The page is cut off.';
      expect(paperState({ item: 'a', mark: 'ok' })).toEqual({ tone: 'good', words: 'Filled out correctly' });
      expect(paperState({ item: 'a', mark: 'missing', why })).toEqual({ tone: 'warn', words: 'Something missing', why });
      expect(paperState({ item: 'a', mark: 'problem', why })).toEqual({ tone: 'bad', words: 'Problem found', why });
      expect(paperState({ item: 'a', mark: 'unseen', why })).toEqual({ tone: 'plain', words: 'Not read yet' });
      expect(paperState(undefined)).toEqual({ tone: 'plain', words: 'Not read yet' });
   });
   it('a read from before their last send, or before their last answers, says nothing about it', () => {
      const words = (more: Partial<MarkedLink>) => paperStates(link(more)).get('papers_bill')?.words;
      const ai_read = { at: hoursAgo(2), marks: [{ item: 'papers_bill', mark: 'ok' as const }] };
      expect(words({ ai_read })).toBe('Filled out correctly');
      expect(words({ ai_read, submitted_at: hoursAgo(1) })).toBe('Not read yet');
      expect(words({ ai_read, ai_ask: { done_at: hoursAgo(1) } })).toBe('Not read yet');
      // Never sent, or closed before papers had marks: nothing to say.
      expect(words({ status: 'open', submitted_at: null })).toBeUndefined();
      expect(words({ status: 'reviewed' })).toBeUndefined();
      expect(words({ status: 'reviewed', ai_read })).toBe('Filled out correctly');
   });
});

describe('whose move, and the one line', () => {
   const both = (answer: LinkAnswer | null | undefined, more: Partial<MarkedLink> = {}) => [
      linkMove(link(more), answer, NOW).whose,
      linkLine(link(more), answer, NOW)
   ];
   it('clean: the app closes it', () => {
      expect(both(clean)).toEqual(['app', 'All filled out correctly. The app closes this by itself. Nothing to do.']);
      expect(both({ ...clean, closes: false })).toEqual(['team', 'All filled out correctly. One of you decides.']);
   });
   it('something missing and one paper they can’t get: the app asks, and a person still decides that one', () => {
      expect(both({ ...missing, also: 'they say they cannot get: Where your pay arrives' })).toEqual([
         'app',
         'Something missing: Electric bill. The app asks them again by itself, between 8 AM and 9 PM Philippine time. Also: they say they cannot get: Where your pay arrives. One of you decides that.'
      ]);
   });
   it('something missing: the app asks, 2 times at most', () => {
      expect(both(missing)).toEqual([
         'app',
         'Something missing: Electric bill. The app asks them again by itself, between 8 AM and 9 PM Philippine time. Nothing to do.'
      ]);
      expect(both({ ...missing, asks: false, app_asks: 2 })).toEqual([
         'team',
         'Something missing: Electric bill. The app asked 2 times. Now one of you asks.'
      ]);
      expect(both({ ...missing, asks: false })).toEqual(['team', 'Something missing: Electric bill. One of you decides.']);
   });
   it('a problem, and what only a person can decide', () => {
      expect(both(says({ mark: 'problem', why: 'problem found: Payslip' }))).toEqual([
         'team',
         'Problem found: Payslip. One of you decides.'
      ]);
      expect(both(says({ why: 'they say they cannot get one of them: a person decides' }))).toEqual([
         'team',
         'One of you decides: they say they cannot get one of them.'
      ]);
   });
   it('not read yet: the AI has one hour', () => {
      const wait = says({ mark: 'wait', why: 'not read yet' });
      expect(both(wait, { submitted_at: hoursAgo(0.9) })).toEqual(['app', 'Not read yet. Our AI reads it by itself.']);
      expect(both(wait, { submitted_at: hoursAgo(1) })).toEqual(['team', 'One of you decides: not read yet.']);
   });
   it('the app had its time and did not do it: back to the team (a day to close, two days to ask)', () => {
      expect(linkMove(link({ submitted_at: hoursAgo(24) }), clean, NOW).whose).toBe('app');
      // Before it asks again it gives them a day to answer our own questions, and it does not write at night.
      expect(linkMove(link({ submitted_at: hoursAgo(47.9) }), missing, NOW)).toEqual({ whose: 'app', does: 'asks' });
      for (const [answer, hours] of [
         [clean, 24.1],
         [missing, 48.1]
      ] as const) {
         const [whose, line] = both(answer, { submitted_at: hoursAgo(hours) });
         expect(whose).toBe('team');
         expect(line).toContain('The app did not get to it.');
         expect(line).not.toContain('Nothing to do');
      }
   });
   it('about betting: always the team, whatever the answer', () => {
      for (const id of ['bet_names', 'agent_proof'])
         for (const answer of [clean, missing])
            expect(both(answer, { items: [{ id: 'papers_bill' }, { id }] })).toEqual(['team', 'One of you decides: about betting.']);
      expect(both(clean, { items: [{ id: 'better_photo' }] })[0]).toBe('app');
   });
   it('no answer from the database: the team, and nothing is promised', () => {
      for (const answer of [null, undefined]) expect(both(answer)).toEqual(['team', null]);
      expect(both(says({ mark: null }))).toEqual(['team', null]);
   });
   it('counts what the app does', () => {
      const moves = [clean, missing, missing, says()].map((answer) => linkMove(link(), answer, NOW));
      expect(countAppLinks(moves)).toEqual({ total: 3, asks: 2, closes: 1 });
   });
});

describe('the card', () => {
   let host: HTMLDivElement;
   let root: Root;
   const request = (more: Partial<AdminProofRequest> = {}): AdminProofRequest => ({
      id: 'l1',
      token: 'made-up',
      items: [{ id: 'papers_bill', kind: 'proof', label: 'Electric bill' }],
      message: null,
      status: 'submitted',
      answers: {},
      files: [],
      created_by: null,
      created_at: hoursAgo(5, Date.now()),
      expires_at: hoursAgo(-100, Date.now()),
      sent_at: null,
      sent_via: null,
      opened_at: null,
      submitted_at: hoursAgo(3, Date.now()),
      submit_count: 1,
      review: null,
      review_note: null,
      reviewed_at: null,
      reviewed_by: null,
      app_asks: 0,
      ai_read: { lines: ['A bill.'], worry: 'none', at: hoursAgo(2, Date.now()), marks: [{ item: 'papers_bill', mark: 'ok' }] },
      user: { id: 'u1', username: 'mango_test', display_name: 'Mango Test', loan_access_status: 'none', account_status: 'active' },
      ...more
   });
   const show = async (row: AdminProofRequest, answers: LinkAnswer[] | null, view = '') => {
      rows.list = [row];
      rpc.mockImplementation(async (name: string) =>
         name === 'admin_link_marks' && answers ? { data: answers, error: null } : { data: null, error: { message: 'not there' } }
      );
      await act(async () =>
         root.render(
            createElement(
               MemoryRouter,
               { initialEntries: [`/admin/proof-requests${view && `?show=${view}`}`] },
               createElement(ProofRequestsSection)
            )
         )
      );
      await act(async () => new Promise((done) => setTimeout(done, 20)));
   };
   const buttons = () => [...host.querySelectorAll('li button')].map((b) => b.textContent ?? '');
   const has = (words: string) => buttons().some((b) => b.includes(words));
   const chip = (words: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith(words))?.textContent;

   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      host = document.body.appendChild(document.createElement('div'));
      root = createRoot(host);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      host.remove();
   });

   it('a clean link: no buttons, only "Decide by hand", which unfolds them', async () => {
      await show(request(), [clean], 'app');
      expect([chip('Needs you'), chip('The app is on it')]).toEqual(['Needs you0', 'The app is on it1']);
      expect(host.querySelector('[data-testid="proof-next"]')?.textContent).toContain('The app closes this by itself.');
      expect(host.querySelector('[data-testid="paper-state"]')?.textContent).toBe('Filled out correctly');
      expect([has('Looks good'), has('Ask again'), has('Decide by hand')]).toEqual([false, false, true]);
      await act(async () =>
         [...host.querySelectorAll<HTMLButtonElement>('li button')].find((b) => b.textContent === 'Decide by hand')?.click()
      );
      expect([has('Looks good'), has('Ask again'), has('Decide by hand')]).toEqual([true, true, false]);
   });
   it('a problem: under "Needs you", with both buttons and the reason', async () => {
      const marks = [{ item: 'papers_bill', mark: 'problem' as const, why: 'Another name is on it.' }];
      await show(request({ ai_read: { ...request().ai_read!, marks } }), [says({ mark: 'problem', why: 'problem found: Electric bill' })]);
      expect(chip('Needs you')).toBe('Needs you1');
      expect(host.querySelector('[data-testid="paper-state"]')?.textContent).toBe('Problem foundAnother name is on it.');
      expect([has('Looks good'), has('Ask again'), has('Decide by hand')]).toEqual([true, true, false]);
   });
   it('no answer from the database: the same card with its buttons', async () => {
      await show(request(), null);
      expect([has('Looks good'), has('Ask again'), has('Decide by hand')]).toEqual([true, true, false]);
      expect(host.querySelector('[data-testid="proof-next"]')).toBeNull();
   });
   it('betting and a paper nobody read stay in sight; the AI’s read opens on a tap', async () => {
      await show(
         request({
            bet_find: {
               at: hoursAgo(2, Date.now()),
               names: [{ name: 'Sample Casino', count: 6 }],
               php: 4000,
               open: 0,
               counts: true,
               paths: []
            },
            papers: [{ id: 'papers_payslips', label: 'The payslip', file: 'u1/payslip.jpg' }]
         }),
         null
      );
      expect(host.querySelector('[data-testid="proof-betting"]')?.textContent).toContain('Sample Casino');
      expect(host.querySelector('[data-testid="unread-paper"]')?.textContent).toContain('The payslip: our AI could not read it.');
      expect(host.textContent).not.toContain('A bill.');
      await act(async () =>
         [...host.querySelectorAll<HTMLButtonElement>('li button')].find((b) => b.textContent?.includes('What the AI read'))?.click()
      );
      expect(host.textContent).toContain('A bill.');
   });
   it('closed or asked again by the app says so, and a person keeps "Looks good"', async () => {
      const closed = { status: 'reviewed' as const, review: 'ok' as const, reviewed_at: hoursAgo(1, Date.now()) };
      await show(request({ ...closed, reviewed_by: 'Papers read clean' }), [], 'all');
      const pill = () => host.querySelector('.papers-answer .bento-state[data-pill]')?.textContent;
      expect(pill()).toBe('Filled out correctly · closed by the app');
      await act(async () => root.unmount());
      root = createRoot(host);
      await show(request({ ...closed, reviewed_by: 'Team member' }), [], 'all');
      expect(pill()).toBe('Looks good');
      await act(async () => root.unmount());
      root = createRoot(host);
      const asked = { status: 'open' as const, review: 'ask_again' as const, review_note: 'Please send the whole page.', app_asks: 1 };
      await show(request({ ...asked, reviewed_by: 'Papers ask again' }), [], 'all');
      expect(host.textContent).toContain('The app asked again (1 of 2): “Please send the whole page.”');
   });
});
