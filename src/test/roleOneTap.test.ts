// Borrow or lend in one tap: the card saves the role and goes on. Everyone here is made up.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
   questions: vi.fn(),
   user: { id: 'u1' } as { id: string; userRole?: string },
   checked: true,
   track: { isLoading: false, isIndo: false },
   invite: null as string | null,
   save: vi.fn(),
   next: vi.fn(),
   toast: vi.fn()
}));
vi.mock('react-redux', async (real) => ({
   ...(await real<object>()),
   useDispatch: () => (action: unknown) => ({ unwrap: () => action }),
   useSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: world.user, isAuthChecked: world.checked } })
}));
vi.mock('@/store/slices/authSlice', async (real) => ({ ...(await real<object>()), updateUserRole: (role: string) => world.save(role) }));
vi.mock('@/views/indonesia/idFlow', async (real) => ({ ...(await real<object>()), useIdTrackStatus: () => world.track }));
vi.mock('@/hooks/useFirstQuestions', () => ({ loadFirstQuestions: (_client: unknown, id: string) => world.questions(id) }));
vi.mock('@/lib/setupPath', () => ({ WALLET_SETUP_PATH: '/onboarding/wallet', setupPath: () => world.next() }));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: world.toast }) }));
vi.mock('@/lib/affiliateInvite', async (real) => ({ ...(await real<object>()), readParkedAffiliateInvite: () => world.invite }));
vi.mock('@/i18n/LocalizationProvider', async (real) => ({ ...(await real<object>()), useLocalization: () => ({ locale: 'en', locales: [], chooseLocale: () => undefined }) }));

const { default: RolePage } = await import('@/app/role-selection/page');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const Where = () => h('p', { 'data-testid': 'where' }, useLocation().pathname);
const show = () =>
   act(async () =>
      root.render(
         h(
            QueryClientProvider,
            { client: new QueryClient() },
            h(
               MemoryRouter,
               { initialEntries: ['/onboarding/role'] },
               h(Routes, null, h(Route, { path: '/onboarding/role', element: h(RolePage) }), h(Route, { path: '*', element: h(Where) }))
            )
         )
      )
   );
const where = () => host.querySelector('[data-testid="where"]')?.textContent ?? 'role page';
const cards = () => [...host.querySelectorAll<HTMLButtonElement>('button')];
const tap = (words: string) => act(async () => cards().find((b) => b.textContent?.includes(words))?.click());

beforeEach(() => {
   Object.assign(world, { user: { id: 'u1' }, checked: true, track: { isLoading: false, isIndo: false }, invite: null });
   world.save.mockReset().mockResolvedValue({});
   world.toast.mockReset();
   world.questions.mockReset();
   world.next.mockReset().mockResolvedValue('/onboarding/connect');
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('borrow or lend', () => {
   it.each([
      ['I want to borrow', 'borrower', '/onboarding/connect'],
      ['I want to lend', 'lender', '/onboarding/wallet']
   ])('"%s": one tap saves %s and goes to %s', async (words, role, next) => {
      await show();
      expect(cards()).toHaveLength(2);
      await tap(words);
      expect(world.save.mock.calls).toEqual([[role]]);
      expect(where()).toBe(next);
      // "About you" is for a borrower only.
      expect(world.questions.mock.calls).toEqual(role === 'borrower' ? [['u1']] : []);
   });

   it('while it saves: the card says so, and no other tap counts', async () => {
      world.save.mockReturnValue(new Promise(() => undefined));
      await show();
      await tap('I want to borrow');
      expect(cards()[0].getAttribute('aria-busy')).toBe('true');
      expect(cards()[0].textContent).toContain('One moment…');
      await tap('I want to lend');
      expect(world.save).toHaveBeenCalledTimes(1);
   });

   it('saved, and where she goes is not known yet: the card keeps working, nothing else shows', async () => {
      world.next.mockReturnValue(new Promise(() => undefined));
      await show();
      await tap('I want to borrow');
      expect(where()).toBe('role page');
      expect(cards()[0].getAttribute('aria-busy')).toBe('true');
   });

   it('the save fails: the error shows and both cards work again', async () => {
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      world.save.mockRejectedValueOnce(new Error('down'));
      await show();
      await tap('I want to borrow');
      expect(world.toast).toHaveBeenCalledTimes(1);
      expect(cards().every((b) => !b.disabled)).toBe(true);
      await tap('I want to borrow');
      expect(where()).toBe('/onboarding/connect');
      quiet.mockRestore();
   });

   it('a tap before the Indonesia answer is kept, and carried out when it comes', async () => {
      world.track = { isLoading: true, isIndo: false };
      await show();
      await tap('I want to borrow');
      expect(world.save).not.toHaveBeenCalled();
      expect(cards()[0].getAttribute('aria-busy')).toBe('true');
      world.track = { isLoading: false, isIndo: false };
      await show();
      expect(world.save.mock.calls).toEqual([['borrower']]);
      expect(where()).toBe('/onboarding/connect');
   });

   it('on the Indonesia track after all: that track, and no role is saved', async () => {
      world.track = { isLoading: true, isIndo: false };
      await show();
      await tap('I want to lend');
      world.track = { isLoading: false, isIndo: true };
      await show();
      expect(world.save).not.toHaveBeenCalled();
      expect(where()).toBe('/id/onboarding');
   });

   it('a role they already have is never changed by an early tap', async () => {
      world.checked = false;
      await show();
      await tap('I want to lend');
      world.checked = true;
      world.user = { id: 'u1', userRole: 'borrower' };
      await show();
      expect(world.save).not.toHaveBeenCalled();
      expect(where()).toBe('/dashboard');
   });

   it('a partner link goes back to its own page', async () => {
      world.invite = 'abc';
      await show();
      expect(where()).toBe('/partner/abc');
   });
});
