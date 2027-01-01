import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { dupAccountLine, type DupEvent, refusalSaidIt } from './duplicateAccount.ts';

const NEW = '00000000-0000-4000-8000-000000000002';
const OLD = '00000000-0000-4000-8000-000000000001';
const ev = (over: Partial<DupEvent> = {}): DupEvent => ({
   id: 1,
   user_id: NEW,
   other_user_id: OLD,
   kind: 'shown',
   via: ['same Messenger'],
   ...over
});
const person = (id: string, username: string | null, is_test = false) => ({ id, username, display_name: null, is_test });

Deno.test('shown: one line, both accounts, why, admin link', () => {
   const line = dupAccountLine(ev(), person(NEW, 'new_one'), person(OLD, 'old_one'));
   assertEquals(line.includes('\n'), false);
   assertEquals(
      line,
      `👥 @new_one already has an account: @old_one (same Messenger). The app asked them to sign in there · https://moodeng.app/admin/user/${NEW}`
   );
});

Deno.test('not me: one line that says they carry on', () => {
   const line = dupAccountLine(ev({ kind: 'not_me', via: ['same phone number', 'same ID'] }), person(NEW, 'new_one'), person(OLD, null));
   assertEquals(line.includes('\n'), false);
   assertStringIncludes(line, `🙋 @new_one tapped "This isn't me" about other account ${OLD.slice(0, 8)} (same phone number, same ID)`);
});

Deno.test('test accounts are marked, and missing people fall back to the id', () => {
   assertStringIncludes(dupAccountLine(ev(), person(NEW, 'tester', true), null), '🧪 👥 @tester already has an account: 00000000');
   assertStringIncludes(
      dupAccountLine(ev({ via: [] }), null, null),
      `👥 ${NEW.slice(0, 8)} already has an account: ${OLD.slice(0, 8)}. The app`
   );
});

Deno.test('merged: one line naming where Facebook now opens, linking the kept account', () => {
   const line = dupAccountLine(ev({ kind: 'merged', via: ['same home internet'] }), person(NEW, 'fb_shell'), person(OLD, 'phone_one'));
   assertEquals(line.includes('\n'), false);
   assertEquals(
      line,
      `🔀 @fb_shell signed in to both accounts and moved Facebook to @phone_one (same home internet). Facebook now opens @phone_one · https://moodeng.app/admin/user/${OLD}`
   );
});

Deno.test('one post for one second account: silent when the refused Messenger said it, and only then', () => {
   const refused = (other: string, created_at: string) => ({ other_user_id: other, created_at });
   assertEquals(refusalSaidIt(ev(), [refused(OLD, '2026-12-28T10:59:01Z')]), true);
   // Found another way (the same phone, the same ID): nothing said it yet.
   assertEquals(refusalSaidIt(ev({ via: ['same phone number'] }), []), false);
   // Something they did themselves is news.
   assertEquals(refusalSaidIt(ev({ kind: 'not_me' }), [refused(OLD, '2026-12-28T10:59:01Z')]), false);
   // The refusal is told once a day: a second first account on that day was not in it.
   assertEquals(refusalSaidIt(ev(), [refused('x', '2026-12-28T08:00:00Z'), refused(OLD, '2026-12-28T10:59:01Z')]), false);
   assertEquals(refusalSaidIt(ev(), [refused('x', '2026-12-20T08:00:00Z'), refused(OLD, '2026-12-28T10:59:01Z')]), true);
});
