// /sign-in?with=phone|facebook is where "Sign in to that account" (the other-account card) lands. Without ?with=
// the page must render EXACTLY what it rendered before: the fixtures in src/test/fixtures/duplicate-off/ were
// captured from the base commit's SignInPage (fe8e64c35) with DUP_CAPTURE=1; this compares against them.
import { act, createElement } from 'react';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DIR = 'src/test/fixtures/duplicate-off';
const CAPTURE = process.env.DUP_CAPTURE === '1';

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
const where = vi.hoisted(() => ({ inPh: false }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => where.inPh }));
vi.mock('react-redux', () => ({ useDispatch: () => () => ({ unwrap: () => new Promise(() => {}) }) }));
vi.mock('@/store/slices/authSlice', () => ({
   requestOtpCode: vi.fn(() => ({ type: 'requestOtpCode' })),
   loginUser: vi.fn(() => ({ type: 'loginUser' })),
   loginWithGoogle: vi.fn(),
   loginWithTelegram: vi.fn()
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn(), showToastByConfig: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ auth: { signInWithOAuth: vi.fn() }, rpc: vi.fn() }),
   isSupabaseBrowserConfigured: () => true
}));
vi.mock('@/lib/postSignInPath', () => ({ getPostSignInPath: vi.fn() }));
vi.mock('@/hooks/useSignedInRedirect', () => ({ useSignedInRedirect: () => false }));
vi.mock('@/components/LineLoginButton', () => ({ default: () => null }));
vi.mock('@/components/TikTokLoginButton', () => ({ default: () => null }));
vi.mock('@/components/auth/TelegramLoginTile', () => ({ default: () => null }));

const { default: SignInPage } = await import('@/views/signin/SignInPage');

const UAS = {
   chrome: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36',
   facebook:
      'Mozilla/5.0 (Linux; Android 13; SM-A145F Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470.0.0.40.82;]',
   messengerIos:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/460.0.0.37.111;]'
};

let container: HTMLDivElement;
let root: Root;
const render = async (path: string, ua: string, inPh: boolean) => {
   where.inPh = inPh;
   Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
   await act(async () => {
      root.render(createElement(MemoryRouter, { initialEntries: [path] }, createElement(SignInPage)));
   });
   return container.innerHTML;
};

beforeEach(() => {
   window.localStorage.clear();
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('/sign-in without ?with= is unchanged', () => {
   for (const [name, ua] of Object.entries(UAS)) {
      for (const inPh of [true, false]) {
         it(`${name}, ${inPh ? 'Philippines' : 'elsewhere'}`, async () => {
            const html = await render('/sign-in', ua, inPh);
            const file = `${DIR}/signin-${name}-${inPh ? 'ph' : 'other'}.html`;
            if (CAPTURE) {
               if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true });
               writeFileSync(file, html);
            }
            expect(html).toBe(readFileSync(file, 'utf8'));
         });
      }
   }
});

describe('?with= from the other-account card', () => {
   it('?with=phone opens on the text-code form (+63 number box), even outside the Philippines', async () => {
      const html = await render('/sign-in?with=phone', UAS.chrome, false);
      expect(container.querySelector('input[inputmode="tel"]')).not.toBeNull();
      expect(html).not.toBe(readFileSync(`${DIR}/signin-chrome-other.html`, 'utf8'));
      expect(readFileSync(`${DIR}/signin-chrome-other.html`, 'utf8')).not.toContain('inputmode="tel"');
   });
   it('?with=facebook keeps the Facebook button', async () => {
      await render('/sign-in?with=facebook', UAS.chrome, true);
      expect([...container.querySelectorAll('button')].some((b) => b.textContent?.includes('Continue with Facebook'))).toBe(true);
   });
});
