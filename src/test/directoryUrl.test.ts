import { describe, expect, it } from 'vitest';

import {
   directoryTrailLabel,
   type DirectoryView,
   NO_FILTERS,
   readDirectoryView,
   writeDirectoryView
} from '@/app/admin/usersDirectory/directoryUrlModel';

const read = (query: string, searching = false) => readDirectoryView(new URLSearchParams(query), searching);
const write = (view: DirectoryView, current = '', searching = false) =>
   writeDirectoryView(new URLSearchParams(current), view, searching).toString();
const DEFAULTS: DirectoryView = { stage: 'owe', sort: 'newest', direction: 'high', ...NO_FILTERS };

describe('Admin → Users: the view in the address', () => {
   it('nothing in the address is the page as it opens, and the page as it opens writes nothing', () => {
      expect(read('')).toEqual(DEFAULTS);
      expect(write(DEFAULTS)).toBe('');
      expect(write(DEFAULTS, 'stage=overdue&sort=job&order=low&role=lender')).toBe('');
   });

   it('gives back every choice it wrote', () => {
      const view: DirectoryView = {
         stage: 'can_borrow',
         sort: 'income_proof',
         direction: 'low',
         role: 'borrower',
         joined: '7d',
         verification: 'world_id',
         country: 'PH',
         status: 'blocked'
      };
      expect(read(write(view))).toEqual(view);
      expect(read(write({ ...view, country: 'unknown' })).country).toBe('unknown');
   });

   it('falls back to the defaults for anything it does not know', () => {
      expect(read('stage=nope&sort=toString&order=low&role=x&joined=1y&checked=maybe&country=<b>&account=gone')).toEqual(DEFAULTS);
   });

   it('leaves the parameters of the rest of the admin alone', () => {
      // Without q or user, bare /admin would open Home instead of the list.
      expect(write({ ...DEFAULTS, stage: 'overdue' }, 'q=ana&user=u1&tab=users')).toBe('q=ana&user=u1&tab=users&stage=overdue');
   });

   it('a linked search shows everyone unless a tab was picked', () => {
      expect(read('q=ana', true).stage).toBe('everyone');
      expect(read('q=ana&stage=owe', true).stage).toBe('owe');
      expect(write({ ...DEFAULTS, stage: 'everyone' }, 'q=ana', true)).toBe('q=ana');
      expect(write(DEFAULTS, 'q=ana', true)).toBe('q=ana&stage=owe');
   });

   it('names the list for the person page', () => {
      expect(directoryTrailLabel('overdue', '')).toBe('Users · Overdue');
      expect(directoryTrailLabel('everyone', 'ana')).toBe('Users · “ana”');
      expect(directoryTrailLabel('overdue', 'ana')).toBe('Users · “ana”, Overdue');
   });
});
