import { act, createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import SpinPage from '@/app/spin/page';
import { CampaignLuckyCard } from '@/app/spin/SpinMoved';
import { type LuckyCampaign, readCampaignLucky, readSpinPageState } from '@/lib/campaignLucky';
import '@/test/showRaiseAmounts';
import { readSummary } from '@/views/pandesal/api';
import { shelfCards } from '@/views/pandesal/bakeryModel';
import { BAKERY_STRINGS } from '@/views/pandesal/strings';
import type { BakeryState } from '@/views/pandesal/types';

// One wheel, one meaning (spec 6s, 2026-11-30): Moo-Spin is retired for borrowers. /spin and /spin/CODE show a
// "This has moved" card with one purple button to Home (no wheel) unless the server says the visitor is on the team;
// a campaign link shows its question for ONE lucky try while that is on; Shark Chomp has no Moo-Spin card; the bakery
// has no Moo-Spin item and says kindly when a bought spin came back. Made-up data.

const access = vi.hoisted(() => ({ state: null as unknown }));
vi.mock('@/lib/campaignLucky', async (importOriginal) => ({
   ...(await importOriginal<typeof import('@/lib/campaignLucky')>()),
   getSpinPageState: () => Promise.resolve(access.state)
}));

const STORE = { getState: () => ({ auth: { user: null } }), subscribe: () => () => undefined, dispatch: () => undefined };
const BANNED = /cash ?prize|\bbets?\b|gambl|jackpot|cash ?back|win money|win ₱|win \$/i;
let root: Root | null = null;
let host: HTMLDivElement | null = null;
const mount = async (el: ReactElement, path = '/spin') => {
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
   await act(async () => {
      root!.render(
         createElement(
            Provider,
            { store: STORE } as never,
            createElement(
               QueryClientProvider,
               { client: new QueryClient() },
               createElement(
                  MemoryRouter,
                  { initialEntries: [path] },
                  createElement(
                     Routes,
                     null,
                     createElement(Route, { path: '/spin', element: el }),
                     createElement(Route, { path: '/spin/:code', element: el })
                  )
               )
            )
         )
      );
   });
   await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
   });
   return host;
};
afterEach(() => {
   act(() => root?.unmount());
   host?.remove();
   root = null;
   host = null;
   access.state = null;
});

const CAMPAIGN: LuckyCampaign = {
   code: 'PAYDAY',
   title: 'Payday tip',
   body: 'Before you spend, put some aside.',
   videoUrl: null,
   question: 'What do you do first?',
   options: ['Spend it all', 'Put some aside'],
   done: false
};

describe('/spin for a borrower: "This has moved"', () => {
   it('not on the team: the moved card, ONE purple button to Home, no wheel, no prize words', async () => {
      access.state = { team: false, campaign: null };
      const el = await mount(createElement(SpinPage));
      expect(el.textContent).toContain('This has moved');
      const links = el.querySelectorAll('a');
      expect(links.length).toBe(1);
      expect(links[0].getAttribute('href')).toBe('/dashboard');
      expect(el.querySelector('[aria-label="Prize wheel"]')).toBeNull();
      expect(el.textContent).not.toMatch(/Moo-Spin|prize|₱|food|voucher/i);
      expect(el.textContent).not.toMatch(BANNED);
   });
   it('signed out / any failure (the read gives the default): the moved card', async () => {
      access.state = readSpinPageState(null);
      const el = await mount(createElement(SpinPage), '/spin/PAYDAY');
      expect(el.textContent).toContain('This has moved');
      expect(el.querySelector('[data-testid="campaign-lucky"]')).toBeNull();
   });
   it('on the team: the wheel page as before (team mode keeps working)', async () => {
      access.state = { team: true, campaign: null };
      const el = await mount(createElement(SpinPage));
      expect(el.textContent).not.toContain('This has moved');
      expect(el.textContent).toContain('Moo-Spin');
   });
   it('a campaign link with the lucky try on: the post and its question above the moved card', async () => {
      access.state = { team: false, campaign: CAMPAIGN };
      const el = await mount(createElement(SpinPage), '/spin/payday');
      expect(el.querySelector('[data-testid="campaign-lucky"]')?.textContent).toContain('What do you do first?');
      expect(el.textContent).toContain('This has moved');
      expect(el.textContent).not.toMatch(BANNED);
   });
});

