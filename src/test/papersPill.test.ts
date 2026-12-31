// The progress pill over the papers step: what each bar shows, the one line, where a tap goes (@/lib/papersPill), and the pill in
// the form's top bar. The numbers are the cards' own. Made-up papers; "today" is 31 Dec 2026.
import { act, createElement as h } from 'react';

import posthog from 'posthog-js';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { heldMonth, paperFault } from '@/lib/paperFaults';
import { type PapersPill, papersPill } from '@/lib/papersPill';
import type { Paper, PaperId } from '@/lib/papersStep';
import { HELD_STATES } from '@/views/dashboard-v2/heldMonthStates';
import { FAULT_STATES } from '@/views/dashboard-v2/papersFaultStates';
import PapersStepPreview from '@/views/dashboard-v2/PapersStepPreview';
import { BEFORE_STATES } from '@/views/dashboard-v2/payslipsBeforeStates';

const NOW = new Date('2026-12-31T04:00:00Z');
const paper = (id: PaperId, state: Paper['state'], extra: Partial<Paper> = {}): Paper => ({
   id,
   label: id === 'papers_payslips' ? 'Payslips for the whole month' : id === 'papers_history' ? 'One month of GCash or bank history' : id,
   hint: '',
   state,
   code: null,
   days: null,
   doc: null,
   ...extra
});
const [HISTORY, PAYSLIPS, BILL, LANDS] = (['papers_history', 'papers_payslips', 'papers_bill', 'papers_pay_lands'] as const).map(
   (id) =>
      (state: Paper['state'], extra: Partial<Paper> = {}) =>
         paper(id, state, extra)
);
type Opts = Partial<Parameters<typeof papersPill>[1]>;
const pill = (papers: Paper[], opts: Opts = {}) => papersPill(papers, { lang: 'en', park: true, now: NOW, ...opts }) as PapersPill;
const bars = (p: PapersPill) => p.segments.map((s) => [s.kind, Math.round(s.fill * 100) / 100]);
const one = (p: Paper, opts?: Opts) => bars(pill([p], opts))[0];

describe('a bar is as full as what we hold', () => {
   it('done, nothing, came but not enough', () => {
      expect(one(HISTORY('done'))).toEqual(['done', 1]);
      expect(one(HISTORY('missing'))).toEqual(['empty', 0]);
      expect(one(BILL('missing'))).toEqual(['empty', 0]);
      expect(one(BILL('not_enough', { code: 'wrong_paper' }))).toEqual(['stub', 0.12]);
      expect(one(HISTORY('not_enough', { code: 'unreadable' }))).toEqual(['stub', 0.12]);
   });
   it('with us: being read, with the team, on its way from here, or in by another door', () => {
      const ours = ['with_us', 1];
      expect(one(BILL('reading'))).toEqual(ours);
      expect(one(BILL('waiting_team'))).toEqual(ours);
      expect(one(BILL('done', { checking: true }))).toEqual(ours);
      expect(one(BILL('missing'), { sending: new Set<PaperId>(['papers_bill']) })).toEqual(ours);
      expect(one(HISTORY('missing', { received: { at: '2026-12-31T03:00:00+00:00' } }))).toEqual(ours);
   });
   it('history: days held of days asked, one month and two; a full window that is not done is never drawn full', () => {
      expect(one(HELD_STATES['first-22'])).toEqual(['part', 0.73]);
      expect(one(HELD_STATES['late-3'])).toEqual(['part', 0.12]);
      const window = { from: '2026-10-31', to: '2026-12-31', seen: [{ from: '2026-12-01', to: '2026-12-31' }] };
      const two = { label: 'Two months of GCash or bank history', from: '2026-10-31' };
      expect(one(HISTORY('not_enough', { ...two, code: 'short_history', days: 31, window }))).toEqual(['part', 0.5]);
      expect(one(HISTORY('not_enough', { ...two, code: 'short_history', days: 31 }))).toEqual(['part', 0.5]);
      const all = { from: '2026-12-02', to: '2026-12-31' };
      expect(one(HISTORY('not_enough', { code: 'old_history', window: { ...all, seen: [all] } }))).toEqual(['part', 0.95]);
      // A file that does not add up to others: its days count for nothing yet.
      expect(one(HISTORY('not_enough', { code: 'short_history', days: 12, saw: { from: '2026-12-03', to: '2026-12-14' } }))).toEqual([
         'stub',
         0.12
      ]);
   });
   it('payslips: one of two halves is half', () => {
      expect(one(BEFORE_STATES['have-older'].paper)).toEqual(['part', 0.5]);
      expect(one(BEFORE_STATES['twice-none-held'].paper)).toEqual(['empty', 0]);
      expect(one(PAYSLIPS('not_enough', { code: 'half_month' }))).toEqual(['stub', 0.12]);
   });
   it('one bar a paper, in the list’s order: 2, 3 and 4; no papers = no pill', () => {
      const list = [HISTORY('done'), PAYSLIPS('missing'), BILL('reading'), LANDS('missing')];
      for (const n of [2, 3, 4]) expect(pill(list.slice(0, n)).segments.map((s) => s.id)).toEqual(list.slice(0, n).map((p) => p.id));
      expect(papersPill([], { lang: 'en', park: true })).toBeNull();
   });
});

