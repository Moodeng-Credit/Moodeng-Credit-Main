// Admin → Users: the age beside a name. The ID's birth date wins, what they typed is marked. Every person is invented.
import { describe, expect, it } from 'vitest';

import { agesByPerson, ageText, type IdAgeRow } from '@/app/admin/usersDirectory/listAges';

const NOW = Date.parse('2026-12-17T07:00:00Z');
const check = (user_id: string, over: Partial<IdAgeRow> = {}): IdAgeRow => ({
   user_id,
   session_status: 'Approved',
   full_name: 'Ana Test',
   date_of_birth: '1996-03-01',
   ...over
});

describe('agesByPerson', () => {
   it('the ID wins over what they typed; typed only when no ID gave a birth date', () => {
      const ages = agesByPerson(
         [check('both'), check('blank', { date_of_birth: null })],
         [
            { id: 'both', about_age: 22 },
            { id: 'blank', about_age: 27 },
            { id: 'typed', about_age: '31' }
         ],
         NOW
      );
      expect(ages.get('both')).toEqual({ years: 30, from: 'id' });
      expect(ages.get('blank')).toEqual({ years: 27, from: 'said' });
      expect(ages.get('typed')).toEqual({ years: 31, from: 'said' });
   });

   it('uses the approved check, not a newer declined one', () => {
      const ages = agesByPerson([check('a', { session_status: 'Declined', date_of_birth: '1980-01-01' }), check('a')], [], NOW);
      expect(ages.get('a')?.years).toBe(30);
   });

   it('the birthday decides the year', () => {
      const ages = agesByPerson([check('soon', { date_of_birth: '1996-12-25' }), check('past', { date_of_birth: '1996-12-10' })], [], NOW);
      expect(ages.get('soon')?.years).toBe(29);
      expect(ages.get('past')?.years).toBe(30);
   });

   it('shows nothing when we know nothing, or the value cannot be an age', () => {
      const ages = agesByPerson(
         [check('odd', { date_of_birth: 'not a date' }), check('future', { date_of_birth: '2030-01-01' })],
         [
            { id: 'empty', about_age: null },
            { id: 'zero', about_age: 0 }
         ],
         NOW
      );
      expect(ages.size).toBe(0);
   });
});

it('ageText marks an age nobody checked', () => {
   expect(ageText({ years: 34, from: 'id' }).text).toBe('34');
   expect(ageText({ years: 27, from: 'said' }).text).toBe('27, they said');
});
