import { assertEquals } from 'jsr:@std/assert@1';

import type { DirectContent } from './messengerDirect.ts';
import {
   coveredBy,
   isStopped,
   type NoSendPulseMode,
   noSendPulseMode,
   type OwnContact,
   ownContactAsSendPulse,
   ownContactFromRow,
   type OwnOnlyDeps,
   ownOnlyContactWith,
   ownOnlyCoversWith,
   ownOnlySendWith,
   ownOutgoingWith,
   planOwnSend,
   setOwnOnlyDepsForTest
} from './messengerOwnOnly.ts';
import {
   buildMessengerVerifyLink,
   findMessengerContactIdByCode,
   getMessengerContact,
   isInsideMessagingWindow,
   lastOutgoingMessengerAt,
   lastPageInboxTypedAt,
   listMessengerChats,
   messengerDisplayName,
   messengerLinkStyleFor,
   sendMessengerMessage,
   setMessengerContactEnabled
} from './sendpulse.ts';

// Messenger with no SendPulse (switch messenger_no_sendpulse). Every id and name here is made up.

const PSID = '36409497456289244';
const CONTACT = 'aaaaaaaaaaaaaaaaaaaaaaaa'; // the shape of a SendPulse contact id
const NOW = Date.parse('2026-12-20T12:00:00Z');
const ago = (hours: number) => new Date(NOW - hours * 60 * 60 * 1000).toISOString();

const person = (over: Partial<OwnContact> = {}): OwnContact => ({
   psid: PSID,
   accounts: 1,
   allTest: false,
   ghosted: false,
   name: 'Ana Reyes',
   lastSeenAt: ago(2),
   stoppedAt: null,
   lastOutAt: null,
   teamTypedAt: null,
   ...over
});

Deno.test('the switch is off unless it says test or on', () => {
   assertEquals([noSendPulseMode(null), noSendPulseMode('off'), noSendPulseMode('"ON"'), noSendPulseMode(' test '), noSendPulseMode('full'), noSendPulseMode(true)], ['off', 'off', 'on', 'test', 'off', 'off']);
});

Deno.test('test covers only a person whose accounts are all test accounts; on covers everyone, linked or not', () => {
   assertEquals(coveredBy('off', { accounts: 1, allTest: true }), false);
   assertEquals(coveredBy('test', { accounts: 1, allTest: true }), true);
   assertEquals(coveredBy('test', { accounts: 2, allTest: false }), false);
   assertEquals(coveredBy('test', { accounts: 0, allTest: false }), false);
   assertEquals(coveredBy('on', { accounts: 0, allTest: false }), true);
});

Deno.test("the database's answer: an id that is not a Facebook id is no id, a failed lookup is null", () => {
   assertEquals(ownContactFromRow(null), null);
   assertEquals(ownContactFromRow('error'), null);
   const row = { psid: PSID, accounts: 2, all_test: true, ghosted: false, facebook_name: ' Ana Reyes ', last_seen_at: ago(1), stopped_at: null, last_out_at: null, team_typed_at: null };
   assertEquals(ownContactFromRow(row), person({ accounts: 2, allTest: true, lastSeenAt: ago(1) }));
   assertEquals(ownContactFromRow({ ...row, psid: CONTACT })?.psid, null);
   assertEquals(ownContactFromRow({})?.accounts, 0);
});

Deno.test('our own stop flag holds until they next write to us; a ghost is always stopped', () => {
   assertEquals(isStopped(person()), false);
   assertEquals(isStopped(person({ stoppedAt: ago(1) })), true); // stopped an hour ago, last wrote two hours ago
   assertEquals(isStopped(person({ stoppedAt: ago(5), lastSeenAt: ago(1) })), false); // wrote again since
   assertEquals(isStopped(person({ stoppedAt: ago(5), lastSeenAt: null })), true);
   assertEquals(isStopped(person({ stoppedAt: ago(1), lastSeenAt: ago(1) })), true); // the same moment is not "since"
   assertEquals(isStopped(person({ ghosted: true, lastSeenAt: ago(0.1) })), true);
});

