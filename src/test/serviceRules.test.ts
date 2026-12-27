import { describe, expect, it } from 'vitest';

import {
   amountWords,
   type Before,
   comingDay,
   fromAlchemy,
   fromAlchemyAlerts,
   fromGoogle,
   fromIncidentPage,
   fromMeta,
   fromPage,
   fromStatusPage,
   fromStatusPart,
   fromVercelCharges,
   judge,
   postText,
   type Reading,
   type ServiceRow,
   toTell,
   usePerDay,
   vercelPeriod
} from '../../supabase/functions/_shared/serviceRules';

const NOW = Date.parse('2027-03-10T03:00:00Z'); // 10:00 in Bangkok
const row = (more: Partial<ServiceRow> = {}): ServiceRow => ({
   key: 'texts',
   name: 'Texts',
   in_use: true,
   pays: 'credit',
   price: null,
   price_currency: 'USD',
   pay_every: null,
   next_on: null,
   next_is: 'payment',
   unit: 'USD',
   low_at: 5,
   pay_url: null,
   seen_balance: null,
   seen_on: null,
   ...more
});
const before = (more: Partial<NonNullable<Before>> = {}): Before => ({
   status: 'up',
   status_since: '2027-03-01T00:00:00Z',
   balance: null,
   balance_at: null,
   unread_since: null,
   told: {},
   ...more
});
const look = (service: Partial<ServiceRow>, reading: Reading, was: Before = null, days: Array<{ day: string; balance: number }> = []) =>
   judge(row(service), reading, was, days, NOW);
const kinds = (service: Partial<ServiceRow>, reading: Reading, was: Before = null) => look(service, reading, was).needs.map((n) => n.kind);

describe('the next payment day', () => {
   it('moves on by whole months and years, and today still counts', () => {
      expect(comingDay('2027-01-02', 'month', '2027-03-10')).toBe('2027-04-02');
      expect(comingDay('2027-01-10', 'month', '2027-03-10')).toBe('2027-03-10');
      expect(comingDay('2026-12-07', 'month', '2027-01-01')).toBe('2027-01-07');
      expect(comingDay('2025-09-19', 'year', '2027-03-10')).toBe('2027-09-19');
   });

   it('keeps the end of the month at the end of the month', () => {
      expect(comingDay('2027-01-31', 'month', '2027-02-05')).toBe('2027-02-28');
      expect(comingDay('2027-01-31', 'month', '2027-03-05')).toBe('2027-03-31');
   });

   it('a day that happens once does not move', () => {
      expect(comingDay('2027-01-04', null, '2027-03-10')).toBe('2027-01-04');
      expect(comingDay(null, 'month', '2027-03-10')).toBeNull();
   });
});

describe('how long the credit lasts', () => {
   it('counts what was used and leaves top-ups out', () => {
      const days = [
         { day: '2027-03-01', balance: 10 },
         { day: '2027-03-03', balance: 6 },
         { day: '2027-03-04', balance: 50 },
         { day: '2027-03-05', balance: 46 }
      ];
      expect(usePerDay(days)).toBe(2);
      expect(look({}, { balance: 46 }, null, days).days_left).toBe(23);
   });

   it('says nothing before three days are known, or when nothing was used', () => {
      expect(
         usePerDay([
            { day: '2027-03-01', balance: 10 },
            { day: '2027-03-02', balance: 5 }
         ])
      ).toBeNull();
      expect(
         usePerDay([
            { day: '2027-03-01', balance: 10 },
            { day: '2027-03-09', balance: 10 }
         ])
      ).toBeNull();
      expect(look({}, { balance: 10 }).days_left).toBeNull();
   });
});

