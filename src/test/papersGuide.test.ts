// "What to send" guide: which paper gets which picture, the fix code → picture map, when the example sheet opens,
// /send's guide under its button, and the loan form's rows (first tap = the sheet, its one button = the picker). Made-up data only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
   codeTakesGuide,
   GUIDE_WORDS,
   guideFor,
   type GuideKey,
   guidePhotoSrc,
   type GuideRow,
   guideSeen,
   markGuideSeen,
   pairCardFor,
   sendPageGuide,
   sendPageLanguage,
   sheetFor,
   sheetOnUpload,
   stripFor
} from '@/lib/papersGuide';
import type { MyPapers, PaperCode, PaperId, PaperState } from '@/lib/papersStep';

vi.mock('@/lib/papersApi', () => ({
   fetchMyPapers: async () => null,
   sendPaper: async () => ({ ok: true }),
   sayPaidInCash: async () => true,
   sayNoElectricBill: async () => true,
   sayBillName: async () => true,
   answerPaperQuestion: async () => true,
   sessionUserId: async () => null,
   fetchPaperNotes: async () => ({}),
   savePaperNote: async () => true
}));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

const PAYSLIPS = 'Payslips for the whole month';
const EARNINGS = 'Proof of what you earn';
const CODES: PaperCode[] = [
   'short_history',
   'old_history',
   'half_month',
   'unreadable',
   'wrong_paper',
   'locked_pdf',
   'no_money',
   'short_earnings'
];

const row = (
   id: PaperId,
   state: PaperState,
   code: PaperCode | null = null,
   label = id === 'papers_payslips' ? PAYSLIPS : 'L'
): GuideRow => ({
   id,
   label,
   state,
   code
});
const slots = (r: GuideRow) => stripFor(r, 'en')?.map((s) => `${s.ok ? '✓' : '✗'}${s.slot}`) ?? null;

describe('which paper gets which guide', () => {
   it('history, payslips (by label), earnings (by label), where the pay lands; nothing for bills or GScore', () => {
      expect(guideFor({ id: 'papers_history', label: 'x' })).toBe('history');
      expect(guideFor({ id: 'papers_payslips', label: PAYSLIPS })).toBe('payslips');
      expect(guideFor({ id: 'papers_payslips', label: EARNINGS })).toBe('earnings');
      expect(guideFor({ id: 'papers_pay_lands', label: 'x' })).toBe('lands');
      for (const id of ['papers_bill', 'papers_electric', 'papers_gscore'] as const) expect(guideFor({ id, label: 'x' })).toBeNull();
   });
   it('an unknown payslips label gets no guide (the server words are compared exactly)', () => {
      expect(guideFor({ id: 'papers_payslips', label: 'Payslips' })).toBeNull();
      expect(stripFor(row('papers_payslips', 'missing', null, 'Payslips'), 'en')).toBeNull();
      expect(sheetOnUpload(row('papers_payslips', 'missing', null, 'Payslips'), false)).toBeNull();
   });
});

