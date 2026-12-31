// "I can't get this" on the loan form's papers step: which paper and why are saved for the team, Facebook stays one tap
// away, and the paper stays asked. Made-up words only.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import { cantEnd, endOf, toldUs } from '@/lib/cantGet';
import { queueNote, resetNotesQueue } from '@/lib/paperNotesQueue';
import { afterCantGet, type MyPapers, PAPERS_COPY } from '@/lib/papersStep';
import PapersStep from '@/views/dashboard/components/PapersStep';

const api = vi.hoisted(() => ({
   said: [] as Array<[string, string]>,
   note: '' as string | null,
   noBill: [] as string[],
   saving: null as Promise<boolean> | null,
   saved: [] as Array<[string, string]>,
   notes: {} as Record<string, string>,
   /** The list the server gives after they told us. */
   next: null as unknown,
   cash: true,
   events: [] as Array<[string, Record<string, unknown>]>
}));
vi.mock('posthog-js', () => ({ default: { capture: (e: string, p: Record<string, unknown>) => api.events.push([e, p]) } }));
vi.mock('@/lib/papersApi', () => ({
   fetchMyPapers: async () => api.next,
   sayPaidInCash: async () => api.cash,
   sayCantGetPaper: async (id: string, why: string) => (api.said.push([id, why]), api.note === '' ? `Can't get this: ${why}` : api.note),
   sayNoElectricBill: async (how: string) => (api.noBill.push(how), true),
   sessionUserId: async () => 'ana',
   fetchPaperNotes: async () => api.notes,
   savePaperNote: async (id: string, text: string) => (api.saved.push([id, text]), api.saving ?? true)
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (id: string, state: string, more = {}) => ({
   id,
   label: `Label ${id}`,
   hint: 'H',
   state,
   code: null,
   days: null,
   doc: null,
   ...more
});
let host: HTMLElement;
let root: Root;
const flush = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const $ = <T extends HTMLElement>(s: string) => host.querySelector<T>(s) as T;
const tap = async (b: HTMLElement) => {
   await act(async () => b.click());
   await flush();
};
const show = async (papers: unknown[], language: 'en' | 'fil' = 'en') => {
   const initial = { on: true, park: true, papers } as unknown as Extract<MyPapers, { on: true }>;
   await act(async () => root.render(h(PapersStep, { language, reason: 'food', amount: 15, repay: 16.5, initial, onSend: vi.fn() })));
   await flush();
};
const type = (text: string) =>
   act(async () => {
      const box = $<HTMLTextAreaElement>('#cant-get-why');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(box, text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
   });
const sendButton = () => [...$('[data-testid="papers-cant-get-box"]').querySelectorAll('button')].at(-1) as HTMLButtonElement;

const radios = () => [...host.querySelectorAll<HTMLInputElement>('input[name="cant-get-paper"]')];

beforeEach(() => {
   resetNotesQueue();
   Object.assign(api, { said: [], note: '', noBill: [], saving: null, saved: [], notes: {}, next: null, cash: true, events: [] });
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('I can’t get this', () => {
   it('with two papers nothing is picked for them; saves the picked one and why, and shows the note the server gives back', async () => {
      await show([row('papers_history', 'missing'), row('papers_payslips', 'missing'), row('papers_bill', 'done')]);
      await tap($('[data-testid="papers-cant-get"]'));
      expect(radios().map((r) => [r.value, r.checked])).toEqual([
         ['papers_history', false],
         ['papers_payslips', false]
      ]);
      await type('  My boss gives no payslips ');
      expect(sendButton().disabled).toBe(true);
      await tap(radios()[1]);
      api.note = "Can't get this: My boss gives no payslips · Paid on the 15th";
      await tap(sendButton());
      expect(api.said).toEqual([['papers_payslips', 'My boss gives no payslips']]);
      expect($('[data-testid="papers-cant-get-saved"]').textContent).toContain(PAPERS_COPY.en.cantGetStill);
      expect($('[data-testid="paper-note-papers_payslips"]').textContent).toContain('My boss gives no payslips · Paid on the 15th');
      expect($<HTMLButtonElement>('[data-testid="papers-send"]').disabled).toBe(true);
      // which paper, never the words
      expect(JSON.stringify(api.events)).not.toContain('boss');
      expect(api.events).toContainEqual(['papers_step_cant_get_said', { place: 'loan_request', paper: 'papers_payslips', ok: true }]);
   });

   it('after one is saved, the next one can be reported', async () => {
      await show([row('papers_history', 'missing'), row('papers_payslips', 'missing')]);
      for (const [n, why] of [
         [1, 'Paid in cash'],
         [0, 'No bank account']
      ] as const) {
         await tap($('[data-testid="papers-cant-get"]'));
         expect(radios().some((r) => r.checked)).toBe(false);
         expect($<HTMLTextAreaElement>('#cant-get-why').value).toBe('');
         await tap(radios()[n]);
         await type(why);
         await tap(sendButton());
      }
      expect(api.said).toEqual([
         ['papers_payslips', 'Paid in cash'],
         ['papers_history', 'No bank account']
      ]);
      // both said: the thank-you stays, the button is gone
      expect($('[data-testid="papers-cant-get-saved"]')).not.toBeNull();
      expect($('[data-testid="papers-cant-get"]')).toBeNull();
   });

   it('names the paper also when there is only one; not saved = says so, keeps the words, Facebook still there', async () => {
      api.note = null;
      await show([row('papers_history', 'missing')]);
      await tap($('[data-testid="papers-cant-get"]'));
      expect(radios().map((r) => [r.value, r.checked])).toEqual([['papers_history', true]]);
      const box = $('[data-testid="papers-cant-get-box"]');
      expect(box.textContent).toContain('Label papers_history');
      await type('My phone broke');
      await tap(sendButton());
      expect(box.querySelector('[role="alert"]')?.textContent).toBe(PAPERS_COPY.en.sendFailed);
      expect($<HTMLTextAreaElement>('#cant-get-why').value).toBe('My phone broke');
      expect(box.querySelector('a')?.textContent).toBe('Message us on Facebook');
      expect(box.className).toContain('ph-no-capture');
   });

   it('the electric bill is in the list, asks its own question and goes its own way, never onto the payslips', async () => {
      await show([row('papers_payslips', 'missing'), row('papers_electric', 'missing', { none: 'offer' })]);
      await tap($('[data-testid="papers-cant-get"]'));
      await tap(radios()[1]);
      const box = $('[data-testid="papers-cant-get-box"]');
      expect(box.textContent).toContain(PAPERS_COPY.en.noBillAsk);
      expect(box.textContent).toContain(PAPERS_COPY.en.lastBillAsk);
      await type('I pay my landlord 800');
      await tap(sendButton());
      expect(api.noBill).toEqual(['I pay my landlord 800']);
      expect(api.said).toEqual([]);
   });

   it('a note still being saved on that paper lands first', async () => {
      await show([row('papers_history', 'not_enough')]);
      let landed: (ok: boolean) => void = () => undefined;
      api.saving = new Promise<boolean>((done) => (landed = done));
      void queueNote('papers_history', 'The 5,000 is from my sister');
      await tap($('[data-testid="papers-cant-get"]'));
      await type('My phone broke');
      await tap(sendButton());
      expect(api.said).toEqual([]);
      landed(true);
      await flush();
      expect(api.said).toEqual([['papers_history', 'My phone broke']]);
   });

   const failedNote = async (paper: string, words: string) => {
      api.saving = Promise.resolve(false);
      await tap($(`[data-testid="paper-add-note-${paper}"]`));
      const box = $<HTMLTextAreaElement>(`[data-testid="paper-note-${paper}"] textarea`);
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(box, words);
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => box.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
      await flush();
      return box;
   };

   it('a note that failed to save is saved once more first; still failing = nothing is wiped and it says so', async () => {
      await show([row('papers_history', 'not_enough')]);
      const note = await failedNote('papers_history', 'The 5,000 is from my sister');
      expect(api.saved).toHaveLength(1);
      await tap($('[data-testid="papers-cant-get"]'));
      await type('My phone broke');
      await tap(sendButton());
      expect(api.saved).toHaveLength(2);
      expect(api.said).toEqual([]);
      expect($('[data-testid="papers-cant-get-box"]').querySelector('[role="alert"]')?.textContent).toBe(PAPERS_COPY.en.sendFailed);
      expect(note.value).toBe('The 5,000 is from my sister');
      // the signal is back
      api.saving = null;
      await tap(sendButton());
      expect(api.saved.at(-1)).toEqual(['papers_history', 'The 5,000 is from my sister']);
      expect(api.said).toEqual([['papers_history', 'My phone broke']]);
      expect($('[data-testid="papers-cant-get-saved"]')).not.toBeNull();
   });

   it('the electric bill: the note they wrote there earlier goes along with the answer, which takes its place', async () => {
      api.notes = { papers_electric: 'The meter is new' };
      await show([row('papers_electric', 'missing', { none: 'offer' })]);
      await tap($('[data-testid="papers-cant-get"]'));
      await type('I pay my landlord 800');
      await tap(sendButton());
      expect(api.noBill).toEqual(['I pay my landlord 800 · The meter is new']);
   });

   it('the first words of the saved note are ours: in the reader’s language, a piece of its own for the page translation', async () => {
      api.notes = { papers_payslips: "Can't get this: My boss gives no payslips · Paid on the 15th", papers_bill: 'Paid in cash' };
      await show([row('papers_payslips', 'missing'), row('papers_bill', 'missing')], 'fil');
      const note = $('[data-testid="paper-note-papers_payslips"] p');
      expect(note.textContent).toBe('“Wala akong ganito: My boss gives no payslips · Paid on the 15th”');
      expect(note.querySelector('span')?.textContent).toBe(PAPERS_COPY.fil.cantGet);
      expect($('[data-testid="paper-note-papers_bill"] p').textContent).toBe('“Paid in cash”');
      expect([afterCantGet("Can't get this · Paid in cash"), afterCantGet("Can't get this"), afterCantGet("Can't get this one")]).toEqual([
         ' · Paid in cash',
         '',
         null
      ]);
   });

   // ── what is true after the tap (src/lib/cantGet.ts) ───────────────────────────────────────────────────────────────
   const on = (papers: unknown[]) => ({ on: true, park: true, papers });
   const say = async (paper: string) => {
      await tap($('[data-testid="papers-cant-get"]'));
      const radio = radios().find((r) => r.value === paper)!;
      if (!radio.checked) await tap(radio);
      await type('My phone broke');
      await tap(sendButton());
   };
   const saved = () => $('[data-testid="papers-cant-get-saved"]');
   const ends = () => api.events.filter(([e]) => e === 'papers_step_cant_get_end').map(([, p]) => p);

   it('still asked: says so in the box and on the row, promises no message, and opens the guide to that paper', async () => {
      const papers = [row('papers_history', 'missing'), row('papers_bill', 'missing')];
      await show(papers);
      api.next = on(papers);
      await say('papers_bill');
      expect(saved().dataset.end).toBe('still_needed');
      expect(saved().textContent).toContain('Label papers_bill');
      expect(saved().textContent).toContain(PAPERS_COPY.en.cantGetStill);
      expect(host.textContent).not.toMatch(/will (write|message|tell|contact|get back)/i);
      expect($('[data-testid="paper-still-papers_bill"]').textContent).toContain(PAPERS_COPY.en.cantGetStill);
      expect($('[data-testid="paper-still-papers_history"]')).toBeNull();
      expect($<HTMLButtonElement>('[data-testid="papers-send"]').disabled).toBe(true);
      expect(ends()).toEqual([{ place: 'loan_request', way: 'cant_get', paper: 'papers_bill', end: 'still_needed' }]);
      await tap($('[data-testid="papers-cant-get-guide"]'));
      expect($('[data-testid="paper-papers_bill"] [data-testid="app-guide"]')).not.toBeNull();
      expect($('[data-testid="paper-papers_history"] [data-testid="app-guide"]')).toBeNull();
   });

   it('the server lets a person look at it (earnings that are too short): the request can go, and both places say it', async () => {
      await show([row('papers_history', 'done'), row('papers_payslips', 'not_enough', { code: 'short_earnings' })]);
      api.next = on([row('papers_history', 'done'), row('papers_payslips', 'waiting_team')]);
      await say('papers_payslips');
      expect(saved().dataset.end).toBe('goes_out');
      expect(saved().textContent).toContain(PAPERS_COPY.en.cantGetGoes);
      expect(saved().textContent).not.toContain(PAPERS_COPY.en.cantGetOthers);
      const line = $('[data-testid="paper-papers_payslips"] [data-end]').textContent;
      expect(line).toContain(PAPERS_COPY.en.cantGetTold);
      expect(line).not.toContain('Sent');
      expect($<HTMLButtonElement>('[data-testid="papers-send"]').disabled).toBe(false);
      expect(ends()[0]).toMatchObject({ end: 'goes_out' });
   });

   it('the fresh list does not come: nothing is claimed that we do not know', async () => {
      await show([row('papers_history', 'missing')]);
      await say('papers_history');
      expect(saved().dataset.end).toBe('still_needed');
      expect(ends()[0]).toMatchObject({ end: 'not_known' });
   });

   it('a note from earlier today: the row says it is still needed, with the way to the guide', async () => {
      api.notes = { papers_payslips: "Can't get this: My boss gives none", papers_history: 'The 5,000 is from my sister' };
      await show([row('papers_history', 'missing'), row('papers_payslips', 'missing')]);
      expect($('[data-testid="paper-still-papers_history"]')).toBeNull();
      await tap($('[data-testid="paper-still-how-papers_payslips"]'));
      expect($('[data-testid="paper-papers_payslips"] [data-testid="guide-pick"]')).not.toBeNull();
   });

   it('the electric bill from the box: the request can go; another paper still asked is said', async () => {
      const electric = row('papers_electric', 'missing', { none: 'offer' });
      await show([row('papers_history', 'missing'), electric]);
      api.next = on([row('papers_history', 'missing'), row('papers_electric', 'waiting_team', { none: 'said' })]);
      await say('papers_electric');
      expect(saved().textContent).toContain(PAPERS_COPY.en.cantGetGoes);
      expect(saved().textContent).toContain(PAPERS_COPY.en.cantGetOthers);
      expect($('[data-testid="paper-papers_electric"]').textContent).toContain(PAPERS_COPY.en.noBillTold);
      expect(ends()[0]).toMatchObject({ way: 'no_bill', end: 'goes_out' });
   });

   it('the electric bill was the only one left: the box still says what it means', async () => {
      await show([row('papers_history', 'done'), row('papers_electric', 'missing', { none: 'offer' })]);
      await say('papers_electric');
      expect(saved().dataset.end).toBe('goes_out');
      expect($('[data-testid="papers-cant-get"]')).toBeNull();
      expect($<HTMLButtonElement>('[data-testid="papers-send"]').disabled).toBe(false);
   });

   const lands = (state: string, more = {}) => row('papers_pay_lands', state, more);
   it('paid in cash: what they said and what it means, never "Sent"', async () => {
      await show([lands('missing', { cash: 'offer' })]);
      api.next = on([lands('waiting_team', { cash: 'said' })]);
      await tap($('[data-testid="paper-paid-cash"]'));
      const text = $('[data-testid="paper-papers_pay_lands"]').textContent;
      for (const words of [PAPERS_COPY.en.cashTold, PAPERS_COPY.en.cantGetGoes, PAPERS_COPY.en.cantGetLook]) expect(text).toContain(words);
      expect(text).not.toContain('Sent');
      expect(ends()).toEqual([{ place: 'loan_request', way: 'paid_cash', paper: 'papers_pay_lands', end: 'goes_out' }]);
   });
   it('paid in cash, but they had named a bank: the row says why one screenshot is still asked', async () => {
      await show([lands('missing', { cash: 'offer' })]);
      api.next = on([lands('missing', { hint: 'A screenshot of your BPI showing your pay for 30 Nov' })]);
      await tap($('[data-testid="paper-paid-cash"]'));
      const text = $('[data-testid="paper-papers_pay_lands"]').textContent;
      expect(text).toContain(PAPERS_COPY.en.cashShot);
      expect(text).toContain('A screenshot of your BPI');
      expect(ends()[0]).toMatchObject({ end: 'screenshot' });
   });
   it('without the guard a cash answer still goes, but nobody looks first: not said', async () => {
      const initial = { on: true, park: false, papers: [lands('waiting_team', { cash: 'said' })] } as unknown as Extract<
         MyPapers,
         { on: true }
      >;
      await act(async () =>
         root.render(h(PapersStep, { language: 'en', reason: 'food', amount: 15, repay: 16.5, initial, onSend: vi.fn() }))
      );
      await flush();
      expect(host.textContent).toContain(PAPERS_COPY.en.cantGetGoes);
      expect(host.textContent).not.toContain(PAPERS_COPY.en.cantGetLook);
   });

   it('Facebook: the box says that this alone changes nothing here', async () => {
      await show([row('papers_history', 'missing')]);
      await tap($('[data-testid="papers-cant-get"]'));
      const link = $('[data-testid="papers-cant-get-box"] a');
      link.addEventListener('click', (e) => e.preventDefault());
      await tap(link);
      expect($('[data-end="chat"]').textContent).toBe(PAPERS_COPY.en.cantGetChat);
   });

   it('the list was called off: a paper they never sent is "not needed", never "We have this"', async () => {
      await show([row('papers_history', 'done'), row('papers_payslips', 'reading')]);
      api.next = { on: false };
      await act(async () =>
         root.render(
            h(PapersStep, {
               language: 'en',
               reason: 'rent',
               amount: 15,
               repay: 16.5,
               initial: { ...on([row('papers_history', 'done'), row('papers_payslips', 'missing')]) } as never,
               onSend: vi.fn()
            })
         )
      );
      await flush();
      expect($('[data-testid="paper-papers_payslips"]').textContent).toContain(PAPERS_COPY.en.notNeeded);
      expect($('[data-testid="paper-papers_history"]').textContent).toContain(PAPERS_COPY.en.have);
   });

   it('the end of each row, without a screen', () => {
      const at = (state: string, more = {}, park = true) => cantEnd(row('papers_payslips', state, more) as never, park);
      expect([
         at('done'),
         at('waiting_team'),
         at('waiting_team', {}, false),
         at('waiting_team', { none: 'said' }, false),
         at('missing')
      ]).toEqual(['goes_out', 'goes_out', 'still_needed', 'goes_out', 'still_needed']);
      expect(endOf(null, 'papers_history')).toBeNull();
      expect(endOf({ on: false }, 'papers_history')).toBe('goes_out');
      expect(toldUs({ state: 'waiting_team' } as never, 'My pay was late')).toBeNull();
      expect(toldUs({ state: 'missing' } as never, "Can't get this: x")).toBeNull();
   });

   it('every text of the box is there in Filipino, Indonesian, Thai and Vietnamese', async () => {
      const { en, fil } = PAPERS_COPY;
      const keys = (Object.keys(en) as Array<keyof typeof en>).filter((k) =>
         /^(cantGet|cashTold|cashShot|noBillTold|notNeeded|keptLimit)/.test(k)
      );
      expect(keys).toHaveLength(19);
      for (const key of keys) expect(fil[key], key).not.toBe(en[key]);
      for (const locale of ['id', 'th', 'vi'] as const) {
         const words = buildPhraseMap(locale, await loadScreenCoverage(locale));
         for (const key of keys) expect(getTranslation(words, en[key] as string), `${locale} ${key}`).toBeTruthy();
      }
   });
});