describe('what needs us', () => {
   it('low credit, no credit, and credit that lasts a week or less', () => {
      expect(kinds({}, { balance: 5 })).toEqual([]);
      expect(kinds({}, { balance: 4.99 })).toEqual(['low']);
      expect(kinds({}, { balance: 0 })).toEqual(['empty']);
      expect(kinds({ unit: 'texts', low_at: 50 }, { balance: 150, perDay: 30 })).toEqual(['low']);
      expect(look({ unit: 'texts', low_at: 200 }, { balance: 160, perDay: 10 }).needs[0].words).toBe('160 texts left, about 16 days');
   });

   it('a payment three days away or nearer', () => {
      expect(kinds({ pays: 'plan', unit: null, price: 20, pay_every: 'month', next_on: '2027-03-14' }, {})).toEqual([]);
      expect(look({ pays: 'plan', unit: null, price: 20, pay_every: 'month', next_on: '2027-03-13' }, {}).needs).toEqual([
         { kind: 'due', level: 'soon', words: '$20 is due on 13 March' }
      ]);
      expect(look({ pays: 'plan', unit: null, price: 20, pay_every: 'month', next_on: '2027-03-11' }, {}).needs[0].words).toBe(
         '$20 is due tomorrow'
      );
      expect(look({ pays: 'plan', unit: null, next_on: '2027-03-12', next_is: 'ends' }, {}).needs[0].words).toBe('Ends on 12 March');
   });

   it('a plan paid from the credit in the account, when there is not enough', () => {
      const plan: Partial<ServiceRow> = { pays: 'plan', price: 12, pay_every: 'month', next_on: '2027-03-16' };
      expect(look(plan, { balance: 9 }).needs).toEqual([
         { kind: 'short', level: 'now', words: '$12 is due on 16 March, the account has $9.00' }
      ]);
      expect(kinds(plan, { balance: 12 })).toEqual([]);
   });

   it('down only after a second look, and a small problem never', () => {
      const down: Reading = { status: 'down', statusWords: 'Major outage' };
      expect(kinds({}, down)).toEqual([]);
      expect(kinds({}, down, before({ status: 'down', status_since: new Date(NOW - 15 * 60_000).toISOString() }))).toEqual(['down']);
      expect(kinds({}, { status: 'trouble' }, before({ status: 'trouble' }))).toEqual([]);
   });

   it('a failed read keeps the last number with its own time, and is a need only after a day', () => {
      const was = before({ balance: 31.5, balance_at: '2027-03-10T02:00:00Z', unread_since: '2027-03-10T02:30:00Z' });
      const checked = look({}, { unread: 'it did not answer' }, was);
      expect([checked.balance, checked.balance_at, checked.needs]).toEqual([31.5, '2027-03-10T02:00:00Z', []]);
      expect(kinds({}, { unread: 'it did not answer' }, before({ unread_since: '2027-03-08T00:00:00Z' }))).toEqual(['unread']);
   });

   it('uses what one of us typed when nothing can be read live', () => {
      expect(look({ seen_balance: 0.01, seen_on: '2027-02-01', low_at: 1 }, {}).needs[0]).toMatchObject({
         kind: 'low',
         words: '$0.01 left'
      });
      expect(kinds({ seen_balance: 0.01 }, { balance: 9 })).toEqual([]);
   });

   it('nothing is asked for a service we do not use now', () => {
      expect(kinds({ in_use: false, next_on: '2027-03-10' }, { balance: 0, over: true })).toEqual([]);
   });
});

describe('what the team chat is told', () => {
   const service = row({ pays: 'plan', price: 12, pay_every: 'month', next_on: '2027-03-12', unit: null });
   const checked = judge(service, {}, null, [], NOW);

   it('says each thing once, and a payment again for its next day', () => {
      const first = toTell(service, checked, {}, true);
      expect(first.needs).toHaveLength(1);
      expect(first.told).toEqual({ due: '2027-03-12' });
      expect(toTell(service, checked, first.told, true).needs).toEqual([]);
      expect(toTell(service, checked, { due: '2027-02-12' }, true).needs).toHaveLength(1);
   });

   it('keeps what can wait until morning, and does not forget it', () => {
      const night = toTell(service, checked, {}, false);
      expect([night.needs, night.told]).toEqual([[], {}]);
      const empty = judge(row(), { balance: 0 }, null, [], NOW);
      expect(toTell(row(), empty, {}, false).needs.map((n) => n.kind)).toEqual(['empty']);
   });

   it('forgets low credit after a top-up, so it can warn again', () => {
      const full = judge(row(), { balance: 50 }, null, [], NOW);
      expect(toTell(row(), full, { low: 'yes' }, true).told).toEqual({});
   });

   it('says once that a service works again, and not when its status page is only out of reach', () => {
      const up = judge(row(), { status: 'up' }, null, [], NOW);
      expect(toTell(row(), up, { down: 'yes' }, true)).toMatchObject({ back: true, told: {} });
      const unknown = judge(row(), {}, null, [], NOW);
      expect(toTell(row(), unknown, { down: 'yes' }, true)).toMatchObject({ back: false, told: { down: 'yes' } });
   });

   it('puts what cannot wait on top, and is silent with nothing new', () => {
      const empty = toTell(row({ name: 'Gift cards' }), judge(row(), { balance: 0 }, null, [], NOW), {}, true);
      const due = toTell({ ...service, name: 'Hosting' }, checked, {}, true);
      expect(postText([due, empty])).toBe('Paid services\n🔴 Gift cards: No credit left\n🟡 Hosting: $12 is due on 12 March');
      expect(postText([toTell(service, checked, { due: '2027-03-12' }, true)])).toBeNull();
   });
});

