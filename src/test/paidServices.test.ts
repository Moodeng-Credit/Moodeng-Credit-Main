import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { servicesGroup } from '@/app/admin/home/homeData';
import PaidServicesSection from '@/app/admin/services/PaidServicesSection';
import type { PaidService } from '@/app/admin/services/servicesApi';
import {
   ago,
   comingPayments,
   creditOf,
   formOf,
   groupServices,
   monthlyPlans,
   overall,
   patchOf,
   paymentOf
} from '@/app/admin/services/servicesModel';

// Made-up services and amounts: this repo is public.
const NOW = Date.parse('2027-03-10T03:00:00Z');
const TODAY = '2027-03-10';
type Check = NonNullable<PaidService['check']>;
const check = (more: Partial<Check> = {}): Check => ({
   checked_at: new Date(NOW - 20_000).toISOString(),
   status: 'up',
   status_words: 'Working',
   status_since: '2027-03-01T00:00:00Z',
   balance: null,
   balance_at: null,
   used: null,
   used_limit: null,
   used_words: null,
   days_left: null,
   next_on: null,
   unread: null,
   unread_since: null,
   needs: [],
   ...more
});
const service = (key: string, more: Partial<PaidService> = {}): PaidService => ({
   key,
   name: `Service ${key}`,
   what_for: 'Something',
   if_it_stops: null,
   in_use: true,
   pays: 'credit',
   price: null,
   price_currency: 'USD',
   pay_every: null,
   next_on: null,
   next_is: 'payment',
   unit: 'USD',
   low_at: null,
   pay_url: null,
   note: null,
   seen_balance: null,
   seen_on: null,
   check: check(),
   ...more
});
const low = { kind: 'low', level: 'soon', words: '$1.00 left' } as const;
const empty = { kind: 'empty', level: 'now', words: 'No credit left' } as const;

describe('paid services, the list', () => {
   it('puts what cannot wait on top and keeps unused accounts apart', () => {
      const groups = groupServices([
         service('a', { check: check({ needs: [low] }) }),
         service('b', { check: check({ needs: [empty] }) }),
         service('c', { pays: 'free' }),
         service('d', { in_use: false, check: check({ needs: [] }) })
      ]);
      expect(groups.needs.map((s) => s.key)).toEqual(['b', 'a']);
      expect([groups.paid, groups.free, groups.off].map((g) => g.map((s) => s.key))).toEqual([['a', 'b'], ['c'], ['d']]);
   });

   it('says how it is overall, and never "everything" when some are not known', () => {
      expect(overall([service('a'), service('b')])).toEqual({ tone: 'good', words: 'Everything is working' });
      expect(overall([service('a'), service('b', { check: check({ status: 'unknown' }) })]).words).toBe('All 1 we can check are working');
      expect(overall([service('a', { check: check({ status: 'down' }) }), service('b')])).toEqual({
         tone: 'bad',
         words: 'Service a is not working'
      });
      expect(overall([service('a', { check: null })]).words).toBe('Not checked yet');
   });

   it('lists the coming payments and adds the fixed plans up', () => {
      const list = [
         service('a', { pays: 'plan', price: 20, pay_every: 'month', next_on: '2027-01-02', check: check({ next_on: '2027-04-02' }) }),
         service('b', { pays: 'plan', price: 24, pay_every: 'year', next_on: '2027-03-12' }),
         service('c', { next_on: '2027-03-11', next_is: 'ends' }),
         service('d', { in_use: false, price: 99, pay_every: 'month', next_on: '2027-03-11' })
      ];
      expect(comingPayments(list, TODAY).map((p) => [p.service.key, p.inDays])).toEqual([
         ['b', 2],
         ['a', 23]
      ]);
      expect(monthlyPlans(list)).toEqual({ usd: 22, plans: 2 });
   });
});

describe('paid services, one line', () => {
   it('credit: live, an old read, typed by us, and nothing to run out', () => {
      const live = check({ balance: 31.5, balance_at: new Date(NOW).toISOString(), days_left: 640 });
      expect(creditOf(service('a', { check: live }), NOW)).toEqual({ amount: '$31.50', line: 'about 640 days' });
      expect(creditOf(service('a', { check: { ...live, balance_at: '2027-03-09T03:00:00Z' } }), NOW)?.line).toBe('read 1 day ago');
      expect(creditOf(service('a', { seen_balance: 2, seen_on: '2027-02-22' }), NOW)).toEqual({
         amount: '$2.00',
         line: 'seen by us on 22 February'
      });
      expect(creditOf(service('a'), NOW)?.line).toBe('Can’t be read live. Type what you see.');
      expect(creditOf(service('a', { pays: 'plan', unit: null }), NOW)).toBeNull();
   });

   it('payment: the coming day, a day not known, and one that has passed', () => {
      const plan = service('a', { pays: 'plan', price: 20, pay_every: 'month', next_on: '2027-03-15' });
      expect(paymentOf(plan, TODAY)).toEqual({ when: '15 March', line: '$20 a month, in 5 days' });
      expect(paymentOf(service('a', { price: 20, pay_every: 'month' }), TODAY)).toEqual({ when: '$20 a month', line: 'day not known' });
      expect(paymentOf(service('a', { next_on: '2027-03-01' }), TODAY)).toBeNull();
      expect(paymentOf(service('a', { next_on: '2027-03-12', next_is: 'ends' }), TODAY)?.when).toBe('Ends 12 March');
   });

   it('says how long ago in words', () => {
      expect([5, 20, 60, 7200, 90_000].map((s) => ago(new Date(NOW - s * 1000).toISOString(), NOW))).toEqual([
         'just now',
         '20 seconds ago',
         '1 minute ago',
         '2 hours ago',
         '1 day ago'
      ]);
   });
});

describe('paid services, changing one', () => {
   const was = service('a', { price: 20, pay_every: 'month', next_on: '2027-03-15', note: 'Old' });

   it('sends only what changed, and clears what was emptied', () => {
      expect(patchOf(was, formOf(was))).toEqual({ patch: {} });
      expect(patchOf(was, { ...formOf(was), price: '$1,250.5', next_on: '', note: ' ' })).toEqual({
         patch: { price: 1250.5, next_on: null, note: null }
      });
   });

   it('refuses a number that is not one', () => {
      expect(patchOf(was, { ...formOf(was), price: 'twenty' })).toEqual({ error: 'The price must be a number.' });
   });
});

describe('paid services, on screen', () => {
   const draw = (services: PaidService[] | null) =>
      renderToStaticMarkup(createElement(MemoryRouter, null, createElement(PaidServicesSection, { preview: { services, now: NOW } })));

   it('shows what needs us, and hides nothing when a service was never looked at', () => {
      const html = draw([service('a', { check: check({ needs: [low] }) }), service('b', { check: null })]);
      expect(html).toContain('Needs you');
      expect(html).toContain('$1.00 left');
      expect(html).toContain('Not known');
      expect(html).toContain('Live, looked 20 seconds ago');
   });

   it('warns when the checker itself has stopped', () => {
      expect(draw([service('a', { check: check({ checked_at: '2027-03-10T01:00:00Z' }) })])).toContain(
         'The checker did not answer, so this is from 2 hours ago.'
      );
   });

   it('says it is not ready while the database has no list', () => {
      expect(draw(null)).toContain('not ready yet');
   });

   it('gives Home the same needs in the same words', () => {
      const group = servicesGroup([service('a', { check: check({ needs: [low] }) }), service('b')]);
      expect(group.items).toEqual([{ id: 'a', title: 'Service a', detail: '$1.00 left', href: '/admin/services?service=a' }]);
   });
});
