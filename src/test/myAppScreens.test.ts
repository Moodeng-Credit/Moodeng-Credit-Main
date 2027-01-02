// The real Repay and Cash out pages (their previews: nothing is sent), with the last-used app known and not known.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import posthog from 'posthog-js';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useMyApp } from '@/hooks/useMyApp';

import { MONEY_HISTORY_OFF } from '@/lib/moneyHistory';
import { myAppKey, readMyApps } from '@/lib/myApp';
import { store } from '@/store/store';
import Repay from '@/views/repay/Repay';
import Withdraw from '@/views/withdraw/Withdraw';

vi.mock('wagmi', async (original) => ({
   ...(await original<object>()),
   useAccount: () => ({}),
   useConnect: () => ({ status: 'idle' }),
   useSwitchChain: () => ({ switchChainAsync: vi.fn() }),
   useReadContract: () => ({ data: undefined, refetch: vi.fn() }),
   useReadContracts: () => ({ data: undefined, refetch: vi.fn() }),
   useWaitForTransactionReceipt: () => ({}),
   useWatchContractEvent: () => undefined
}));
vi.mock('@/i18n/LocalizationProvider', async (original) => ({
   ...(await original<object>()),
   useLocalization: () => ({ locale: 'en', t: (key: string) => key, chooseLocale: vi.fn() })
}));
vi.mock('@/hooks/useWallet', () => ({
   default: () => ({ payUsdc: vi.fn() }),
   useActivePaymentMethod: () => 'openfort',
   toSettlementMethod: (method: string) => method
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn(), showToastByConfig: vi.fn() }) }));
// The server's answer about their last cash-out, as useMoneyHistoryContext gives it (no account asked for = off).
const server = vi.hoisted(() => ({ loading: false, exchange: null as string | null, asked: [] as unknown[] }));
vi.mock('@/hooks/useMoneyHistory', () => ({
   useMoneyHistoryContext: (userId: string | null) => {
      server.asked.push(userId);
      if (!userId || server.loading || !server.exchange)
         return { context: MONEY_HISTORY_OFF, isLoading: Boolean(userId) && server.loading };
      return {
         context: { on: true, address: null, known: [{ k: 'loan' }, { k: 'cashout', x: server.exchange }, { k: 'cashout', x: 'Binance' }] },
         isLoading: false
      };
   }
}));
// A wallet is set up, so the preview's (pretend) payment goes through.
vi.mock('@/lib/walletProvider', async (original) => ({
   ...(await original<object>()),
   getBaseWalletLockStatus: () => ({ hasStoredWallet: true, address: `0x${'1'.repeat(40)}` })
}));
// The paid screen asks the server a few things: no answer ever comes here.
vi.mock('@/lib/supabase/client', async (original) => {
   const silent: object = new Proxy(() => undefined, {
      get: (_target, key) => (key === 'then' ? () => undefined : silent),
      apply: () => silent
   });
   return { ...(await original<object>()), getSupabaseBrowserClient: () => silent };
});
// No cash card for them: the apps are the way to pay, as before 2027-01-02.
vi.mock('@/lib/payAbroadCard', async (original) => ({
   ...(await original<object>()),
   loadMyCard: () => Promise.resolve({ card: { state: 'none' }, cashOnly: true })
}));
vi.mock('@/lib/useUsdcRate', () => ({ useUsdcRate: () => ({ value: 58 }) }));
vi.mock('@/components/slide/useMoneySlide', () => ({ useMoneySlide: () => false }));
vi.mock('@/components/verification/VerifyYourselfModal', () => ({ useVerifyYourself: () => ({ openVerify: vi.fn() }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let box: HTMLDivElement;

const open = async (page: typeof Repay | typeof Withdraw, path: string) => {
   window.history.pushState({}, '', path);
   box = document.createElement('div');
   document.body.append(box);
   root = createRoot(box);
   const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
   await act(async () =>
      root.render(
         h(Provider, { store, children: h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: [path] }, h(page))) })
      )
   );
};
const button = (text: string) => [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
const rowOf = (name: string) =>
   [...box.querySelectorAll('button')].filter((b) => [...b.querySelectorAll('span, p')].some((e) => e.textContent?.trim() === name));
const tap = async (element: Element | undefined) => {
   expect(element).toBeTruthy();
   await act(async () => (element as HTMLElement).click());
};
const know = (value: object) => window.localStorage.setItem(myAppKey('preview'), JSON.stringify({ at: Date.now(), value }));

beforeEach(() => {
   window.localStorage.clear();
   Object.assign(server, { loading: false, exchange: null, asked: [] });
   window.scrollTo = vi.fn() as never;
});
afterEach(async () => {
   await act(async () => root.unmount());
   box.remove();
});

describe('Repay, the apps under the amount', () => {
   // 'source' was the app list on its own until 2027-01-02: an old link or a saved step opens the one screen.
   const PAGE = '/repay-preview?country=PH&step=source';

   it('nothing known: the full list, as before', async () => {
      await open(Repay, PAGE);
      expect(box.textContent).toContain('Which app do you use?');
      expect(rowOf('PDAX')).toHaveLength(1);
      expect(box.textContent).toContain('Buy USDC in GCrypto, inside GCash.');
      expect(box.textContent).toContain('Most used');
      expect(box.textContent).not.toMatch(/last time|Continue with|Use another app/);
   });

   it('GCash known: its row, the gold button and the way out; the list is gone', async () => {
      know({ repay: 'gcrypto' });
      await open(Repay, PAGE);
      expect(box.textContent).toContain('You used GCash last time');
      expect(button('Continue with GCash')).toBeTruthy();
      expect(button('Use another app')).toBeTruthy();
      expect(rowOf('PDAX')).toHaveLength(0);
      expect(box.textContent).not.toContain('Most used');
   });

   it('"Use another app" brings the list back, their app first', async () => {
      know({ repay: 'pdax' });
      await open(Repay, PAGE);
      await tap(button('Use another app'));
      expect(box.textContent).not.toMatch(/last time|Continue with|Use another app/);
      const text = box.textContent ?? '';
      expect(text.indexOf('Buy USDC in the PDAX app.')).toBeGreaterThan(-1);
      expect(text.indexOf('Buy USDC in the PDAX app.')).toBeLessThan(text.indexOf('Buy USDC in GCrypto, inside GCash.'));
      expect(text).toContain('Most used');
   });

   it("the gold button opens that app's own steps, like its row in the list", async () => {
      know({ cashout: 'gcash' });
      await open(Repay, PAGE);
      await tap(button('Continue with GCash'));
      expect(box.textContent).toContain('Get USDC in GCash');
   });

   it('an app picked today that is another one wins: the list, not the offer', async () => {
      know({ repay: 'gcrypto' });
      await open(Repay, PAGE);
      await tap(button('Use another app'));
      await tap(rowOf('PDAX')[0]);
      expect(box.textContent).toContain('Get USDC in PDAX');
      await tap(box.querySelector('[aria-label="Go back"]') ?? undefined);
      expect(box.textContent).toContain('Which app do you use?');
      expect(rowOf('PDAX')).toHaveLength(1);
      expect(button('Continue with GCash')).toBeFalsy();
   });

   it('Binance used last time is not offered inside the Philippines', async () => {
      know({ repay: 'binance' });
      await open(Repay, PAGE);
      expect(button('Continue with Binance')).toBeFalsy();
      expect(rowOf('PDAX')).toHaveLength(1);
   });
});

describe('Repay, the amount and the app on one screen', () => {
   const PAGE = '/repay-preview?country=PH';
   const KEY = 'moodeng-repay:preview-loan-1';
   const saved = () => JSON.parse(window.localStorage.getItem(KEY) ?? 'null')?.value;
   const less = () => box.querySelector<HTMLInputElement>('#repay-less');
   const type = (value: string) =>
      act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(less(), value);
         less()?.dispatchEvent(new Event('input', { bubbles: true }));
      });
   const pdax = () => rowOf('PDAX')[0];

   it('the full amount is set and the apps are under it: one tap goes on with all of it, and there is no Next', async () => {
      await open(Repay, PAGE);
      expect(box.textContent).toContain('How much to pay');
      expect(box.querySelector('[data-testid="repay-money-box"]')?.textContent).toContain('$121.00');
      expect(box.textContent).toContain('Which app do you use?');
      expect(button('Next')).toBeFalsy();
      expect(box.querySelectorAll('ol[aria-label^="Step 1 of 3"] li')).toHaveLength(3);
      await tap(pdax());
      expect(box.textContent).toContain('Get USDC in PDAX');
      expect(saved()).toEqual({ step: 'send', source: 'pdax', amount: '121.00', picked: true });
      // 18.40 is there already in the preview: what is still to add, as before.
      expect(box.querySelector('[data-testid="wallet-so-far"]')?.textContent).toContain('$102.60');
   });

   it('a part: seen, changed, kept on Back and on a reload', async () => {
      await open(Repay, PAGE);
      await tap(button('Pay less'));
      await type('40.5');
      expect(box.querySelector('[data-testid="repay-money-box"]')?.textContent).toContain('$40.50');
      await tap(pdax());
      expect(saved()).toMatchObject({ step: 'send', amount: '40.5' });
      expect(box.querySelector('[data-testid="wallet-so-far"]')?.textContent).toContain('$22.10');
      // Back by the mark and by the arrow: the same amount.
      await tap(box.querySelector('ol button') ?? undefined);
      expect(less()?.value).toBe('40.5');
      await act(async () => root.unmount());
      box.remove();
      await open(Repay, PAGE);
      expect(box.querySelector('[data-testid="repay-money-box"]')?.textContent).toContain('$40.50');
   });

   it.each([
      ['', 'Enter an amount greater than 0.'],
      ['0', 'Enter an amount greater than 0.'],
      ['121.01', 'Maximum repayment is $121.00.']
   ])('with "%s" in the box no app opens, and it says why', async (value, why) => {
      await open(Repay, PAGE);
      await tap(button('Pay less'));
      await type(value);
      await tap(pdax());
      expect(box.textContent).not.toContain('Get USDC in');
      expect(box.querySelector('[role=alert]')?.textContent).toBe(why);
      expect(saved()).toMatchObject({ step: 'amount', picked: false });
   });

   it('the same with the app she used last time', async () => {
      know({ repay: 'gcrypto' });
      await open(Repay, PAGE);
      await tap(button('Pay less'));
      await type('');
      await tap(button('Continue with GCash'));
      expect(box.textContent).not.toContain('Get USDC in');
      await type('50');
      await tap(button('Continue with GCash'));
      expect(saved()).toMatchObject({ step: 'send', source: 'gcrypto', amount: '50' });
   });

   it('left on the old app list: back on the one screen, with the amount from then', async () => {
      window.localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), value: { step: 'source', source: 'pdax', amount: '33.00', picked: false } }));
      await open(Repay, PAGE);
      expect(box.querySelector('[data-testid="repay-money-box"]')?.textContent).toContain('$33.00');
      await tap(rowOf('Buy USDC in GCrypto, inside GCash.')[0]);
      expect(saved()).toEqual({ step: 'send', source: 'gcrypto', amount: '33.00', picked: true });
   });

   it('enough in the wallet: the one-tap Pay, with no apps', async () => {
      await open(Repay, `${PAGE}&funded=1`);
      expect(box.textContent).not.toContain('Which app do you use?');
      expect([...box.querySelectorAll('button')].some((b) => /^Pay ₱/.test(b.textContent ?? ''))).toBe(true);
   });

   it('a payment is on its way and the wallet reads less already: its wait, never the apps', async () => {
      await open(Repay, `${PAGE}&paying=1`);
      expect(box.textContent).toMatch(/Sending…|Confirming…/);
      expect(box.textContent).not.toContain('Which app do you use?');
      expect(rowOf('PDAX')).toHaveLength(0);
   });

   it('both steps are counted when the screen shows; only the amount on the one-tap Pay', async () => {
      vi.stubEnv('PROD', true);
      const capture = vi.spyOn(posthog, 'capture').mockImplementation(() => undefined as never);
      const steps = () => capture.mock.calls.filter(([name]) => name === 'repay_step').map(([, props]) => (props as { step: string }).step);
      await open(Repay, PAGE);
      expect(steps()).toEqual(['amount', 'source']);
      await tap(pdax());
      expect(steps()).toEqual(['amount', 'source', 'send']);
      await act(async () => root.unmount());
      box.remove();
      window.localStorage.clear();
      capture.mockClear();
      await open(Repay, `${PAGE}&funded=1`);
      expect(steps()).toEqual(['amount']);
      capture.mockRestore();
      vi.unstubAllEnvs();
   });
});