Deno.test('a send, decided from our own record', () => {
   // Wrote two hours ago: goes out, untagged.
   assertEquals(planOwnSend(person(), false, NOW), { send: true, humanAgent: false });
   // Stopped or ghosted: never, and the reason is the one callers already know.
   assertEquals(planOwnSend(person({ stoppedAt: ago(1) }), false, NOW), { send: false, reason: 'unsubscribed' });
   assertEquals(planOwnSend(person({ ghosted: true }), true, NOW), { send: false, reason: 'unsubscribed' });
   // No Facebook id on file: nothing our app can send to.
   assertEquals(planOwnSend(person({ psid: null }), false, NOW), { send: false, reason: 'no_psid' });
   // Stopped wins over a missing id (the caller must not try another route for someone who said stop).
   assertEquals(planOwnSend(person({ psid: null, stoppedAt: ago(1) }), false, NOW), { send: false, reason: 'unsubscribed' });
});

Deno.test("Meta's 24-hour rule from our own date: clearly closed is not tried, the edge and no date are", () => {
   assertEquals(planOwnSend(person({ lastSeenAt: ago(23.9) }), false, NOW), { send: true, humanAgent: false });
   assertEquals(planOwnSend(person({ lastSeenAt: ago(24.5) }), false, NOW), { send: true, humanAgent: false }); // near the edge: Meta decides
   assertEquals(planOwnSend(person({ lastSeenAt: ago(26) }), false, NOW), { send: false, reason: 'send_failed' });
   assertEquals(planOwnSend(person({ lastSeenAt: null }), false, NOW), { send: true, humanAgent: false });
   assertEquals(planOwnSend(person({ lastSeenAt: 'yesterday' }), false, NOW), { send: true, humanAgent: false });
});

Deno.test('a reply a person typed: plain inside 24 hours, tagged up to 7 days, refused after', () => {
   assertEquals(planOwnSend(person({ lastSeenAt: ago(3) }), true, NOW), { send: true, humanAgent: false });
   assertEquals(planOwnSend(person({ lastSeenAt: ago(30) }), true, NOW), { send: true, humanAgent: true });
   assertEquals(planOwnSend(person({ lastSeenAt: ago(7 * 24 - 2) }), true, NOW), { send: true, humanAgent: true });
   assertEquals(planOwnSend(person({ lastSeenAt: ago(7 * 24) }), true, NOW), { send: false, reason: 'outside_7_days' });
});

Deno.test('our record in the shape of a SendPulse contact: the old window check and name reader work on it', () => {
   const open = ownContactAsSendPulse(CONTACT, person({ lastSeenAt: ago(2) }));
   assertEquals([open.id, open.status, open.channel_data.id, messengerDisplayName(open)], [CONTACT, 1, PSID, 'Ana Reyes']);
   assertEquals(isInsideMessagingWindow(open, NOW), true);
   assertEquals(isInsideMessagingWindow(ownContactAsSendPulse(CONTACT, person({ lastSeenAt: ago(30) })), NOW), false);
   const stopped = ownContactAsSendPulse(CONTACT, person({ stoppedAt: ago(1) }));
   assertEquals([stopped.status, isInsideMessagingWindow(stopped, NOW)], [2, false]);
   assertEquals(ownContactAsSendPulse(CONTACT, person({ ghosted: true })).status, 3);
   assertEquals(ownContactAsSendPulse(CONTACT, person({ psid: null, name: null })).channel_data, {});
});