describe('the ✓ / ✗ strip', () => {
   it('nothing sent: the whole list / not one receipt; both halves / not only one; the whole month / not one day', () => {
      expect(slots(row('papers_history', 'missing'))).toEqual(['✓history-list', '✗history-one-receipt']);
      expect(stripFor(row('papers_history', 'missing'), 'en')?.map((s) => s.caption)).toEqual(['The whole list', 'Not one receipt']);
      expect(stripFor(row('papers_history', 'missing'), 'fil')?.map((s) => s.caption)).toEqual(['Buong listahan', 'Hindi resibo']);
      expect(slots(row('papers_payslips', 'missing'))).toEqual(['✓payslip-halves', '✗payslip-one-half']);
      expect(stripFor(row('papers_payslips', 'missing'), 'en')?.map((s) => s.caption)).toEqual(['Both: 1–15 and 16–30', 'Not only one']);
      expect(slots(row('papers_payslips', 'missing', null, EARNINGS))).toEqual(['✓earnings-month', '✗earnings-one-day']);
   });

   it('no strip on the pay row, bills, or a paper being read / waiting / done', () => {
      expect(stripFor(row('papers_pay_lands', 'missing'), 'en')).toBeNull();
      expect(stripFor(row('papers_bill', 'missing'), 'en')).toBeNull();
      for (const state of ['reading', 'waiting_team', 'done'] as const) {
         expect(stripFor(row('papers_history', state), 'en')).toBeNull();
         expect(stripFor(row('papers_payslips', state), 'en')).toBeNull();
      }
   });

   // Every (guide, code) pair, so a new code or label never shows a picture that contradicts the fix line.
   const EXPECTED: Record<'history' | 'payslips' | 'earnings', Partial<Record<PaperCode | 'none', string[] | null>>> = {
      history: {
         none: ['✓history-list', '✗history-one-receipt'],
         short_history: ['✓history-list', '✗history-one-screen'],
         old_history: ['✓history-list'],
         wrong_paper: ['✓history-list', '✗history-one-receipt'],
         no_money: ['✓lands'],
         half_month: ['✓history-list', '✗history-one-receipt']
      },
      payslips: {
         none: ['✓payslip-halves', '✗payslip-one-half'],
         half_month: ['✓payslip-halves', '✗payslip-one-half'],
         old_history: ['✓says-pay', '✗payslip-old'],
         wrong_paper: ['✓says-pay'],
         short_history: ['✓payslip-halves', '✗payslip-one-half'],
         no_money: ['✓payslip-halves', '✗payslip-one-half']
      },
      earnings: {
         none: ['✓earnings-month', '✗earnings-one-day'],
         wrong_paper: ['✓earnings-month', '✗earnings-one-day'],
         old_history: ['✓earnings-month', '✗earnings-one-day'],
         half_month: ['✓earnings-month', '✗earnings-one-day'],
         short_history: ['✓earnings-month', '✗earnings-one-day'],
         no_money: ['✓earnings-month', '✗earnings-one-day']
      }
   };
   const ROW: Record<'history' | 'payslips' | 'earnings', [PaperId, string]> = {
      history: ['papers_history', 'L'],
      payslips: ['papers_payslips', PAYSLIPS],
      earnings: ['papers_payslips', EARNINGS]
   };
   for (const guide of ['history', 'payslips', 'earnings'] as const) {
      it(`${guide}: each fix code shows its picture; unreadable, locked PDF and Deel/Upwork show none`, () => {
         const [id, label] = ROW[guide];
         // not_enough with no code yet (a fresh reply): the default strip.
         expect(slots(row(id, 'not_enough', null, label))).toEqual(EXPECTED[guide].none);
         for (const code of CODES) {
            const got = slots(row(id, 'not_enough', code, label));
            if (code === 'unreadable' || code === 'locked_pdf' || code === 'short_earnings') expect(got).toBeNull();
            else expect(got).toEqual(EXPECTED[guide][code]);
         }
      });
   }

   it('every caption is a short line in both languages', () => {
      for (const lang of ['en', 'fil'] as const)
         for (const [id, label] of [
            ['papers_history', 'L'],
            ['papers_payslips', PAYSLIPS],
            ['papers_payslips', EARNINGS]
         ] as const)
            for (const code of [null, ...CODES]) {
               for (const shot of stripFor(row(id, code ? 'not_enough' : 'missing', code, label), lang) ?? []) {
                  expect(shot.caption.trim().length).toBeGreaterThan(0);
                  expect(shot.caption.split(/\s+/).length).toBeLessThanOrEqual(8);
               }
            }
   });
});

