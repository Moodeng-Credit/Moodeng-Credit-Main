// The real interview page (/screen) at the first video: the tips on the record screen get the SERVER's answer about a first
// loan (yes = the line, no or no income part = none, and no empty room), the screen is counted before the tips, it
// says the seconds the recorder keeps to, and the tips are gone once they record.
// jsdom, made-up server answers and people.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIRST_LOAN, pesos, usd } from '@/app/screen/deal/dealCopy';
import PreScreeningPage, { AnswerRecorder } from '@/app/screen/page';
import { resetSignupStuck } from '@/lib/signupStuck';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TOKEN = 'a'.repeat(32);
const HELLO = { id: 'hello', text: 'Say hello in English.', kind: 'video', hint: 'Your name and your job.' };
const OPEN = {
   status: 'open',
   token: TOKEN,
   videos: [{ id: 'vid1', title: 'Hello' }],
   questions: [HELLO, { id: 'purpose', text: 'What is this loan for?', kind: 'text' }],
   proof: false,
   v2: true,
   intake: true,
   draft: [],
   draft_docs: null,
   draft_videos: null,
   draft_intake: {},
   intake_reads: {}
};
const YES = { needed: true, rate: 57.25, text: { en: 'made-up words' } };

const server = vi.hoisted(() => ({
   started: null as unknown,
   deal: null as unknown,
   dealAfterMs: 0,
   soundTest: false,
   calls: [] as string[],
   steps: [] as Array<[string, Record<string, unknown>]>
}));
vi.mock('posthog-js', () => ({
   default: {
      capture: (event: string, props: Record<string, unknown>) => {
         if (event === 'prescreen_step') server.steps.push([String(props.step), props]);
      }
   }
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      functions: { invoke: async () => ({ data: null, error: null }) },
      auth: { getSession: async () => ({ data: { session: { user: { id: 'borrower-a' } } } }) },
      rpc: async (fn: string, args?: Record<string, unknown>) => {
         server.calls.push(fn);
         if (fn === 'first_loan_agreement_state') {
            if (server.dealAfterMs) await new Promise((r) => setTimeout(r, server.dealAfterMs));
            return { data: server.deal, error: null };
         }
         if (fn === 'video_hear_gate_on') return { data: server.soundTest, error: null };
         if (fn !== 'pre_screening_start') return { data: null, error: null };
         return { data: args?.p_name ? server.started : { ...(server.started as object), status: 'ready' }, error: null };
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
   aboutYouDoneOnAccount: async () => true
}));
vi.mock('@/lib/householdPledge', async (real) => ({
   ...(await real<object>()),
   householdPledgeDoneOnAccount: async () => true
}));

let container: HTMLDivElement;
let root: Root;
const text = () => container.textContent ?? '';
const line = () => container.querySelector('[data-testid="first-loan-line"]');
const pause = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
/** Back on the page after a reload, past the videos: straight to the first video question. */
const open = async (Page = PreScreeningPage) => {
   window.localStorage.setItem('md_prescreen', JSON.stringify({ token: TOKEN, done: false }));
   window.localStorage.setItem(
      'md_prescreen_resume',
      JSON.stringify({ userId: 'borrower-a', token: TOKEN, name: 'Ana Reyes', at: Date.now() - 60_000, pastVideos: true })
   );
   await act(async () =>
      root.render(
         h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: ['/screen'] }, h(Page)))
      )
   );
   await pause(150);
};
const stepNames = () => server.steps.map(([step]) => step);
const button = (words: string) => Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(words));

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   resetSignupStuck();
   server.calls = [];
   server.steps = [];
   server.started = OPEN;
   server.deal = YES;
   server.dealAfterMs = 0;
   server.soundTest = false;
   vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
   vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   window.localStorage.clear();
   window.sessionStorage.clear();
   vi.restoreAllMocks();
});

const tips = () => container.querySelector('[data-testid="record-tips"]');

