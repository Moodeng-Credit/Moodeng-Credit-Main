// The repayment day explains itself (George, 2026-12-31): the row of days from payday to the due day, the sentence that
// says why it moved, and the calendar sheet that answers a tap on a holiday instead of picking it.
import { act, type ComponentProps, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import { repayDayWords } from '@/i18n/repayDayWords';
import { movedFrom, type NoDueDay, paydayDueOptions, paydayDueSuggestion } from '@/lib/paydayDates';
import { repayWeek } from '@/lib/repayWeek';
import RepayDateField from '@/views/dashboard/components/RepayDateField';
import RepayDaySheet from '@/views/dashboard/components/RepayDaySheet';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOLIDAYS: NoDueDay[] = [
   { day: '2026-12-24', why: 'holiday', name: 'Christmas Eve' },
   { day: '2026-12-25', why: 'holiday', name: 'Christmas Day' },
   { day: '2026-12-30', why: 'holiday', name: 'Rizal Day' },
   { day: '2026-12-31', why: 'holiday', name: "New Year's Eve" },
   { day: '2027-01-01', why: 'holiday', name: "New Year's Day" }
];

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
   vi.restoreAllMocks();
});

const all = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)];

describe('the date on the form', () => {
   const show = (extra: Partial<ComponentProps<typeof RepayDateField>> & { day: string; todayDay: string }) => {
      const paydays = extra.paydays ?? [];
      const noDays = extra.noDays ?? [];
      const props = {
         id: 'repaymentDate',
         paydays,
         noDays,
         bestDays: paydayDueOptions(paydays, extra.todayDay, noDays),
         suggestion: paydayDueSuggestion(paydays, extra.todayDay, extra.day, noDays),
         filledDay: null,
         onOpen: vi.fn(),
         onUse: vi.fn(),
         ...extra
      };
      act(() => root.render(h(RepayDateField, props)));
      return props;
   };
   const why = () => container.querySelector('[data-testid=repay-why]')?.textContent;
   const row = () =>
      all('[data-testid=repay-week] [data-day]').map((d) => [d.dataset.day?.slice(5), d.dataset.look].filter(Boolean).join(' '));

   it('the row runs from payday to the due day across the end of the month', () => {
      show({ day: '2027-01-02', todayDay: '2026-12-20', paydays: [30], noDays: HOLIDAYS });
      expect(row()).toEqual(['12-29', '12-30 off payday', '12-31 off', '01-01 off', '01-02 chosen', '01-03', '01-04']);
      expect(container.querySelector('#repaymentDate')?.textContent).toBe('Sat, Jan 213 days');
      expect(container.querySelector('#repaymentDate')?.getAttribute('aria-label')).toBe(
         'Repayment date: Saturday, January 2, 13 days. Change'
      );
      expect(container.querySelector('[data-testid=repay-week]')?.getAttribute('aria-hidden')).toBe('true');
   });

   it('says what moved it: a holiday, their birthday, a holiday without a name, both', () => {
      const base = { todayDay: '2026-12-31', paydays: [15], day: '2027-01-18' };
      show({ ...base, noDays: [{ day: '2027-01-17', why: 'holiday', name: 'Rizal Day' }] });
      expect(why()).toBe('Jan 17 is Rizal Day, so you pay on Jan 18.');
      show({ ...base, noDays: [{ day: '2027-01-17', why: 'birthday' }] });
      expect(why()).toBe('Jan 17 is your birthday, so you pay on Jan 18.');
      show({ ...base, noDays: [{ day: '2027-01-17', why: 'holiday' }] });
      expect(why()).toBe('Jan 17 is a holiday, so you pay on Jan 18.');
      show({
         ...base,
         day: '2027-01-19',
         noDays: [
            { day: '2027-01-17', why: 'holiday' },
            { day: '2027-01-18', why: 'birthday' }
         ]
      });
      expect(why()).toBe('After the holiday and your birthday, you pay on Jan 19.');
      // No picture yet: the sentence stands alone.
      expect(container.querySelector('img')).toBeNull();
   });

   it('not moved: 2 days after payday; their own day after it: 1 day', () => {
      const base = { todayDay: '2026-12-31', paydays: [28] };
      show({ ...base, day: '2027-01-30', filledDay: '2027-01-30' });
      expect(why()).toBe('2 days after your payday, when your salary is in.');
      expect(row()).toEqual(['01-27', '01-28 payday', '01-29', '01-30 chosen', '01-31', '02-01', '02-02']);
      show({ ...base, day: '2027-01-29', filledDay: '2027-01-30' });
      expect(why()).toBe('1 day after your payday.');
   });

   it('their own day before payday: the row starts there and still shows the payday, and one tap takes the better day', () => {
      const props = show({ todayDay: '2026-12-31', paydays: [28], day: '2027-01-22' });
      expect(row()).toHaveLength(8);
      expect(row()[0]).toBe('01-22 chosen');
      expect(row()[6]).toBe('01-28 payday');
      expect(container.querySelector('[data-testid=payday-date-advice] p')?.textContent).toBe(
         'Your salary comes on Jan 28. Right after payday is safer.'
      );
      act(() => (container.querySelector('[data-testid=payday-date-use]') as HTMLElement).click());
      expect(props.onUse).toHaveBeenCalledWith('2027-01-30');
   });

   it('no payday: no row and no sentence, unless a blocked day moved it', () => {
      show({ day: '2027-01-30', todayDay: '2026-12-31', noDays: HOLIDAYS, usualDay: '2027-01-30' });
      expect(row()).toEqual([]);
      expect(why()).toBeUndefined();
      show({ day: '2027-01-02', todayDay: '2026-12-02', noDays: HOLIDAYS, usualDay: '2027-01-01' });
      expect(why()).toBe("Jan 1 is New Year's Day, so you pay on Jan 2.");
      expect(row()).toContain('01-01 off');
   });

   it('a payday too far back leaves only the blocked days and the due day', () => {
      const noDays = ['17', '18', '19', '20', '21'].map((d): NoDueDay => ({ day: `2027-01-${d}`, why: 'holiday' }));
      const days = repayWeek({ dueDay: '2027-01-22', paydays: [15], bestDays: ['2027-01-22'], noDays, suggestion: null, moved: true });
      expect([days[0], days[6]]).toEqual(['2027-01-17', '2027-01-23']);
   });
});

