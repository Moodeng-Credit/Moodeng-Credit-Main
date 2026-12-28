import { act, createElement, type ReactElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { CARDS2_COPY } from '@/components/cards2/copy';
import EarnCard from '@/components/cards2/EarnCard';

import AffiliateDashboardPage from '@/app/affiliate/page';
import { EMPTY_INTEREST_REFUNDS, parseMyInterestRefunds } from '@/lib/friendReferrals';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { rewardSay } from '@/views/pandesal/bakeryModel';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import InvitePandesalClaim from '@/views/referral/InvitePandesalClaim';
import InvitePerkText from '@/views/referral/InvitePerkText';
import { INVITE_STRINGS, inviteText, pandesalInviteOf, rowPandesalAmount } from '@/views/referral/inviteRewardCopy';
import HowToInvite from '@/views/referral/sharkFighter/HowToInvite';
import { SharkFighterCard, SharkFighterRow } from '@/views/referral/sharkFighter/SharkFighterStamps';

// invite_reward = pandesal (20261201120000): the personal-code reward reads in Pandesal everywhere, never as money;
// partner codes and money already owed stay money. Cash mode = untouched (src/test/inviteShareOff.test.ts).

const box = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: box.locale }) }));

const PDL = { perFriend: 30, bonus: 150 };
const MONEY = /\$|₱|usdc|\bcash\b|wallet/i;
const GAMBLING = /\b(bet|gamble|jackpot|cashback|win money)\b/i;

const store = configureStore({ reducer: { auth: () => ({ user: { id: '', userRole: 'borrower' } }) } });
const html = (el: ReactElement, path = '/') =>
   renderToStaticMarkup(
      createElement(
         Provider,
         { store },
         createElement(
            QueryClientProvider,
            { client: new QueryClient() },
            createElement(
               PandesalApiProvider,
               { api: createMockPandesalApi(makeWorld('off')) },
               createElement(MemoryRouter, { initialEntries: [path] }, el)
            )
         )
      )
   );
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('the words', () => {
   it('both languages, same placeholders, no money or gambling word, the native-check note', () => {
      const ph = (s: string) => (s.match(/\{[a-z]\}/g) ?? []).sort().join();
      for (const [key, v] of Object.entries(INVITE_STRINGS)) {
         expect(v.en.trim(), key).not.toBe('');
         expect(v.fil.trim(), key).not.toBe('');
         expect(ph(v.fil), key).toBe(ph(v.en));
         for (const s of [v.en, v.fil]) {
            expect(MONEY.test(s), `${key}: ${s}`).toBe(false);
            expect(GAMBLING.test(s), `${key}: ${s}`).toBe(false);
         }
      }
      expect(readFileSync('src/views/referral/inviteRewardCopy.ts', 'utf8')).toMatch(/NATIVE CHECK NEEDED/);
      for (const lang of ['en', 'fil'] as const) {
         for (const k of ['youGetPdl', 'perFriendPdl'] as const) expect(MONEY.test(CARDS2_COPY[lang][k](30))).toBe(false);
         expect(MONEY.test(CARDS2_COPY[lang].fullCardPdl(10, 150))).toBe(false);
      }
   });
   it('fills the numbers', () => {
      expect(inviteText('en', 'perFriendLine', { n: 30 })).toBe('30 Pandesal per friend who pays on time');
      expect(inviteText('fil', 'cardToGo', { t: 7, b: 150 })).toBe('7 pa → +150 Pandesal bonus 🎁');
   });
});

describe('the server answer', () => {
   it('cash (no new keys) parses as cash; Pandesal mode parses its keys', () => {
      const cash = parseMyInterestRefunds({ stamps: 3, rewardUsd: 2, bonusUsd: 20, bonusEvery: 10 });
      expect(cash.inviteReward).toBe('cash');
      expect(pandesalInviteOf(cash)).toBeNull();
      const pdl = parseMyInterestRefunds({
         stamps: 11,
         inviteReward: 'pandesal',
         rewardPandesal: 30,
         bonusPandesal: 150,
         pandesalWaiting: [
            { id: 'a', kind: 'invite_friend', amount: 30 },
            { id: 'b', kind: 'invite_card', amount: 150 },
            { id: 'c', kind: 'streak_3', amount: 15 },
            { kind: 'invite_friend', amount: 30 }
         ]
      });
      expect(pandesalInviteOf(pdl)).toEqual(PDL);
      expect(pdl.pandesalWaiting.map((w) => w.id)).toEqual(['a', 'b']);
   });
   it('which /affiliate rows read Pandesal', () => {
      const base = { personal: true, claimed: false, pandesal: undefined, payout_status: null } as const;
      expect(rowPandesalAmount(base, PDL)).toBe(30);
      expect(rowPandesalAmount(base, null)).toBeNull(); // cash mode
      expect(rowPandesalAmount({ ...base, claimed: true }, PDL)).toBeNull(); // added by hand: tracked, no reward
      expect(rowPandesalAmount({ ...base, personal: false }, PDL)).toBeNull(); // partner code
      expect(rowPandesalAmount({ ...base, payout_status: 'unpaid' }, PDL)).toBeNull(); // money already owed
      expect(rowPandesalAmount({ ...base, pandesal: 30 }, null)).toBe(30); // rewarded in Pandesal, switch back on cash
   });
   it('the bakery names the two new rewards', () => {
      expect(rewardSay({ id: 'x', kind: 'invite_friend', amount: 30 }, 'en')).toBe('A friend you invited paid on time!');
      expect(rewardSay({ id: 'x', kind: 'invite_card', amount: 150 }, 'fil')).toBe('Puno na ang Shark Fighter Card mo!');
   });
});

