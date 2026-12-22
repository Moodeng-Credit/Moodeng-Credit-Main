import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bakeryPageHtml } from '@/test/bakeryClarity.render';
import '@/test/showRaiseAmounts';
import { readBakery, readItem } from '@/views/pandesal/api';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { dayLabel, reasonText, refusalSay, shelfCards } from '@/views/pandesal/bakeryModel';
import { BakeryView } from '@/views/pandesal/BakeryPage';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import type { BakeryItem, BakeryState } from '@/views/pandesal/types';

// Bakery clarity (2026-12-01): every shelf card says WHY it can't be traded (the server's reason, its finer
// `why` and return day, 20261201163000), a card that can be traded has ONE purple "Trade" and a confirm step,
// "How to bake more" shows the server's real rates. With the bakery off the page is byte-for-byte what
// origin/staging rendered (fixture captured on the base code). Mock server only; sample numbers.

const box = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: box.locale }) }));

const shelf = async (...p: string[]) => (await createMockPandesalApi(makeWorld(...p)).bakery()) as BakeryState;
const item = (over: Partial<BakeryItem>): BakeryItem => ({
   id: 'limit',
   price: 30,
   canAfford: true,
   need: 0,
   available: false,
   reason: 'not_now',
   gives: 1,
   ...over
});

describe('each reason → one plain line with what to do', () => {
   const en = (over: Partial<BakeryItem>) => reasonText('en', item(over));
   it('needs a repayment', () => expect(en({ reason: 'needs_repay' })).toBe('Opens after an on-time payment'));
   it('month full: with the day it comes back, else "next month"', () => {
      expect(en({ reason: 'month_full', backOn: '2026-12-24' })).toBe("You've grown enough this month. Back on Dec 24");
      expect(en({ reason: 'month_full', backOn: null })).toBe("You've grown enough this month. Back next month");
      expect(en({ reason: 'month_full', backOn: 'junk' })).toBe("You've grown enough this month. Back next month");
   });
   it('at the top', () => expect(en({ reason: 'at_top' })).toBe("You're at your highest limit"));
   it('overdue', () => expect(en({ reason: 'overdue' })).toBe('Repay your loan first.'));
   it('tried today (the lucky try)', () =>
      expect(en({ id: 'lucky', reason: 'tried_today' })).toBe("You've had today's lucky try. Back tomorrow"));
   it('not live yet (gate closed / fee discount off): "Coming soon"', () => {
      expect(en({ why: 'soon' })).toBe('Coming soon');
      expect(en({ id: 'fee', why: 'soon' })).toBe('Coming soon');
   });
   it('lucky try: the month’s lucky +$1s are used, with the day', () => {
      expect(en({ id: 'lucky', why: 'wins', winsCap: 2, backOn: '2027-01-20' })).toBe("You've had 2 lucky +$1 this month. Back on Jan 20");
      expect(en({ id: 'lucky', why: 'wins', winsCap: 2, backOn: null })).toBe('Not right now');
   });
   it('fee coupon: holding one / one a month', () => {
      expect(en({ id: 'fee', why: 'have_one' })).toBe('You have one waiting for your next loan');
      expect(en({ id: 'fee', why: 'monthly', backOn: '2026-12-31' })).toBe('One a month. Back on Dec 31');
   });
   it('anything private (account states, a rule we never explain): neutral', () => {
      expect(en({ why: null })).toBe('Not right now');
      expect(en({})).toBe('Not right now');
   });
   it('Filipino', () => {
      expect(reasonText('fil', item({ reason: 'month_full', backOn: '2027-01-05' }))).toBe(
         'Sapat na ang paglaki mo ngayong buwan. Balik sa Ene 5'
      );
      expect(reasonText('fil', item({ why: 'soon' }))).toBe('Malapit na');
      expect(reasonText('fil', item({ reason: 'needs_repay' }))).toBe('Bubukas pagkatapos ng on-time na bayad');
   });
   it('a refused trade says the same words (no day known there)', () => {
      expect(refusalSay('en', 'needs_repay', null)).toBe('Opens after an on-time payment');
      expect(refusalSay('en', 'at_top', null)).toBe("You're at your highest limit");
      expect(refusalSay('en', 'off', null)).toBe('The bakery is closed for now.');
   });
   it('days: "Dec 24" / "Ene 5"; anything else is no day', () => {
      expect(dayLabel('en', '2026-12-24')).toBe('Dec 24');
      expect(dayLabel('fil', '2027-01-05')).toBe('Ene 5');
      expect(dayLabel('en', '2026-13-01')).toBeNull();
      expect(dayLabel('en', null)).toBeNull();
   });
   it('no banned word, no tier, no score in any line', () => {
      const lines = (['needs_repay', 'month_full', 'at_top', 'overdue', 'tried_today', 'not_now'] as const).flatMap((reason) =>
         (['soon', 'wins', 'have_one', 'monthly', null] as const).flatMap((why) =>
            (['en', 'fil'] as const).map((l) => reasonText(l, item({ reason, why, backOn: '2026-12-24', winsCap: 2 })))
         )
      );
      for (const l of lines) expect(l).not.toMatch(/\b(tiers?|scores?|bets?|gambl\w*|jackpot|win money|levels?)\b/i);
   });
});

