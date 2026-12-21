import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CARDS2_BANNED, CARDS2_COPY } from '@/components/cards2/copy';
import { isCardsV2Enabled } from '@/components/cards2/flag';
import { FeeDiscountLine } from '@/components/feeDiscount/FeeDiscountLine';

import { useCardSwitchesLoader } from '@/hooks/useCardSwitches';

import { CARD_SWITCHES_OFF, getCardSwitches, parseCardSwitches, readCachedCardSwitches, setCardSwitches } from '@/lib/cardSwitches';
import { isWhichLoanCardEnabled, whichLoanView } from '@/lib/whichLoan';
import { getLostSpinView } from '@/views/dashboard-v2/limitSpinDisplay';
import WhichLoanCard from '@/views/dashboard/components/WhichLoanCard';

// Runtime card switches (20261201233000_card_switches): cards_v2 / which_loan_card read once per person, off by
// default, the build flags still force them on, and a component re-renders when the answer lands. Made-up ids.

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: (...args: unknown[]) => rpc(...args) }),
   isSupabaseBrowserConfigured: () => true
}));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
   setCardSwitches(CARD_SWITCHES_OFF);
   rpc.mockReset();
   window.localStorage.clear();
   container = document.createElement('div');
   document.body.appendChild(container);
});
afterEach(() => {
   act(() => root?.unmount());
   root = null;
   container.remove();
   vi.unstubAllEnvs();
   setCardSwitches(CARD_SWITCHES_OFF);
});

describe('the server answer', () => {
   it('only a literal true turns a switch on', () => {
      expect(parseCardSwitches(null)).toEqual(CARD_SWITCHES_OFF);
      expect(parseCardSwitches('on')).toEqual(CARD_SWITCHES_OFF);
      expect(parseCardSwitches({ cards_v2: 'true', which_loan_card: 1 })).toEqual(CARD_SWITCHES_OFF);
      expect(parseCardSwitches({ cards_v2: true })).toEqual({ cardsV2: true, whichLoanCard: false, raiseAmountHidden: true });
      expect(parseCardSwitches({ cards_v2: false, which_loan_card: true })).toEqual({ cardsV2: false, whichLoanCard: true, raiseAmountHidden: true });
   });
});

describe('the flag readers', () => {
   it('off by default', () => {
      expect(isCardsV2Enabled()).toBe(false);
      expect(isWhichLoanCardEnabled()).toBe(false);
   });
   it('each switch turns on only its own cards', () => {
      setCardSwitches({ cardsV2: true, whichLoanCard: false, raiseAmountHidden: false });
      expect(isCardsV2Enabled()).toBe(true);
      expect(isWhichLoanCardEnabled()).toBe(false);
      setCardSwitches({ cardsV2: false, whichLoanCard: true, raiseAmountHidden: false });
      expect(isCardsV2Enabled()).toBe(false);
      expect(isWhichLoanCardEnabled()).toBe(true);
   });
   it('the build flags still force them on (env "true" only)', () => {
      vi.stubEnv('VITE_CARDS_V2', 'true');
      vi.stubEnv('VITE_WHICH_LOAN_CARD_ENABLED', 'true');
      expect(isCardsV2Enabled()).toBe(true);
      expect(isWhichLoanCardEnabled()).toBe(true);
      vi.stubEnv('VITE_CARDS_V2', 'false');
      vi.stubEnv('VITE_WHICH_LOAN_CARD_ENABLED', '1');
      expect(isCardsV2Enabled()).toBe(false);
      expect(isWhichLoanCardEnabled()).toBe(false);
   });
});

describe('a mounted card follows the switch', () => {
   it('the fee line becomes F1 when the answer lands, and back to today’s markup when it goes off', async () => {
      const props = { amount: 20, total: 22, discount: 1 };
      const today = renderToStaticMarkup(createElement(FeeDiscountLine, props));
      await act(async () => {
         root = createRoot(container);
         root.render(createElement(FeeDiscountLine, props));
      });
      expect(today).toContain('data-testid="fee-discount-line"');
      expect(today).not.toContain('class="c2');
      const mounted = container.innerHTML;
      act(() => setCardSwitches({ cardsV2: true, whichLoanCard: false, raiseAmountHidden: false }));
      expect(container.querySelector('.c2 [data-testid="fee-discount-line"]')).not.toBeNull();
      act(() => setCardSwitches(CARD_SWITCHES_OFF));
      expect(container.innerHTML).toBe(mounted);
   });
   it('the which-loan card keeps its handles in both looks', async () => {
      const view = whichLoanView({ amount: 20, full: 'grow' }, 'en');
      await act(async () => {
         root = createRoot(container);
         root.render(createElement(WhichLoanCard, { view, onChoose: () => undefined }));
      });
      const before = container.innerHTML;
      act(() => setCardSwitches({ cardsV2: true, whichLoanCard: true, raiseAmountHidden: false }));
      expect(container.innerHTML).not.toBe(before);
      expect(container.textContent).toContain('Which loan do you want?');
   });
});

