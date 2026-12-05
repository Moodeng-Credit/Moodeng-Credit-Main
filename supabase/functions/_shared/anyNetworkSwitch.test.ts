import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { anyNetworkCovers, parseAnyNetworkSwitch } from './anyNetworkSwitch.ts';

const ME = '3c5560c5-0000-4000-8000-000000000001';
const OTHER = '3c5560c5-0000-4000-8000-000000000002';

Deno.test('parseAnyNetworkSwitch: no row, empty, broken or odd values are off', () => {
   for (const raw of [null, undefined, '', '  ', 'on', '{"mode":', '[]', '"on"', '{"mode":"yes"}', '{"mode":true}']) {
      assertEquals(parseAnyNetworkSwitch(raw), { mode: 'off', userIds: [] });
   }
});

Deno.test('parseAnyNetworkSwitch: keeps only real user ids, lower-cased', () => {
   const cfg = parseAnyNetworkSwitch(JSON.stringify({ mode: 'test', user_ids: [ME.toUpperCase(), 'not-an-id', 7, null] }));
   assertEquals(cfg, { mode: 'test', userIds: [ME] });
});

Deno.test('anyNetworkCovers: off nobody, test only the list, on everyone', () => {
   assertEquals(anyNetworkCovers(parseAnyNetworkSwitch('{"mode":"off","user_ids":["' + ME + '"]}'), ME), false);
   const test = parseAnyNetworkSwitch(JSON.stringify({ mode: 'test', user_ids: [ME] }));
   assertEquals(anyNetworkCovers(test, ME), true);
   assertEquals(anyNetworkCovers(test, ME.toUpperCase()), true);
   assertEquals(anyNetworkCovers(test, OTHER), false);
   assertEquals(anyNetworkCovers(test, null), false);
   assertEquals(anyNetworkCovers(parseAnyNetworkSwitch('{"mode":"on"}'), OTHER), true);
   assertEquals(anyNetworkCovers(parseAnyNetworkSwitch('{"mode":"on"}'), ''), false);
});
