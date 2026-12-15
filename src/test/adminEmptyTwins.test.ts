import { describe, expect, it } from 'vitest';

import { searchAdmin } from '@/app/admin/adminSearchModel';
import { type EmptyTwin, hideEmptyTwins, swapEmptyTwins } from '@/app/admin/emptyTwins';

const person = (id: string, over: Record<string, unknown> = {}) => ({
   id,
   username: `${id}-name`,
   email: `${id}@example.com`,
   display_name: 'Test Person',
   facebook_name: null,
   wallet_address: null,
   user_role: 'borrower',
   account_status: 'active',
   ...over
});
const real = person('real');
const empty = person('empty', { username: 'second-acc', email: 'other-mail@example.com' });
const other = person('other', { display_name: 'Someone Else' });
const twins: EmptyTwin[] = [{ empty_id: 'empty', main_id: 'real', main_username: 'real-name', main_email: 'real@example.com' }];
const find = (q: string, people = hideEmptyTwins([real, empty, other], twins)) =>
   searchAdmin(q, { pages: [], users: people, requests: [] });

describe('empty second accounts in the admin search', () => {
   it('shows only the real account for their name', () => {
      expect(find('test person').map((r) => r.id)).toEqual(['real']);
      expect(find('test person')[0].detail).not.toContain('empty account');
   });

   it('the empty account’s email or username finds the real account and says why', () => {
      for (const q of ['other-mail@example.com', 'second-acc', '@second-acc']) {
         expect(find(q).map((r) => r.id)).toEqual(['real']);
         expect(find(q)[0].detail).toMatch(/^also has the empty account second-acc · /);
      }
   });

   it('keeps the empty one when the real one is not on the list, or when a link opened it', () => {
      expect(hideEmptyTwins([empty, other], twins).map((p) => p.id)).toEqual(['empty', 'other']);
      expect(hideEmptyTwins([real, empty], twins, 'empty').map((p) => p.id)).toEqual(['real', 'empty']);
   });

   it('changes nobody else, and nothing when the read failed', () => {
      const people = [real, empty, other];
      expect(hideEmptyTwins(people, twins)[1]).toBe(other);
      expect(hideEmptyTwins(people, [])).toBe(people);
   });

   it('the picker swaps the empty account for the real one, once', () => {
      const row = (p: ReturnType<typeof person>) => ({ id: p.id, username: p.username as string, email: p.email as string });
      expect(swapEmptyTwins([row(empty)], twins)).toEqual([{ id: 'real', username: 'real-name', email: 'real@example.com' }]);
      expect(swapEmptyTwins([row(empty), row(real), row(other)], twins).map((r) => r.id)).toEqual(['real', 'other']);
   });
});