// ---- the wiring, with stand-ins for the database and Meta ----
type Calls = { contact: string[]; sent: Array<[string, DirectContent]>; profile: string[] };
const world = (mode: NoSendPulseMode, who: OwnContact | null, opts: { metaOk?: boolean; echoesSince?: string | null; profileName?: string | null } = {}) => {
   const calls: Calls = { contact: [], sent: [], profile: [] };
   const deps: OwnOnlyDeps = {
      mode: () => Promise.resolve(mode),
      contact: (id) => {
         calls.contact.push(id);
         return Promise.resolve(who);
      },
      send: (psid, content) => {
         calls.sent.push([psid, content]);
         return Promise.resolve(opts.metaOk === false ? { ok: false as const, reason: 'send_failed' as const } : { ok: true as const });
      },
      profileName: (psid) => {
         calls.profile.push(psid);
         return Promise.resolve(opts.profileName ?? null);
      },
      echoesSince: () => Promise.resolve(opts.echoesSince ?? null)
   };
   return { deps, calls };
};

Deno.test('off (the default): nothing is looked up or sent here, the old path goes on', async () => {
   const { deps, calls } = world('off', person());
   assertEquals(await ownOnlySendWith(deps, CONTACT, { text: 'hi' }), null);
   assertEquals(await ownOnlyContactWith(deps, CONTACT), undefined);
   assertEquals(await ownOnlyCoversWith(deps, CONTACT), false);
   assertEquals(await ownOutgoingWith(deps, CONTACT), { covered: false });
   assertEquals([calls.contact.length, calls.sent.length], [0, 0]);
});

Deno.test('test: a test account is sent straight to Meta by its Facebook id; everyone else is left to the old path', async () => {
   const mine = world('test', person({ allTest: true, lastSeenAt: new Date().toISOString() }));
   assertEquals(await ownOnlySendWith(mine.deps, CONTACT, { text: 'hi' }), { ok: true });
   assertEquals(mine.calls.sent, [[PSID, { text: 'hi', humanAgent: false }]]);
   const theirs = world('test', person({ allTest: false }));
   assertEquals(await ownOnlySendWith(theirs.deps, CONTACT, { text: 'hi' }), null);
   assertEquals(theirs.calls.sent.length, 0);
   // In test a failed lookup is "not covered": the old path still exists.
   assertEquals(await ownOnlySendWith(world('test', null).deps, CONTACT, { text: 'hi' }), null);
});

Deno.test('on: every answer is final. Stopped, no id, closed window and a failed lookup are failed sends, never another route', async () => {
   const stopped = world('on', person({ stoppedAt: ago(-1) }));
   assertEquals(await ownOnlySendWith(stopped.deps, CONTACT, { text: 'hi' }), { ok: false, reason: 'unsubscribed' });
   const noId = world('on', person({ psid: null }));
   assertEquals(await ownOnlySendWith(noId.deps, CONTACT, { text: 'hi' }), { ok: false, reason: 'no_psid' });
   const unread = world('on', null);
   assertEquals(await ownOnlySendWith(unread.deps, CONTACT, { text: 'hi' }), { ok: false, reason: 'send_failed' });
   const refused = world('on', person({ lastSeenAt: new Date().toISOString() }), { metaOk: false });
   assertEquals(await ownOnlySendWith(refused.deps, CONTACT, { text: 'hi' }), { ok: false, reason: 'send_failed' });
   assertEquals([stopped.calls.sent.length, noId.calls.sent.length, unread.calls.sent.length, refused.calls.sent.length], [0, 0, 0, 1]);
});

Deno.test('on: a human reply inside 24 hours goes out untagged, whatever the caller asked for', async () => {
   const { deps, calls } = world('on', person({ lastSeenAt: new Date().toISOString() }));
   assertEquals(await ownOnlySendWith(deps, PSID, { text: 'hello', humanAgent: true }), { ok: true });
   assertEquals(calls.sent, [[PSID, { text: 'hello', humanAgent: false }]]);
});

Deno.test('the contact comes from our record; a missing name is asked of Meta once', async () => {
   const named = world('on', person());
   assertEquals(messengerDisplayName(await ownOnlyContactWith(named.deps, CONTACT) ?? null), 'Ana Reyes');
   assertEquals(named.calls.profile.length, 0);
   const nameless = world('on', person({ name: null }), { profileName: 'Ben Cruz' });
   const got = await ownOnlyContactWith(nameless.deps, CONTACT);
   assertEquals([messengerDisplayName(got ?? null), nameless.calls.profile], ['Ben Cruz', [PSID]]);
   // on + unreadable record: null (unknown), not "ask SendPulse".
   assertEquals(await ownOnlyContactWith(world('on', null).deps, CONTACT), null);
   assertEquals(await ownOnlyContactWith(world('test', person()).deps, CONTACT), undefined);
});

