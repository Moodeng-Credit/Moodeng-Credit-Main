import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { gateOn, overrideCovers, redChecks, riskHoldIsStale, riskStopBlock, type RiskStopStatus } from './riskStop.ts';

const checks = [
   { key: 'account', title: 'Account', status: 'ok' },
   { key: 'mule', title: 'Money trail', status: 'stop' },
   { key: 'shared', title: 'Shared details', status: 'watch' },
   { key: 'income', title: 'Income proof', status: 'stop' }
];
const base: RiskStopStatus = { gate: true, stop: true, reds: redChecks(checks), checkedAt: '2026-12-12T00:00:00Z', override: null };

Deno.test('the gate opens only on the exact word on', () => {
   assertEquals(gateOn('on'), true);
   assertEquals(gateOn(' ON '), true);
   for (const v of [null, undefined, '', 'off', 'true', 'observe', 1, {}]) assertEquals(gateOn(v), false);
});

Deno.test('red checks: only the stop lines, in order', () => {
   assertEquals(redChecks(checks), [
      { key: 'mule', title: 'Money trail' },
      { key: 'income', title: 'Income proof' }
   ]);
   assertEquals(redChecks(null), []);
   assertEquals(redChecks([{ status: 'stop' }]), []);
});

Deno.test('an override covers the red checks it was written for, not a new one', () => {
   const reds = redChecks(checks);
   assertEquals(overrideCovers(reds, ['mule', 'income']), true);
   assertEquals(overrideCovers(reds, ['income', 'mule', 'linked_bad']), true);
   assertEquals(overrideCovers(reds, ['mule']), false);
   assertEquals(overrideCovers(reds, null), false);
   assertEquals(overrideCovers([], null), true);
});

Deno.test('funding is blocked only when the gate is on, the verdict is STOP and no reason is written', () => {
   assertEquals(typeof riskStopBlock(base), 'string');
   assertEquals(riskStopBlock(base)?.includes('Money trail, Income proof'), true);
   assertEquals(riskStopBlock({ ...base, gate: false }), null);
   assertEquals(riskStopBlock({ ...base, stop: false, reds: [] }), null);
   assertEquals(riskStopBlock({ ...base, override: { reason: 'checked on the call', at: 'x', by: null } }), null);
});

Deno.test('a risk hold is stale once the gate is off or the newest check is not STOP', () => {
   assertEquals(riskHoldIsStale({ gate: true, stop: true }), false);
   assertEquals(riskHoldIsStale({ gate: true, stop: false }), true);
   assertEquals(riskHoldIsStale({ gate: false, stop: true }), true);
});