describe('the one line, and where a tap goes', () => {
   it.each<[string, Paper[], string, string, PapersPill['jump']]>([
      [
         'nothing',
         [HISTORY('missing'), PAYSLIPS('missing')],
         '0 of 2 in. Next: your history',
         '0 sa 2 na. Sunod: history mo',
         { to: 'paper', id: 'papers_history' }
      ],
      [
         'days',
         [HELD_STATES['gcash-first-22'], PAYSLIPS('done')],
         '1 of 2 in. Next: 8 more days of GCash',
         '1 sa 2 na. Sunod: 8 araw pa ng GCash',
         { to: 'paper', id: 'papers_history' }
      ],
      [
         'half',
         [HISTORY('done'), BEFORE_STATES['have-older'].paper],
         '1 of 2 in. Next: your other payslip',
         '1 sa 2 na. Sunod: isa pang payslip',
         { to: 'paper', id: 'papers_payslips' }
      ],
      [
         'past what is with us',
         [HISTORY('reading'), PAYSLIPS('done'), BILL('missing')],
         '1 of 3 in. Next: the bill',
         '1 sa 3 na. Sunod: ang bill',
         { to: 'paper', id: 'papers_bill' }
      ],
      [
         'reading',
         [HISTORY('reading'), PAYSLIPS('done')],
         'We are reading 1 paper',
         'Binabasa namin ang 1 papel',
         { to: 'paper', id: 'papers_history' }
      ],
      [
         'reading two',
         [HISTORY('reading'), PAYSLIPS('waiting_team'), BILL('reading')],
         'We are reading 2 papers',
         'Binabasa namin ang 2 papel',
         { to: 'paper', id: 'papers_history' }
      ],
      ['all in', [HISTORY('done'), PAYSLIPS('done')], 'All in. Send your request', 'Kumpleto na. I-send ang request', { to: 'send' }],
      [
         'all sent',
         [HISTORY('done'), BILL('waiting_team')],
         'All sent. Send your request',
         'Na-send na lahat. I-send ang request',
         { to: 'send' }
      ]
   ])('%s', (_name, papers, en, fil, jump) => {
      expect(pill(papers).words).toBe(en);
      expect(pill(papers, { lang: 'fil' }).words).toBe(fil);
      expect(pill(papers).jump).toEqual(jump);
      expect(pill(papers).ready).toBe(jump.to === 'send');
   });

   it('nothing was sent for one of them, they told us or it is not needed: never "All sent" or "All in"', () => {
      const [en, fil] = ['All set. Send your request', 'Ayos na lahat. I-send ang request'];
      const told = new Set<PaperId>(['papers_payslips']);
      const cases: Array<[Paper[], Opts?]> = [
         [[HISTORY('done'), LANDS('waiting_team', { cash: 'said' })]],
         [[HISTORY('done'), paper('papers_electric', 'waiting_team', { none: 'said' })]],
         // "I can't get this", and a list that was called off (they keep their limit)
         [[HISTORY('done'), PAYSLIPS('waiting_team')], { told }],
         [[HISTORY('done'), PAYSLIPS('done')], { told }],
         // One was sent, one was only said
         [[BILL('waiting_team'), LANDS('waiting_team', { cash: 'said' })]]
      ];
      for (const [papers, opts] of cases) {
         expect(pill(papers, opts)).toMatchObject({ words: en, ready: true, jump: { to: 'send' } });
         expect(pill(papers, { ...opts, lang: 'fil' }).words).toBe(fil);
         for (const locale of ['id', 'th', 'vi'])
            expect(pill(papers, { ...opts, locale }).words).not.toBe(pill([BILL('waiting_team')], { locale }).words);
      }
      // Something still missing goes first, as before.
      expect(pill([HISTORY('missing'), LANDS('waiting_team', { cash: 'said' })]).words).toBe('0 of 2 in. Next: your history');
   });

   it('with the team and the request held back: not ready', () => {
      const p = pill([HISTORY('done'), BILL('waiting_team')], { park: false });
      expect(p).toMatchObject({ words: 'Our team is checking 1 paper', ready: false, jump: { to: 'paper', id: 'papers_bill' } });
   });
   it('an open question adds no bar: that paper’s bar waits for the answer, and it comes before "Send"', () => {
      const ask = { doc: 'made-up', total: 1, open: [{ id: 'q', q: 'What for?', kind: 'text' as const }] };
      const p = pill([HISTORY('done'), PAYSLIPS('done', { ask })]);
      expect(bars(p)).toEqual([
         ['done', 1],
         ['part', 0.5]
      ]);
      expect(p).toMatchObject({ words: '2 of 2 in. Next: one question', ready: false, jump: { to: 'paper', id: 'papers_payslips' } });
   });
   it('a locked PDF and a paper we cannot use: what helps', () => {
      expect(pill([HISTORY('not_enough', { code: 'locked_pdf' })]).words).toBe('0 of 1 in. Next: open your PDF');
      expect(pill([PAYSLIPS('not_enough', { code: 'garbled_print' })]).words).toBe('0 of 1 in. Next: message us');
   });
   it('a screen reader hears how many are in, once', () => {
      expect(pill([HISTORY('missing'), PAYSLIPS('done')]).label).toBe('1 of 2 in. Next: your history');
      expect(pill([HISTORY('done')]).label).toBe('1 of 1 in. All in. Send your request');
      expect(pill([HISTORY('done'), BILL('reading')]).label).toBe('1 of 2 in. We are reading 1 paper');
   });
   it('Indonesian, Thai and Vietnamese: how many, without the English name of the next one', () => {
      for (const locale of ['id', 'th', 'vi']) {
         const words = pill([HISTORY('missing'), PAYSLIPS('done')], { locale }).words;
         expect(words).toMatch(/1.*2/);
         expect(words).not.toMatch(/Next|history/);
      }
   });
});

