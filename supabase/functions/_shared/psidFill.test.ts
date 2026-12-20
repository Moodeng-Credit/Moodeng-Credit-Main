import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { PageConversation } from './metaConversation.ts';
import { decidePsidFill, matchedTimes, missingPsidUserIds, stopReasonFor } from './psidFill.ts';

// Everyone here is made up.
const PSID = '12345678901234567';
const convo = (name: string | null, at: string[], fromPerson = true): PageConversation => ({
   name,
   complete: true,
   messages: at.map((t, i) => ({ mid: `m${i}`, at: t, fromPerson, text: null }))
});
const base = { psid: PSID, from: 'contact' as const, names: ['Ana Cruz'], loggedAt: [], heldByOther: false };

Deno.test('same name on Meta: saved, whatever the case or spacing', () => {
   assertEquals(decidePsidFill({ ...base, convo: convo(' ana  CRUZ ', []) }), { outcome: 'save', nameMatches: true, timesMatched: 0 });
});

Deno.test('renamed on Facebook: saved when a message is at the minute we logged one', () => {
   const c = convo('New Name', ['2026-10-10T05:45:27Z']);
   assertEquals(decidePsidFill({ ...base, loggedAt: ['2026-10-10T05:45:29Z'], convo: c }), { outcome: 'save', nameMatches: false, timesMatched: 1 });
});

Deno.test('another name and no message in common: not saved', () => {
   const c = convo('Ben Reyes', ['2026-10-10T05:45:27Z']);
   assertEquals(decidePsidFill({ ...base, loggedAt: ['2026-10-12T05:45:29Z'], convo: c }).outcome, 'not_proven');
});

Deno.test('a message from the Page at that minute proves nothing', () => {
   const c = convo('Ben Reyes', ['2026-10-10T05:45:27Z'], false);
   assertEquals(decidePsidFill({ ...base, loggedAt: ['2026-10-10T05:45:29Z'], convo: c }).outcome, 'not_proven');
});

Deno.test('no name on either side is not a match', () => {
   assertEquals(decidePsidFill({ ...base, names: [null, ''], convo: convo(null, []) }).outcome, 'not_proven');
});

Deno.test('another account already has this Facebook: never saved, even with the same name', () => {
   assertEquals(decidePsidFill({ ...base, heldByOther: true, convo: convo('Ana Cruz', []) }).outcome, 'held_by_other');
});

Deno.test('no usable id, or no chat at Meta', () => {
   assertEquals(decidePsidFill({ ...base, psid: 'sp-contact', convo: convo('Ana Cruz', []) }).outcome, 'no_psid');
   assertEquals(decidePsidFill({ ...base, psid: null, convo: null }).outcome, 'no_psid');
   assertEquals(decidePsidFill({ ...base, convo: null }).outcome, 'no_thread');
});

Deno.test('two logged messages never count one Meta message twice', () => {
   assertEquals(matchedTimes(['2026-10-10T05:45:27Z', '2026-10-10T05:45:30Z'], convo('x', ['2026-10-10T05:45:28Z'])), 1);
});

Deno.test('id found by name only: the name alone is not enough, a message at that minute is', () => {
   const c = convo('Ana Cruz', ['2026-10-10T05:45:27Z']);
   assertEquals(decidePsidFill({ ...base, from: 'name', convo: c }).outcome, 'not_proven');
   assertEquals(decidePsidFill({ ...base, from: 'name', loggedAt: ['2026-10-12T05:45:27Z'], convo: c }).outcome, 'not_proven');
   assertEquals(decidePsidFill({ ...base, from: 'name', loggedAt: ['2026-10-10T05:46:00Z'], convo: c }).outcome, 'save');
});

Deno.test('who still lacks a Facebook id: a SendPulse id on file and no link row', () => {
   const users = [
      { id: 'u1', messenger_psid: 'aaaaaaaaaaaaaaaaaaaaaaaa' }, // SendPulse id, linked below
      { id: 'u2', messenger_psid: 'bbbbbbbbbbbbbbbbbbbbbbbb' }, // SendPulse id, no link row: missing
      { id: 'u3', messenger_psid: PSID }, // the id on file is the Facebook id
      { id: 'u4', messenger_psid: null }
   ];
   assertEquals(missingPsidUserIds(users, ['u1']), ['u2']);
   assertEquals(missingPsidUserIds([], ['u1']), []);
});

Deno.test("SendPulse's status → our stop flag: 2 unsubscribed, 3 disabled, anything else not stopped", () => {
   assertEquals([stopReasonFor(2), stopReasonFor('2'), stopReasonFor(3)], ['sendpulse_unsubscribed', 'sendpulse_unsubscribed', 'sendpulse_disabled']);
   assertEquals([stopReasonFor(1), stopReasonFor(0), stopReasonFor(null), stopReasonFor(undefined), stopReasonFor(''), stopReasonFor('active')], [null, null, null, null, null, null]);
});
