// Taps that only passed people on (2027-01-01): Welcome, the invite-code card in front of the loan form, a contacts step with
// nothing to ask. Everyone here is made up.
import { act, createElement as h, createRef, type FormEvent } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
   rpc: {} as Record<string, unknown>,
   fail: new Set<string>(),
   push: { supported: false, permission: 'default', on: async () => false as boolean },
   redeem: vi.fn(async (_code: string) => 'joined')
}));
const answer = { data: null, error: null };
const chain: Record<string, unknown> = {};
for (const k of ['select', 'eq', 'neq', 'is', 'in', 'gte', 'lte', 'order', 'limit', 'not', 'or', 'match', 'update']) chain[k] = () => chain;
chain.maybeSingle = chain.single = async () => answer;
chain.then = (r: (v: unknown) => unknown) => Promise.resolve(answer).then(r);
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: (fn: string) => {
         const res = Promise.resolve(db.fail.has(fn) ? { data: null, error: { message: 'down' } } : { data: db.rpc[fn] ?? null, error: null });
         return Object.assign(res, { single: () => res });
      },
      from: () => chain,
      functions: { invoke: async () => answer },
      auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
      storage: { from: () => ({ upload: async () => answer }) }
   }),
   isSupabaseBrowserConfigured: () => true
}));
vi.mock('react-redux', async (real) => ({ ...(await real<object>()), useDispatch: () => () => undefined, useSelector: () => undefined }));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/components/verification/VerifyYourselfModal', () => ({ useVerifyYourself: () => ({ open: () => undefined, modal: null }), default: () => null }));
vi.mock('@/hooks/useVerificationJourney', () => ({ useVerificationJourney: () => ({ onboarding: false, stage: 'done' }) }));
vi.mock('@/lib/push/webPushClient', async (real) => ({
   ...(await real<object>()),
   isPushSupported: () => db.push.supported,
   isPushConfigured: () => true,
   getPushPermission: () => db.push.permission,
   hasActivePushSubscription: () => db.push.on()
}));
vi.mock('@/lib/friendReferrals', async (real) => ({ ...(await real<object>()), isValidInviteCode: () => true, redeemFriendInvite: db.redeem }));
vi.mock('@/views/dashboard/components/ContactsStep', () => ({ default: () => 'THE CONTACTS STEP' }));

const { default: LoanRequestModal } = await import('@/views/dashboard/components/LoanRequestModal');
const { setupPath } = await import('@/lib/setupPath');
const { BORROWER } = await import('@/test/loanFormRender.helper');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
const send = vi.fn((event: FormEvent) => event.preventDefault());
const text = () => host.textContent ?? '';
const link = () => host.querySelector<HTMLElement>('[data-testid="loan-invite-link"]');
const settle = (ms = 30) => act(async () => void (await new Promise((done) => setTimeout(done, ms))));
const tap = async (words: string) => {
   const el = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(words));
   if (!el) throw new Error(`no "${words}" in: ${text()}`);
   await act(async () => el.click());
   await settle();
};
const open = async (extra: Record<string, unknown> = {}) => {
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   const noop = () => undefined;
   await act(async () =>
      root.render(
         h(
            QueryClientProvider,
            { client },
            h(
               MemoryRouter,
               null,
               h(LoanRequestModal as never, {
                  clickOutsideRef: createRef(),
                  isOpen: true,
                  onClose,
                  showVerify: false,
                  user: { ...BORROWER, isWorldId: 'ACTIVE', isDidit: 'ACTIVE', profession: 'Cashier', incomeType: 'job', hasMessengerLink: true, hasVerifiedContact: true },
                  loanAmount: '15',
                  setLoanAmount: noop,
                  totalRepaymentAmount: '16.50',
                  setTotalRepaymentAmount: noop,
                  reason: 'School supplies and shoes for my two kids this week',
                  setReason: noop,
                  days: '30',
                  today: '2026-12-10',
                  handleDays: noop,
                  handleSubmit: send,
                  isSubmitting: false,
                  availableCreditLimit: 15,
                  requireBorrowerContextStep: false,
                  canUseReferralBoost: true,
                  ...extra
               } as never)
            )
         )
      )
   );
   await settle();
};

