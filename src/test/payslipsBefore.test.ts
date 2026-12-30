// Which payslips to send, said before the first one goes (@/lib/payslipsBefore): the words per variant, what they fall back to,
// the question and what a tap on it does. Made-up dates. "Today" is 30 Dec 2026 in the Philippines.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { faultPicture, paperFault } from '@/lib/paperFaults';
import { type MyPapers, type Paper, PAPERS_COPY } from '@/lib/papersStep';
import {
   beforeGuide,
   type BeforeVariant,
   PAID_COPY,
   PAID_OFTEN,
   type PaidOften,
   paidPick,
   payslipMonth,
   payslipsBefore,
   type PayslipsRow,
   savePaidPick
} from '@/lib/payslipsBefore';
import { TWO_MONTHS_COPY } from '@/lib/twoMonths';
import { FAULT_STATES } from '@/views/dashboard-v2/papersFaultStates';
import PapersStepPreview from '@/views/dashboard-v2/PapersStepPreview';
import { BEFORE_STATES } from '@/views/dashboard-v2/payslipsBeforeStates';
import PapersStep from '@/views/dashboard/components/PapersStep';

const NOW = new Date('2026-12-30T04:00:00Z');
const VARIANTS = Object.keys(BEFORE_STATES) as BeforeVariant[];
const ROW = BEFORE_STATES.ask;
const say = (row: Partial<PayslipsRow>, lang: 'en' | 'fil' = 'en', picked: PaidOften | null = null, now = NOW) => {
   const c = payslipsBefore({ ...ROW, ...row }, lang, picked, now);
   return c && `${c.title} | ${c.send}`;
};