describe('What Repay remembers', () => {
   const pay = async () => {
      const go = [...box.querySelectorAll('button')].filter((b) => /^Pay \D*\d/.test(b.textContent ?? ''));
      await tap(go[go.length - 1]);
      await act(async () => new Promise((resolve) => setTimeout(resolve, 900)));
      expect(box.textContent).toContain('You’re paid!');
   };

   it("the app whose steps they finished (the guide's last card)", async () => {
      window.localStorage.setItem('moodeng-repay-guide:preview-loan-1:pdax:v2', JSON.stringify({ at: Date.now(), value: 7 }));
      await open(Repay, '/repay-preview?country=PH&step=source');
      expect(readMyApps('preview')).toEqual({});
      await tap(rowOf('PDAX')[0]);
      expect(readMyApps('preview')).toEqual({ repay: 'pdax' });
   });

   it('the app they picked, once the payment went through', async () => {
      window.localStorage.setItem(
         'moodeng-repay:preview-loan-1',
         JSON.stringify({ at: Date.now(), value: { step: 'send', source: 'gcrypto', amount: '121.00', picked: true } })
      );
      await open(Repay, '/repay-preview?country=PH&funded=1');
      await tap(button('Next · Pay'));
      expect(readMyApps('preview')).toEqual({});
      await pay();
      expect(readMyApps('preview')).toEqual({ repay: 'gcrypto' });
   });

   it('nothing when they paid with money already there and picked no app', async () => {
      await open(Repay, '/repay-preview?country=PH&funded=1');
      await pay();
      expect(readMyApps('preview')).toEqual({});
   });
});

