// Coming back to the app (2027-01-01): a dead code, the phone's Back, a grey button without words, files dropped, no way Home.
// Every phone and server answer here is made up.
import { act, createElement as h, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AboutYouStep from '@/components/aboutYou/AboutYouStep';
import HouseholdPledgeStep from '@/components/aboutYou/HouseholdPledgeStep';
import NextStepCard from '@/components/NextStepCard';

import ProofPreview from '@/app/proof/ProofPreview';
import PreScreeningPage from '@/app/screen/page';
import { nextStepCard } from '@/lib/nextStepModel';
import { NEXT_STEP_SAMPLES } from '@/lib/nextStepSamples';
import { LoanAccessPendingCard } from '@/views/dashboard/components/ConnectStep';
import ContactsStep, { MESSENGER_CODE_TTL_MS } from '@/views/dashboard/components/ContactsStep';
import IncomeStep from '@/views/indonesia/steps/IncomeStep';
import MessengerHandoff from '@/views/onboarding/MessengerHandoff';

const server = vi.hoisted(() => ({ codes: 0, verified: null as string | null }));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => false,
   getSupabaseBrowserClient: () => ({
      rpc: async (fn: string) => {
         if (/messenger|contact_verification/.test(fn)) return { data: `MDNG-CODE0${++server.codes}`, error: null };
         return { data: null, error: null };
      },
      functions: { invoke: async () => ({ data: null, error: null }) },
      auth: { getSession: async () => ({ data: { session: null } }) },
      from: () => ({
         select: () => ({
            eq: () => ({
               maybeSingle: async () => ({ data: { messenger_verified_at: server.verified, messenger_psid: server.verified && 'p1' } })
            })
         })
      }),
      channel: () => ({
         on() {
            return this;
         },
         subscribe() {
            return this;
         }
      }),
      removeChannel: async () => 'ok'
   })
}));
vi.mock('@/i18n/LocalizationProvider', async (real) => ({
   ...(await real<object>()),
   useLocalization: () => ({ locale: 'en', t: (k: string) => k, setLocale: () => undefined })
}));
vi.mock('react-redux', async (real) => ({
   ...(await real<object>()),
   useDispatch: () => () => undefined,
   useSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: { id: 'u1', displayName: '' }, isAuthChecked: true } })
}));
vi.mock('@/hooks/usePushNotifications', () => ({
   usePushNotifications: () => ({ isSupported: false, permission: 'unsupported', isSubscribed: false, isBusy: false })
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const show = async (el: ReactElement, url = '/') => {
   await act(async () =>
      root.render(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: [url], key: url }, el)))
   );
   await wait(50);
};
const tap = async (t: string) => {
   const el = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(t));
   if (!el) throw new Error(`no "${t}" in: ${text()}`);
   await act(async () => el.click());
   await wait(50);
};
const comeBack = async () => {
   await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
   await wait(100);
};

beforeEach(() => {
   vi.useFakeTimers();
   server.codes = 0;
   server.verified = null;
   window.sessionStorage.clear();
   window.localStorage.clear();
   vi.stubGlobal('open', vi.fn());
   window.scrollTo = () => undefined;
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.unstubAllGlobals();
   vi.useRealTimers();
});

describe('the Messenger code', () => {
   const start = async () => {
      vi.stubGlobal('navigator', {
         ...window.navigator,
         userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36',
         clipboard: { writeText: vi.fn(async () => undefined) }
      });
      await show(h(ContactsStep, { userId: 'u1', source: 'connect', onBack: () => undefined, onContinue: () => undefined }));
      await tap('Connect Messenger');
   };
   it('is kept while it lives', async () => {
      await start();
      expect(text()).toContain('MDNG-CODE01');
      await wait(MESSENGER_CODE_TTL_MS - 60_000);
      await comeBack();
      expect(text()).toContain('MDNG-CODE01');
   });
   it('is replaced when they come back too late, and opens nothing by itself', async () => {
      await start();
      vi.setSystemTime(Date.now() + MESSENGER_CODE_TTL_MS + 1000);
      await comeBack();
      expect(text()).not.toContain('MDNG-CODE01');
      expect(text()).toContain('MDNG-CODE02');
      expect(window.open).not.toHaveBeenCalled();
   });
   it('asks for no new one when the old one did its work', async () => {
      await start();
      server.verified = '2027-01-01T00:00:00Z';
      vi.setSystemTime(Date.now() + MESSENGER_CODE_TTL_MS + 1000);
      await comeBack();
      expect(server.codes).toBe(1);
   });
   it('leaves the phone page too', async () => {
      await show(h(Routes, null, h(Route, { path: '/fb/:code', element: h(MessengerHandoff) })), '/fb/MDNG-ABCD12');
      expect(text()).not.toContain('too old');
      await wait(26 * 60_000);
      expect(text()).toContain('This code is too old');
      expect(text()).not.toContain('MDNG-ABCD12');
   });
});

