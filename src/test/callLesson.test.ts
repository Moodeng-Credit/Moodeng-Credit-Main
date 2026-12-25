// "3 things to know before your call" (switch call_lesson, src/lib/callLesson.ts) in registration:
// /onboarding/connect shows the lesson once, right before the call booking. With the switch off — or the switch RPC
// failing / missing — the screen renders EXACTLY what origin/staging rendered: the fixtures in
// src/test/fixtures/call-lesson-off/ were captured from origin/staging's ConnectBeforeKyc (CALL_LESSON_CAPTURE=1,
// same mocks) and must never be re-captured.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { callLessonDue, callLessonLang, callLessonSrc, parseCallLesson } from '@/lib/callLesson';
import ConnectBeforeKyc from '@/views/onboarding/ConnectBeforeKyc';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DIR = 'src/test/fixtures/call-lesson-off';
const CAPTURE = process.env.CALL_LESSON_CAPTURE === '1';

const supa = vi.hoisted(() => {
   const state = { mode: 'off' as string };
   const rpcCalls: Array<[string, unknown]> = [];
   const rpc = (fn: string, args?: unknown) => {
      rpcCalls.push([fn, args]);
      if (fn === 'call_lesson_context') {
         if (state.mode === 'error') return Promise.resolve({ data: null, error: { message: 'boom' } });
         if (state.mode === 'missing') return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
         if (state.mode === 'off') return Promise.resolve({ data: { on: false }, error: null });
         return Promise.resolve({
            data: { on: true, done: state.mode === 'done', skipped: state.mode === 'skipped', shown: state.mode === 'shown', grows: state.mode !== 'flat' },
            error: null
         });
      }
      if (fn === 'call_lesson_mark') return Promise.resolve({ data: { ok: true }, error: null });
      return Promise.resolve({ data: null, error: null });
   };
   return { state, rpcCalls, client: { rpc } };
});
const redux = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
const route = vi.hoisted(() => ({ search: '', navigate: [] as string[] }));
const gate = vi.hoisted(() => ({ value: { isGated: true, isLoading: false, v2: null, prescreen: null } as Record<string, unknown> }));
const ph = vi.hoisted(() => ({ events: [] as Array<[string, unknown]> }));

vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => false }));
vi.mock('posthog-js', () => ({ default: { capture: (e: string, p: unknown) => ph.events.push([e, p]), identify: vi.fn() } }));
vi.mock('react-redux', () => ({
   useDispatch: () => () => Promise.resolve(),
   useSelector: (fn: (s: unknown) => unknown) => fn(redux.state)
}));
vi.mock('react-router-dom', () => ({
   useNavigate: () => (to: string | number) => route.navigate.push(String(to)),
   useLocation: () => ({ pathname: '/onboarding/connect', search: route.search }),
   useSearchParams: () => [new URLSearchParams(route.search)],
   Navigate: ({ to }: { to: string }) => h('div', { 'data-navigate': to })
}));
vi.mock('@/hooks/usePreKycGate', async (orig) => ({
   ...((await orig()) as Record<string, unknown>),
   usePreKycGate: () => gate.value
}));
vi.mock('@/views/indonesia/idFlow', () => ({ useIdTrackStatus: () => ({ isLoading: false, isIndo: false }) }));
vi.mock('@/store/slices/authSlice', () => ({ fetchUser: () => ({ type: 'auth/fetchUser' }) }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('@/views/dashboard/components/connectKit', () => ({
   ApprovedNextSteps: () => null,
   CONNECT_HIPPOS: {},
   StepCelebration: () => null,
   StepTrail: () => null
}));
vi.mock('@/views/dashboard/components/ConnectStep', () => ({
   default: (p: Record<string, unknown>) =>
      h('section', { 'data-stub': 'ConnectStep', 'data-page': String(p.page), 'data-goal': String(p.goalOnFile), 'data-mode': String(p.mode) }, 'booking'),
   LoanAccessPendingCard: () => h('section', { 'data-stub': 'Pending' }),
   LoanAccessRejectedCard: () => h('section', { 'data-stub': 'Rejected' })
}));
vi.mock('@/views/onboarding/OnboardingHeader', () => ({ OnboardingHeader: () => h('header', { 'data-stub': 'header' }) }));
vi.mock('@/views/onboarding/OnboardingBio', () => ({ default: () => null }));
vi.mock('@/views/onboarding/GrowingWalletHippo', () => ({ default: () => null }));
vi.mock('@/views/onboarding/TikTokPhoneStep', () => ({ default: () => null, wasTikTokPhoneSkipped: () => false }));

const USER_ID = '00000000-0000-4000-8000-00000000c1a5';
const user = (o: Record<string, unknown> = {}) => ({
   id: USER_ID,
   userRole: 'borrower',
   displayName: 'Ana Test',
   username: 'harness_ana',
   email: 'ana@example.com',
   loanAccessStatus: 'none',
   hasVerifiedContact: true,
   incomeType: 'employed',
   walletAddress: '0x000000000000000000000000000000000000c1a5',
   hasReferral: false,
   missedLastCall: false,
   ...o
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   supa.state.mode = 'off';
   supa.rpcCalls.length = 0;
   route.search = '';
   route.navigate.length = 0;
   ph.events.length = 0;
   gate.value = { isGated: true, isLoading: false, v2: null, prescreen: { on_path: true, status: 'graded', decision: 'good', done: true } };
   redux.state = { auth: { user: user() } };
   window.localStorage.clear();
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
});

const settle = async () => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
   });
};
const render = async () => {
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () => root.render(h(QueryClientProvider, { client }, h(ConnectBeforeKyc))));
   await settle();
};
const compare = (name: string) => {
   const html = container.innerHTML;
   const file = `${DIR}/${name}.html`;
   if (CAPTURE) {
      mkdirSync(DIR, { recursive: true });
      writeFileSync(file, html);
      return;
   }
   expect(existsSync(file)).toBe(true);
   expect(html).toBe(readFileSync(file, 'utf8'));
};

