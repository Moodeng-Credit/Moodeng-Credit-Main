import { assert, assertEquals } from 'jsr:@std/assert@1';

import {
   CALL_PAGE_URL,
   CALL_QUEUE_FALLBACK_LINE,
   callQueueLine,
   callQueueMorning,
   callQueueOnValue,
   loadCallQueueCount,
   manilaHour,
   maybeCallNudge
} from './callQueue.ts';
import { clearSettingCache } from './reminderAnswerWords.ts';

// A fake service client that records every RPC and every settings read.
const fakeSvc = (settings: Record<string, string | null>, data: unknown = null, rpcError: unknown = null) => {
   const rpcs: Array<{ name: string; args: unknown }> = [];
   const reads: string[] = [];
   return {
      rpcs,
      reads,
      rpc: (name: string, args?: unknown) => {
         rpcs.push({ name, args });
         return Promise.resolve({ data, error: rpcError });
      },
      from: (table: string) => ({
         select: () => ({
            eq: (_col: string, key: string) => ({
               maybeSingle: () => {
                  reads.push(`${table}:${key}`);
                  return Promise.resolve({ data: key in settings && settings[key] != null ? { value: settings[key] } : null, error: null });
               }
            })
         })
      })
   };
};
// 2026-12-21 15:05 / 14:59 / 18:00 Manila (UTC+8).
const at1505 = new Date('2026-12-21T07:05:00Z');
const at1459 = new Date('2026-12-21T06:59:00Z');
const at1800 = new Date('2026-12-21T10:00:00Z');

Deno.test('switch: only "on" is on', () => {
   assert(callQueueOnValue('on'));
   assert(callQueueOnValue(' ON '));
   assert(!callQueueOnValue('off'));
   assert(!callQueueOnValue('true'));
   assert(!callQueueOnValue(null));
   assert(!callQueueOnValue(undefined));
});

Deno.test('morning line: count + link; nobody = no message', () => {
   assertEquals(callQueueLine(3), `📞 Call today: 3 people to call. Open the call page: ${CALL_PAGE_URL}`);
   assertEquals(callQueueLine(1), `📞 Call today: 1 person to call. Open the call page: ${CALL_PAGE_URL}`);
   assertEquals(callQueueLine(0), null);
   assertEquals(CALL_PAGE_URL, 'https://moodeng.app/admin/call-today');
});

Deno.test('Manila hour', () => {
   assertEquals(manilaHour(at1505), 15);
   assertEquals(manilaHour(at1459), 14);
   assertEquals(manilaHour(new Date('2026-12-21T16:30:00Z')), 0);
});

Deno.test('nudge: outside 15:00–17:59 nothing is read at all', async () => {
   clearSettingCache();
   const svc = fakeSvc({ call_queue: 'on' }, 4);
   assertEquals(await maybeCallNudge(svc, at1459), null);
   assertEquals(await maybeCallNudge(svc, at1800), null);
   assertEquals(svc.reads, []);
   assertEquals(svc.rpcs, []);
});

Deno.test('nudge: switch off or missing = one setting read, no RPC', async () => {
   for (const settings of [{ call_queue: 'off' }, {}, { call_queue: 'yes' }] as Array<Record<string, string>>) {
      clearSettingCache();
      const svc = fakeSvc(settings, 4);
      assertEquals(await maybeCallNudge(svc, at1505), null);
      assertEquals(svc.reads, ['telegram_bot_settings:call_queue']);
      assertEquals(svc.rpcs, []);
   }
});

Deno.test('nudge: on at 15:05 asks the database once with the time; the database decides once a day', async () => {
   clearSettingCache();
   const svc = fakeSvc({ call_queue: 'on' }, 2);
   assertEquals(await maybeCallNudge(svc, at1505), 2);
   assertEquals(svc.rpcs, [{ name: 'call_queue_nudge', args: { p_at: at1505.toISOString(), p_dry: false } }]);
   clearSettingCache();
   const done = fakeSvc({ call_queue: 'on' }, null);
   assertEquals(await maybeCallNudge(done, at1505), null);
   clearSettingCache();
   const broken = fakeSvc({ call_queue: 'on' }, null, { message: 'boom' });
   assertEquals(await maybeCallNudge(broken, at1505), null);
});

Deno.test('nudge: a run with a referenceDate asks for a dry count (no day recorded, nothing posted)', async () => {
   clearSettingCache();
   const svc = fakeSvc({ call_queue: 'on' }, 3);
   assertEquals(await maybeCallNudge(svc, at1505, true), 3);
   assertEquals(svc.rpcs, [{ name: 'call_queue_nudge', args: { p_at: at1505.toISOString(), p_dry: true } }]);
});

Deno.test('morning: off = the old list; on = one line, the fallback line when the count failed, never the old list', () => {
   assertEquals(callQueueMorning(false, null), { line: null, oldList: true });
   assertEquals(callQueueMorning(true, 3), { line: callQueueLine(3), oldList: false });
   assertEquals(callQueueMorning(true, 0), { line: null, oldList: false });
   assertEquals(callQueueMorning(true, null), { line: CALL_QUEUE_FALLBACK_LINE, oldList: false });
   assertEquals(CALL_QUEUE_FALLBACK_LINE, '📞 Call today: open the page: https://moodeng.app/admin/call-today');
});

Deno.test('morning count: a number, else null (then the fallback line goes)', async () => {
   assertEquals(await loadCallQueueCount(fakeSvc({}, 5)), 5);
   assertEquals(await loadCallQueueCount(fakeSvc({}, null)), null);
   assertEquals(await loadCallQueueCount(fakeSvc({}, 5, { message: 'no such function' })), null);
});