beforeEach(() => {
   db.rpc = { get_whatsapp_reminders_enabled: false };
   db.fail.clear();
   db.push = { supported: false, permission: 'default', on: async () => false };
   db.redeem.mockReset().mockResolvedValue('joined');
   onClose.mockReset();
   send.mockClear();
   window.sessionStorage.clear();
   window.localStorage.clear();
   window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never;
   Element.prototype.scrollIntoView = () => undefined;
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('a new borrower’s first step', () => {
   const answers = { my_journey_v2: { applies: false }, my_prescreen_path: { on_path: false }, get_wallet_last: false };
   it('the wallet page only when every answer says so', async () => {
      db.rpc = answers;
      expect(await setupPath()).toBe('/onboarding/wallet');
      db.rpc = { ...answers, get_wallet_last: true };
      expect(await setupPath()).toBe('/onboarding/connect');
      db.rpc = { ...answers, my_prescreen_path: { on_path: true } };
      expect(await setupPath()).toBe('/onboarding/connect');
      db.rpc = { ...answers, my_journey_v2: { applies: true, done: false } };
      expect(await setupPath()).toBe('/onboarding/verify');
   });
   it('nothing holds them before the form and they need a wallet: the wallet page, never round in a circle', async () => {
      db.rpc = { ...answers, my_prescreen_path: { on_path: true } };
      expect(await setupPath(false)).toBe('/onboarding/wallet');
      expect(await setupPath(true)).toBe('/onboarding/connect');
      db.rpc = { ...db.rpc, get_wallet_last: true };
      expect(await setupPath(false)).toBe('/onboarding/connect');
   });
   it.each(['my_journey_v2', 'my_prescreen_path', 'get_wallet_last'])('no answer from %s is never read as "wallet"', async (fn) => {
      db.rpc = answers;
      db.fail.add(fn);
      expect(await setupPath()).toBe('/onboarding/connect');
   });
});

describe('an invite code on the loan form', () => {
   it('the form opens on the terms, with a small link; the link opens the code, and going on comes back', async () => {
      await open();
      expect(text()).toContain('Set your loan terms');
      await act(async () => link()?.click());
      expect(text()).toContain('Have a referral code?');
      await tap('Continue to application');
      expect(text()).toContain('Set your loan terms');
      expect(onClose).not.toHaveBeenCalled();
   });
   it('not for somebody who was invited already', async () => {
      await open({ offersInviteCode: false });
      expect(link()).toBeNull();
   });
   it('a code that is refused says so, and the form is still one tap away', async () => {
      db.redeem.mockResolvedValue('self_referral');
      await open();
      await act(async () => link()?.click());
      const box = host.querySelector<HTMLInputElement>('#referral-code')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'ABCDEF12345');
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await tap('Apply code');
      expect(db.redeem).toHaveBeenCalledWith('ABCDEF12345');
      expect(text()).toContain('Try again');
      await tap('Back');
      expect(text()).toContain('Set your loan terms');
   });
});

describe('the contacts step on the loan form', () => {
   const submit = async () => {
      await act(async () => host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
      await settle(60);
   };
   const shown = () => text().includes('THE CONTACTS STEP');
   it('Messenger is there, WhatsApp is not asked for, reminders are in order: it does not show', async () => {
      await open();
      await submit();
      expect(shown()).toBe(false);
   });
   it.each([
      ['WhatsApp is asked for', () => void (db.rpc.get_whatsapp_reminders_enabled = true)],
      ['we could not ask whether it is', () => void db.fail.add('get_whatsapp_reminders_enabled')],
      ['notifications can work here and are off', () => void (db.push = { supported: true, permission: 'default', on: async () => false })],
      ['we could not tell if notifications are on', () => void (db.push = { supported: true, permission: 'default', on: () => Promise.reject(new Error('x')) })]
   ])('%s: it shows, as before', async (_why, set) => {
      set();
      await open();
      await submit();
      expect(shown()).toBe(true);
   });
   it('no Messenger yet: it shows', async () => {
      await open({ user: { ...BORROWER, isWorldId: 'ACTIVE', isDidit: 'ACTIVE', profession: 'Cashier', incomeType: 'job' } });
      await submit();
      expect(shown()).toBe(true);
   });
});