describe('the server answer (api.ts)', () => {
   it('reads why / back_on / wins_cap / earn when sent', () => {
      expect(
         readItem({
            id: 'lucky',
            price: 10,
            available: false,
            reason: 'not_now',
            why: 'wins',
            back_on: '2027-01-20T00:00:00',
            wins_cap: 2,
            gives: { lucky_tries: 1 }
         })
      ).toMatchObject({
         why: 'wins',
         backOn: '2027-01-20',
         winsCap: 2
      });
      expect(readItem({ id: 'limit', price: 30, available: false, reason: 'overdue', why: 'weird' })).toMatchObject({
         reason: 'overdue',
         why: null
      });
      const b = readBakery({
         ok: true,
         earned: 1,
         to_spend: 1,
         items: [],
         limit: { now: 15 },
         earn: { games: { daily_cap: 10 }, feed: { every: 7, amount: 0 } }
      });
      expect(b?.earn).toEqual({ games: { dailyCap: 10 }, feed: null });
   });
   it('an older server (no new keys): exactly the old reading, no new fields', () => {
      const raw = { id: 'limit', price: 30, can_afford: true, need: 0, available: false, reason: 'month_full', gives: { limit_amount: 1 } };
      expect(readItem(raw)).toEqual({ id: 'limit', price: 30, canAfford: true, need: 0, available: false, reason: 'month_full', gives: 1 });
      expect(readBakery({ ok: true, earned: 1, to_spend: 1, items: [raw], limit: { now: 15 } })).not.toHaveProperty('earn');
   });
});

describe('the shelf for the owner (13 to spend, limit raises not live, fee discount off)', () => {
   it('three featured cards, in order, each "Coming soon", no Trade button; the fee and the lucky try explain themselves', async () => {
      const cards = shelfCards(await shelf('owner'), 'en');
      expect(cards.map((c) => [c.id, c.state, c.status, c.tradable])).toEqual([
         ['limit', 'soon', 'Coming soon', false],
         ['fee', 'soon', 'Coming soon', false],
         ['lucky', 'soon', 'Coming soon', false]
      ]);
      expect(cards[1].explain).toBe("Pay $1 less on your next loan's fee.");
      expect(cards[0].monthLine).toBeNull();
      // the gap shows next to "Coming soon" whenever they don't have enough yet
      expect(cards.map((c) => c.gap?.line ?? null)).toEqual(['You have 13 · need 17 more', 'You have 13 · need 12 more', null]);
   });
   it('before 20261201163000 is applied (no why from the server) the same account still reads "Not right now": the migration ships first', async () => {
      expect(shelfCards(await shelf('owner', 'old_server'), 'en').map((c) => c.status)).toEqual([
         'Not right now',
         'Not right now',
         'Not right now'
      ]);
   });
   it('a person who can never buy the +$1 / lucky try: those two are hidden (the fee stays)', async () => {
      expect(shelfCards(await shelf('never'), 'en').map((c) => c.id)).toEqual(['fee']);
   });
   it('month full: the +$1 and the lucky try say when; the fee can still be traded', async () => {
      const cards = shelfCards(await shelf('monthfull'), 'en');
      expect(cards.map((c) => [c.id, c.status, c.tradable])).toEqual([
         ['limit', "You've grown enough this month. Back on Dec 24", false],
         ['fee', null, true],
         ['lucky', "You've grown enough this month. Back on Dec 24", false]
      ]);
   });
   it('short: "You have 13 · need 17 more" next to the price', async () => {
      const cards = shelfCards({ ...(await shelf('owner', 'enough')), spend: 13, items: (await shelf('poor')).items }, 'en');
      expect(cards[0].gap?.line).toMatch(/^You have 13 · need \d+ more$/);
   });
});