describe('what the status pages say', () => {
   it('the usual kind', () => {
      expect(fromStatusPage({ status: { indicator: 'none', description: 'All Systems Operational' } }).status).toBe('up');
      expect(fromStatusPage({ status: { indicator: 'minor', description: 'Partial' } }).status).toBe('trouble');
      expect(fromStatusPage({ status: { indicator: 'critical' } }).status).toBe('down');
      expect(fromStatusPage(null).status).toBe('unknown');
   });

   it('the kind that lists open incidents', () => {
      expect(fromIncidentPage({ ongoing_incidents: [] }).status).toBe('up');
      expect(fromIncidentPage({ ongoing_incidents: [{ name: 'Slow', current_worst_impact: 'degraded_performance' }] })).toEqual({
         status: 'trouble',
         statusWords: 'Slow'
      });
      expect(fromIncidentPage({ ongoing_incidents: [{ name: 'Slow' }, { name: 'Gone', current_worst_impact: 'full_outage' }] })).toEqual({
         status: 'down',
         statusWords: 'Gone'
      });
      expect(fromIncidentPage('<html>').status).toBe('unknown');
   });

   it('Meta, Google and plain web pages', () => {
      const org = (status: string) => [{ id: 'messenger', name: 'Messenger', services: [{ name: 'Platform Status', status }] }];
      expect(fromMeta(org('No known issues'), ['messenger']).status).toBe('up');
      expect(fromMeta(org('Major disruptions'), ['messenger'])).toEqual({
         status: 'down',
         statusWords: 'Messenger: Platform Status, major disruptions'
      });
      expect(fromMeta(org('No known issues'), ['messenger', 'gone']).status).toBe('unknown');
      const incident = { status_impact: 'SERVICE_OUTAGE', external_desc: 'Errors', affected_products: [{ title: 'Vertex Gemini API' }] };
      expect(fromGoogle([incident]).status).toBe('down');
      expect(fromGoogle([{ ...incident, end: '2027-03-01' }]).status).toBe('up');
      expect(fromPage('<h1>All Systems Operational</h1>').status).toBe('up');
      expect(fromPage('<script>"All systems operational"</script><h1>Some systems are down</h1>').status).toBe('trouble');
      expect(fromPage('<h1>Hello</h1>').status).toBe('unknown');
   });

   it('writes amounts plainly', () => {
      expect([amountWords(8.5, 'USD'), amountWords(1200, 'PHP'), amountWords(1, 'texts'), amountWords(0.0021, 'ETH')]).toEqual([
         '$8.50',
         '₱1,200.00',
         '1 text',
         '0.0021 ETH'
      ]);
   });
});