describe('Cash out, the app list', () => {
   const PAGE = '/withdraw-preview';

   it('nothing known: the full list, as before', async () => {
      await open(Withdraw, PAGE);
      for (const name of ['GCrypto', 'PDAX', 'Maya']) expect(rowOf(name)).toHaveLength(1);
      expect(button('More options')).toBeTruthy();
      expect(box.textContent).toContain('Recommended');
      expect(box.textContent).not.toMatch(/last time|Continue with|Use another app/);
   });

   it('GCash known: one row, the gold button, and "Use another app" brings the list back unchanged', async () => {
      await open(Withdraw, `${PAGE}?myapp=none`);
      const list = box.innerHTML;
      await act(async () => root.unmount());
      box.remove();

      know({ cashout: 'gcash' });
      await open(Withdraw, PAGE);
      expect(box.textContent).toContain('You used GCash last time');
      expect(button('Continue with GCash')).toBeTruthy();
      expect(rowOf('GCrypto')).toHaveLength(1);
      expect(rowOf('PDAX')).toHaveLength(0);
      expect(button('More options')).toBeFalsy();
      await tap(button('Use another app'));
      expect(box.innerHTML).toBe(list);
   });

   it("the gold button opens that app's own flow", async () => {
      know({ cashout: 'pdax' });
      await open(Withdraw, PAGE);
      await tap(button('Continue with PDAX'));
      expect(box.textContent).toContain('Cash out with PDAX');
   });

   it('"All" says so when it is all already: a tap on it changed nothing (12 dead taps in 30 days)', () => {
      const source = readFileSync('src/views/withdraw/Withdraw.tsx', 'utf8');
      expect(source).toContain('const allIn = spendable != null && spendable > 0 && amtNum === spendable;');
      expect(source).toContain("{allIn ? <span>All ✓</span> : 'All'}");
      // Never off: a tap with nothing left to change moves the line "You have … USDC" (or "Checking your balance…").
      expect(source).toContain("if (spendable == null || amtNum === spendable) haveLine.play('tap-point');");
   });

   it('remembers the app only after the send came back, next to where the cash-out is recorded', () => {
      const source = readFileSync('src/views/withdraw/Withdraw.tsx', 'utf8');
      expect(source.split('rememberCashout(').length).toBe(2);
      const at = source.indexOf('rememberCashout(user.id, exchange);');
      expect(at).toBeGreaterThan(source.indexOf('if (!outcome) return null;'));
      expect(at).toBeLessThan(source.indexOf('void recordWithdrawal({'));
   });
});