describe('the calendar sheet', () => {
   const onUse = vi.fn();
   const onClose = vi.fn();
   const render = (open = true) =>
      act(() =>
         root.render(
            h(RepayDaySheet, {
               open,
               todayDay: '2026-12-20',
               minDay: '2026-12-27',
               maxDay: '2027-01-20',
               selected: '2027-01-17',
               paydays: [15, 30],
               bestDays: ['2027-01-02', '2027-01-17'],
               noDays: HOLIDAYS,
               fieldId: 'repaymentDate',
               onUse,
               onClose
            })
         )
      );
   const openSheet = () => {
      onUse.mockReset();
      onClose.mockReset();
      render();
      const later = Date.now() + 1000;
      vi.spyOn(Date, 'now').mockReturnValue(later);
   };
   const day = (iso: string) => container.querySelector(`[data-date="${iso}"]`) as HTMLButtonElement;
   const says = () => container.querySelector('[role=status]')?.textContent;
   const use = () => container.querySelector('[data-testid=repay-day-use]') as HTMLButtonElement;

   it('both months at once and no arrows, from the week of today to the week of the last day', () => {
      openSheet();
      expect(all('[role=grid]').map((grid) => grid.getAttribute('aria-label'))).toEqual(['December 2026', 'January 2027']);
      expect(container.querySelector('nav')).toBeNull();
      const days = all('[data-date]').map((d) => d.dataset.date);
      expect([days[0], days[days.length - 1]]).toEqual(['2026-12-20', '2027-01-23']);
      expect(container.querySelector('[role=dialog]')?.textContent).toContain('From Dec 27 to Jan 20');
      expect(document.activeElement).toBe(day('2027-01-17'));
   });

   it('a tap on a holiday gives its name and picks nothing; the button uses the chosen day', () => {
      openSheet();
      expect(says()).toBe('28 days to pay. 2 days after your payday.');
      act(() => day('2027-01-01').click());
      expect(says()).toBe("Fri, Jan 1 is New Year's Day. Nobody pays that day.");
      expect(use().textContent).toBe('Use Sun, Jan 17');
      act(() => day('2026-12-22').click());
      expect(says()).toBe('Pick a day from Dec 27 to Jan 20.');
      act(() => day('2027-01-08').click());
      expect(says()).toBe('19 days to pay. Right after payday is safer.');
      act(() => day('2027-01-02').click());
      expect(says()).toBe("13 days to pay. Jan 1 is New Year's Day, so it is the next free day.");
      expect(onUse).not.toHaveBeenCalled();
      act(() => use().click());
      expect(onUse).toHaveBeenCalledWith('2027-01-02');
   });

   it('every day says what it is to a screen reader, and a blocked one keeps its tap', () => {
      openSheet();
      expect(day('2027-01-15').getAttribute('aria-label')).toBe('Friday, January 15, payday');
      expect(day('2027-01-17').getAttribute('aria-label')).toBe('Sunday, January 17, 2 days after payday, chosen');
      expect(day('2027-01-02').getAttribute('aria-label')).toBe('Saturday, January 2, after payday');
      expect(day('2027-01-01').getAttribute('aria-label')).toBe("Friday, January 1, New Year's Day, can't be picked");
      expect(day('2027-01-01').getAttribute('aria-disabled')).toBe('true');
      expect(day('2027-01-01').disabled).toBe(false);
   });

   it('Escape closes only the calendar, Tab stays inside, and the focus goes back to the date', () => {
      const field = document.createElement('button');
      field.id = 'repaymentDate';
      document.body.appendChild(field);
      const form = vi.fn();
      document.addEventListener('keydown', form);
      openSheet();
      const press = (key: string) =>
         act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
      act(() => use().focus());
      press('Tab');
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Close');
      form.mockClear();
      press('Escape');
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(form).not.toHaveBeenCalled();
      render(false);
      expect(document.activeElement).toBe(field);
      document.removeEventListener('keydown', form);
      field.remove();
   });

   it('arrow keys walk over blocked days too', () => {
      openSheet();
      const press = (key: string) =>
         act(() => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
      act(() => day('2027-01-02').focus());
      press('ArrowLeft');
      expect(document.activeElement).toBe(day('2027-01-01'));
      press('ArrowLeft');
      expect(document.activeElement).toBe(day('2026-12-31'));
   });
});

describe('in the other languages', () => {
   it('a holiday has its local name in the sentence, a proper name stays', () => {
      const from = movedFrom('2027-01-02', [30], HOLIDAYS);
      if (!from) throw new Error('not moved');
      expect(repayDayWords('en').movedPart1(from, '2027-01-02')).toBe("Part 1: Jan 1 is New Year's Day, so Jan 2.");
      expect(repayDayWords('fil').moved(from, '2027-01-02')).toBe('Bagong Taon ang Ene 1, kaya sa Ene 2 ka magbabayad.');
      expect(repayDayWords('id').moved(from, '2027-01-02')).toContain('Tahun Baru');
      expect(repayDayWords('th').moved(from, '2027-01-02')).toContain('วันขึ้นปีใหม่');
      expect(repayDayWords('vi').moved(from, '2027-01-02')).toContain('Tết Dương lịch');
      expect(repayDayWords('fil').nobodyPays({ day: '2027-04-09', why: 'holiday', name: 'Araw ng Kagitingan' })).toContain(
         'Araw ng Kagitingan'
      );
   });

   it('every text with only a number is translated, whatever the number', async () => {
      for (const locale of ['fil', 'id', 'th', 'vi'] as const) {
         const phrases = buildPhraseMap(locale, await loadScreenCoverage(locale));
         for (const text of [
            '13 days',
            '13 days to pay.',
            '28 days to pay. 2 days after your payday.',
            '19 days to pay. Right after payday is safer.',
            '2 days after your payday, when your salary is in.',
            '2 days after your payday.',
            '1 day after your payday.',
            'On time = probably a bigger limit next time.',
            'Set Repayment Date',
            'Repayment date',
            'Pick your repayment day',
            'Payday',
            'After payday',
            'Holiday or your birthday',
            'All at once',
            'In 2 parts',
            'Close'
         ])
            expect(getTranslation(phrases, text), `${locale}: ${text}`).toBeTruthy();
      }
   });
});
