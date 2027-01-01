// @vitest-environment jsdom
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
   askLine,
   daysInWords,
   daysText,
   historyAsk,
   missingLine,
   onFileLine,
   onlyMissing,
   paperOfItem,
   parseStillNeeded,
   waitingLine,
   warningFor
} from '@/app/admin/proof/stillNeeded';
import ProofRequestComposer from '@/app/admin/ProofRequestComposer';

// The link form says what is on file, what is missing and what we asked in the last 24 hours. Made-up people, papers and days.
const api = vi.hoisted(() => ({
   agentProofPicks: vi.fn(),
   createProofRequest: vi.fn(),
   openProofLinks: vi.fn(),
   resendProofRequest: vi.fn()
}));
vi.mock('@/app/admin/adminSupabase', () => api);
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
vi.mock('@/app/admin/stillOwes', () => ({ loadStillOwes: () => Promise.resolve(null) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const paper = (over: Record<string, unknown> = {}) => ({
   id: 'papers_history',
   label: 'Two months of GCash or bank history',
   done: false,
   state: 'not_enough',
   account: 'gcash',
   have: [{ from: '2026-03-10', to: '2026-03-28' }],
   missing: [
      { from: '2026-02-08', to: '2026-03-09' },
      { from: '2026-03-29', to: '2026-04-07' }
   ],
   asked: 4,
   last_asked_at: '2026-04-08T13:32:00Z',
   ...over
});
const payslips = paper({
   id: 'papers_payslips',
   label: 'Payslips for the whole month',
   done: true,
   account: null,
   have: [],
   missing: [],
   asked: 1
});
const electric = paper({ id: 'papers_electric', label: 'Electric bill', account: null, have: [], missing: [], asked: 5 });
const raw = (papers: unknown[] = [paper(), payslips]) => ({
   papers,
   asks: [{ at: '2026-04-08T13:32:00Z', by: 'team', paper: 'papers_history', words: 'GCash or Maya history', ref: 'r1' }],
   asked_24h: 6,
   open_links: 2
});
const parsed = (papers?: unknown[]) => {
   const needed = parseStillNeeded(raw(papers));
   if (!needed) throw new Error('not parsed');
   return needed;
};

describe('reading the answer', () => {
   it('another shape is nothing at all', () => {
      for (const junk of [null, undefined, 'x', 3, [], {}, { papers: 'no' }, { papers: null }]) expect(parseStillNeeded(junk)).toBeNull();
   });
   it('broken rows are left out, the good ones stay', () => {
      const needed = parseStillNeeded({
         papers: [null, 5, { id: 'x' }, paper({ account: 'paypal', have: null, missing: [], asked: 'many' })],
         asks: [null, { at: 'never', by: 'team' }, { at: '2026-04-08T13:32:00Z', by: 'robot' }, { at: '2026-04-08T13:32:00Z', by: 'ai' }],
         asked_24h: -2
      });
      expect(needed?.papers).toEqual([
         {
            id: 'papers_history',
            label: 'Two months of GCash or bank history',
            done: false,
            account: null,
            have: [],
            missing: [],
            asked: 0,
            waits: false
         }
      ]);
      expect(needed?.asks).toEqual([{ at: '2026-04-08T13:32:00Z', by: 'ai', words: '' }]);
      expect(needed).toMatchObject({ openLinks: 0 });
   });
   it('a message typed in the chat that asks for two papers is one line', () => {
      const typed = { at: '2026-04-08T13:32:00Z', by: 'team', words: 'typed in the chat', ref: 't1' };
      const needed = parseStillNeeded({
         papers: [],
         asks: [{ ...typed, paper: 'papers_payslips' }, { ...typed, paper: 'papers_history' }, { ...typed, at: '2026-04-08T14:00:00Z' }]
      });
      expect(needed?.asks.map(askLine)).toEqual(['9:32 pm · Team · typed in the chat', '10:00 pm · Team · typed in the chat']);
   });
   it('days that cannot be read: nothing at all, never the wrong days', () => {
      for (const missing of ['no', [null], [{ from: 'soon', to: 1 }]]) expect(parseStillNeeded(raw([paper({ missing })]))).toBeNull();
   });
});

describe('the words', () => {
   const r = (from: string, to = from) => ({ from, to });
   const one = (over: Record<string, unknown>) => parsed([paper(over)]).papers[0];
   it('days, for the team and in a sentence', () => {
      const three = [r('2026-03-10', '2026-03-28'), r('2026-04-01'), r('2026-04-04', '2026-04-05')];
      expect([daysText([]), daysInWords([])]).toEqual(['', '']);
      expect(daysText(three)).toBe('Mar 10–Mar 28, Apr 1, Apr 4–Apr 5');
      expect(daysInWords(three)).toBe('Mar 10–Mar 28, Apr 1 and Apr 4–Apr 5');
      expect(daysInWords(three.slice(0, 2))).toBe('Mar 10–Mar 28 and Apr 1');
   });
   it('the box names the account and the days', () => {
      const bank = one({ account: 'bank' });
      expect(onFileLine(bank)).toBe('bank history: Mar 10–Mar 28');
      expect(missingLine(bank)).toBe('bank history: Feb 8–Mar 9, Mar 29–Apr 7 (the same account)');
      expect(onFileLine(one({ done: true }))).toBe('✓ GCash history: Mar 10–Mar 28');
      expect(missingLine(one({ account: null }))).toBe('history: Feb 8–Mar 9, Mar 29–Apr 7');
      expect(missingLine(one({ have: [] }))).toBe('GCash or bank history: Feb 8–Mar 9, Mar 29–Apr 7');
      expect(missingLine(one({ missing: [] }))).toBe('history: one file that shows the whole month (26 days or more)');
      expect(onFileLine(parsed().papers[1])).toBe('✓ Payslips for the whole month');
      expect(missingLine(parsed([electric]).papers[0])).toBe('Electric bill');
   });
   it('the sentence that asks for the days', () => {
      expect(historyAsk(one({ account: 'maya' }))).toBe(
         'We have your Maya history for Mar 10–Mar 28. Please send Feb 8–Mar 9 and Mar 29–Apr 7 too, from the same account.'
      );
      expect(historyAsk(one({ account: null }))).toBe(
         'We have your history for Mar 10–Mar 28. Please send Feb 8–Mar 9 and Mar 29–Apr 7 too.'
      );
      expect(historyAsk(one({ have: [] }))).toBe('Please send your GCash or bank history for Feb 8–Mar 9 and Mar 29–Apr 7.');
   });
   it('more than three stretches: only the first and the last day, as the server says it', () => {
      const four = [r('2026-03-01', '2026-03-03'), r('2026-03-05'), r('2026-03-07', '2026-03-09'), r('2026-03-11')];
      expect(historyAsk(one({ have: [r('2026-03-12', '2026-03-20')], missing: four }))).toBe(
         'We have your GCash history for Mar 12–Mar 20. Please send the other days between Mar 1 and Mar 11 too, from the same account.'
      );
      expect(historyAsk(one({ have: four, missing: [r('2026-03-12', '2026-03-20')] }))).toBe(
         'We have your GCash history for some days between Mar 1 and Mar 11. Please send Mar 12–Mar 20 too, from the same account.'
      );
      expect(historyAsk(one({ have: [], missing: four }))).toBe(
         'Please send your GCash or bank history for the days between Mar 1 and Mar 11.'
      );
   });
   it('many pieces: never longer than the 200 letters the database keeps', () => {
      const odd = Array.from({ length: 15 }, (_, i) => r(`2026-03-${String(2 * i + 1).padStart(2, '0')}`));
      const even = Array.from({ length: 15 }, (_, i) => r(`2026-03-${String(2 * i + 2).padStart(2, '0')}`));
      expect(historyAsk(one({ have: odd, missing: [r('2026-03-30', '2026-04-07'), r('2026-04-09', '2026-04-12')] }))).toBe(
         'We have your GCash history for some days between Mar 1 and Mar 29. Please send Mar 30–Apr 7 and Apr 9–Apr 12 too, from the same account.'
      );
      const both = historyAsk(one({ have: odd, missing: even }));
      expect(both).toContain('Please send the other days between Mar 2 and Mar 30 too, from the same account.');
      expect(both.length).toBeLessThanOrEqual(200);
   });
   it('one ask, in Manila time and on one line', () => {
      expect(askLine({ at: '2026-04-08T13:32:00Z', by: 'ai', words: 'Please send\n your history' })).toBe(
         '9:32 pm · AI · Please send your history'
      );
      expect(askLine({ at: '2026-04-08T13:32:00Z', by: 'team', words: 'a'.repeat(200) })).toBe(`9:32 pm · Team · ${'a'.repeat(79)}…`);
   });
});

describe('the warnings', () => {
   it('only what the database itself takes for the same paper', () => {
      expect(['wallet', 'cf_bank', 'papers_history'].map(paperOfItem)).toEqual(Array(3).fill('papers_history'));
      expect(['cf_payslips', 'cf_bills', 'cf_gscore'].map(paperOfItem)).toEqual(['papers_payslips', 'papers_bill', 'papers_gscore']);
      expect(['work', 'address', 'visa', 'remittance', 'q_job', 'p_abc123'].map(paperOfItem)).toEqual(Array(6).fill(null));
   });
   it('proof of the job and of the address: only a word on what is on file, however often it was asked', () => {
      const words = (papers: unknown[]) => warningFor(['work', 'address'], parsed(papers));
      expect(
         words([
            { ...payslips, asked: 5 },
            { ...electric, done: true }
         ])
      ).toEqual({
         work: { level: 'info', text: 'On file: payslips for the whole month.' },
         address: { level: 'info', text: 'On file: their electric bill.' }
      });
      expect(words([{ ...payslips, done: false, asked: 5 }, electric])).toEqual({});
   });
   it('we have it, asked once or twice, asked three times', () => {
      const at = (asked: number, done = false) => warningFor(['papers_history'], parsed([paper({ asked, done })])).papers_history;
      expect(at(4, true)).toEqual({ level: 'have', text: 'We already have this.' });
      expect(at(0)).toBeUndefined();
      expect(at(1)).toEqual({ level: 'asked', text: 'Asked 1 time in the last 24 hours. Ask only for what is still missing.' });
      expect(at(2)?.text).toBe('Asked 2 times in the last 24 hours. Ask only for what is still missing.');
      expect(at(3)).toEqual({ level: 'stop', text: 'Asked for 3 times in the last 24 hours. A person decides: say why.' });
      expect(at(4)?.text).toContain('Asked for 4 times');
      expect(warningFor(['papers_history', 'work'], null)).toEqual({});
   });
   it('it came in and nobody looked at it yet: how and when, on its own row and on the row near it', () => {
      const at = (over: Record<string, unknown>, id = 'papers_history') =>
         warningFor([id], parsed([paper({ asked: 0, ...over })]), new Date('2026-04-09T03:00:00Z'))[id];
      const received = { at: '2026-04-08T13:32:00Z', door: 'messenger', files: 1 };
      const came = { level: 'have', text: 'Came in by Messenger yesterday at 21:32 and is being read.' };
      const mayBe = { level: 'have', text: 'A file came in by Messenger yesterday at 21:32 and is not read yet. It may be this paper.' };
      expect(at({ state: 'waiting_team', received })).toEqual(came);
      expect(at({ state: 'missing', asked: 3, received: { ...received, unsure: true } })).toEqual(mayBe);
      expect(at({ state: 'reading' })).toEqual({ level: 'have', text: 'Sent or answered already. It waits for a look.' });
      expect(at({ state: 'reading', received: { ...received, door: 'new door' } })?.text).toBe('Came in and is being read.');
      expect(at({ id: 'papers_payslips', state: 'waiting_team', received }, 'work')).toEqual(came);
   });
   it('their GCash or Maya is asked as well as the history: never "we have this", the count stays', () => {
      const at = (over: Record<string, unknown>) => warningFor(['wallet'], parsed([paper(over)])).wallet;
      expect(at({ done: true, asked: 0 })).toBeUndefined();
      expect(at({ state: 'waiting_team', asked: 0 })).toBeUndefined();
      expect(at({ done: true, asked: 1 })?.text).toBe('Asked 1 time in the last 24 hours. Ask only for what is still missing.');
      expect(at({ asked: 3 })?.level).toBe('stop');
   });
});

describe('ask only for what is missing', () => {
   it('the form’s own item with the exact days; what we have and what has no item are left out', () => {
      expect(onlyMissing(parsed([paper({ asked: 2 }), payslips, paper({ id: 'papers_gscore', label: 'GScore' })]))).toEqual([
         {
            id: 'papers_history',
            kind: 'proof',
            label: 'The account your pay goes into',
            hint: 'We have your GCash history for Mar 10–Mar 28. Please send Feb 8–Mar 9 and Mar 29–Apr 7 too, from the same account.'
         }
      ]);
   });
   it('one whole month is asked for: the last 30 days, no single days', () =>
      expect(onlyMissing(parsed([paper({ missing: [], asked: 0 })]), new Date('2026-04-08T03:00:00Z'))[0]).toMatchObject({
         id: 'papers_history',
         hint: 'GCash, Maya or your bank. Every day from Mar 9 to today, with the dates showing.'
      }));
   it('payslips and the electric bill: the nearest item, with the paper as its hint', () =>
      expect(onlyMissing(parsed([{ ...payslips, done: false }, { ...electric, asked: 0 }]))).toMatchObject([
         { id: 'work', hint: 'Payslips for the whole month' },
         { id: 'address', hint: 'Electric bill' }
      ]));
   it('what they sent or answered in the app waits for one of us: not asked for again', () => {
      const said = { ...electric, state: 'waiting_team', asked: 0 };
      expect(parsed([said]).papers[0].waits).toBe(true);
      expect(parsed([{ ...said, done: true }]).papers[0].waits).toBe(false);
      expect(parsed([electric]).papers[0].waits).toBe(false);
      expect(onlyMissing(parsed([{ ...payslips, done: false }, said]))).toMatchObject([{ id: 'work' }]);
      expect(waitingLine(parsed([said]).papers[0])).toBe('Electric bill: sent or answered in the app');
      expect(warningFor(['address'], parsed([said])).address).toEqual({
         level: 'have',
         text: 'Sent or answered already. It waits for a look.'
      });
   });
   it('a file that may be it came in, or it was asked 3 times: left out too', () => {
      const received = { at: '2026-04-08T13:32:00Z', door: 'documents', files: 1, unsure: true };
      expect(onlyMissing(parsed([paper({ asked: 0, state: 'missing', received })]))).toEqual([]);
      expect(onlyMissing(parsed([paper({ asked: 3 })]))).toEqual([]);
   });
});

describe('the form', () => {
   let root: Root;
   let host: HTMLElement;
   beforeEach(async () => {
      host = document.body.appendChild(document.createElement('div'));
      root = createRoot(host);
      vi.resetAllMocks();
      api.openProofLinks.mockResolvedValue([]);
      api.createProofRequest.mockResolvedValue({ id: 'r1', token: 'made-up-token' });
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      host.remove();
      vi.restoreAllMocks();
   });
   const open = () => act(async () => root.render(createElement(ProofRequestComposer, { userId: 'u1', name: 'Ana', onClose: () => {} })));
   const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(name));
   const press = (name: string) => {
      const found = button(name);
      if (!found) throw new Error(`no button "${name}"`);
      return act(async () => found.click());
   };

   it('asked twice: only the missing days', async () => {
      const papers = [paper({ asked: 2 }), payslips];
      rpc.mockResolvedValue({ data: raw(papers), error: null });
      await open();
      expect(host.textContent).toContain('They already have 2 links waiting');
      await press('Proof you work at your company');
      expect(host.textContent).toContain('On file: payslips for the whole month.');
      expect(host.textContent).not.toContain('We already have this.');
      await press('Ask only for what is missing');
      expect(host.textContent).toContain('Asked 2 times in the last 24 hours.');
      expect(host.textContent).not.toContain('today');
      await press('Make the link for 1 thing');
      expect(api.createProofRequest.mock.calls[0][0].items).toEqual(onlyMissing(parsed(papers)));
   });
   it.each([
      ['an error', () => Promise.resolve({ data: null, error: { message: 'no such function' } })],
      ['another shape', () => Promise.resolve({ data: [], error: null })]
   ])('%s: the form of before', async (_, answer) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      rpc.mockImplementation(answer);
      await open();
      expect(host.textContent).not.toContain('Before you ask');
      await press('The account your pay goes into');
      await press('Make the link for 1 thing');
      expect(api.createProofRequest).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledTimes(1);
   });
});