function Loader({ userId }: { userId: string | null }) {
   useCardSwitchesLoader(userId);
   return null;
}

describe('the loader (App.tsx)', () => {
   const mount = async (client: QueryClient, userId: string | null) => {
      await act(async () => {
         root ??= createRoot(container);
         root.render(createElement(QueryClientProvider, { client }, createElement(Loader, { userId })));
      });
      // let the query settle (its notify runs on a timer)
      for (let i = 0; i < 3; i += 1) {
         await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
         });
      }
   };

   it('asks card_switches once for a signed-in person and fills the store; signing out turns it off', async () => {
      rpc.mockResolvedValue({ data: { cards_v2: true, which_loan_card: false }, error: null });
      const client = new QueryClient();
      await mount(client, 'user-a');
      expect(rpc).toHaveBeenCalledWith('card_switches');
      expect(getCardSwitches()).toEqual({ cardsV2: true, whichLoanCard: false, raiseAmountHidden: true });
      expect(readCachedCardSwitches('user-a')).toEqual({ cardsV2: true, whichLoanCard: false, raiseAmountHidden: true });
      await mount(client, null);
      expect(getCardSwitches()).toEqual(CARD_SWITCHES_OFF);
   });
   it('an error is off', async () => {
      rpc.mockResolvedValue({ data: null, error: { message: 'function does not exist' } });
      await mount(new QueryClient(), 'user-b');
      expect(getCardSwitches()).toEqual(CARD_SWITCHES_OFF);
   });
   it('the raise amounts: hidden until the server says a literal false, and that is kept for the next visit', async () => {
      expect(getCardSwitches().raiseAmountHidden).toBe(true);
      rpc.mockResolvedValueOnce({ data: { cards_v2: false, which_loan_card: false, raise_amount_hidden: false }, error: null });
      await mount(new QueryClient(), 'user-d');
      expect(getCardSwitches().raiseAmountHidden).toBe(false);
      expect(readCachedCardSwitches('user-d').raiseAmountHidden).toBe(false);
      // an answer kept from before this switch existed: hidden
      window.localStorage.setItem('moodeng.cardSwitches.user-e', JSON.stringify({ cards_v2: true, which_loan_card: true }));
      expect(readCachedCardSwitches('user-e').raiseAmountHidden).toBe(true);
   });
   it('nobody signed in: no request, off', async () => {
      await mount(new QueryClient(), null);
      expect(rpc).not.toHaveBeenCalled();
      expect(getCardSwitches()).toEqual(CARD_SWITCHES_OFF);
   });
   it('another person signing in does not keep the first person’s answer', async () => {
      rpc.mockResolvedValueOnce({ data: { cards_v2: true, which_loan_card: true }, error: null });
      rpc.mockResolvedValueOnce({ data: { cards_v2: false, which_loan_card: false }, error: null });
      const client = new QueryClient();
      await mount(client, 'user-a');
      expect(getCardSwitches().cardsV2).toBe(true);
      await mount(client, 'user-c');
      expect(getCardSwitches()).toEqual(CARD_SWITCHES_OFF);
   });
});

describe('cards v2 words (EN + FIL, every string and alt text)', () => {
   const SAMPLE = [2, 10];
   const all = (lang: 'en' | 'fil') =>
      Object.entries(CARDS2_COPY[lang]).map(([key, value]) => [
         key,
         typeof value === 'function' ? (value as (...a: number[]) => string)(...SAMPLE) : value
      ]);
   for (const lang of ['en', 'fil'] as const) {
      it(`${lang}: nothing a borrower must never read`, () => {
         for (const [key, words] of all(lang)) for (const banned of CARDS2_BANNED) expect(words, `${key}: ${words}`).not.toMatch(banned);
         for (const full of ['grow', 'spin', 'top'] as const) {
            const view = JSON.stringify(whichLoanView({ amount: 20, full }, lang));
            for (const banned of CARDS2_BANNED) expect(view).not.toMatch(banned);
         }
         const lost = JSON.stringify(getLostSpinView({ locale: lang }));
         for (const banned of CARDS2_BANNED) expect(lost).not.toMatch(banned);
      });
   }
   it('the list catches what it should', () => {
      const caught = (s: string) => CARDS2_BANNED.some((re) => re.test(s));
      for (const s of [
         'your wallet',
         'Tier 2',
         'credit score',
         'rejected',
         'place a bet',
         'gambling',
         'JACKPOT',
         'cashback',
         'win money',
         'cash prize',
         'a voucher',
         'OLA',
         'no OLAs'
      ])
         expect(caught(s), s).toBe(true);
      for (const s of ['No illegal OLAs, no 5-6.', 'Hindi illegal OLA, walang 5-6.', 'better', 'Earn a bonus', 'Your limit grew.'])
         expect(caught(s), s).toBe(false);
   });
});