Deno.test('did the team type to them? Unknown until echoes reach us, then the time of the last typed one', async () => {
   const typedAt = ago(1);
   const before = world('on', person({ lastOutAt: ago(0.5), teamTypedAt: typedAt }));
   assertEquals(await ownOutgoingWith(before.deps, CONTACT), { covered: true, lastOutAt: Date.parse(ago(0.5)), typedAt: undefined });
   const after = world('on', person({ lastOutAt: ago(0.5), teamTypedAt: typedAt }), { echoesSince: ago(48) });
   assertEquals(await ownOutgoingWith(after.deps, CONTACT), { covered: true, lastOutAt: Date.parse(ago(0.5)), typedAt: Date.parse(typedAt) });
   const never = world('on', person(), { echoesSince: ago(48) });
   assertEquals(await ownOutgoingWith(never.deps, CONTACT), { covered: true, lastOutAt: null, typedAt: null });
});

// ---- through _shared/sendpulse.ts, the file every caller uses: on = no call to SendPulse at all ----
// Any network call fails the test: SendPulse's API and Meta's are both out of reach here.
const noNetwork = async <T>(run: () => Promise<T>): Promise<{ result: T; calls: string[] }> => {
   const real = globalThis.fetch;
   const calls: string[] = [];
   globalThis.fetch = ((input: string | URL | Request) => {
      calls.push(String(input instanceof Request ? input.url : input));
      return Promise.reject(new Error('network is off in this test'));
   }) as typeof fetch;
   try {
      return { result: await run(), calls };
   } finally {
      globalThis.fetch = real;
   }
};
// SendPulse's keys are present, as they stay on live for WhatsApp and TikTok: nothing may use them.
const withSendPulseKeys = async <T>(run: () => Promise<T>): Promise<T> => {
   Deno.env.set('SENDPULSE_API_ID', 'made-up-id');
   Deno.env.set('SENDPULSE_API_SECRET', 'made-up-secret');
   try {
      return await run();
   } finally {
      Deno.env.delete('SENDPULSE_API_ID');
      Deno.env.delete('SENDPULSE_API_SECRET');
      setOwnOnlyDepsForTest(null);
   }
};

Deno.test('switch on: a send, a contact read, /ghost, the code lookup and the chat-log helpers never call SendPulse', async () => {
   await withSendPulseKeys(async () => {
      const { deps, calls } = world('on', person({ lastSeenAt: new Date().toISOString(), lastOutAt: ago(1), teamTypedAt: ago(2) }), { echoesSince: ago(48) });
      setOwnOnlyDepsForTest(deps);
      const { result, calls: network } = await noNetwork(async () => ({
         sent: await sendMessengerMessage(CONTACT, { text: 'Your loan is funded.' }),
         contact: await getMessengerContact(CONTACT),
         ghost: await setMessengerContactEnabled(CONTACT, false),
         byCode: await findMessengerContactIdByCode('MDNG-ABC123'),
         chats: await listMessengerChats(),
         lastOut: await lastOutgoingMessengerAt(CONTACT),
         typed: await lastPageInboxTypedAt(CONTACT)
      }));
      assertEquals(network, []);
      assertEquals(result.sent, { ok: true });
      assertEquals(calls.sent, [[PSID, { text: 'Your loan is funded.', humanAgent: false }]]);
      assertEquals([result.contact?.status, result.contact?.channel_data?.id, messengerDisplayName(result.contact)], [1, PSID, 'Ana Reyes']);
      assertEquals([result.ghost, result.byCode, result.chats], [{ ok: true }, null, []]);
      assertEquals([result.lastOut, result.typed], [Date.parse(ago(1)), Date.parse(ago(2))]);
   });
});

