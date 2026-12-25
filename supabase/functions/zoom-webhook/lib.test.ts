import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   classifyParticipant,
   classifyTranscriptEvent,
   classifyZoomEvent,
   hmacSha256Hex,
   isZoomDownloadUrl,
   pickBooking,
   readTextUpTo,
   verifyZoomSignature,
   vttToText
} from './lib.ts';

const SECRET = 'test-secret-token';

Deno.test('a correctly signed, fresh request is accepted', async () => {
   const body = '{"event":"meeting.participant_joined"}';
   const ts = '1790000000';
   const sig = `v0=${await hmacSha256Hex(SECRET, `v0:${ts}:${body}`)}`;
   assertEquals(await verifyZoomSignature(SECRET, ts, body, sig, 1790000000 * 1000 + 30_000), true);
});

Deno.test('tampered, stale, unsigned or wrong-secret requests are refused', async () => {
   const body = '{"event":"meeting.participant_joined"}';
   const ts = '1790000000';
   const now = 1790000000 * 1000;
   const sig = `v0=${await hmacSha256Hex(SECRET, `v0:${ts}:${body}`)}`;
   assertEquals(await verifyZoomSignature(SECRET, ts, body + ' ', sig, now), false);
   assertEquals(await verifyZoomSignature(SECRET, ts, body, sig, now + 10 * 60_000), false);
   assertEquals(await verifyZoomSignature(SECRET, null, body, sig, now), false);
   assertEquals(await verifyZoomSignature('other-secret', ts, body, sig, now), false);
});

Deno.test('Zoom URL validation is recognised', () => {
   assertEquals(classifyZoomEvent({ event: 'endpoint.url_validation', payload: { plainToken: 'abc' } }), { kind: 'validation', plainToken: 'abc' });
});

Deno.test('a validation token that could be a signing string is never hashed', () => {
   for (const plainToken of ['v0:1790000000:{}', 'a:b', '', 'x'.repeat(257), ['v0:1:{}'], {}, 123]) {
      assertEquals(classifyZoomEvent({ event: 'endpoint.url_validation', payload: { plainToken: plainToken as string } }), { kind: 'ignore' });
   }
});

Deno.test('transcripts are only fetched from zoom.us over https', () => {
   assertEquals(isZoomDownloadUrl('https://us06web.zoom.us/rec/x?y=1'), true);
   for (const url of ['http://zoom.us/x', 'https://evilzoom.us/x', 'https://zoom.us.evil.test/x', 'https://zoom.us@evil.test/x', 'x']) {
      assertEquals(isZoomDownloadUrl(url), false);
   }
});

Deno.test('a transcript over the size limit is not read', async () => {
   assertEquals(await readTextUpTo(new Response('Maria: opo'), 10), 'Maria: opo');
   assertEquals(await readTextUpTo(new Response('Maria: opo'), 9), null);
});

const participantEvent = (event: string, participant: Record<string, string>) => ({
   event,
   event_ts: 1790000000000,
   payload: { object: { id: 81234567890, host_id: 'HOST123', participant } }
});

Deno.test('borrower in the waiting room = arrived; in the meeting = joined; leaving = left', () => {
   const guest = { user_name: 'Maria', date_time: '2026-09-25T02:59:00Z' };
   assertEquals(classifyZoomEvent(participantEvent('meeting.participant_joined_waiting_room', guest)), {
      kind: 'arrived',
      meetingId: '81234567890',
      isHost: false,
      at: '2026-09-25T02:59:00.000Z',
      name: 'Maria',
      email: ''
   });
   assertEquals(classifyZoomEvent(participantEvent('meeting.participant_joined', { user_name: 'Maria', join_time: '2026-09-25T03:01:00Z' })).kind, 'joined');
   assertEquals(classifyZoomEvent(participantEvent('meeting.participant_jbh_waiting', guest)).kind, 'arrived');
   assertEquals(classifyZoomEvent(participantEvent('meeting.participant_left', { user_name: 'Maria', leave_time: '2026-09-25T03:15:00Z' })).kind, 'left');
});

Deno.test('the host joining is recognised as the host, not the borrower', () => {
   const e = classifyZoomEvent(participantEvent('meeting.participant_joined', { id: 'HOST123', user_name: 'Emma', join_time: '2026-09-25T03:02:00Z' }));
   assertEquals(e.kind === 'joined' && e.isHost, true);
});

Deno.test('unrelated events are ignored', () => {
   assertEquals(classifyZoomEvent({ event: 'meeting.started', payload: { object: { id: 1 } } }), { kind: 'ignore' });
   assertEquals(classifyZoomEvent({}), { kind: 'ignore' });
});

Deno.test('a shared personal-room id matches the booking closest to the event', () => {
   const at = Date.parse('2026-09-25T03:01:00Z');
   const rows = [
      { id: 'a', video_call_starts_at: '2026-09-25T01:00:00Z' },
      { id: 'b', video_call_starts_at: '2026-09-25T03:00:00Z' },
      { id: 'c', video_call_starts_at: '2026-09-26T03:00:00Z' }
   ];
   assertEquals(pickBooking(rows, at)?.id, 'b');
   assertEquals(pickBooking([{ id: 'far', video_call_starts_at: '2026-09-25T10:00:00Z' }], at), null);
});

