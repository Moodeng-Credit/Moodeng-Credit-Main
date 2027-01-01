// moodeng.app/proof/<token> after Send: a green tick only for what is enough. What needs more is said at once, with the card of
// the open link and a way to add the rest (2027-01-01). Made-up people and papers.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import { doorPapers } from '@/views/dashboard-v2/doorStates';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const TOKEN = 'tok-aaaaaaaaaaaaaaaaaaaaaaaa';
const supa = vi.hoisted(() => ({
   link: {} as Record<string, unknown>,
   questions: null as unknown,
   info: { info: null, user: null } as { info: unknown; user: string | null },
   lists: 0,
   calls: [] as Array<[string, Record<string, unknown>]>
}));
const seen = vi.hoisted(() => [] as Array<[string, Record<string, unknown>]>);
vi.mock('posthog-js', () => ({ default: { capture: (e: string, p: Record<string, unknown>) => seen.push([e, p]) } }));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      rpc: async (fn: string, args: Record<string, unknown>) => {
         supa.calls.push([fn, args]);
         if (fn === 'get_proof_request') return { data: supa.link, error: null };
         if (fn === 'proof_link_questions') return { data: await supa.questions, error: null };
         return { data: null, error: null };
      },
      storage: { from: () => ({ upload: async () => ({ error: null }) }) }
   })
}));
vi.mock('@/lib/infoNeeded', async (original) => ({
   ...(await original<object>()),
   fetchLockedLink: () => Promise.resolve({ locked: null, checking: false })
}));
vi.mock('@/lib/papersApi', async (original) => ({
   ...(await original<object>()),
   fetchMyPapers: () => {
      supa.lists++;
      return Promise.resolve(doorPapers('short_history-gap'));
   }
}));
vi.mock('@/components/InfoNeeded', () => ({
   LockedPdfBox: () => null,
   PdfOpenedLine: () => null,
   useInfoNeeded: () => ({ ...supa.info, refresh: () => undefined, pdfOpened: false, onOpened: () => undefined })
}));
const { default: ProofRequestPage } = await import('@/app/proof/page');

const HISTORY = { id: 'papers_history', kind: 'proof', label: 'One month of GCash or bank history', hint: null };
const BILL = { id: 'papers_bill', kind: 'proof', label: 'The prescription or hospital bill', hint: null };
const LANDS = { id: 'papers_pay_lands', kind: 'proof', label: 'Where your pay arrives', hint: null };
const link = (rows?: Record<string, string>) => ({
   first_name: 'Maria',
   message: null,
   stage: 'submitted',
   ask_again: null,
   papers_rule: true,
   items: [HISTORY, BILL, LANDS],
   file_counts: { papers_history: 2, papers_bill: 3 },
   answers: { papers_pay_lands: { text: 'My pay is in cash', missing: true } },
   ...(rows ? { rows } : {})
});
const rows = (papers_history: string, papers_bill = 'ok') => ({ papers_history, papers_bill, papers_pay_lands: 'told' });
const DONE = 'You don’t need to do anything else.';
const AGAIN = 'No need to send again.';

let root: Root;
let el: HTMLDivElement;
beforeEach(() => {
   Object.assign(supa, {
      link: link(rows('more')),
      questions: { ask: null, reading: false, can_add: true },
      info: { info: null, user: null },
      lists: 0,
      calls: []
   });
   seen.length = 0;
   el = document.createElement('div');
   document.body.append(el);
   root = createRoot(el);
});
afterEach(() => {
   act(() => root.unmount());
   el.remove();
   vi.useRealTimers();
});
const open = () =>
   act(async () =>
      root.render(
         h(
            MemoryRouter,
            { initialEntries: [`/proof/${TOKEN}`] },
            h(
               Routes,
               null,
               h(Route, { path: '/proof/:token', element: h(ProofRequestPage) }),
               h(Route, { path: '/papers', element: h('p', null, 'their papers') })
            )
         )
      )
   );
const again = async () => {
   await act(async () => root.unmount());
   root = createRoot(el);
   await open();
};
const got = () =>
   [...el.querySelectorAll('[data-testid=proof-got] li')].map((li) => [
      li.getAttribute('data-look'),
      li.textContent,
      Boolean(li.querySelector('.bg-\\[\\#4aa256\\]'))
   ]);
