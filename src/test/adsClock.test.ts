import { describe, expect, it } from 'vitest';

import { clockBest, clockCompare, clockHours, clockParts, hourWords } from '@/app/admin/ads/spendClockModel';
import { type AdsSource, type ClockRow, FEW } from '@/app/admin/ads/spendModel';

const row = (hour: number, step = 1, source: AdsSource = 'ad', day = '2026-03-05', saidNo = false): ClockRow => [
   hour,
   day,
   source,
   step,
   saidNo,
   false
];
const many = (n: number, hour: number, step: number) => Array.from({ length: n }, () => row(hour, step));

describe('Facebook ads: time of day', () => {
   it('puts every hour in its part of the day', () => {
      const partOf = (hour: number) => clockParts({ clock: [row(hour)] }, 'all', 'all').find((part) => part.people)!.label;
      expect([0, 5, 6, 9, 10, 13, 14, 17, 18, 20, 21, 23].map(partOf)).toEqual([
         ...['Midnight to 6 am', 'Midnight to 6 am', '6 to 10 am', '6 to 10 am', '10 am to 2 pm', '10 am to 2 pm'],
         ...['2 to 6 pm', '2 to 6 pm', '6 to 9 pm', '6 to 9 pm', '9 pm to midnight', '9 pm to midnight']
      ]);
   });

   it('counts how far they got: someone who got further counts at every step before it', () => {
      const clock = [row(19, 1), row(19, 3, 'ad', '2026-03-05', true), row(20, 4), row(18, 6), row(18, 7)];
      const evening = clockParts({ clock }, 'all', 'all')[4];
      expect(evening).toEqual({
         label: '6 to 9 pm',
         people: 5,
         finished: 4,
         yes: 3,
         funded: 2,
         repaid: 1,
         saidNo: 1,
         yesShare: 0.6
      });
      const hours = clockHours({ clock }, 'all', 'all');
      expect(hours).toHaveLength(24);
      expect(hours[18]).toEqual({ hour: 18, people: 2, yes: 2 });
      expect(hours[19]).toEqual({ hour: 19, people: 2, yes: 0 });
   });

   it('follows who counts as a new account', () => {
      const clock = (['ad', 'facebook', 'other', 'unknown'] as const).map((source) => row(8, 1, source));
      const people = (scope: 'all' | 'facebook' | 'tagged') => clockParts({ clock }, scope, 'all')[1].people;
      expect([people('all'), people('facebook'), people('tagged')]).toEqual([4, 2, 1]);
      expect(clockHours({ clock }, 'facebook', 'all')[8].people).toBe(2);
   });

   it('splits on the day of a mark: that day is already "since"', () => {
      const mark = { day: '2026-03-10', words: 'Ads start later' };
      const clock = [
         row(1, 4, 'ad', '2026-03-09'),
         row(1, 1, 'ad', '2026-03-09'),
         row(1, 4, 'ad', '2026-03-10'),
         row(1, 4, 'other', '2026-03-11')
      ];
      expect(clockCompare({ clock }, 'all', mark)).toEqual({ since: { people: 2, yes: 2 }, before: { people: 2, yes: 1 } });
      expect(clockCompare({ clock }, 'tagged', mark).since).toEqual({ people: 1, yes: 1 });
      expect(clockParts({ clock }, 'all', { since: mark.day })[0].people).toBe(2);
      expect(clockHours({ clock }, 'all', { before: mark.day })[1]).toEqual({ hour: 1, people: 2, yes: 1 });
   });

   it('an older report has nobody in it, and nothing breaks', () => {
      const parts = clockParts({}, 'all', 'all');
      expect(parts).toHaveLength(6);
      expect(parts.every((part) => part.people === 0 && part.yes === 0 && part.saidNo === 0 && part.yesShare === null)).toBe(true);
      expect(clockHours({}, 'all', 'all').every((hour) => hour.people === 0)).toBe(true);
      expect(clockCompare({}, 'all', { day: '2026-03-10', words: '' })).toEqual({
         since: { people: 0, yes: 0 },
         before: { people: 0, yes: 0 }
      });
      expect(clockBest(parts)).toBeNull();
   });

   it('the best part is never one with too few people, and never one without a yes', () => {
      const few = many(FEW - 1, 2, 4);
      const evening = [...many(2, 19, 4), ...many(4, 19, 1)];
      const morning = [...many(1, 7, 4), ...many(5, 7, 1)];
      expect(clockBest(clockParts({ clock: [...few, ...morning, ...evening] }, 'all', 'all'))?.label).toBe('6 to 9 pm');
      expect(clockBest(clockParts({ clock: few }, 'all', 'all'))).toBeNull();
      expect(clockBest(clockParts({ clock: many(FEW, 7, 1) }, 'all', 'all'))).toBeNull();
   });

   it('says an hour like a person does', () => {
      expect([0, 6, 12, 18, 23, 24].map(hourWords)).toEqual(['12 am', '6 am', '12 pm', '6 pm', '11 pm', '12 am']);
   });
});