Deno.test('switch on: someone we hold no Facebook id for is not sent and SendPulse is not tried instead', async () => {
   await withSendPulseKeys(async () => {
      setOwnOnlyDepsForTest(world('on', person({ psid: null })).deps);
      const { result, calls } = await noNetwork(() => sendMessengerMessage(CONTACT, { text: 'hi' }));
      assertEquals(result, { ok: false, reason: 'no_psid' });
      assertEquals(calls, []);
   });
});

Deno.test('switch on: a stopped person gets nothing, even with an open window', async () => {
   await withSendPulseKeys(async () => {
      const { deps, calls } = world('on', person({ lastSeenAt: ago(1), stoppedAt: ago(0.5) }));
      setOwnOnlyDepsForTest(deps);
      const { result, calls: network } = await noNetwork(() => sendMessengerMessage(CONTACT, { text: 'hi' }));
      assertEquals([result, calls.sent.length, network], [{ ok: false, reason: 'unsubscribed' }, 0, []]);
   });
});

Deno.test('switch off: the same send still goes to SendPulse (this is the path that runs today)', async () => {
   await withSendPulseKeys(async () => {
      const { deps, calls } = world('off', person());
      setOwnOnlyDepsForTest(deps);
      const { result, calls: network } = await noNetwork(() => sendMessengerMessage(CONTACT, { text: 'hi' }));
      assertEquals(result.ok, false);
      assertEquals(calls.sent.length, 0);
      assertEquals(network.length > 0 && network.every((url) => url.includes('api.sendpulse.com')), true);
   });
});

Deno.test('switch on test: only a test account leaves SendPulse', async () => {
   await withSendPulseKeys(async () => {
      const tester = world('test', person({ allTest: true, lastSeenAt: new Date().toISOString() }));
      setOwnOnlyDepsForTest(tester.deps);
      const mine = await noNetwork(() => sendMessengerMessage(CONTACT, { text: 'hi' }));
      assertEquals([mine.result, mine.calls, tester.calls.sent.length], [{ ok: true }, [], 1]);
      const borrower = world('test', person({ allTest: false }));
      setOwnOnlyDepsForTest(borrower.deps);
      const theirs = await noNetwork(() => sendMessengerMessage(CONTACT, { text: 'hi' }));
      assertEquals(borrower.calls.sent.length, 0);
      assertEquals(theirs.calls.some((url) => url.includes('api.sendpulse.com')), true);
   });
});

// ---- the Confirm-Facebook link ----
Deno.test('the link: the old one carries the SendPulse flow id, the new one is the code alone', async () => {
   assertEquals(/^https:\/\/m\.me\/\d+\?ref=[0-9a-f-]{36}__mdng_code=MDNG-ABC123&text=MDNG-ABC123$/.test(buildMessengerVerifyLink('MDNG-ABC123')), true);
   assertEquals(buildMessengerVerifyLink('MDNG-ABC123', 'sendpulse'), buildMessengerVerifyLink('MDNG-ABC123'));
   assertEquals(/^https:\/\/m\.me\/\d+\?ref=MDNG-ABC123&text=MDNG-ABC123$/.test(buildMessengerVerifyLink('MDNG-ABC123', 'own')), true);
   try {
      setOwnOnlyDepsForTest(world('off', null).deps);
      assertEquals([await messengerLinkStyleFor(false), await messengerLinkStyleFor(true)], ['sendpulse', 'sendpulse']);
      setOwnOnlyDepsForTest(world('test', null).deps);
      assertEquals([await messengerLinkStyleFor(false), await messengerLinkStyleFor(true)], ['sendpulse', 'own']);
      setOwnOnlyDepsForTest(world('on', null).deps);
      assertEquals([await messengerLinkStyleFor(false), await messengerLinkStyleFor(true)], ['own', 'own']);
   } finally {
      setOwnOnlyDepsForTest(null);
   }
});
