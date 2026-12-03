// Typed messages may not name a weekday that doesn't match the date beside it (a borrower was told
// "Thursday Dec 4" on 2026-12-03; it was a Friday).
import { describe, expect, it } from 'vitest';

import { findWeekdayMistakes, weekdayProblem } from '../../supabase/functions/_shared/weekdayCheck';

const NOW = Date.parse('2026-12-03T03:00:00Z');
const said = (t: string) => findWeekdayMistakes(t, NOW).map((m) => `${m.said} -> ${m.correct}`);

describe('findWeekdayMistakes', () => {
   it('catches the message that went out', () => {
      const text =
         'Hi! Your Moodeng loan of $16.50 is due tomorrow, Thursday Dec 4.\n\nYou can pay any time until 11:59 PM Philippine time that day.';
      expect(weekdayProblem(text, NOW)).toBe('Wrong weekday: "Thursday Dec 4" is a Friday');
      expect(weekdayProblem(text.replace('Thursday', 'Friday'), NOW)).toBeNull();
   });

   it.each([
      'Thu, Dec 4',
      'Thu 4 Dec',
      'Mon 1 Dec',
      'Thursday the 4th of December',
      'Thursday, December 11',
      'Thursday Dec 4, 2026',
      'Thursday (Dec 4)',
      'Dec 4 (Thu)',
      'December 4th, Thursday',
      '4 December, Thursday',
      'Huwebes, Dec 4',
      'Huwebes, ika-4 ng Disyembre',
      'Kamis 4 Desember'
   ])('refuses %s', (text) => expect(said(text)).toHaveLength(1));

   it.each([
      'Fri, Dec 4',
      'Fri 4 Dec',
      'Friday, Dec 4, 11:59 PM',
      'Friday the 4th of December',
      'Dec 4 (Fri)',
      'Biyernes, Dec 4',
      'Jumat 4 Desember',
      'Sat 2 Jan', // 2027, the nearest one
      'Thursday Dec 4, 2025',
      'Your due date is Dec 4.',
      'See you Thursday',
      'Pay by Dec 4. Thursday we will check.',
      'moved from Dec 3, Friday Dec 4 is the new day',
      'from Monday to Dec 4',
      'Friday 5 may be late',
      'Thu 4:30 PM, Dec 4',
      'Thursday Dec 41'
   ])('allows %s', (text) => expect(said(text)).toEqual([]));

   it('reads the right year across New Year', () => {
      expect(said('Friday Jan 1')).toEqual([]);
      expect(said('Thursday Jan 1')).toEqual(['Thursday Jan 1 -> Friday']);
      const jan = Date.parse('2027-01-02T03:00:00Z');
      expect(findWeekdayMistakes('Thursday Dec 31', jan)).toEqual([]);
   });

   it('checks every text given (template blanks)', () => {
      expect(weekdayProblem(['Ana', '16.50 USDC', 'Thu 4 Dec'], NOW)).toContain('is a Friday');
      expect(weekdayProblem(['Ana', '16.50 USDC', 'Fri 4 Dec'], NOW)).toBeNull();
   });
});