describe('the words', () => {
   it.each([
      ['ask', 'How often are you paid? | Then we tell you which payslips to send.'],
      ['twice', 'You are paid twice a month | Send both payslips: 1 to 15 Dec and 16 to 31 Dec.'],
      ['have_one', 'We have your payslip for 1 to 15 Dec | Send 16 to 31 Dec too.'],
      ['month', 'You are paid once a month | Send your payslip for December.'],
      ['week', 'You are paid every week | Send all your payslips for December, 4 or 5 of them.'],
      ['day', 'You are paid by the day | Send what shows your pay for December: your payslips, or a paper from your employer.']
   ] as const)('%s', (variant, words) => {
      expect(say(BEFORE_STATES[variant])).toBe(words);
      const en = payslipsBefore(BEFORE_STATES[variant], 'en', null, NOW);
      const fil = payslipsBefore(BEFORE_STATES[variant], 'fil', null, NOW);
      expect([en?.variant, fil?.variant, en?.picture]).toEqual([variant, variant, variant]);
      expect(fil?.title).not.toBe(en?.title);
      expect(fil?.send).not.toBe(en?.send);
      expect(fil?.send).not.toMatch(/ to | and |undefined/);
   });

   it('the halves in the same words as the card after one half was sent', () => {
      const after = paperFault(FAULT_STATES['half_month-first_half'].paper, 'en', NOW);
      expect(after?.title).toContain('1 to 15 Dec');
      expect(after?.send).toBe(payslipsBefore(BEFORE_STATES.have_one, 'en', null, NOW)?.send);
   });

   it('a tap picks the variant; the server’s word goes first', () => {
      for (const id of PAID_OFTEN) expect(payslipsBefore(ROW, 'en', id, NOW)?.variant).toBe(id);
      expect(say({}, 'en', 'twice')).toBe('You are paid twice a month | Send both payslips: 1 to 15 Dec and 16 to 31 Dec.');
      expect(payslipsBefore(BEFORE_STATES.month, 'en', 'week', NOW)?.variant).toBe('month');
   });

   it('no days from the server: a month whose payslips can be out already', () => {
      expect(payslipMonth(NOW)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
      // 5 January, and 28 December: December, November.
      expect(payslipMonth(new Date('2027-01-05T04:00:00Z')).from).toBe('2026-12-01');
      expect(payslipMonth(new Date('2026-12-28T04:00:00Z'))).toEqual({ from: '2026-11-01', to: '2026-11-30' });
      // 31 January in Manila, still the 30th in London.
      expect(payslipMonth(new Date('2027-01-30T17:00:00Z')).from).toBe('2027-01-01');
      expect(payslipMonth(new Date('2027-03-10T04:00:00Z')).to).toBe('2027-02-28');
      expect(say({}, 'en', 'twice', new Date('2027-01-05T04:00:00Z'))).toContain('1 to 15 Dec and 16 to 31 Dec');
   });

   it('other days than a calendar month, and values we cannot read', () => {
      const cut = [
         { from: '2026-12-11', to: '2026-12-25' },
         { from: '2026-11-26', to: '2026-12-10' }
      ];
      expect(say({ paid: 'twice', want: cut })).toContain('Send both payslips: 26 Nov to 10 Dec and 11 to 25 Dec.');
      expect(say({ paid: 'month', want: [{ from: '2026-11-26', to: '2026-12-25' }] })).toContain('for 26 Nov to 25 Dec.');
      const weeks = [
         { from: '2026-12-15', to: '2026-12-21' },
         { from: '2026-12-08', to: '2026-12-14', have: true },
         { from: '2026-12-01', to: '2026-12-07', have: true }
      ];
      expect(say({ paid: 'week', want: weeks })).toBe('We have your payslips for 1 to 14 Dec | Send 15 to 21 Dec too.');
      expect(say({ want: BEFORE_STATES.have_one.want })).toContain('We have your payslip for 1 to 15 Dec');
      const odd = [{ from: '2026-12-31', to: '2026-12-01' }, null, { from: 'soon', to: '' }] as unknown as PayslipsRow['want'];
      expect(say({ paid: 'month', want: odd })).toBe('You are paid once a month | Send your payslip for December.');
      expect(payslipsBefore({ ...ROW, paid: 'yearly' as PaidOften }, 'en', null, NOW)?.variant).toBe('ask');
   });

   it('only that row, only while nothing was sent', () => {
      for (const state of ['reading', 'not_enough', 'waiting_team', 'done'] as const) expect(say({ state })).toBeNull();
      expect(say({ label: 'Proof of what you earn' })).toBeNull();
      expect(say({ id: 'papers_history' })).toBeNull();
   });

   it('the guide: how they get it, asked once; a single payslip is named in it', () => {
      const of = (v: BeforeVariant) => payslipsBefore(BEFORE_STATES[v], 'en', null, NOW)!;
      expect(beforeGuide(of('ask'), 'en', {})).toBeNull();
      expect(beforeGuide(of('month'), 'en', {})).toEqual({ pick: 'payslip' });
      const steps = (v: BeforeVariant) => JSON.stringify(beforeGuide(of(v), 'en', { payslip: 'payslip_site' })?.guide?.steps);
      expect(steps('month')).toContain('Pick the one for December');
      expect(steps('have_one')).toContain('Pick the one for 16 to 31 Dec');
      expect(steps('twice')).not.toContain('the one for');
   });

   it('every variant has a picture, never a broken one', () => {
      expect(faultPicture({ code: 'payslips_before', picture: 'not_there' })).toBe('/papers-faults/half_month.webp');
      for (const v of VARIANTS)
         expect(faultPicture(payslipsBefore(BEFORE_STATES[v], 'en', null, NOW)!)).toBe(`/papers-faults/payslips_before-${v}.webp`);
   });
});

describe('on the loan form', () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   let host: HTMLDivElement;
   let root: Root;
   const show = (variant: BeforeVariant, lang = 'en') => {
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

   it('every variant, both languages: its words, one button, the "both" pictures only for people paid twice', async () => {
      for (const v of VARIANTS)
         for (const lang of ['en', 'fil'] as const) {
            await show(v, lang);
            const card = payslipsBefore(BEFORE_STATES[v], lang, null, NOW);
            expect(said('paper-fault'), v).toContain(card?.title);
            expect(said('paper-fault'), v).toContain(card?.send);
            expect(Boolean(at('paper-before-send')), v).toBe(v !== 'ask');
            expect(Boolean(at('paid-often')), v).toBe(v === 'ask');
            expect(Boolean(at('guide-strip')), v).toBe(v === 'twice' || v === 'have_one');
            expect(at('paper-paid-change'), v).toBeNull();
         }
      await show('have_one');
      expect(said('paper-before-send')).toBe(TWO_MONTHS_COPY.en.addRest);
      await show('twice');
      expect(said('paper-before-send')).toBe(PAPERS_COPY.en.upload);
   });

   it('the question: a tap shows which payslips, and it can be changed; the button opens the files', async () => {
      await show('ask');
      await tap('paid-often-twice');
      expect(said('paper-fault')).toContain('Send both payslips: 1 to 15 Dec and 16 to 31 Dec.');
      const clicks = vi.spyOn(at('paper-input-papers_payslips') as HTMLInputElement, 'click').mockImplementation(() => undefined);
      await tap('paper-before-send');
      expect(clicks).toHaveBeenCalledTimes(1);
      expect(said('paper-paid-change')).toBe(PAID_COPY.en.change);
      await tap('paper-paid-change');
      expect(at('paid-often')).not.toBeNull();
      await tap('paid-often-month');
      expect(said('paper-fault')).toContain('Send your payslip for December.');
      // The preview keeps nothing.
      expect(window.localStorage.length).toBe(0);
   });

   it('the link asks how they get it, then opens that guide', async () => {
      await show('month');
      await tap('paper-how');
      await tap('guide-pick-payslip_email');
      expect(said('app-guide')).toContain('Open the one for December');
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