const borrower = { display_name: 'liza ramos', username: 'moonlit42-7a1b2c', email: 'moonlit42@example.com' };

Deno.test('note-taker bots are never the borrower', () => {
   for (const name of ["George's Notetaker (Otter.ai)", 'Fireflies.ai Notetaker', 'Read.ai meeting notes', 'Fathom', 'tl;dv recorder', 'Emma AI Notetaker']) {
      assertEquals(classifyParticipant({ name, email: '' }, borrower), 'bot', name);
   }
});

Deno.test('teammates are never the borrower', () => {
   assertEquals(classifyParticipant({ name: 'George Lerner', email: '' }, borrower), 'team');
   assertEquals(classifyParticipant({ name: 'Emma', email: '' }, borrower), 'team');
   assertEquals(classifyParticipant({ name: 'Moodeng Credit', email: '' }, borrower), 'team');
   assertEquals(classifyParticipant({ name: 'Anyone', email: 'ops@moodeng.app' }, borrower), 'team');
});

Deno.test('the borrower is matched by any shared name word, or by email', () => {
   assertEquals(classifyParticipant({ name: 'Liza Joyce', email: '' }, borrower), 'borrower');
   assertEquals(classifyParticipant({ name: 'moonlit42', email: '' }, borrower), 'borrower');
   assertEquals(classifyParticipant({ name: 'K', email: 'moonlit42@example.com' }, borrower), 'borrower');
});

Deno.test('a borrower who shares a host first name is still the borrower', () => {
   assertEquals(classifyParticipant({ name: 'Emma Santos', email: '' }, { display_name: 'Emma Santos', username: 'emmas', email: null }), 'borrower');
});

Deno.test('an unrecognised name is a maybe, not ignored', () => {
   assertEquals(classifyParticipant({ name: 'iPhone', email: '' }, borrower), 'unknown');
   assertEquals(classifyParticipant({ name: '', email: '' }, borrower), 'unknown');
});

Deno.test('real names that contain bot-product words are never dropped as bots', () => {
   const asSelf = (display: string) => classifyParticipant({ name: display, email: '' }, { display_name: display, username: 'x', email: null });
   assertEquals(asSelf('Harry Potter'), 'borrower');
   assertEquals(asSelf('Krispin Dela Cruz'), 'borrower');
   assertEquals(asSelf('Bot Santos'), 'borrower');
   assertEquals(asSelf('Gong Li'), 'borrower');
   assertEquals(asSelf('Grainne Reyes'), 'borrower');
   // A matching email wins over everything.
   assertEquals(classifyParticipant({ name: 'Notta', email: 'k@x.com' }, { display_name: 'K', username: 'k', email: 'k@x.com' }), 'borrower');
});

Deno.test('note-takers are caught, including brand-only names', () => {
   for (const name of ['Bubbles Notetaker', "jon's Loom Notetaker", 'Notta', 'Granola', 'Zoom AI Companion', 'Circleback']) {
      assertEquals(classifyParticipant({ name, email: '' }, borrower), 'bot', name);
   }
});

Deno.test('a teammate is not mistaken for a borrower who shares their first name', () => {
   const otherGeorge = { display_name: 'George Dimaano', username: 'georged', email: 'gd@example.com' };
   assertEquals(classifyParticipant({ name: 'George Lerner', email: '' }, otherGeorge), 'team');
   assertEquals(classifyParticipant({ name: 'George Dimaano', email: '' }, otherGeorge), 'borrower');
   // A bare shared first name can't be told apart: a maybe, decided by a human.
   assertEquals(classifyParticipant({ name: 'Emma', email: '' }, { display_name: 'EMMA', username: 'emma1', email: null }), 'unknown');
});

Deno.test('classifyTranscriptEvent: finds the audio transcript file and download token', () => {
   const event = classifyTranscriptEvent({
      event: 'recording.transcript_completed',
      download_token: 'tok',
      payload: {
         object: {
            id: 81234567890,
            uuid: 'abc==',
            start_time: '2026-10-14T07:00:00Z',
            recording_files: [
               { file_type: 'MP4', download_url: 'https://zoom.us/rec/mp4' },
               { file_type: 'TRANSCRIPT', recording_type: 'audio_transcript', download_url: 'https://zoom.us/rec/vtt' }
            ]
         }
      }
   });
   assertEquals(event, { meetingId: '81234567890', meetingUuid: 'abc==', startTime: '2026-10-14T07:00:00Z', downloadUrl: 'https://zoom.us/rec/vtt', downloadToken: 'tok' });
   assertEquals(classifyTranscriptEvent({ event: 'meeting.participant_joined' }), null);
});

Deno.test('vttToText: speaker lines, merged per speaker', () => {
   const vtt = 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\nEmma Moodeng: Hi Ramil!\n\n2\n00:00:03.000 --> 00:00:05.000\nEmma Moodeng: How are you?\n\n3\n00:00:05.000 --> 00:00:08.000\nRamil Tan: Good, I work as a store cashier.';
   assertEquals(vttToText(vtt), 'Emma Moodeng: Hi Ramil! How are you?\nRamil Tan: Good, I work as a store cashier.');
});