describe('Reading the server (a signed-in borrower)', () => {
   const track = vi.fn();
   const List = ({ userId = 'user-a' }: { userId?: string }) => {
      const mine = useMyApp({ flow: 'repay', userId, isPreview: false, active: true, visit: 'x', offered: ['gcrypto', 'pdax'], track });
      return h('p', null, mine.waiting ? 'wait' : mine.offer ? `${mine.offer.app} from ${mine.offer.from}` : 'list');
   };
   const show = async () => {
      box = document.createElement('div');
      root = createRoot(box);
      await act(async () => root.render(h(List)));
   };
   beforeEach(() => track.mockClear());
   afterEach(() => vi.useRealTimers());

   it('offers the app of their newest cash-out', async () => {
      server.exchange = 'GCrypto';
      await show();
      expect(box.textContent).toBe('gcrypto from server');
      expect(track.mock.calls).toEqual([['my_app_offer', { flow: 'repay', app: 'gcrypto', from: 'server', action: 'shown' }]]);
   });

   it('does not ask the server when this phone knows', async () => {
      window.localStorage.setItem(myAppKey('user-a'), JSON.stringify({ at: Date.now(), value: { repay: 'pdax' } }));
      server.exchange = 'GCrypto';
      await show();
      expect(box.textContent).toBe('pdax from phone');
      expect(server.asked.every((id) => id === null)).toBe(true);
   });

   it('waits a moment at most, then the list stays put even when the answer comes late', async () => {
      vi.useFakeTimers();
      server.loading = true;
      await show();
      expect(box.textContent).toBe('wait');
      await act(async () => vi.advanceTimersByTime(1600));
      expect(box.textContent).toBe('list');
      Object.assign(server, { loading: false, exchange: 'GCrypto' });
      await act(async () => root.render(h(List)));
      expect(box.textContent).toBe('list');
      expect(track).not.toHaveBeenCalled();
   });
});