describe('the page', () => {
   let host: HTMLDivElement;
   let root: ReturnType<typeof createRoot>;
   let log: string[];
   const flush = async () => {
      for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
   };
   const mount = async (...presets: string[]) => {
      log = [];
      const world = makeWorld(...presets);
      const api = createMockPandesalApi(world, { log });
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => {
         root.render(
            createElement(
               QueryClientProvider,
               { client },
               createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, createElement(BakeryView)))
            )
         );
      });
      await flush();
      return world;
   };
   const click = async (el: Element | null) => {
      await act(async () => {
         el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
   };
   const text = (sel: string) => host.querySelector(sel)?.textContent ?? null;
   beforeEach(() => {
      box.locale = 'en';
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });

   it('owner: the header line, "to spend" big on the basket, "earned" as a small line, every card says why, no button', async () => {
      await mount('owner');
      expect(text('[data-intro]')).toBe('Earn Pandesal, then trade it here.');
      expect(text('[data-spend]')).toBe('13');
      expect(text('[data-earned-line]')).toBe('14 earned in total · Moodeng grows with every one');
      expect(host.querySelector('[data-earned]')).toBeNull();
      expect([...host.querySelectorAll('[data-item]')].map((e) => e.getAttribute('data-item'))).toEqual(['limit', 'fee', 'lucky']);
      expect([...host.querySelectorAll('[data-note]')].map((e) => e.textContent)).toEqual(['Coming soon', 'Coming soon', 'Coming soon']);
      expect(host.querySelectorAll('[data-testid=bakery-get]')).toHaveLength(0);
      expect(host.textContent).not.toContain('Not right now');
      expect(host.textContent).not.toMatch(/games give luck/i);
      const games = host.querySelector('[data-testid=bakery-earn-games]');
      expect(games?.getAttribute('href')).toBe('/play');
      expect(games?.textContent).toContain('Fiesta games: up to 10 a day');
      expect(host.querySelector('[data-testid=bakery-earn-feed]')).toBeNull();
   });
   it('enough to trade: three purple "Trade" buttons; tapping a card asks first, then the happy moment', async () => {
      const w = await mount('enough');
      expect([...host.querySelectorAll('[data-testid=bakery-get]')].map((b) => [b.getAttribute('data-get'), b.textContent])).toEqual([
         ['limit', 'Trade'],
         ['fee', 'Trade'],
         ['lucky', 'Trade']
      ]);
      await click(host.querySelector('[data-item=limit]'));
      expect(text('[data-ask]')).toBe('Trade 30 Pandesal for +$1 on your limit?');
      expect(log.filter((f) => f === 'bakery_trade')).toHaveLength(0);
      const trade = host.querySelector('[data-testid=bakery-trade]');
      await click(trade);
      await click(trade);
      await act(async () => new Promise((r) => setTimeout(r, 400)));
      await flush();
      expect(log.filter((f) => f === 'bakery_trade')).toHaveLength(1);
      expect(w.limit).toBe(16);
      expect(text('[data-say]')).toBe('Yay! Your limit went up.');
   });
   it('the fee card: confirm question names the coupon; the result says it', async () => {
      await mount('enough');
      await click(host.querySelector('[data-get=fee]'));
      expect(text('[data-ask]')).toBe('Trade 25 Pandesal for −$1 on your next fee?');
      const trade = host.querySelector('[data-testid=bakery-trade]');
      await click(trade);
      await click(trade);
      await act(async () => new Promise((r) => setTimeout(r, 400)));
      await flush();
      expect(text('[data-say]')).toBe('$1 off your next fee.');
   });
   it('short: the gap and a bar, and a short card does nothing when tapped', async () => {
      await mount('poor');
      expect(text('[data-gap=limit] .gap-t')).toBe('You have 6 · need 24 more');
      expect((host.querySelector('[data-gap=limit] .gbar i') as HTMLElement).style.width).toBe('20%');
      await click(host.querySelector('[data-item=limit]'));
      expect(host.querySelector('[data-ask]')).toBeNull();
   });
   it('Filipino', async () => {
      box.locale = 'fil';
      await mount('owner');
      expect(text('[data-intro]')).toBe('Mag-ipon ng Pandesal, tapos i-trade dito.');
      expect(text('[data-note=fee]')).toBe('Malapit na');
   });
});

describe('switches off: the page is exactly origin/staging', () => {
   for (const preset of ['off', 'broken']) {
      it(`bakery ${preset}: the closed card, byte for byte`, async () => {
         box.locale = 'en';
         expect(await bakeryPageHtml(preset)).toBe(readFileSync(`src/test/fixtures/bakery-clarity/bakery-${preset}.html`, 'utf8'));
      });
   }
});
