import { createElement, type ReactElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { CARDS2_COPY } from '@/components/cards2/copy';
import EarnCard from '@/components/cards2/EarnCard';

import AffiliateDashboardPage from '@/app/affiliate/page';
import { RepayStreakCelebration } from '@/views/dashboard-v2/components/RepayStreak';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import { AffiliateUnlockedCard } from '@/views/referral/AffiliateUnlockedCard';
import HowToInvite from '@/views/referral/sharkFighter/HowToInvite';
import ShareFightSheet from '@/views/referral/sharkFighter/ShareFightSheet';
import { SharkFighterCard, SharkFighterRow, StampGrid } from '@/views/referral/sharkFighter/SharkFighterStamps';

// Both new switches OFF (invite_reward = cash, share_wins = off): every screen this branch touches renders
// byte-for-byte what origin/staging rendered. The fixtures were captured from the untouched tree
// (CAPTURE=1 vitest run src/test/inviteShareOff.test.ts, before any edit) and must never be re-captured.
// One exception: the three affiliate-page fixtures were captured again on 2026-12-25, when the page stopped showing people
// (totals and "Friend 3" instead of names, 20261226040000). On 2026-12-28 only those words were edited by hand, to a
// transaction ID (20261228020000). Same rule from there on.

vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));

const FIX = 'src/test/fixtures/invite-share-off/';
const CAPTURE = process.env.CAPTURE === '1';
const noop = () => undefined;

const store = configureStore({ reducer: { auth: () => ({ user: { id: '', userRole: 'borrower' } }) } });

const html = (el: ReactElement, path = '/') => {
   const api = createMockPandesalApi(makeWorld('off'));
   return renderToStaticMarkup(
      createElement(
         Provider,
         { store },
         createElement(
            QueryClientProvider,
            { client: new QueryClient() },
            createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, { initialEntries: [path] }, el))
         )
      )
   );
};

const check = (name: string, markup: string) => {
   if (CAPTURE) {
      mkdirSync(FIX, { recursive: true });
      writeFileSync(FIX + name, markup);
      return;
   }
   expect(markup).toBe(readFileSync(FIX + name, 'utf8'));
};

const CASES: Array<[string, () => ReactElement, string?]> = [
   ['stamp-grid.html', () => createElement(StampGrid, { stamps: 3, every: 10, bonusUsd: 20 })],
   [
      'shark-card.html',
      () => createElement(SharkFighterCard, { stamps: 3, every: 10, rewardUsd: 2, bonusUsd: 20, bonusesEarned: 0, unlocked: true })
   ],
   [
      'shark-card-full.html',
      () => createElement(SharkFighterCard, { stamps: 10, every: 10, rewardUsd: 2, bonusUsd: 20, bonusesEarned: 1, unlocked: true })
   ],
   [
      'shark-card-locked.html',
      () => createElement(SharkFighterCard, { stamps: 0, every: 10, rewardUsd: 2, bonusUsd: 20, bonusesEarned: 0, unlocked: false })
   ],
   [
      'how-to-invite.html',
      () =>
         createElement(HowToInvite, {
            code: 'MARIAC12345',
            link: 'https://moodeng.app/r/MARIAC12345',
            rewardUsd: 2,
            onShare: noop,
            onCopy: noop
         })
   ],
   ['affiliate-unlocked-card.html', () => createElement(AffiliateUnlockedCard, { isPreview: true })],
   [
      'earn-card.html',
      () =>
         createElement(EarnCard, {
            copy: CARDS2_COPY.en,
            rewardUsd: 2,
            bonusEvery: 10,
            bonusUsd: 20,
            stamps: 3,
            link: 'https://moodeng.app/r/MARIAC12345',
            onShare: async () => 'failed' as const,
            initialStep: 3
         })
   ],
   [
      'earn-card-fil.html',
      () =>
         createElement(EarnCard, {
            copy: CARDS2_COPY.fil,
            rewardUsd: 2,
            bonusEvery: 10,
            bonusUsd: 20,
            stamps: 3,
            link: 'https://moodeng.app/r/MARIAC12345',
            onShare: async () => 'failed' as const,
            initialStep: 3
         })
   ],
   ['share-fight-sheet.html', () => createElement(ShareFightSheet, { streak: 3, caption: 'caption', onClose: noop })],
   ['repay-streak-celebration.html', () => createElement(RepayStreakCelebration, { isPreview: true })],
   ['affiliate-page-personal.html', () => createElement(AffiliateDashboardPage, { sample: true }), '/affiliate-preview'],
   ['affiliate-page-locked.html', () => createElement(AffiliateDashboardPage, { sample: true }), '/affiliate-preview?locked=1'],
   ['affiliate-page-belle.html', () => createElement(AffiliateDashboardPage, { sample: true }), '/affiliate-preview?as=belle']
];

describe('invite_reward = cash and share_wins = off: the screens are exactly origin/staging', () => {
   // A fixed clock (paydays and "N days ago" lines on the sample pages).
   beforeAll(() => {
      vi.useFakeTimers({ now: new Date('2026-11-30T12:00:00Z'), toFake: ['Date'] });
   });
   afterAll(() => {
      vi.useRealTimers();
   });
   for (const [name, make, path] of CASES) {
      it(name, () => check(name, html(make(), path)));
   }
   // The dashboard's strip became a row of the home's More card (2026-12-22): the same words and stamps.
   it('the home row: stamps so far, dollars per friend, a lock until the first repayment', () => {
      const row = (stamps: number, unlocked: boolean) =>
         html(createElement(SharkFighterRow, { stamps, every: 10, rewardUsd: 2, bonusUsd: 20, unlocked, onOpen: noop }));
      expect(row(3, true)).toContain('3 of 10 · $2 each');
      expect(row(3, true)).toContain('aria-label="Shark Fighter Card: 3 of 10 friends. $2 per friend who repays on time."');
      expect(row(3, true).match(/w-5 min-w-0 rounded-full object-cover/g)).toHaveLength(3);
      expect(row(3, true)).toContain('title="+$20"');
      expect(row(0, false)).toContain('Repay first to start 🔒');
      expect(row(0, false)).not.toContain('$2 each');
   });
});