const need = (id: string) => el.querySelector(`[data-testid=proof-need-${id}]`);
const events = (name: string) => seen.filter(([e]) => e === name).map(([, p]) => p);

describe('a sent link is drawn once (it jumped by half a screen when the second answer came)', () => {
   it('waits for what the server says next, then shows it whole', async () => {
      let say = (_: object) => undefined as void;
      Object.assign(supa, { questions: new Promise((done) => (say = done as never)) });
      await open();
      expect([el.querySelector('[aria-busy=true]') !== null, el.textContent?.includes('we got it')]).toEqual([true, false]);
      await act(async () => say({ ask: null, reading: true, can_add: false }));
      expect(el.querySelector('[aria-busy=true]')).toBeNull();
      expect(el.textContent).toContain('We’re reading it now.');
   });
   it('never longer than a few seconds: no answer, and the page is there', async () => {
      vi.useFakeTimers();
      Object.assign(supa, { link: link(rows('ok')), questions: new Promise(() => undefined) });
      await open();
      await act(async () => void (await vi.advanceTimersByTimeAsync(3900)));
      expect(el.textContent).not.toContain('we got it');
      await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
      expect(el.textContent).toContain('Thanks, we got it!');
   });
});

describe('a sent link: ticks only for what is enough', () => {
   it('everything is enough, or a server without a word for it: the screen as it always was', async () => {
      const kept: string[] = [];
      for (const r of [undefined, rows('ok')]) {
         supa.link = link(r);
         await again();
         expect(el.textContent).toContain('Thanks, we got it!');
         expect(el.textContent).toContain(DONE);
         expect(el.textContent).toContain(AGAIN);
         expect(el.querySelector('h1')?.textContent).toBe('Sent ✓');
         expect(el.querySelector('[data-testid^=proof-need]')).toBeNull();
         expect(el.querySelector('[data-testid=proof-more-open]')).not.toBeNull();
         kept.push(el.textContent ?? '');
      }
      expect(kept[0]).toBe(kept[1]);
      // Only the mark of the one she can't get is another one: not a green tick.
      expect(got()).toEqual([
         ['ok', 'One month of GCash or bank history2 files', true],
         ['ok', 'The prescription or hospital bill3 files', true],
         ['told', 'Where your pay arrivesYou told us you can’t get this', false]
      ]);
   });
   it('one needs more: said in the title, no tick, no "no need to send again", and its card is right there', async () => {
      await open();
      expect(el.querySelector('h1')?.textContent).toBe('One more thing');
      expect(el.querySelector('h3')?.textContent).toBe('We need a bit more from you');
      expect(el.textContent).toContain('One paper is not complete yet. You can add the rest right here.');
      for (const old of ['Thanks, we got it!', DONE, AGAIN]) expect(el.textContent).not.toContain(old);
      expect(got()[0]).toEqual(['more', 'One month of GCash or bank history2 files · not complete yet', false]);
      expect(got()[1][2]).toBe(true);
      // Not signed in: the plain card, never the days.
      expect(need('papers_history')?.textContent).toContain('One month of GCash or bank history');
      expect(need('papers_history')?.querySelector('[data-testid=door-fault]')).toBeNull();
      expect(need('papers_pay_lands')).toBeNull();
      expect(supa.lists).toBe(0);
      expect(events('proof_rows_seen')).toEqual([{ place: 'proof_link', ok: 1, more: 1, reading: 0, told: 1 }]);
   });
   it('two need more', async () => {
      supa.link = link(rows('more', 'more'));
      await open();
      expect(el.textContent).toContain('Some papers are not complete yet. You can add the rest right here.');
      expect(need('papers_bill')).not.toBeNull();
   });
   it('signed in on their own link: the card with the exact days', async () => {
      supa.info = { info: { token: TOKEN, amount: 20, items: [], locked: null }, user: 'maria' };
      await open();
      expect(need('papers_history')?.querySelector('[data-testid=door-fault] [data-code=short_history]')).not.toBeNull();
      expect(need('papers_history')?.querySelector('[data-testid=proof-more-papers_history]')).not.toBeNull();
   });
   it('the file goes to that paper, on the same link, and is being read from then on', async () => {
      await open();
      const add = [...need('papers_history')!.querySelectorAll('button')].find((b) => b.textContent === 'Add photo or PDF')!;
      await act(async () => add.click());
      expect(events('proof_row_more_tap')).toEqual([{ place: 'proof_link', item: 'papers_history', here: true }]);
      supa.link = link(rows('reading'));
      const input = need('papers_history')!.querySelector('[data-testid=proof-more-papers_history]') as HTMLInputElement;
      Object.defineProperty(input, 'files', { value: [new File(['x'], 'dec.jpg', { type: 'image/jpeg' })], configurable: true });
      await act(async () => {
         input.dispatchEvent(new Event('change', { bubbles: true }));
         await new Promise((r) => setTimeout(r, 20));
      });
      expect(supa.calls.filter(([fn]) => fn === 'add_more_proof').map(([, a]) => a)).toMatchObject([
         { p_token: TOKEN, p_item: 'papers_history', p_files: [{ mime: 'image/jpeg' }] }
      ]);
      expect(got()[0]).toEqual(['reading', 'One month of GCash or bank history2 files · reading it now', false]);
      expect(need('papers_history')).toBeNull();
   });
   it('a link that takes nothing more after the send: never "right here", the button goes to their papers', async () => {
      supa.questions = { ask: null, reading: false, can_add: false };
      await open();
      expect(el.textContent).toContain('One paper is not complete yet.');
      expect(el.textContent).not.toContain('right here');
      expect(need('papers_history')?.querySelector('input')).toBeNull();
      const door = need('papers_history')?.querySelector('a[href="/papers"]') as HTMLAnchorElement;
      await act(async () => door.click());
      expect(events('proof_row_more_tap')).toEqual([{ place: 'proof_link', item: 'papers_history', here: false }]);
      expect(el.textContent).toBe('their papers');
   });
   it('being read: no tick, never "nothing else to do"; looks again until it is read, and not for ever', async () => {
      vi.useFakeTimers();
      supa.link = link(rows('reading'));
      await open();
      expect(el.textContent).toContain('Thanks, we got it!');
      expect(el.textContent).toContain('We’re reading it now. Stay here for a few minutes: we may have a question for you.');
      expect(el.textContent).not.toContain(DONE);
      expect(got()[0]).toEqual(['reading', 'One month of GCash or bank history2 files · reading it now', false]);
      const looked = () => supa.calls.filter(([fn]) => fn === 'get_proof_request').length;
      const first = looked();
      await act(async () => void (await vi.advanceTimersByTimeAsync(8100)));
      expect(looked()).toBe(first + 1);
      await act(async () => void (await vi.advanceTimersByTimeAsync(10 * 60_000)));
      const stopped = looked();
      expect(stopped).toBeLessThan(first + 40);
      supa.link = link(rows('more'));
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      expect(el.textContent).toContain('We need a bit more from you');
      await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
      expect(looked()).toBe(stopped + 1);
      expect(events('proof_rows_seen')).toHaveLength(2);
   });
   it('read while they wait, signed in: their list is looked at again', async () => {
      vi.useFakeTimers();
      supa.info = { info: { token: TOKEN, amount: 20, items: [], locked: null }, user: 'maria' };
      supa.link = link(rows('reading'));
      await open();
      const before = supa.lists;
      supa.link = link(rows('more'));
      await act(async () => void (await vi.advanceTimersByTimeAsync(8100)));
      expect(supa.lists).toBe(before + 1);
   });
   it('a question of ours is open: that first', async () => {
      supa.questions = {
         ask: { doc: 'r1', total: 1, open: [{ id: 'q1', q: 'Who is Maria Cruz?', kind: 'text' }] },
         reading: false,
         can_add: true
      };
      await open();
      expect(need('papers_history')).toBeNull();
      expect(el.textContent).toContain('Please answer above, so the team can decide faster.');
      expect(el.textContent).not.toContain(AGAIN);
      expect(got()[0][2]).toBe(false);
   });
   it('every new word has its translation', async () => {
      for (const locale of ['fil', 'id', 'th', 'vi'] as const) {
         const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
         for (const text of [
            'We need a bit more from you',
            'One paper is not complete yet. You can add the rest right here.',
            'Some papers are not complete yet. You can add the rest right here.',
            'One paper is not complete yet.',
            'Some papers are not complete yet.',
            '1 file · not complete yet',
            '7 files · not complete yet',
            '1 file · reading it now',
            '7 files · reading it now'
         ])
            expect(getTranslation(map, text), `${locale}: ${text}`).toBeTruthy();
      }
      // Loading four languages takes about five seconds alone, longer next to other tests.
   }, 60_000);
});
