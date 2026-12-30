// Which payslips to send, said before the first one goes (@/lib/payslipsBefore): the words per variant, what they fall back to,
// the question and what a tap on it does. Made-up dates. "Today" is 30 Dec 2026 in the Philippines.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { faultPicture } from '@/lib/paperFaults';
import { type MyPapers, type Paper, PAPERS_COPY, parseMyPapers, type PayslipPaid } from '@/lib/papersStep';
import { beforeGuide, PAID_COPY, PAID_OFTEN, paidPick, payslipsBefore, type PayslipsRow, savePaidPick } from '@/lib/payslipsBefore';
import { TWO_MONTHS_COPY } from '@/lib/twoMonths';
import PapersStepPreview from '@/views/dashboard-v2/PapersStepPreview';
import { BEFORE_STATES } from '@/views/dashboard-v2/payslipsBeforeStates';
import PapersStep from '@/views/dashboard/components/PapersStep';

const NOW = new Date('2026-12-30T04:00:00Z');
const NAMES = Object.keys(BEFORE_STATES);
const ROW = BEFORE_STATES.ask.paper;
const say = (row: Partial<PayslipsRow>, lang: 'en' | 'fil' = 'en', picked: PayslipPaid | null = null) => {
   const c = payslipsBefore({ ...ROW, ...row }, lang, picked);
   return c && `${c.title} | ${c.send}`;
};
const TWICE = 'You are paid twice a month | Send your last 2 payslips. One for each payday.';

describe('the words', () => {
   it.each([
      ['ask', 'How often are you paid? | Then we tell you which payslips to send.'],
      ['twice', TWICE],
      ['twice-none-held', TWICE],
      ['have-older', 'We have your payslip for 16 to 30 Nov | Send the one after it too: 1 to 15 Dec.'],
      ['have-newer', 'We have your payslip for 11 to 25 Dec | Send the one before it too: 26 Nov to 10 Dec.'],
      ['month', 'You are paid once a month | Send your newest payslip. It must show the whole month.'],
      ['month-not-sure', null],
      ['week', 'You are paid every week | Send your last 4 payslips.'],
      ['day', 'You are paid by the day | Send what shows your pay for the last 30 days: your payslips, or a paper from your employer.'],
      ['came-another-way', null],
      ['with-the-team', null]
   ])('%s', (name, words) => {
      const { paper, card } = BEFORE_STATES[name];
      expect(say(paper)).toBe(words);
      const [en, fil] = [payslipsBefore(paper, 'en'), payslipsBefore(paper, 'fil')];
      expect([en?.variant ?? null, fil?.variant ?? null]).toEqual([card, card]);
      if (!en || !fil) return;
      expect(fil.title).not.toBe(en.title);
      expect(fil.send).not.toBe(en.send);
      expect(faultPicture(en)).toBe(`/papers-faults/payslips_before-${card}.webp`);
   });

   it('no date and no month unless a payslip we hold gives it', () => {
      const dated = /\d{1,2} (to|hanggang)|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/;
      for (const { paper } of Object.values(BEFORE_STATES))
         for (const lang of ['en', 'fil'] as const) {
            const held = paper.want?.some((r) => r.have) === true;
            const words = say(paper, lang);
            if (words) expect(dated.test(words), words).toBe(held);
         }
   });

   it('a tap picks the variant, the server’s word goes first', () => {
      for (const id of PAID_OFTEN) expect(payslipsBefore(ROW, 'en', id)?.variant).toBe(id);
      expect(say({}, 'en', 'twice')).toBe(TWICE);
      expect(payslipsBefore(BEFORE_STATES.month.paper, 'en', 'week')?.variant).toBe('month');
      expect(payslipsBefore({ ...ROW, paid: 'yearly' as PayslipPaid }, 'en')?.variant).toBe('ask');
   });

   it('only that row, only while nothing was sent and nothing is with us', () => {
      for (const state of ['reading', 'not_enough', 'waiting_team', 'done'] as const) expect(say({ state })).toBeNull();
      expect(say({ received: { at: '2026-12-30T03:00:00+00:00', unsure: true } })).toBeNull();
      expect(say({ label: 'Proof of what you earn' })).toBeNull();
      expect(say({ id: 'papers_history' })).toBeNull();
   });

   it('the server’s own answer, read by the app', () => {
      const raw = {
         ...ROW,
         paid: 'twice',
         want: [
            { from: '2026-12-01', to: '2026-12-15' },
            { from: '2026-11-16', to: '2026-11-30', have: true }
         ]
      };
      const parsed = parseMyPapers({ on: true, papers: [raw] });
      expect(say(parsed && parsed.on ? parsed.papers[0] : {})).toBe(
         'We have your payslip for 16 to 30 Nov | Send the one after it too: 1 to 15 Dec.'
      );
   });

   it('`received` through the app: a good one hides the card, a malformed one is dropped; nothing but time, count and unsure', () => {
      const read = (received: unknown) => {
         const parsed = parseMyPapers({ on: true, papers: [{ ...ROW, paid: 'twice', received }] });
         return parsed && parsed.on ? parsed.papers[0] : null;
      };
      const at = '2026-12-30T03:04:05.678+00:00';
      const good = read({ at, door: 'link', files: 2, ref: 'made-up', unsure: true });
      expect(good?.received).toEqual({ at, files: 2, unsure: true });
      expect(good?.state).toBe('missing');
      expect(good && payslipsBefore(good, 'en')).toBeNull();
      expect(read({ at, files: 2.5, unsure: 'yes' })?.received).toEqual({ at });
      for (const bad of [
         null,
         true,
         'soon',
         [],
         {},
         { files: 2 },
         { at: 'soon' },
         { at: 5 },
         { at: '2026-12-30' },
         { at: '2026-19-39T99:99' }
      ]) {
         const row = read(bad);
         expect(row, JSON.stringify(bad)).not.toHaveProperty('received');
         expect(row && payslipsBefore(row, 'en')?.variant, JSON.stringify(bad)).toBe('twice');
      }
   });

   it('the guide: how they get it, asked once; the missing payslip is named only when we know its days', () => {
      const of = (name: string) => payslipsBefore(BEFORE_STATES[name].paper, 'en')!;
      expect(beforeGuide(of('ask'), 'en', {})).toBeNull();
      expect(beforeGuide(of('month'), 'en', {})).toEqual({ pick: 'payslip' });
      const steps = (name: string) => JSON.stringify(beforeGuide(of(name), 'en', { payslip: 'payslip_site' })?.guide?.steps);
      expect(steps('have-older')).toContain('Pick the one for 1 to 15 Dec');
      expect(steps('month')).toContain('Pick your latest one');
      expect(steps('twice')).not.toContain('the one for');
   });
});