describe('the example sheet', () => {
   it('first tap on a missing paper only; every "Send a new one" after a fix, except the fixes with no picture', () => {
      expect(sheetOnUpload(row('papers_history', 'missing'), false)).toBe('upload');
      expect(sheetOnUpload(row('papers_history', 'missing'), true)).toBeNull();
      expect(sheetOnUpload(row('papers_pay_lands', 'missing'), false)).toBe('upload');
      expect(sheetOnUpload(row('papers_payslips', 'not_enough', 'half_month'), true)).toBe('fix');
      expect(sheetOnUpload(row('papers_pay_lands', 'not_enough', 'wrong_paper'), true)).toBe('fix');
      expect(sheetOnUpload(row('papers_history', 'not_enough', null), true)).toBe('fix');
      for (const code of ['unreadable', 'locked_pdf', 'short_earnings'] as const)
         expect(sheetOnUpload(row('papers_payslips', 'not_enough', code), false)).toBeNull();
      // Sent and held back with the proof guard off ("Send a new one" shows), being read, done: no sheet.
      for (const state of ['waiting_team', 'reading', 'done'] as const)
         expect(sheetOnUpload(row('papers_history', state), false)).toBeNull();
      expect(sheetOnUpload(row('papers_bill', 'missing'), false)).toBeNull();
      expect(codeTakesGuide(null)).toBe(true);
   });

   it('each sheet: a title, one helper line, one big ✓, two or three ✗, all words in both languages', () => {
      const keys: GuideKey[] = ['history', 'payslips', 'earnings', 'lands'];
      for (const lang of ['en', 'fil'] as const)
         for (const key of keys) {
            const s = sheetFor(key, lang);
            expect(s.title).toBeTruthy();
            expect(s.helper).toBeTruthy();
            expect(s.ok.ok).toBe(true);
            expect(s.no.length).toBeGreaterThanOrEqual(2);
            expect(s.no.length).toBeLessThanOrEqual(3);
            for (const shot of [s.ok, ...s.no]) {
               expect(shot.caption).toBeTruthy();
               expect(shot.caption.split(/\s+/).length).toBeLessThanOrEqual(8);
            }
         }
      expect(sheetFor('payslips', 'en').helper).toBe('Paid once a month? One payslip is enough.');
      expect(sheetFor('history', 'en').no.map((s) => s.slot)).toEqual([
         'history-one-receipt',
         'history-balance-only',
         'history-one-screen'
      ]);
      expect(sheetFor('lands', 'en').ok.slot).toBe('same-account');
   });

   it('the English and Filipino words have the same shape', () => {
      const shape = (o: unknown): unknown =>
         o && typeof o === 'object'
            ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.length : shape(v)]))
            : typeof o;
      expect(shape(GUIDE_WORDS.fil)).toEqual(shape(GUIDE_WORDS.en));
   });

   it('remembers a sheet once per paper, and a blocked storage never throws', () => {
      window.localStorage.clear();
      expect(guideSeen('papers_history')).toBe(false);
      markGuideSeen('papers_history');
      expect(guideSeen('papers_history')).toBe(true);
      expect(guideSeen('papers_payslips')).toBe(false);
      const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
         throw new Error('blocked');
      });
      const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
         throw new Error('blocked');
      });
      expect(guideSeen('papers_history')).toBe(false);
      expect(() => markGuideSeen('papers_history')).not.toThrow();
      get.mockRestore();
      set.mockRestore();
      window.localStorage.clear();
   });
});

describe('the pair card', () => {
   const p = (id: PaperId, state: PaperState, label = id === 'papers_payslips' ? PAYSLIPS : 'L') => ({ id, state, label });
   it('history + payslips with one not done; earnings on the left for a seller; the foot names the account when asked', () => {
      expect(pairCardFor([p('papers_history', 'missing'), p('papers_payslips', 'done')])).toEqual({ left: 'payslip', sameAccount: false });
      expect(pairCardFor([p('papers_history', 'done'), p('papers_payslips', 'missing', EARNINGS)])).toEqual({
         left: 'earnings',
         sameAccount: false
      });
      expect(pairCardFor([p('papers_history', 'missing'), p('papers_payslips', 'missing'), p('papers_pay_lands', 'missing')])).toEqual({
         left: 'payslip',
         sameAccount: true
      });
   });
   it('gone when both are done, or there is no payslips row (family, student, none)', () => {
      expect(pairCardFor([p('papers_history', 'done'), p('papers_payslips', 'done'), p('papers_pay_lands', 'missing')])).toBeNull();
      expect(pairCardFor([p('papers_history', 'missing'), p('papers_bill', 'missing')])).toBeNull();
      expect(pairCardFor([p('papers_payslips', 'missing')])).toBeNull();
      expect(pairCardFor([p('papers_history', 'missing'), p('papers_payslips', 'missing', 'Payslips')])).toBeNull();
   });
});

