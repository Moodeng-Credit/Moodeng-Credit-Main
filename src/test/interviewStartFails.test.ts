// The follow-up interview on a weak connection, on the real /screen page with the real interview cards: a start call that
// fails or is slow is not "the interview is off". Nothing is skipped, nothing is sent, and it is never remembered as done.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import PreScreeningPage from '@/app/screen/page';
import { resetSignupStuck } from '@/lib/signupStuck';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TOKEN = 'a'.repeat(32);
const HEALTH = 'Do you or your family have a medical problem?';
const NOT_LOADED = 'The next questions did not load.';
const STARTED = {
   status: 'open',
   token: TOKEN,
   videos: [],
   proof: false,
   v2: true,
   intake: true,
   interview: true,
   questions: [
      { id: 'purpose', text: 'What is this loan for?', kind: 'text' },
      { id: 'medical', text: HEALTH, kind: 'medical' }
   ],
   draft: [{ q: 'purpose', text: 'Rice and school shoes.' }],
   draft_docs: null,
   draft_videos: null,
   draft_intake: {
      work: 'job',
      payday: 'd1530',
      worktime: { type: 'full', days: 6 },
      band: 'b25',
      side: { has: 'no' },
      proof: { files: [], skipped: true },
      debts: { has: 'no' },
      purpose: { v: 'bills' },
      payback: 'payday'
   },
   intake_reads: {}
};
type Reply = { data: unknown; error: unknown };
const FAILS: Reply = { data: null, error: { message: 'Failed to fetch' } };
const ON: Reply = { data: { on: true, steps: [], engine: 1, asked: {} }, error: null };

const server = vi.hoisted(() => ({
   interview: (async () => ({ data: null, error: null })) as () => Promise<{ data: unknown; error: unknown }>,
   started: null as unknown,
   statement: null as unknown,
   calls: [] as Array<[string, Record<string, unknown> | undefined]>
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      functions: { invoke: async () => ({ data: null, error: null }) },
      auth: { getSession: async () => ({ data: { session: { user: { id: 'borrower-a' } } } }) },
      rpc: async (fn: string, args?: Record<string, unknown>) => {
         server.calls.push([fn, args]);
         if (fn === 'pre_screening_interview_start') return server.interview();
         if (fn === 'my_statement_state') return { data: server.statement, error: null };
         return { data: fn === 'pre_screening_start' ? server.started : null, error: null };
      },
      storage: { from: () => ({ upload: async () => ({ error: null }) }) }
   })
}));
vi.mock('@/i18n/LocalizationProvider', async (real) => ({
   ...(await real<object>()),
   useLocalization: () => ({ locale: 'en', t: (k: string) => k, setLocale: () => undefined })
}));
vi.mock('react-redux', async (real) => ({
   ...(await real<object>()),
   useSelector: (pick: (s: unknown) => unknown) =>
      pick({
         auth: { user: { id: 'borrower-a', displayName: 'Ana Reyes', hasVerifiedContact: true, hasReferral: true }, isAuthChecked: true }
      })
}));
vi.mock('@/hooks/usePreKycGate', async (real) => ({
   ...(await real<object>()),
   fetchPrescreenPath: async () => ({ on_path: true, status: 'open', decision: null }),
   readPrescreenPath: async () => ({ on_path: true, status: 'open', decision: null })
}));
vi.mock('@/lib/privacyConsent', () => ({ usePrivacyConsent: () => ({ needed: false, on: false, version: '', done: () => undefined }) }));
vi.mock('@/lib/aboutYou', async (real) => ({
   ...(await real<object>()),
   aboutYouDoneHere: () => true,
   aboutYouDoneOnAccount: async () => true
}));
vi.mock('@/lib/householdPledge', async (real) => ({
   ...(await real<object>()),
   householdPledgeDoneHere: () => true,
   householdPledgeDoneOnAccount: async () => true
}));

let container: HTMLDivElement;
let root: Root;
const text = () => container.textContent ?? '';
const pass = (ms: number) =>
   act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
   });
const starts = () => server.calls.filter(([fn]) => fn === 'pre_screening_interview_start').length;
const sent = () => server.calls.some(([fn]) => fn === 'pre_screening_submit');
const notes = () => server.calls.filter(([fn]) => fn === 'report_signup_stuck').map(([, a]) => a?.p_reason);
const saved = () => JSON.parse(window.localStorage.getItem('md_prescreen_resume') ?? '{}') as { pastIncome?: boolean };
const button = (words: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent === words);
const tap = async (words: string) => {
   expect(button(words), words).toBeTruthy();
   await act(async () => button(words)!.click());
};
/** The page after a reload: every income card is answered, the interview is next. */
const reload = async () => {
   window.localStorage.setItem('md_prescreen', JSON.stringify({ token: TOKEN, done: false }));
   if (!window.localStorage.getItem('md_prescreen_resume'))
      window.localStorage.setItem(
         'md_prescreen_resume',
         JSON.stringify({ userId: 'borrower-a', token: TOKEN, name: 'Ana Reyes', at: Date.now() - 60_000, pastVideos: true })
      );
   await act(async () =>
      root.render(
         h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: ['/screen'] }, h(PreScreeningPage)))
      )
   );
   // The interview's own file loads for real: give it real time.
   for (let i = 0; i < 200 && !starts(); i++) {
      await pass(10);
      await act(async () => {
         await vi.importActual('@/app/screen/intake/interviewCards/strings');
      });
   }
   expect(starts()).toBeGreaterThan(0);
};