type Case = [name: string, setup: () => void];
const CASES: Case[] = [
   ['call-straight', () => undefined],
   ['call-step', () => (route.search = '?step=call')],
   ['contact', () => (gate.value = { ...gate.value, prescreen: null })],
   ['intro-step', () => (route.search = '?step=intro')],
   ['pending', () => (redux.state = { auth: { user: user({ loanAccessStatus: 'pending' }) } })],
   ['rejected', () => (redux.state = { auth: { user: user({ loanAccessStatus: 'rejected' }) } })],
   ['missed-call', () => (redux.state = { auth: { user: user({ missedLastCall: true }) } })]
];

describe('call_lesson off: /onboarding/connect is exactly origin/staging', () => {
   for (const mode of ['off', 'error', 'missing'] as const) {
      for (const [name, setup] of CASES) {
         it(`${name} (switch ${mode})`, async () => {
            supa.state.mode = mode;
            setup();
            await render();
            compare(name);
            if (CAPTURE) return;
            expect(container.querySelector('[data-testid="call-lesson"]')).toBeNull();
            expect(supa.rpcCalls.map((c) => c[0])).not.toContain('call_lesson_mark');
         });
      }
   }
   it('the booking page really asked (the fixtures do not pass by never asking)', async () => {
      if (CAPTURE) return;
      await render();
      expect(supa.rpcCalls.map((c) => c[0])).toContain('call_lesson_context');
   });
});

describe('call_lesson on: the lesson step', () => {
   it('shows right before the booking, full screen, then Skip for now lands on the calendar', async () => {
      supa.state.mode = 'due';
      await render();
      const frame = container.querySelector('iframe');
      expect(frame?.getAttribute('src')).toBe('/lessons/before-your-call.html?v=h');
      expect(container.querySelector('[data-stub="ConnectStep"]')).toBeNull();
      expect(supa.rpcCalls).toContainEqual(['call_lesson_mark', { p_result: 'shown' }]);
      const skip = container.querySelector<HTMLButtonElement>('[data-testid="call-lesson-skip"]');
      expect(skip?.textContent).toBe('Skip for now');
      await act(async () => skip?.click());
      await settle();
      expect(container.querySelector('[data-testid="call-lesson"]')).toBeNull();
      expect(container.querySelector('[data-stub="ConnectStep"]')?.getAttribute('data-page')).toBe('call');
      expect(supa.rpcCalls).toContainEqual(['call_lesson_mark', { p_result: 'skipped' }]);
      expect(ph.events.map((e) => e[0])).toContain('call_lesson_skipped');
   });

   it("the lesson's own finish (lessons_done from its iframe) saves it as done and opens the booking", async () => {
      supa.state.mode = 'due';
      await render();
      const frame = container.querySelector('iframe') as HTMLIFrameElement;
      await act(async () => {
         window.dispatchEvent(
            new MessageEvent('message', { data: { source: 'moodeng-lessons', event: 'lessons_done', props: { version: 'half' } }, origin: window.location.origin, source: frame.contentWindow })
         );
      });
      await settle();
      expect(container.querySelector('[data-stub="ConnectStep"]')?.getAttribute('data-page')).toBe('call');
      expect(supa.rpcCalls).toContainEqual(['call_lesson_mark', { p_result: 'done' }]);
      expect(ph.events).toContainEqual(['lessons_done', { version: 'half', where: 'registration' }]);
   });

   it('ignores messages from anything but its own iframe and origin', async () => {
      supa.state.mode = 'due';
      await render();
      const frame = container.querySelector('iframe') as HTMLIFrameElement;
      await act(async () => {
         window.dispatchEvent(new MessageEvent('message', { data: { source: 'moodeng-lessons', event: 'lessons_done' }, origin: 'https://evil.example', source: frame.contentWindow }));
         window.dispatchEvent(new MessageEvent('message', { data: { source: 'moodeng-lessons', event: 'lessons_done' }, origin: window.location.origin, source: window }));
      });
      await settle();
      expect(container.querySelector('[data-testid="call-lesson"]')).not.toBeNull();
      expect(supa.rpcCalls).not.toContainEqual(['call_lesson_mark', { p_result: 'done' }]);
   });

   it('a limit that does not grow: the lesson page is told (g=0), nothing else changes', async () => {
      supa.state.mode = 'flat';
      await render();
      expect(container.querySelector('iframe')?.getAttribute('src')).toBe('/lessons/before-your-call.html?v=h&g=0');
   });

   it('opened before but left without a finish or a skip: shown again', async () => {
      supa.state.mode = 'shown';
      await render();
      expect(container.querySelector('iframe')?.getAttribute('src')).toBe('/lessons/before-your-call.html?v=h');
   });

   it('a slow answer never holds the calendar back (1.5s, then the booking as today)', async () => {
      const fast = supa.client.rpc;
      supa.client.rpc = ((fn: string, args?: unknown) =>
         fn === 'call_lesson_context' ? new Promise(() => undefined) : fast(fn, args)) as typeof fast;
      try {
         await render();
         expect(container.innerHTML).toBe('');
         await act(async () => {
            await new Promise((r) => setTimeout(r, 1600));
         });
         compare('call-straight');
      } finally {
         supa.client.rpc = fast;
      }
   });

   it('shown once: done or skipped on the server = straight to the booking, same as off', async () => {
      for (const mode of ['done', 'skipped'] as const) {
         supa.state.mode = mode;
         await render();
         compare('call-straight');
         expect(container.querySelector('[data-testid="call-lesson"]')).toBeNull();
      }
   });

   it('shown once: a skip saved only on this phone (the server save failed) still keeps it away', async () => {
      window.localStorage.setItem(`md_call_lesson_${USER_ID}`, 'skipped');
      supa.state.mode = 'due';
      await render();
      expect(container.querySelector('[data-testid="call-lesson"]')).toBeNull();
      compare('call-straight');
   });

   it('only before the booking: never on the earlier pages, the waiting card or the rejected card', async () => {
      supa.state.mode = 'due';
      for (const [name, setup] of CASES.filter(([n]) => !n.startsWith('call') && n !== 'missed-call')) {
         beforeEachReset();
         setup();
         await render();
         expect(container.querySelector('[data-testid="call-lesson"]'), name).toBeNull();
         compare(name);
      }
   });
});

