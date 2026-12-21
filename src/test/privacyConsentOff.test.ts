import { act, createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// Privacy consent switched OFF (or its read failing / still loading) = today's screens, byte for byte. The fixtures
// in src/test/fixtures/privacy-off/ were written on release/tiers-data-games + voucher-mode-copy BEFORE the consent
// gate existed (the server answers below were not even asked then). Made-up data.
const rpc = vi.hoisted(() => ({ answer: null as unknown, fail: false, calls: [] as string[] }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('react-redux', () => ({ useDispatch: () => () => ({ unwrap: () => new Promise(() => {}) }) }));
vi.mock('@/store/slices/authSlice', () => ({
   registerUser: vi.fn(),
   requestOtpCode: vi.fn(),
   registerWithGoogle: vi.fn(),
   registerWithTelegram: vi.fn()
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn(), showToastByConfig: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      auth: { signInWithOAuth: vi.fn() },
      rpc: (fn: string) => {
         rpc.calls.push(fn);
         return rpc.fail ? Promise.reject(new Error('network down')) : Promise.resolve({ data: rpc.answer, error: null });
      }
   }),
   isSupabaseBrowserConfigured: () => true
}));
vi.mock('@/hooks/useSignedInRedirect', () => ({ useSignedInRedirect: () => false }));
vi.mock('@/components/LineLoginButton', () => ({ default: () => null }));
vi.mock('@/components/auth/TelegramLoginTile', () => ({ default: () => null }));
vi.mock('@/components/TikTokLoginButton', () => ({ default: () => null }));
vi.mock('@/lib/tiktokAuth', () => ({ isTikTokButtonVisible: () => false }));
vi.mock('@/hooks/usePageSeo', () => ({ usePageSeo: () => undefined }));

const { LocalizationProvider } = await import('@/i18n');
const { default: SignUpPage } = await import('@/views/signup/SignUpPage');
const { default: LegalPage } = await import('@/views/legal/LegalPage');

const OFF = { ok: true, on: false, version: '2026-12-01', needed: false, accepted_at: null };
const FIX = './fixtures/privacy-off';
let root: Root;
let host: HTMLDivElement;
const mount = async (el: ReactElement) => {
   await act(async () => {
      root.render(
         createElement(
            LocalizationProvider,
            null,
            createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, el))
         )
      );
   });
   await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
   });
   return host.innerHTML;
};
beforeEach(() => {
   window.localStorage.clear();
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
   rpc.calls = [];
   rpc.fail = false;
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('privacy consent off: today’s screens', () => {
   for (const [name, setup] of [
      ['off', () => (rpc.answer = OFF)],
      ['failing', () => (rpc.fail = true)],
      ['odd answer', () => (rpc.answer = 'nonsense')]
   ] as const) {
      it(`/sign-up first screen (${name})`, async () => {
         setup();
         await expect(await mount(createElement(SignUpPage))).toMatchFileSnapshot(`${FIX}/signup-first.html`);
      });
      it(`/sign-up form (${name})`, async () => {
         setup();
         window.localStorage.setItem('md_code_step', String(Date.now()));
         window.localStorage.setItem('md_about_you_done', String(Date.now()));
         window.localStorage.setItem('md_household_pledge_done', String(Date.now()));
         await expect(await mount(createElement(SignUpPage))).toMatchFileSnapshot(`${FIX}/signup-form.html`);
      });
      it(`/privacy (${name})`, async () => {
         setup();
         await expect(await mount(createElement(LegalPage, { type: 'privacy' }))).toMatchFileSnapshot(`${FIX}/privacy-page.html`);
      });
   }
});