describe('the tips on the real page', () => {
   it('never had a loan: the line, with the rate the server gave', async () => {
      await open();
      expect(tips()).toBeTruthy();
      expect(line()?.getAttribute('aria-hidden')).toBeNull();
      expect(line()?.textContent).toContain(usd(FIRST_LOAN.amount));
      expect(line()?.textContent).toContain(pesos(FIRST_LOAN.amount, 57.25));
      expect(line()?.textContent).toContain(usd(FIRST_LOAN.total));
   });

   it('had a loan or switched off: the tips, with no line and no empty room', async () => {
      server.deal = { needed: false };
      await open();
      expect(tips()).toBeTruthy();
      expect(button('Record my answer')).toBeTruthy();
      expect(line()).toBeNull();
      expect(text()).not.toContain('$');
   });

   it('a "no" that takes a moment: the screen waits for it, then is drawn without room', async () => {
      server.deal = { needed: false };
      server.dealAfterMs = 350;
      await open();
      expect(button('Record my answer')).toBeFalsy();
      await pause(350);
      expect(button('Record my answer')).toBeTruthy();
      expect(line()).toBeNull();
   });

   it('no income part in this interview: not asked, no line', async () => {
      server.started = { ...OPEN, intake: false };
      await open();
      expect(tips()).toBeTruthy();
      expect(line()).toBeNull();
      expect(server.calls).not.toContain('first_loan_agreement_state');
   });

   it('the screen is counted first, then the tips, and they say the amount was seen', async () => {
      await open();
      const names = stepNames();
      expect(names).toContain('q:hello');
      expect(names.filter((n) => n === 'ready_card')).toHaveLength(1);
      expect(names.indexOf('q:hello')).toBeLessThan(names.indexOf('ready_card'));
      expect(server.steps.find(([step]) => step === 'ready_card')?.[1]).toMatchObject({ amount_shown: true });
   });

   it('says the seconds the recorder keeps to: 45 for an answer, 15 for the work video', async () => {
      await open();
      expect(text()).toContain('Up to 45 seconds');
      await act(async () => root.unmount());
      root = createRoot(container);
      server.started = { ...OPEN, questions: [{ ...HELLO, id: 'job_video' }, OPEN.questions[1]] };
      await open();
      expect(tips()).toBeTruthy();
      expect(text()).toContain('Up to 15 seconds');
      expect(text()).not.toContain('45 seconds');
   });

   it('the sound test still comes first, and the record screen with its tips after it', async () => {
      server.soundTest = true;
      vi.resetModules();
      server.started = { ...OPEN, questions: [{ ...HELLO, id: 'intro' }, OPEN.questions[1]] };
      const fresh = (await import('@/app/screen/page')).default;
      await open(fresh);
      expect(text()).toContain('a quick sound test');
      expect(tips()).toBeNull();
      expect(stepNames()).not.toContain('ready_card');
      // This phone can't run it: on to the video.
      await act(async () => button('Start sound test')?.click());
      await pause(50);
      expect(text()).not.toContain('a quick sound test');
      expect(tips()).toBeTruthy();
      expect(button('Record my answer')).toBeTruthy();
   });
});

describe('the recorder', () => {
   const boxOf = (el: ParentNode) => el.querySelector('video')?.parentElement;

   it('has no strip while the tips are up; a tap on Record takes the tips away, and they stay away', async () => {
      await open();
      expect(boxOf(container)?.classList.contains('hidden')).toBe(true);
      await act(async () => button('Record my answer')?.click());
      await pause(30);
      expect(tips()).toBeNull();
      expect(window.sessionStorage.getItem('moodeng_record_ready')).toBe('1');
      // No camera here: the same recorder is back, as a short strip with its words in the normal flow.
      expect(boxOf(container)?.className).not.toMatch(/aspect-\[3\/4\]|(^|\s)hidden(\s|$)|(^|\s)h-\[/);
      expect(boxOf(container)?.textContent).toContain('Up to 45 seconds');
   });

   it.each(['starting', 'recording', 'review'] as const)('is the full camera picture while %s', async (state) => {
      await act(async () => root.render(h(AnswerRecorder, { busy: false, onUse: () => undefined, previewState: state })));
      expect(boxOf(container)?.className).toContain('aspect-[3/4]');
      expect(boxOf(container)?.textContent).not.toContain('Up to');
   });
});

describe('the agreement, with what the loan costs on top', () => {
   const toAgreement = async () => {
      server.started = { ...OPEN, questions: [OPEN.questions[1]] };
      await open();
      const box = container.querySelector('textarea') as HTMLTextAreaElement;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(box, 'School shoes for my son this week.');
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => button('Next')?.click());
      await pause(50);
   };
   it('comes up at once after the last question; the phone’s Back and the Back button both go to that question', async () => {
      await toAgreement();
      for (const leave of [
         () => void window.dispatchEvent(new PopStateEvent('popstate', { state: null })),
         () => container.querySelector<HTMLElement>('[data-testid="agreement-back"]')?.click()
      ]) {
         expect(container.querySelector('[data-testid="first-loan-price"]')?.textContent).toContain(usd(FIRST_LOAN.total));
         expect(container.querySelector('[data-testid="agreement-name"]')).toBeTruthy();
         await act(async () => leave());
         await pause(50);
         expect(container.querySelector('[data-testid="agreement-card"]')).toBeNull();
         expect(text()).toContain('What is this loan for?');
         await act(async () => button('Next')?.click());
         await pause(50);
      }
      expect(stepNames().filter((n) => n === 'first_loan')).toHaveLength(3);
   });
});
