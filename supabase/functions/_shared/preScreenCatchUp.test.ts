import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { catchUpKind, type CatchUpRow, MAX_TRIES } from './preScreenCatchUp.ts';
import { dailyText, type DailyRow, gotFrom, isTryOut } from './preScreenDaily.ts';

const MIN = 60_000;
const NOW = Date.parse('2026-12-02T03:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const row = (o: Partial<CatchUpRow>): CatchUpRow => ({
   id: 'p1',
   name: 'Test Person',
   status: 'graded',
   created_at: ago(60 * MIN),
   sent_at: ago(50 * MIN),
   graded_at: ago(40 * MIN),
   team_decision: null,
   team_card: { chat: '-1', msg: 7 },
   ai_retries: 0,
   ai_retried_at: null,
   ...o
});

Deno.test('catch-up: a grade killed half-way is graded again, not while it may still be running', () => {
   assertEquals(catchUpKind(row({ status: 'sent', graded_at: null, team_card: null, sent_at: ago(30 * MIN) }), NOW), 'regrade');
   assertEquals(catchUpKind(row({ status: 'sent', graded_at: null, team_card: null, sent_at: ago(3 * MIN) }), NOW), null);
});

Deno.test('catch-up: graded with no team card (no buttons, no auto-decide) is graded again', () => {
   assertEquals(catchUpKind(row({ team_card: null }), NOW), 'regrade');
   assertEquals(catchUpKind(row({ status: 'failed', team_card: null }), NOW), 'regrade');
   assertEquals(catchUpKind(row({ team_card: null, graded_at: ago(2 * MIN) }), NOW), null);
});

Deno.test('catch-up: an approved auto check with no decision is left alone (the AI may be asking about ⚠️ warnings)', () => {
   assertEquals(catchUpKind(row({}), NOW), null);
});

Deno.test('catch-up: never touches decided, old, worn-out or just-retried rows; card + no auto check = fine', () => {
   assertEquals(catchUpKind(row({ team_card: null, team_decision: 'good' }), NOW), null);
   assertEquals(catchUpKind(row({ team_card: null, created_at: ago(8 * 24 * 60 * MIN) }), NOW), null);
   assertEquals(catchUpKind(row({ team_card: null, ai_retries: MAX_TRIES }), NOW), null);
   assertEquals(catchUpKind(row({ team_card: null, ai_retries: 1, ai_retried_at: ago(5 * MIN) }), NOW), null);
   assertEquals(catchUpKind(row({ team_card: null, ai_retries: 1, ai_retried_at: ago(25 * MIN) }), NOW), 'regrade');
   assertEquals(catchUpKind(row({}), NOW), null);
   assertEquals(catchUpKind(row({ status: 'open', team_card: null }), NOW), null);
});

const daily = (o: Partial<DailyRow>): DailyRow => ({
   id: 'd1',
   name: 'Test Person',
   status: 'graded',
   score: 60,
   created_at: ago(3 * 24 * 60 * MIN),
   sent_at: ago(3 * 24 * 60 * MIN),
   team_decision: null,
   team_decided_by: null,
   followup_sent_at: null,
   asks: null,
   user_id: 'u1',
   booked: false,
   ...o
});

Deno.test('nightly list: what the AI gave up on is named, a day with nothing to say is no post', () => {
   const text = dailyText([], NOW, { gaveUp: [daily({ id: 'gu1', name: 'Gave Up', status: 'sent' })] }) ?? '';
   assertEquals(text.includes('tried 3 times') && text.includes('Gave Up'), true);
   assertEquals(dailyText([], NOW), null);
});

Deno.test('nightly list: test cards and our own accounts are left out', () => {
   const ours = new Set(['tester']);
   assertEquals(isTryOut({ user_id: null, name: 'TEST CARD - please ignore' }, ours), true);
   assertEquals(isTryOut({ user_id: 'tester', name: 'Maria Santos' }, ours), true);
   // A person with an account is never left out for a name, and a name that only looks like it is a name.
   assertEquals(isTryOut({ user_id: 'u1', name: 'Joe Sample' }, ours), false);
   assertEquals(isTryOut({ user_id: null, name: 'Testa Cruz' }, ours), false);
});

Deno.test('nightly list: Messenger senders, not-picked-up first, unlinked counted', () => {
   const text = dailyText([], NOW, {
      gaveUp: [],
      messenger: [
         { userId: 'u1', name: 'Filed One', sent: 2, got: 'answer', standing: 'undecided', last: ago(60 * MIN) },
         { userId: 'u2', name: 'Missed One', sent: 1, got: 'missed', standing: 'open', last: ago(30 * MIN) }
      ],
      unlinkedSenders: 2
   }) ?? '';
   assertEquals(text.includes('(2, 1 not picked up by the AI)'), true);
   assertEquals(text.indexOf('Missed One') < text.indexOf('Filed One'), true);
   assertEquals(text.includes('NOT picked up'), true);
   assertEquals(text.includes('+ 2 senders with no Moodeng account linked'), true);
   assertEquals(dailyText([], NOW, { gaveUp: [], messenger: [], unlinkedSenders: 0 }), null);
});

Deno.test('nightly list: where Messenger photos ended up', () => {
   assertEquals(gotFrom(true, []), 'proof');
   assertEquals(gotFrom(false, ['followup-a.jpg']), 'answer');
   assertEquals(gotFrom(false, ['messenger-a.jpg']), 'not_proof');
   assertEquals(gotFrom(false, []), 'missed');
});