describe('Pandesal mode on every invite screen', () => {
   it('Shark Fighter Card: Pandesal, no dollar; the claim slot shows', () => {
      const markup = html(
         createElement(SharkFighterCard, {
            stamps: 3,
            every: 10,
            rewardUsd: 2,
            bonusUsd: 20,
            bonusesEarned: 0,
            unlocked: true,
            pandesal: PDL,
            claim: createElement('b', { id: 'claim-slot' }, 'claim')
         })
      );
      expect(text(markup)).toContain('30 Pandesal per friend who pays on time');
      expect(text(markup)).toContain('3 of 10 friends · 90 Pandesal earned');
      expect(text(markup)).toContain('7 more → +150 Pandesal bonus 🎁');
      expect(markup).toContain('id="claim-slot"');
      expect(text(markup)).not.toMatch(/\$/);
   });
   it('home row, how to invite, earn card: Pandesal, no dollar', () => {
      const strip = html(
         createElement(SharkFighterRow, {
            stamps: 3,
            every: 10,
            rewardUsd: 2,
            bonusUsd: 20,
            unlocked: true,
            onOpen: () => undefined,
            pandesal: PDL
         })
      );
      expect(strip).toContain('3 of 10 · 30 Pandesal each');
      expect(strip).not.toMatch(/\$/);
      const how = html(
         createElement(HowToInvite, {
            code: 'C',
            link: 'https://moodeng.app/r/C',
            rewardUsd: 2,
            onShare: () => undefined,
            onCopy: () => undefined,
            pandesal: PDL
         })
      );
      expect(text(how)).toContain('You get a stamp + 30 Pandesal 🎉');
      expect(text(how)).not.toMatch(/\$\d/);
      const earn = html(
         createElement(EarnCard, {
            copy: CARDS2_COPY.en,
            rewardUsd: 2,
            bonusEvery: 10,
            bonusUsd: 20,
            stamps: 3,
            link: 'https://moodeng.app/r/C',
            onShare: async () => 'failed' as const,
            initialStep: 3,
            pandesal: PDL
         })
      );
      expect(text(earn)).toContain('You get a stamp and 30 Pandesal.');
      expect(text(earn)).toContain('10 stamps = +150 Pandesal more.');
      expect(text(earn)).not.toMatch(/\$/);
   });
   it('/affiliate (personal code, ?pandesal=1): hero, ticket, friends say Pandesal, no dollar', () => {
      vi.useFakeTimers({ now: new Date('2026-11-30T12:00:00Z'), toFake: ['Date'] });
      const page = text(html(createElement(AffiliateDashboardPage, { sample: true }), '/affiliate-preview?pandesal=1'));
      vi.useRealTimers();
      expect(page).toContain('EARN 30 PANDESAL');
      expect(page).toContain('Pandesal per friend who pays on time');
      expect(page).toContain('Claim 30 Pandesal');
      expect(page).toContain('Pandesal earned');
      expect(page).toContain('ID 8B41D703 30 Pandesal');
      expect(page).not.toMatch(/\$\d/);
   });
   it('/affiliate for a partner code is unchanged by the switch (no Pandesal anywhere)', () => {
      vi.useFakeTimers({ now: new Date('2026-11-30T12:00:00Z'), toFake: ['Date'] });
      const markup = html(createElement(AffiliateDashboardPage, { sample: true }), '/affiliate-preview?as=belle&pandesal=1');
      vi.useRealTimers();
      expect(markup).not.toContain('Pandesal');
      expect(markup).toBe(readFileSync('src/test/fixtures/invite-share-off/affiliate-page-belle.html', 'utf8'));
   });
   it('approval checklist line: cash = the old words exactly; Pandesal mode reads Pandesal', () => {
      expect(html(createElement('span', null, createElement(InvitePerkText)))).toBe(
         '<span><b class="text-[#6b55f7]">$2 cash</b> for every friend who repays on time</span>'
      );
      expect(EMPTY_INTEREST_REFUNDS.inviteReward).toBe('cash');
   });
});

describe('Claim N Pandesal', () => {
   let host: HTMLDivElement;
   let root: ReturnType<typeof createRoot>;
   beforeAll(() => {
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
   });
   afterAll(() => {
      act(() => root.unmount());
      host.remove();
   });
   it('claims every waiting invite reward once, then says so', async () => {
      const api = createMockPandesalApi(makeWorld('base'));
      const calls: string[] = [];
      api.claimPandesal = async (id) => {
         calls.push(id);
         return { ok: true, claimed: id === 'b' ? 150 : 30, already: false, earned: 0, spend: 0 };
      };
      await act(async () => {
         root.render(
            createElement(
               QueryClientProvider,
               { client: new QueryClient() },
               createElement(
                  PandesalApiProvider,
                  { api },
                  createElement(InvitePandesalClaim, {
                     waiting: [
                        { id: 'a', kind: 'invite_friend', amount: 30 },
                        { id: 'b', kind: 'invite_card', amount: 150 }
                     ]
                  })
               )
            )
         );
      });
      const button = host.querySelector('[data-testid=invite-pandesal-claim]');
      expect(button?.textContent).toBe('Claim 180 Pandesal');
      await act(async () => {
         button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
         button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
      expect(calls).toEqual(['a', 'b']);
      expect(host.querySelector('[data-testid=invite-pandesal-claimed]')?.textContent).toBe('+180 Pandesal is yours 🥖');
   });
});