describe('/send/<token>', () => {
   it('a known paper = its guide; payslips = the pair card; no paper = the chooser; bills = nothing new', () => {
      expect(sendPageGuide('papers_history')).toEqual({ kind: 'guide', guide: 'history' });
      expect(sendPageGuide('papers_pay_lands')).toEqual({ kind: 'guide', guide: 'lands' });
      expect(sendPageGuide('papers_payslips')).toEqual({ kind: 'pair' });
      expect(sendPageGuide(null)).toEqual({ kind: 'chooser' });
      for (const paper of ['papers_bill', 'papers_electric', 'papers_gscore', 'something_new']) expect(sendPageGuide(paper)).toBeNull();
   });
   it('language: ?l=fil, else the phone (fil / tl), else English', () => {
      expect(sendPageLanguage('fil', 'en-US')).toBe('fil');
      expect(sendPageLanguage('en', 'fil-PH')).toBe('en');
      expect(sendPageLanguage(null, 'fil-PH')).toBe('fil');
      expect(sendPageLanguage(null, 'tl')).toBe('fil');
      expect(sendPageLanguage(null, 'en-PH')).toBe('en');
      expect(sendPageLanguage(null, undefined)).toBe('en');
      expect(sendPageLanguage('xx', 'en')).toBe('en');
      // The app's own language wins over the phone's (the rest of the page follows it); ?l= wins over both.
      expect(sendPageLanguage(null, 'en-US', 'fil')).toBe('fil');
      expect(sendPageLanguage(null, 'fil-PH', 'en')).toBe('en');
      expect(sendPageLanguage(null, 'fil-PH', 'id')).toBe('en');
      expect(sendPageLanguage('fil', 'en-US', 'en')).toBe('fil');
   });
});

describe('pictures', () => {
   it('a photo only once its slot is listed; drawn until then', () => {
      expect(guidePhotoSrc('says-pay')).toBeNull();
      expect(guidePhotoSrc('says-pay', new Set(['says-pay']))).toBe('/papers-guide/says-pay.webp');
   });
});