describe('what the bills say', () => {
   const alchemy = (usd: unknown, usageLimit?: object) =>
      fromAlchemy({ data: { totals: { monthToDate: { amount: '1', unit: 'X', usd } }, usageLimit } });
   const charge = (more: object) => JSON.stringify({ ChargeCategory: 'Usage', EffectiveCost: 0, BilledCost: 0, ...more });

   it('Alchemy: dollars this month, and a word before our own cap is reached', () => {
      expect(alchemy('3.20')).toMatchObject({ used: 3.2, usedWords: '$3.20 used this month', over: false, near: false });
      expect(alchemy('8', { unit: 'USD', limit: '10', used: '8', percentUsed: 80 })).toMatchObject({
         usedWords: '$8.00 used this month, 80% of the limit we set',
         near: true,
         over: false
      });
      expect(alchemy('10', { unit: 'CU', limit: '500', used: '500' })).toMatchObject({ near: false, over: true });
      expect(alchemy(undefined)).toEqual({});
      expect(alchemy('')).toEqual({});
      expect(fromAlchemy(null)).toEqual({});
   });

   it('Vercel: what we used, and what the plan does not cover, without the fixed price', () => {
      const lines = [
         charge({ EffectiveCost: 18, BilledCost: 0 }),
         charge({ EffectiveCost: 7.5, BilledCost: 5.5 }),
         '',
         charge({ ChargeCategory: 'Purchase', EffectiveCost: 20, BilledCost: 20 })
      ];
      expect(fromVercelCharges(lines.join('\n'))).toEqual({
         used: 25.5,
         usedWords: '$25.50 used this month, $5.50 of it on top of the plan'
      });
      expect(fromVercelCharges('')).toEqual({ used: 0, usedWords: '$0.00 used this month, all inside the plan' });
      expect(() => fromVercelCharges('<html>')).toThrow();
      expect(vercelPeriod({ billing: { period: { start: 1, end: 2 } } })).toEqual({ start: 1, end: 2 });
      expect(vercelPeriod({ billing: null })).toBeNull();
   });

   it('says what was used when the payment is near', () => {
      const plan: Partial<ServiceRow> = { pays: 'plan', unit: null, price: 20, pay_every: 'month', next_on: '2027-03-12' };
      expect(look(plan, { used: 25.5, usedWords: '$25.50 used this month' }).needs[0].words).toBe(
         '$20 is due on 12 March. $25.50 used this month'
      );
      expect(look(plan, { usedWords: 'The database is 1 GB' }).needs[0].words).toBe('$20 is due on 12 March');
   });

   it('close to a limit is one soft warning, and reached is a hard one', () => {
      expect(look({}, { near: true, usedWords: 'x' }).needs).toEqual([{ kind: 'near', level: 'soon', words: 'x' }]);
      expect(kinds({}, { near: true, over: true })).toEqual(['over']);
   });

   it('keeps the last answer when it was not asked again, and its trouble too', () => {
      const was = before({
         used: 25.5,
         used_words: '$25.50 used this month',
         unread: 'it did not answer',
         unread_since: '2027-03-08T00:00:00Z'
      });
      const kept = look({}, { keep: true }, was);
      expect([kept.used, kept.used_words, kept.unread_since]).toEqual([25.5, '$25.50 used this month', '2027-03-08T00:00:00Z']);
      expect(kept.needs.map((n) => n.kind)).toEqual(['unread']);
      expect(look({}, {}, was).used).toBeNull();
   });
});

describe('a service with many networks', () => {
   const page = (ours: string, other: string, indicator = 'major') => ({
      status: { indicator, description: 'Partial System Outage' },
      components: [
         { name: 'Other', status: other },
         { name: 'Base', status: ours }
      ]
   });

   it('another network being down is not our outage', () => {
      expect(fromStatusPart(page('operational', 'major_outage'), 'Base')).toEqual({ status: 'up', statusWords: 'Working' });
   });

   it('says so when the one we use is down or slow', () => {
      expect(fromStatusPart(page('major_outage', 'operational'), 'Base')).toEqual({ status: 'down', statusWords: 'Base: outage' });
      expect(fromStatusPart(page('partial_outage', 'operational', 'minor'), 'Base').status).toBe('down');
      expect(fromStatusPart(page('degraded_performance', 'operational', 'minor'), 'Base').status).toBe('trouble');
   });

   it('counts the whole page again when our part is no longer listed', () => {
      expect(fromStatusPart(page('operational', 'major_outage'), 'Gone').status).toBe('down');
      expect(fromStatusPart(null, 'Base').status).toBe('unknown');
   });
});

describe('the repayment alert at Alchemy', () => {
   const list = (is_active: unknown) => ({
      data: [
         { id: 'wh_other', is_active: false },
         { id: 'wh_ours', is_active }
      ]
   });
   const paused = fromAlchemyAlerts(list(false), 'wh_ours');

   it('looks at our own alert only', () => {
      expect(fromAlchemyAlerts(list(true), 'wh_ours')).toEqual({ off: null });
      expect(paused.off).toContain('is paused');
      expect(fromAlchemyAlerts(list(true), 'wh_deleted').off).toContain('is gone');
   });

   it('an answer we do not understand is not a warning', () => {
      expect(fromAlchemyAlerts(null, 'wh_ours')).toEqual({});
      expect(fromAlchemyAlerts({ message: 'busy' }, 'wh_ours')).toEqual({});
      expect(fromAlchemyAlerts(list(undefined), 'wh_ours')).toEqual({});
   });

   it('is told once, also when one look in between fails, and again after it was on', () => {
      const alchemy = { key: 'alchemy', name: 'Alchemy' };
      const first = look(alchemy, paused);
      expect(first.needs.map((n) => [n.kind, n.level])).toEqual([['off', 'soon']]);
      const told = toTell(row(alchemy), first, {}, true).told;
      const failed = look(alchemy, {}, before({ needs: first.needs, told }));
      expect(toTell(row(alchemy), failed, told, true)).toMatchObject({ needs: [], told });
      const on = look(alchemy, { off: null }, before({ needs: first.needs, told }));
      expect(on.needs).toEqual([]);
      expect(toTell(row(alchemy), on, told, true).told).toEqual({});
   });
});