it('never another number than the card: the days it asks for, counted from the card’s own words', () => {
   const day = (text: string) => Date.parse(`${text === 'today' ? '31 Dec' : text} 2026 UTC`) / 86_400_000;
   for (const [name, row] of Object.entries(HELD_STATES)) {
      const held = heldMonth(row);
      const more = /(\d+) more day/.exec(pill([row]).words)?.[1];
      if (!held || !more) continue;
      const { send } = paperFault(held, 'en', NOW)!;
      const said = [...send.matchAll(/(\d{1,2} \w{3}) to (today|\d{1,2} \w{3})/g)].reduce((n, [, a, b]) => n + day(b) - day(a) + 1, 0);
      expect(Number(more), `${name}: ${send}`).toBe(said);
   }
   // A few days only, or many small holes: the card asks for one long stretch, so the pill counts no days.
   for (const name of ['late-3', 'four-holes']) expect(pill([HELD_STATES[name]]).words, name).toBe('0 of 1 in. Next: your history');
   for (const { paper: p } of Object.values(FAULT_STATES)) expect(pill([p]).segments[0].fill).toBeLessThan(1);
});

describe('in the form’s top bar', () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   let host: HTMLDivElement;
   let root: Root;
   const show = (query: string) =>
      act(async () => root.render(h(MemoryRouter, { initialEntries: [`/x?${query}`], key: query }, h(PapersStepPreview))));
   const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
   beforeEach(() => {
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.restoreAllMocks();
   });

   it('sits in the bar, outside the part that scrolls; without a place for it there is none', async () => {
      await show('state=missing&form=1');
      expect(at('papers-pill')?.closest('header')).not.toBeNull();
      expect(at('papers-step')?.contains(at('papers-pill'))).toBe(false);
      expect(at('papers-pill')?.querySelectorAll('.ppl-track')).toHaveLength(3);
      await show('state=missing');
      expect(at('papers-pill')).toBeNull();
   });

   it('a tap opens the next paper and goes there; the event names it, nothing else', async () => {
      const capture = vi.spyOn(posthog, 'capture').mockImplementation(() => undefined as never);
      const scrolled: string[] = [];
      const real = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (this: Element) {
         scrolled.push(this.getAttribute('data-testid') ?? '');
      };
      await show('state=missing&form=1');
      await act(async () => at('paper-open-papers_bill')?.click());
      expect(at('paper-papers_history')?.dataset.closed).toBe('true');
      scrolled.length = 0;
      await act(async () => {
         at('papers-pill')?.click();
         await new Promise((done) => setTimeout(done, 5));
      });
      expect(at('paper-papers_history')?.dataset.closed).toBeUndefined();
      expect(scrolled.at(-1)).toBe('paper-papers_history');
      await show('state=done&form=1');
      expect(at('papers-pill')?.dataset.ready).toBe('true');
      await act(async () => {
         at('papers-pill')?.click();
         await new Promise((done) => setTimeout(done, 5));
      });
      expect(scrolled.at(-1)).toBe('papers-send');
      Element.prototype.scrollIntoView = real;
      expect(capture.mock.calls.filter(([name]) => name === 'papers_pill_tap').map(([, props]) => props)).toEqual([
         { place: 'loan_request', to: 'papers_history' },
         { place: 'loan_request', to: 'send' }
      ]);
   });
});