// ── on the loan form ────────────────────────────────────────────────────────────────────────────────────────────
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('on the loan form', () => {
   let host: HTMLElement;
   let root: Root;
   const papers = (list: Array<{ id: PaperId; state: PaperState; code?: PaperCode }>) =>
      ({
         on: true,
         park: true,
         papers: list.map((x) => ({
            id: x.id,
            label:
               x.id === 'papers_payslips'
                  ? PAYSLIPS
                  : x.id === 'papers_history'
                    ? 'One month of GCash or bank history'
                    : 'Where your pay arrives',
            hint: 'H',
            state: x.state,
            code: x.code ?? null,
            days: null,
            doc: null
         }))
      }) as unknown as Extract<MyPapers, { on: true }>;
   const mount = async (initial: Extract<MyPapers, { on: true }>, preview = false) => {
      const { default: PapersStep } = await import('@/views/dashboard/components/PapersStep');
      await act(async () =>
         root.render(h(PapersStep, { language: 'en', reason: 'food', amount: 15, repay: 16.5, initial, onSend: vi.fn(), preview }))
      );
   };
   const uploadOf = (id: string) =>
      [...host.querySelectorAll(`[data-testid=paper-${id}] button`)].find((b) =>
         /Add photo or PDF|Send a new one/.test(b.textContent ?? '')
      ) as HTMLButtonElement;
   const sheet = () => document.querySelector('[data-testid=guide-sheet]');

   beforeEach(() => {
      window.localStorage.clear();
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      window.localStorage.clear();
   });

   it('the pair card and the strips show; the pay row has no strip', async () => {
      await mount(
         papers([
            { id: 'papers_history', state: 'missing' },
            { id: 'papers_payslips', state: 'missing' },
            { id: 'papers_pay_lands', state: 'missing' }
         ])
      );
      expect(host.querySelector('[data-testid=says-vs-lands]')?.textContent).toContain('Same pay. Same account.');
      expect(host.querySelectorAll('[data-testid=paper-papers_history] [data-testid=guide-strip]')).toHaveLength(1);
      expect(host.querySelector('[data-testid=paper-papers_payslips]')?.textContent).toContain('Both: 1–15 and 16–30');
      expect(host.querySelector('[data-testid=paper-papers_pay_lands] [data-testid=guide-strip]')).toBeNull();
   });

   it('first tap: the sheet, and its one button closes it and opens the picker in the same tap; the next tap goes straight to the picker', async () => {
      await mount(
         papers([
            { id: 'papers_history', state: 'missing' },
            { id: 'papers_payslips', state: 'missing' }
         ])
      );
      const input = host.querySelector('[data-testid=paper-input-papers_payslips]') as HTMLInputElement;
      const clicks = vi.spyOn(input, 'click').mockImplementation(() => undefined);
      await act(async () => uploadOf('papers_payslips').click());
      expect(sheet()?.textContent).toContain('Send the whole month');
      expect(sheet()?.textContent).toContain('Paid once a month? One payslip is enough.');
      expect(clicks).not.toHaveBeenCalled();
      expect(window.localStorage.getItem('papers_guide_seen:papers_payslips')).toBe('1');
      await act(async () => (document.querySelector('[data-testid=guide-sheet-pick]') as HTMLButtonElement).click());
      expect(sheet()).toBeNull();
      expect(clicks).toHaveBeenCalledTimes(1);
      await act(async () => uploadOf('papers_payslips').click());
      expect(sheet()).toBeNull();
      expect(clicks).toHaveBeenCalledTimes(2);
   });

   it('the circle does what the button does; a closed or finished paper has no circle to tap', async () => {
      window.localStorage.setItem('papers_guide_seen:papers_history', '1');
      await mount(
         papers([
            { id: 'papers_history', state: 'missing' },
            { id: 'papers_payslips', state: 'missing' },
            { id: 'papers_pay_lands', state: 'done' }
         ])
      );
      const input = host.querySelector('[data-testid=paper-input-papers_history]') as HTMLInputElement;
      const clicks = vi.spyOn(input, 'click').mockImplementation(() => undefined);
      const circle = (id: string) => host.querySelector(`[data-testid=paper-circle-${id}]`) as HTMLButtonElement | null;
      await act(async () => circle('papers_history')?.click());
      expect(clicks).toHaveBeenCalledTimes(1);
      expect(circle('papers_payslips')).toBeNull();
      expect(circle('papers_pay_lands')).toBeNull();
      // So does its name and what it asks for: the whole head is one target. A closed row is one button already; a finished one has nothing to do.
      const head = (id: string) => host.querySelector(`[data-testid=paper-head-${id}]`) as HTMLButtonElement | null;
      await act(async () => head('papers_history')?.click());
      expect(clicks).toHaveBeenCalledTimes(2);
      expect([head('papers_history')?.tabIndex, head('papers_history')?.getAttribute('aria-hidden')]).toEqual([-1, 'true']);
      expect([head('papers_payslips'), head('papers_pay_lands')]).toEqual([null, null]);
   });

   it('a fix card goes straight to the picker; its link opens the guide, its example pictures the sheet', async () => {
      window.localStorage.setItem('papers_guide_seen:papers_payslips', '1');
      await mount(
         papers([
            { id: 'papers_history', state: 'not_enough', code: 'unreadable' },
            { id: 'papers_payslips', state: 'not_enough', code: 'half_month' }
         ])
      );
      expect(host.querySelector('[data-testid=paper-papers_history] [data-testid=guide-strip]')).toBeNull();
      const history = host.querySelector('[data-testid=paper-input-papers_history]') as HTMLInputElement;
      const historyClicks = vi.spyOn(history, 'click').mockImplementation(() => undefined);
      const inRow = (id: string, button: string) =>
         host.querySelector(`[data-testid=paper-${id}] [data-testid=${button}]`) as HTMLButtonElement | null;
      await act(async () => inRow('papers_history', 'paper-fault-send')?.click());
      expect(sheet()).toBeNull();
      expect(historyClicks).toHaveBeenCalledTimes(1);
      await act(async () => (host.querySelector('[data-testid=paper-open-papers_payslips]') as HTMLButtonElement).click());
      await act(async () => inRow('papers_payslips', 'guide-strip')?.click());
      expect(sheet()?.textContent).toContain('Send a new one');
      await act(async () => (sheet()?.querySelector('button[aria-label=Close]') as HTMLButtonElement).click());
      expect(sheet()).toBeNull();
      await act(async () => inRow('papers_payslips', 'paper-how')?.click());
      expect(sheet()).toBeNull();
      expect(inRow('papers_payslips', 'app-guide')).not.toBeNull();
   });

   it('the preview never writes the flag', async () => {
      await mount(
         papers([
            { id: 'papers_history', state: 'missing' },
            { id: 'papers_payslips', state: 'missing' }
         ]),
         true
      );
      await act(async () => uploadOf('papers_history').click());
      expect(sheet()).not.toBeNull();
      expect(window.localStorage.getItem('papers_guide_seen:papers_history')).toBeNull();
      await act(async () => (sheet()?.querySelector('button[aria-label=Close]') as HTMLButtonElement).click());
   });

   it('one paper is open at a time: a tap opens another; what needs fixing shows on a closed one', async () => {
      await mount(
         papers([
            { id: 'papers_history', state: 'missing' },
            { id: 'papers_payslips', state: 'not_enough', code: 'half_month' },
            { id: 'papers_pay_lands', state: 'missing' }
         ])
      );
      const closed = () => [...host.querySelectorAll('li[data-closed]')].map((x) => x.getAttribute('data-testid'));
      expect(closed()).toEqual(['paper-papers_payslips', 'paper-papers_pay_lands']);
      const payslips = host.querySelector('[data-testid=paper-papers_payslips]') as HTMLElement;
      expect(payslips.textContent).toContain('This is one half. Send the other payslip too.');
      expect(host.querySelector('[data-testid=paper-body-papers_payslips]')?.className).toBe('hidden');
      await act(async () => (host.querySelector('[data-testid=paper-open-papers_payslips]') as HTMLButtonElement).click());
      expect(closed()).toEqual(['paper-papers_history', 'paper-papers_pay_lands']);
      expect(host.querySelector('[data-testid=paper-body-papers_payslips]')?.className).toBe('contents');
      expect(host.querySelector('[data-testid=paper-open-papers_payslips]')).toBeNull();
   });

   it('the first paper that needs something is the open one; a finished one never closes to a tap row', async () => {
      await mount(
         papers([
            { id: 'papers_history', state: 'done' },
            { id: 'papers_payslips', state: 'missing' },
            { id: 'papers_pay_lands', state: 'missing' }
         ])
      );
      expect(host.querySelector('[data-testid=paper-open-papers_history]')).toBeNull();
      expect(host.querySelector('[data-testid=paper-open-papers_payslips]')).toBeNull();
      expect(host.querySelector('[data-testid=paper-open-papers_pay_lands]')).not.toBeNull();
   });

   it('no pair card once history and payslips are both done', async () => {
      await mount(
         papers([
            { id: 'papers_history', state: 'done' },
            { id: 'papers_payslips', state: 'done' },
            { id: 'papers_pay_lands', state: 'missing' }
         ])
      );
      expect(host.querySelector('[data-testid=says-vs-lands]')).toBeNull();
   });
});

