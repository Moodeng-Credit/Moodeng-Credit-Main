import { createElement } from 'react';

import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AtTopCardV2 from '@/views/dashboard-v2/components/AtTopCardV2';
import { parseLimitClaims } from '@/views/dashboard-v2/limitSpinDisplay';

// Integration of cards v2 with the release (2026-11-30): the at-the-top card's Boosts bar reads the
// borrower's own saved +$1s from public.my_limit_claims().banked; when that card shows, the separate
// "Show your income" card does not (one ask, not two). Made-up numbers.

const claims = vi.hoisted(() => ({
   value: { total: 0, sureWaiting: false, banked: 0 } as { total: number; sureWaiting: boolean; banked?: number }
}));
vi.mock('@/hooks/useLimitClaims', () => ({
   useLimitClaims: () => ({ claims: claims.value, known: true }),
   useClaimLimitIncrease: () => ({ isPending: false, isError: false, mutate: () => undefined })
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => () => undefined }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => true }));

beforeEach(() => vi.stubEnv('VITE_CARDS_V2', 'true'));
afterEach(() => vi.unstubAllEnvs());

describe('my_limit_claims().banked', () => {
   it('is read as a whole number 0–20, also when nothing waits to be claimed; anything else is 0', () => {
      expect(parseLimitClaims({ total: 0, items: [], banked: 3 }).banked).toBe(3);
      expect(parseLimitClaims({ total: 2, items: [], banked: 25 })).toMatchObject({ total: 2, banked: 20 });
      for (const bad of [-1, 1.5, '3', null, true, undefined]) expect(parseLimitClaims({ total: 0, banked: bad }).banked ?? 0).toBe(0);
      expect(parseLimitClaims(null)).toEqual({ total: 0, sureWaiting: false });
   });
});

describe('the at-the-top card (cards v2)', () => {
   it('shows the Boosts bar from the server’s banked count, and hides it at 0', () => {
      claims.value = { total: 0, sureWaiting: false, banked: 2 };
      const withBoosts = renderToStaticMarkup(createElement(AtTopCardV2, { limit: 25, variant: 'flag', locale: 'en' }));
      claims.value = { total: 0, sureWaiting: false, banked: 0 };
      const none = renderToStaticMarkup(createElement(AtTopCardV2, { limit: 25, variant: 'flag', locale: 'en' }));
      expect(withBoosts).not.toEqual(none);
      expect(withBoosts.length).toBeGreaterThan(none.length);
      // a given number (previews) wins over the server's
      const given = renderToStaticMarkup(createElement(AtTopCardV2, { limit: 25, variant: 'flag', locale: 'en', banked: 2 }));
      expect(given).toEqual(withBoosts);
   });
   it('the dashboard does not show "Show your income" next to it', () => {
      const src = readFileSync('src/views/dashboard-v2/DashboardV2.tsx', 'utf8');
      expect(src).toMatch(/const cardsV2 = useCardsV2Enabled\(\);/);
      expect(src).toMatch(/isReal && userId && !\(cardsV2 && atCeiling\) \? \(\s*<ShowIncomeCard/);
      expect(src).toMatch(/cardsV2 && atCeiling \? \(\s*<AtTopCardV2/);
   });
});

describe("the v2 spin card keeps the other branches' hooks", () => {
   it('the cap hand-off (tansan) and the "While you wait" hand-off (Pandesal hub) are in it, as in the first-look wheel', () => {
      const card = readFileSync('src/components/cards2/SpinCard.tsx', 'utf8');
      const wheel = readFileSync('src/views/dashboard-v2/components/LimitSpinWheel.tsx', 'utf8');
      for (const src of [card, wheel]) {
         expect(src).toContain("import CapHandoff from '@/views/tansan/CapHandoffLazy';");
         expect(src).toMatch(/<CapHandoff where="spin" lost=\{isLost\} \/>/);
         expect(src).toMatch(/<LostSpinHandoff\s+active=\{isLost\}/);
      }
   });
});