function beforeEachReset() {
   route.search = '';
   gate.value = { isGated: true, isLoading: false, v2: null, prescreen: { on_path: true, status: 'graded', decision: 'good', done: true } };
   redux.state = { auth: { user: user() } };
}

describe('callLesson helpers', () => {
   it('parses the server answer and fails to off', () => {
      expect(parseCallLesson(null)).toEqual({ on: false });
      expect(parseCallLesson({ on: 'yes' })).toEqual({ on: false });
      expect(parseCallLesson([1])).toEqual({ on: false });
      expect(parseCallLesson({ on: true, done: true })).toEqual({ on: true, done: true, skipped: false, shown: false, grows: true });
      expect(parseCallLesson({ on: true, grows: false })).toEqual({ on: true, done: false, skipped: false, shown: false, grows: false });
   });
   it('due only with the switch on, signed in, not done / skipped', () => {
      expect(callLessonDue(undefined, USER_ID)).toBe(false);
      expect(callLessonDue({ on: false }, USER_ID)).toBe(false);
      const on = { on: true as const, done: false, skipped: false, shown: true, grows: true };
      expect(callLessonDue(on, null)).toBe(false);
      expect(callLessonDue(on, USER_ID)).toBe(true);
      expect(callLessonDue({ ...on, done: true }, USER_ID)).toBe(false);
      expect(callLessonDue({ ...on, skipped: true }, USER_ID)).toBe(false);
      window.localStorage.setItem(`md_call_lesson_${USER_ID}`, 'done');
      expect(callLessonDue(on, USER_ID)).toBe(false);
      window.localStorage.setItem(`md_call_lesson_${USER_ID}`, 'shown');
      expect(callLessonDue(on, USER_ID)).toBe(true);
   });
   it('the lesson URL carries the version and the language', () => {
      expect(callLessonSrc()).toBe('/lessons/before-your-call.html?v=h');
      expect(callLessonSrc({ lang: 'tl' })).toBe('/lessons/before-your-call.html?v=h&l=tl');
      expect(callLessonSrc({ grows: false })).toBe('/lessons/before-your-call.html?v=h&g=0');
      for (const lang of ['id', 'th', 'vi'] as const) expect(callLessonSrc({ lang })).toBe(`/lessons/before-your-call.html?v=h&l=${lang}`);
      expect(callLessonSrc({ lang: 'en' })).toBe('/lessons/before-your-call.html?v=h');
   });
   it('every site language opens its own lesson; an unknown one opens English', () => {
      expect(['en', 'fil', 'id', 'th', 'vi'].map(callLessonLang)).toEqual(['en', 'tl', 'id', 'th', 'vi']);
      expect(callLessonLang('xx')).toBe('en');
      expect(callLessonLang(null)).toBe('en');
   });
});