// ── /send/<token> ───────────────────────────────────────────────────────────────────────────────────────────────
describe('the send page guide', () => {
   let host: HTMLElement;
   let root: Root;
   const mount = async (paper: string | null, search = '') => {
      const { default: SendPage } = await import('@/app/send/page');
      const preview = { link: { stage: 'open' as const, folder: 'sample', paper, last: null } };
      await act(async () =>
         root.render(
            h(
               MemoryRouter,
               { initialEntries: [`/send/abc${search}`] },
               h(Routes, null, h(Route, { path: '/send/:token', element: h(SendPage, { preview }) }))
            )
         )
      );
   };
   const button = (text: string) =>
      [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
   beforeEach(() => {
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });

   // Under the button, never above it: on a 360x640 phone the button has to be on the first screen.
   const under = (first: Element, second: Element) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

   it('no paper known: the button first, the pair picture under it, and no question to tap', async () => {
      await mount(null);
      expect(host.textContent).not.toContain('What are you sending?');
      expect(host.textContent).toContain('Like your payslip or GCash history.');
      const add = button('Choose photos or files')!;
      expect(add.disabled).toBe(false);
      const guide = host.querySelector('[data-testid=send-guide]')!;
      expect(guide.querySelector('[data-testid=says-vs-lands]')?.textContent).toContain('Send the whole month');
      expect(guide.querySelector('button')).toBeNull();
      expect(under(add, guide)).toBe(true);
      expect(under(host.querySelector('[data-testid=originals-only]')!, add)).toBe(true);
   });

   it('a history link: the guide inline, the helper in the bubble; ?l=fil in Taglish', async () => {
      await mount('papers_history');
      expect(host.textContent).toContain('Screenshot. Scroll down. Screenshot again.');
      expect(host.textContent).toContain('30 days, dates showing');
      expect(under(button('Choose photos or files')!, host.querySelector('[data-testid=send-guide]')!)).toBe(true);
      await act(async () => root.unmount());
      root = createRoot(host);
      await mount('papers_history', '?l=fil');
      expect(host.textContent).toContain('30 araw, kita ang mga petsa');
   });

   it('a payslips link: the pair card, "Send the whole month"; a bill link: as before', async () => {
      await mount('papers_payslips');
      expect(host.querySelector('[data-testid=says-vs-lands]')?.textContent).toContain('Send the whole month');
      await act(async () => root.unmount());
      root = createRoot(host);
      await mount('papers_bill');
      expect(host.querySelector('[data-testid=send-guide]')).toBeNull();
      expect(host.textContent).toContain('Like your payslip or GCash history.');
   });
});

describe('the guide on the other upload screens (sign-up, /proof, the history step)', () => {
   it('sign-up proof card: the payslips pair only for a job paid on the 15th and 30th', async () => {
      const { signupProofGuide, firstShots } = await import('@/lib/papersGuide');
      expect(signupProofGuide('job', 'd1530')).toBe('payslips');
      // One payslip a month (or weekly, or it changes): "not only one" would be wrong.
      for (const payday of ['end', 'week', 'day', 'changes', null, undefined]) expect(signupProofGuide('job', payday)).toBeNull();
      // Selling takes one screenshot of money received; family help takes a remittance receipt.
      expect(signupProofGuide('sell', 'd1530')).toBeNull();
      expect(signupProofGuide('family', 'd1530')).toBeNull();
      expect(firstShots('payslips', 'en').map((s) => [s.slot, s.ok])).toEqual([
         ['payslip-halves', true],
         ['payslip-one-half', false]
      ]);
   });

   it('/proof asks: by id only; the 2–3 month history asks get the strip without the "whole month" sheet', async () => {
      const { guideForAsk } = await import('@/lib/papersGuide');
      expect(guideForAsk({ id: 'papers_history', label: 'One month of GCash or bank history' })).toEqual({ guide: 'history', sheet: true });
      // Two months (over $20): its own sheet, never the one that says 30 days.
      expect(guideForAsk({ id: 'papers_history', label: 'Two months of GCash or bank history' })).toEqual({
         guide: 'history',
         sheet: true,
         twoMonths: true
      });
      expect(guideForAsk({ id: 'papers_payslips', label: 'Payslips for the whole month' })).toEqual({ guide: 'payslips', sheet: true });
      expect(guideForAsk({ id: 'papers_payslips', label: 'Proof of what you earn' })).toEqual({ guide: 'earnings', sheet: true });
      expect(guideForAsk({ id: 'cf_payslips', label: 'Payslips for one whole month' })).toEqual({ guide: 'payslips', sheet: true });
      expect(guideForAsk({ id: 'wallet', label: 'GCash or Maya history' })).toEqual({ guide: 'history', sheet: false });
      expect(guideForAsk({ id: 'cf_bank', label: 'Your GCash or bank statement' })).toEqual({ guide: 'history', sheet: false });
      for (const [id, label] of [
         ['papers_pay_lands', 'Where your pay arrives'],
         ['papers_bill', 'The bill'],
         ['remittance', 'Money you get from abroad'],
         ['work', 'Proof you work at your company'],
         ['address', 'Proof of address'],
         ['p_ab12cd', 'Your latest payslip'],
         ['p_ab12cd', 'GCash history for November']
      ])
         expect(guideForAsk({ id, label }), label).toBeNull();
   });
});