// The interview's own file is loaded when it is needed: have it ready, so only the connection is slow in these tests.
beforeAll(async () => {
   await import('@/app/screen/intake/InterviewFlow');
}, 60_000);
beforeEach(() => {
   vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   resetSignupStuck();
   server.calls = [];
   server.started = STARTED;
   server.statement = { required: false, stale: false };
   server.interview = async () => FAILS;
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   window.localStorage.clear();
   window.sessionStorage.clear();
   vi.useRealTimers();
});

describe('the follow-up interview does not load', () => {
   it('a failing call: tried twice by itself, then "Try again"; not the health question, not sent, not remembered as done', async () => {
      await reload();
      await pass(3_000);
      expect(starts()).toBe(2);
      expect(text()).toContain(NOT_LOADED);
      expect(text()).toContain('Your answers are saved.');
      expect(text()).not.toContain(HEALTH);
      expect(button('Go on without them')).toBeUndefined();
      expect(sent()).toBe(false);
      expect(saved().pastIncome).not.toBe(true);
      expect(notes()).toContain('questions_not_loaded');
   });

   it('"Try again" on a good connection: the interview opens', async () => {
      await reload();
      await pass(3_000);
      server.interview = async () => ON;
      await tap('Try again');
      await pass(3_000);
      expect(text()).not.toContain(NOT_LOADED);
      expect(text()).not.toContain(HEALTH);
      expect(container.querySelector('.ivx')).toBeTruthy();
   });

   it('a slow call that answers after 9 seconds still counts: the interview opens', async () => {
      server.interview = () => new Promise((r) => setTimeout(() => r(ON), 9_000));
      await reload();
      await pass(2_000);
      expect(text()).toContain('One moment…');
      await pass(6_500);
      expect(text()).not.toContain(HEALTH);
      await pass(3_000);
      expect(container.querySelector('.ivx')).toBeTruthy();
      expect(sent()).toBe(false);
   });

   it('a call that never answers: "Try again", never the health question', async () => {
      server.interview = () => new Promise(() => undefined);
      await reload();
      await pass(9_000);
      expect(text()).not.toContain(HEALTH);
      await pass(15_000);
      expect(text()).toContain(NOT_LOADED);
      expect(saved().pastIncome).not.toBe(true);
   });

   it('nobody is locked in: after three failed rounds they may go on, noted for the team, and a reload asks again', async () => {
      await reload();
      await pass(3_000);
      await tap('Try again');
      await pass(3_000);
      expect(button('Go on without them')).toBeUndefined();
      await tap('Try again');
      await pass(3_000);
      await tap('Go on without them');
      await pass(100);
      expect(text()).toContain(HEALTH);
      expect(sent()).toBe(false);
      expect(saved().pastIncome).not.toBe(true);
      expect(notes()).toContain('questions_skipped');

      await act(async () => root.unmount());
      root = createRoot(container);
      server.calls = [];
      server.interview = async () => ON;
      await reload();
      await pass(500);
      expect(container.querySelector('.ivx')).toBeTruthy();
      expect(text()).not.toContain(HEALTH);
   });

   it('the first run, straight after the last income card: the same "Try again", nothing skipped', async () => {
      const { payback: _last, ...open } = STARTED.draft_intake;
      server.started = { ...STARTED, draft_intake: open };
      window.localStorage.setItem('md_prescreen', JSON.stringify({ token: TOKEN, done: false }));
      window.localStorage.setItem(
         'md_prescreen_resume',
         JSON.stringify({ userId: 'borrower-a', token: TOKEN, name: 'Ana Reyes', at: Date.now() - 60_000, pastVideos: true })
      );
      await act(async () =>
         root.render(
            h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: ['/screen'] }, h(PreScreeningPage)))
         )
      );
      await pass(2_000);
      expect(starts()).toBe(0);
      await act(async () => {
         Array.from(container.querySelectorAll('button'))
            .find((b) => b.textContent?.includes('From my next payday'))
            ?.click();
      });
      for (let i = 0; i < 200 && !starts(); i++) await pass(50);
      expect(starts()).toBeGreaterThan(0);
      await pass(3_000);
      expect(text()).toContain(NOT_LOADED);
      expect(text()).not.toContain(HEALTH);
      expect(saved().pastIncome).not.toBe(true);
   });

   it('the server says it is off: straight on, and remembered', async () => {
      server.interview = async () => ({ data: { on: false }, error: null });
      await reload();
      await pass(500);
      expect(text()).toContain(HEALTH);
      expect(saved().pastIncome).toBe(true);
   });

   it('the statement check never answered: on as before, but not remembered as done', async () => {
      server.statement = null;
      server.interview = async () => ({ data: { on: false }, error: null });
      await reload();
      await pass(500);
      expect(text()).toContain(HEALTH);
      expect(saved().pastIncome).not.toBe(true);
   });
});
