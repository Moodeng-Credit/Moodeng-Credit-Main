import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { buildTeamIcs, planInvites, type SentInvite, type TeamCall } from './teamCallInvites.ts';

const call = (userId: string, startsAt = '2030-01-01T13:00:00+00:00', joinUrl: string | null = 'https://zoom.us/j/1'): TeamCall => ({
   userId,
   host: 'emma',
   name: 'Ana',
   startsAt,
   joinUrl
});
const sent = (user_id: string, starts_at = '2030-01-01T13:00:00Z', join_url: string | null = 'https://zoom.us/j/1'): SentInvite => ({
   id: `i-${user_id}`,
   user_id,
   host: 'emma',
   starts_at,
   join_url,
   sequence: 0
});

Deno.test('new call → invite; unchanged → nothing; moved or new link → update; gone → cancel', () => {
   const steps = planInvites(
      [call('new'), call('same'), call('moved', '2030-01-02T13:00:00Z'), call('link', undefined, 'https://zoom.us/j/2')],
      [sent('same'), sent('moved'), sent('link'), sent('gone')],
      new Set()
   );
   assertEquals(
      steps.map((s) => [s.kind, s.kind === 'cancel' ? s.invite.user_id : s.call.userId]),
      [
         ['new', 'new'],
         ['update', 'moved'],
         ['update', 'link'],
         ['cancel', 'gone']
      ]
   );
});

Deno.test('a borrower mid-move is left alone', () => {
   assertEquals(planInvites([call('a')], [], new Set(['a'])), []);
   assertEquals(planInvites([], [sent('a')], new Set(['a'])), []);
});

Deno.test('the invite shows as Free and goes to the calendar owner; a cancel keeps the same UID', () => {
   const e = {
      id: 'x1',
      sequence: 2,
      startsAt: '2030-01-01T13:00:00Z',
      joinUrl: 'https://zoom.us/j/1',
      title: 'Emma: call, Ana',
      description: 'line',
      to: 'me@example.test',
      now: 0
   };
   const ics = buildTeamIcs({ ...e, cancel: false }).replace(/\r\n /g, '');
   for (const line of [
      'METHOD:REQUEST',
      'TRANSP:TRANSPARENT',
      'UID:team-call-x1@moodeng.app',
      'SEQUENCE:2',
      'DTSTART:20300101T130000Z',
      'DTEND:20300101T131500Z',
      'SUMMARY:Emma: call\\, Ana'
   ])
      assert(ics.split('\r\n').includes(line), line);
   assert(ics.includes('mailto:me@example.test'));
   const cancelled = buildTeamIcs({ ...e, cancel: true });
   assert(
      cancelled.includes('METHOD:CANCEL') && cancelled.includes('STATUS:CANCELLED') && cancelled.includes('UID:team-call-x1@moodeng.app')
   );
});

Deno.test('host change: cancelled for one cofounder, a new invite for the other', () => {
   const steps = planInvites([{ ...call('a'), host: 'george' }], [sent('a')], new Set());
   assertEquals(
      steps.map((x) => x.kind),
      ['new', 'cancel']
   );
});
