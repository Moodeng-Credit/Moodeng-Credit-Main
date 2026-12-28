// Gambler or agent (agentLook.ts). Every person, number and amount here is made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { agentLook, agentLookFor } from './agentLook.ts';
import type { HistoryDoc } from './agentProof.ts';
import { whoseRows } from './betWhose.ts';

const SITES = ['Play Zone', 'Casino Plus'];
const OWN = '09170000001';
const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}`;
const doc = (list: Array<[number, string, string, number]>): HistoryDoc => ({
   id: 'd',
   rows: list.map(([d, time, description, amount]) => ({ date: day(d), amount, balance: null, description, source_text: `${day(d)} ${time} ${description}` }))
});
const from = (n: number) => `Transfer from 0918000000${n} to ${OWN}`;
const days = (n: number, one: (d: number) => Array<[number, string, string, number]>) => Array.from({ length: n }, (_, i) => one(i + 1)).flat();
const look = (d: HistoryDoc, o: Parameters<typeof agentLook>[1] = {}) => agentLook(whoseRows([d], SITES), o);

/** One financier sends ₱2,000 a day, it goes to the site, nothing comes back. */
const ONE_PLACE = doc(days(28, (d) => [[d, '09:00 AM', from(1), 2000], [d, '03:00 PM', 'Payment to Play Zone', -900]]));
/** The same money in, but the winnings come back to this account. */
const COMES_BACK = doc(days(28, (d) => [[d, '09:00 AM', from(1), 2000], [d, '03:00 PM', 'Payment to Play Zone', -900], [d, '05:00 PM', 'Received from Play Zone', 800]]));
/** Lives on their pay and loses all of it: nothing comes back either, but no money from people comes in. */
const LOSES_PAY = doc([
   [1, '08:00 AM', 'Received from ACME PAYROLL INC', 30000],
   ...days(28, (d) => [[d, '03:00 PM', 'Payment to Play Zone', -500], [d, '04:00 PM', 'Payment to Casino Plus', -400]] as Array<[number, string, string, number]>)
]);

Deno.test('a lot comes in from one person and nothing comes back from the sites: looks like an agent, without a word from them', () => {
   const r = look(ONE_PLACE);
   assertEquals([r.look, r.signs], ['agent', ['volume', 'one_way', 'one_place']]);
   assertStringIncludes(r.why, 'nothing came back');
   assertStringIncludes(r.why, '100% of the money that comes in is from one person');
});

Deno.test('the winnings come back to them: a player, however much comes in', () => {
   const r = look(COMES_BACK);
   assertEquals(r.look, 'plays');
   assertStringIncludes(r.why, '₱22,400 came back to them');
});

Deno.test('a player who loses their whole pay is not an agent: pay is not players’ money', () => {
   const r = look(LOSES_PAY);
   assertEquals([r.look, r.signs], ['plays', ['one_way']]);
   assertStringIncludes(r.why, 'do not show players’ money');
});

Deno.test('they say they are an agent: one sign is enough, no sign at all is not', () => {
   for (const o of [{ says: 'agent' as const }, { says: 'family_agent' as const }, { stated: true }]) assertEquals(look(LOSES_PAY, o).look, 'agent', JSON.stringify(o));
   const few = doc([[1, '01:00 PM', 'Payment to Play Zone', -1500], [2, '01:00 PM', 'Payment to Play Zone', -500]]);
   const r = look(few, { stated: true });
   assertEquals(r.look, 'plays');
   assertStringIncludes(r.why, 'nothing in the payments shows it');
   // The sign-up history counts as volume too, only for somebody who says so together with it.
   assertEquals(look(few, { stated: true, money: { inPhp: 60_000, payPhp: 0, days: 30, lines: 90 } }).look, 'agent');
   assertEquals(look(few, { money: { inPhp: 60_000, payPhp: 0, days: 30, lines: 90 } }).look, 'plays');
});

Deno.test('they told us they bet themselves: never an agent', () => assertEquals(look(ONE_PLACE, { says: 'me', stated: true }).look, 'plays'));

Deno.test('no payment to a site in what we could read: can’t tell', () => {
   assertEquals(look(doc([[1, '09:00 AM', from(1), 500]])).look, 'cant_tell');
   assertEquals(agentLook([]).look, 'cant_tell');
});

// deno-lint-ignore no-explicit-any
const svc = (load: unknown, signUp: unknown = null, error: string | null = null): any => {
   const q: Record<string, unknown> = {};
   for (const m of ['select', 'eq', 'not', 'order', 'limit']) q[m] = () => q;
   q.maybeSingle = () => Promise.resolve({ data: signUp, error: null });
   return { rpc: () => Promise.resolve({ data: load, error: error ? { message: error } : null }), from: () => q };
};

Deno.test('loaded: their name, what they said before, and never a guess when it can’t be read', async () => {
   const load = { merchants: SITES, name: 'Ana Reyes Cruz', before: null, docs: [{ ...ONE_PLACE, holder: 'Ana Cruz' }] };
   assertEquals((await agentLookFor(svc(load), 'u1')).look, 'agent');
   // Another person's account says nothing about this one.
   assertEquals((await agentLookFor(svc({ ...load, docs: [{ ...ONE_PLACE, holder: 'Pedro Santos Lim' }] }), 'u1')).look, 'cant_tell');
   assertEquals((await agentLookFor(svc({ ...load, before: { whose: { says: 'me' } } }), 'u1')).look, 'plays');
   const broken = await agentLookFor(svc(null, null, 'down'), 'u1');
   assertEquals(broken.look, 'cant_tell');
   assert(!broken.why.includes('down'));
});

Deno.test('they said that money for other people passes through: one more sign than "nothing comes back" is needed', () => {
   assertEquals(look(LOSES_PAY, { moves: true }).look, 'plays');
   assertEquals(look(COMES_BACK, { moves: true }).look, 'plays');
   const r = look(ONE_PLACE, { moves: true });
   assertEquals(r.look, 'agent');
   assertStringIncludes(r.why, 'they pay for other people');
   assertEquals(look(ONE_PLACE, { moves: true, says: 'me' }).look, 'plays');
});