describe('a button that says what is missing', () => {
   it('the people-at-home card', async () => {
      await show(h(HouseholdPledgeStep, { language: 'en', preview: true, onDone: () => undefined } as never));
      await act(async () => at('pledge-yes')?.click());
      const main = at('pledge-agree') as HTMLButtonElement;
      expect(main.disabled).toBe(false);
      await act(async () => main.click());
      expect(at('pledge-missing')?.textContent).toContain('Still needed:');
   });
   it('the about-you card', async () => {
      await show(h(AboutYouStep, { language: 'en', preview: true, onDone: () => undefined } as never));
      const main = [...host.querySelectorAll('button')].at(-1)!;
      await act(async () => main.click());
      expect(at('about-missing')?.textContent).toContain('Still needed:');
   });
});

describe('the phone’s Back in the interview', () => {
   const back = async () => {
      await act(async () => void window.dispatchEvent(new PopStateEvent('popstate', { state: null })));
      await wait(50);
   };
   it('goes one card back, and on the first card says so before it leaves', async () => {
      const leave = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
      await show(h(PreScreeningPage, { preview: { stage: 'question', question: 1 } } as never), '/screen-preview?stage=question&q=1');
      const second = text();
      await back();
      expect(text()).not.toBe(second);
      expect(at('screen-back-note')).toBeNull();
      await back();
      expect(leave).not.toHaveBeenCalled();
      expect(at('screen-back-note')?.textContent).toContain('Your answers are saved');
      await back();
      expect(leave).toHaveBeenCalledTimes(1);
      leave.mockRestore();
   });
});

describe('finding things again', () => {
   it('a person is one tap away on every step that is theirs, and while lenders look', async () => {
      for (const key of ['finish_interview', 'answer_papers', 'send_papers', 'call_booked', 'on_board'] as const) {
         const card = nextStepCard(NEXT_STEP_SAMPLES[key])!;
         await show(h(NextStepCard, { card, language: 'en' }), `/${key}`);
         expect(host.querySelectorAll('.rs-help'), key).toHaveLength(1);
      }
   });
   it('the booked call says how to move it', async () => {
      await show(
         h(LoanAccessPendingCard, {
            mode: 'call',
            context: 'kyc',
            onClose: () => undefined,
            previewStartsAt: new Date(Date.now() + 86_400_000).toISOString()
         })
      );
      expect(at('call-other-time')?.textContent).toContain('Message us for a new time');
   });
});

describe('files over the limit are said, never dropped without a word', () => {
   const pick = async (input: HTMLInputElement | null, n: number) => {
      const files = Array.from({ length: n }, (_, i) => new File(['x'], `page-${i + 1}.pdf`, { type: 'application/pdf' }));
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      await act(async () => void input?.dispatchEvent(new Event('change', { bubbles: true })));
      await wait(50);
   };
   const proof = (name: string) =>
      show(h(Routes, null, h(Route, { path: '/proof-preview/:name', element: h(ProofPreview) })), `/proof-preview/${name}`);
   it('a question on a proof link', async () => {
      await proof('questions');
      await pick(host.querySelector('[data-testid="proof-question-files"]'), 6);
      expect(at('proof-left-out')).toBeNull();
      await proof('agent');
      await proof('questions');
      await pick(host.querySelector('[data-testid="proof-question-files"]'), 8);
      expect(at('proof-left-out')?.textContent).toContain('We took the first 6');
   });
   it('the Indonesian income step', async () => {
      await show(h(IncomeStep, { data: {}, lang: 'en', refresh: async () => undefined, onDone: () => undefined } as never));
      await wait(9000);
      await pick(host.querySelector('input[type=file]'), 14);
      expect(text()).toContain('That’s 10, the most at one time');
   });
   it('a proof link has a way Home for someone signed in on this phone, and none for a guest', async () => {
      await proof('sent');
      expect(at('proof-home')).toBeNull();
      document.cookie = 'sb-abcdefgh-auth-token=made-up';
      await proof('agent');
      await proof('sent');
      expect(at('proof-home')?.getAttribute('href')).toBe('/dashboard');
      document.cookie = 'sb-abcdefgh-auth-token=; max-age=0';
   });
});