describe('campaign lucky try card', () => {
   it('the right answer: one try, its result in the lucky try’s own words; a wrong one says so kindly', async () => {
      const calls: (number | null)[] = [];
      const take = async (_code: string, answer: number | null) => {
         calls.push(answer);
         return answer === 1
            ? ({ ok: true, already: false, lucky: { won: true, luck: 2, banked: false, claim: true, amount: 1 } } as never)
            : ({ ok: false, reason: 'wrong_answer' } as never);
      };
      const el = await mount(createElement(CampaignLuckyCard, { campaign: CAMPAIGN, take }));
      const buttons = () => Array.from(el.querySelectorAll('button'));
      await act(async () => buttons()[0].click());
      expect(el.textContent).toContain('Not quite. Read it once more and try again.');
      await act(async () => buttons()[1].click());
      expect(calls).toEqual([0, 1]);
      expect(el.querySelector('[data-testid="campaign-lucky-result"]')?.textContent).toBe('🍀 You won! +$1 is waiting. Claim it on Home');
      expect(el.querySelectorAll('button').length).toBe(0);
   });
   it('already played (done): shows the stored result, no question', () => {
      const html = renderToStaticMarkup(
         createElement(
            MemoryRouter,
            null,
            createElement(CampaignLuckyCard, {
               campaign: { ...CAMPAIGN, done: true, lucky: { won: false, luck: 1, notches: 2, notchesFor: 5 } as never }
            })
         )
      );
      // An old stored result with the bar to a sure +$1: the bar is gone since 2026-12-06.
      expect(html).toContain('No win today. Try again tomorrow');
      expect(html).not.toContain('for sure');
      expect(html).not.toContain('What do you do first?');
   });
   it('reads the server answers; refusals keep only the server’s reason', () => {
      expect(
         readSpinPageState({
            ok: true,
            team: false,
            campaign: { code: 'PAYDAY', title: 'T', options: ['a'], done: false, answer_index: 1 }
         }).campaign
      ).toEqual({
         code: 'PAYDAY',
         title: 'T',
         body: null,
         videoUrl: null,
         question: null,
         options: ['a'],
         done: false
      });
      expect(readCampaignLucky({ ok: false, reason: 'not_now' })).toEqual({ ok: false, reason: 'not_now' });
      expect(readCampaignLucky({ ok: false, reason: 'weird' })).toEqual({ ok: false, reason: 'error' });
   });
});

describe('no borrower link to /spin', () => {
   it('Shark Chomp no longer shows the Moo-Spin card (level 3 gives the lucky try)', () => {
      const src = readFileSync('src/app/chomp/page.tsx', 'utf8');
      expect(src).not.toMatch(/<MooSpinCard\b/);
   });
   it('the bakery: no Moo-Spin item even if an older server still lists it; no /spin link', () => {
      const shelf = {
         earned: 0,
         spend: 100,
         items: ['limit', 'spin', 'lucky', 'fee'].map((id) => ({
            id,
            price: 10,
            canAfford: true,
            need: 0,
            available: true,
            reason: null,
            gives: 1
         }))
      } as unknown as BakeryState;
      expect(shelfCards(shelf, 'en').map((v) => v.id)).toEqual(['limit', 'fee', 'lucky']);
      expect(readFileSync('src/views/pandesal/BakeryPage.tsx', 'utf8')).not.toContain('to="/spin"');
   });
   it('the bakery says kindly that a bought spin came back (my_pandesal().notice)', () => {
      const s = readSummary({
         ok: true,
         earned: 30,
         to_spend: 45,
         claims: [],
         rewards_mode: 'pandesal',
         vouchers_left: [],
         on: { spend: true, bakery: true, caps: false, games: false, hub: false },
         notice: { kind: 'moo_spin_refund', amount: 15 }
      });
      expect(s?.notice).toEqual({ kind: 'moo_spin_refund', amount: 15 });
      expect(readSummary({ ok: true, earned: 1, claims: [], on: {}, notice: { kind: 'other', amount: 3 } })?.notice).toBeUndefined();
      expect(BAKERY_STRINGS.spinBack.en.replace('{n}', '15')).toBe(
         'We closed the Moo-Spin, so the 15 Pandesal you paid for your spin is back in your basket. Thank you!'
      );
      expect(readFileSync('src/views/pandesal/BakeryPage.tsx', 'utf8')).toContain("bt(lang, 'spinBack', { n: spinBack })");
   });
});