describe('on the loan form', () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   let host: HTMLDivElement;
   let root: Root;
   const show = (variant: string, lang = 'en') => {
      const path = `/papers-step-preview?state=payslips-before-${variant}&lang=${lang}`;
      return act(async () => root.render(h(MemoryRouter, { initialEntries: [path], key: path }, h(PapersStepPreview))));
   };
   const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid=${id}]`);
   const said = (id: string) => at(id)?.textContent?.replaceAll('\u00a0', ' ');
   const tap = (id: string) => act(async () => at(id)?.click());
   beforeEach(() => {
      vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
      window.localStorage.clear();
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.useRealTimers();
   });

   it('every state, both languages: its words and one button, or the row as it is', async () => {
      for (const name of NAMES)
         for (const lang of ['en', 'fil'] as const) {
            await show(name, lang);
            const card = payslipsBefore(BEFORE_STATES[name].paper, lang);
            expect(Boolean(at('paper-fault')), name).toBe(card !== null);
            expect(at('paper-paid-change'), name).toBeNull();
            if (!card) continue;
            expect(said('paper-fault'), name).toContain(card.title);
            expect(said('paper-fault'), name).toContain(card.send);
            expect(Boolean(at('paper-before-send')), name).toBe(name !== 'ask');
            expect(Boolean(at('paid-often')), name).toBe(name === 'ask');
            // "1–15 and 16–30" would be the wrong days for the others.
            expect(Boolean(at('guide-strip')), name).toBe(name === 'have-older');
         }
      await show('have-newer');
      expect(said('paper-before-send')).toBe(TWO_MONTHS_COPY.en.addRest);
      await show('twice');
      expect(said('paper-before-send')).toBe(PAPERS_COPY.en.upload);
      await show('month-not-sure');
      expect(said('paper-hint')).toContain('Paid twice a month? Send both payslips.');
   });

   it('the question: a tap shows which payslips, and it can be changed; the button opens the files', async () => {
      await show('ask');
      await tap('paid-often-twice');
      expect(said('paper-fault')).toContain('Send your last 2 payslips. One for each payday.');
      const clicks = vi.spyOn(at('paper-input-papers_payslips') as HTMLInputElement, 'click').mockImplementation(() => undefined);
      await tap('paper-before-send');
      expect(clicks).toHaveBeenCalledTimes(1);
      expect(said('paper-paid-change')).toBe(PAID_COPY.en.change);
      await tap('paper-paid-change');
      expect(at('paid-often')).not.toBeNull();
      await tap('paid-often-month');
      expect(said('paper-fault')).toContain('Send your newest payslip.');
      // The preview keeps nothing.
      expect(window.localStorage.length).toBe(0);
   });

   it('the link asks how they get it, then opens that guide', async () => {
      await show('have-older');
      await tap('paper-how');
      await tap('guide-pick-payslip_email');
      expect(said('app-guide')).toContain('Open the one for 1 to 15 Dec');
   });

   it('kept on this phone for this person, not for the next one', async () => {
      const papers = { on: true, park: true, papers: [ROW as Paper] } as Extract<MyPapers, { on: true }>;
      const form = (person: string) =>
         act(async () =>
            root.render(
               h(PapersStep, {
                  key: person,
                  person,
                  language: 'en',
                  reason: 'food',
                  amount: 15,
                  repay: 16.5,
                  initial: papers,
                  onSend: vi.fn()
               })
            )
         );
      await form('one');
      await tap('paid-often-week');
      expect(paidPick('one')).toBe('week');
      await form('two');
      expect(at('paid-often')).not.toBeNull();
      await form('one');
      expect(said('paper-fault')).toContain('You are paid every week');
      savePaidPick(null, 'day');
      expect(paidPick(null)).toBeNull();
      window.localStorage.setItem('papers_paid_often:one', 'yearly');
      expect(paidPick('one')).toBeNull();
   });
});
