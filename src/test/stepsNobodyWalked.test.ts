// The steps nobody had walked yet (2027-01-01): codes, answers sent without a signal, grey buttons, the call calendar.
// Every phone, number and server answer here is made up.
import { act, type ComponentType, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { UnsavedLine } from '@/components/UnsavedLine';

import AuthVerifyCodePage, { codeFromText } from '@/app/auth/verify-code/page';
import IntakeCard, { missingOn } from '@/app/screen/intake/IntakeCard';
import { AskCard } from '@/app/screen/intake/interviewCards/cards';
import { forgetKeptSaves, keepSaving, savesSettled } from '@/lib/keptSaves';
import { savePendingCode } from '@/lib/pendingCode';
import { BorrowerContextLoanStep } from '@/views/dashboard/components/BorrowerContextStep';
import VideoCallStep from '@/views/dashboard/components/VideoCallStep';
import PasswordlessSignUpScreen from '@/views/signup/PasswordlessSignUpScreen';

const server = vi.hoisted(() => ({
   book: { data: null, error: { message: 'Failed to fetch' } } as { data: unknown; error: unknown },
   slots: [] as string[],
   booked: null as string | null,
   books: 0,
   dispatched: [] as unknown[],
   otpFails: false
}));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      rpc: async () => ({ data: null, error: null }),
      functions: {
         invoke: async (_: string, { body }: { body: { action?: string } }) => {
            if (body.action === 'slots') return { data: { slots: server.slots, recommended: [] }, error: null };
            server.books += 1;
            return server.book;
         }
      },
      from: () => ({
         select: () => ({
            eq: () => ({
               maybeSingle: async () => ({
                  data: { video_call_scheduled_at: server.booked ? '2027-01-01T00:00:00Z' : null, video_call_starts_at: server.booked }
               })
            })
         })
      })
   })
}));
vi.mock('react-redux', async (real) => ({
   ...(await real<object>()),
   useDispatch: () => (action: unknown) => {
      server.dispatched.push(action);
      return {
         unwrap: async () => {
            if (server.otpFails) throw { code: 'otp_disabled', message: 'Signups not allowed for otp' };
            return {};
         }
      };
   },
   useSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: null } })
}));
vi.mock('@/store/slices/authSlice', async (real) => ({
   ...(await real<object>()),
   requestOtpCode: (arg: unknown) => ({ ask: arg }),
   verifyOtpCode: (arg: unknown) => ({ verify: arg })
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({
   useToast: () => ({ showToast: () => undefined, showToastByConfig: () => undefined })
}));
vi.mock('@/lib/phoneAuth', async (real) => ({ ...(await real<object>()), isSmsLoginEnabled: () => true, areSmsCodesOn: () => true }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const wait = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const SignUp = PasswordlessSignUpScreen as ComponentType<{ initialChannel: string; phoneFirst: boolean }>;
const Where = () => h('i', { 'data-testid': 'where' }, useLocation().pathname + useLocation().search);
const show = async (el: ReactElement, url = '/x') => {
   await act(async () =>
      root.render(
         h(
            MemoryRouter,
            { initialEntries: [url], key: url },
            h(Where),
            h(Routes, null, h(Route, { path: '/x', element: el }), h(Route, { path: '*', element: null }))
         )
      )
   );
   await wait(50);
};
const button = (t: string) => [...host.querySelectorAll<HTMLElement>('button, a')].find((b) => b.textContent?.includes(t));
const tap = async (t: string) => {
   const el = button(t);
   if (!el) throw new Error(`no "${t}" in: ${text()}`);
   await act(async () => el.click());
   await wait(50);
};

beforeEach(() => {
   vi.useFakeTimers();
   forgetKeptSaves();
   Object.assign(server, { booked: null, books: 0, dispatched: [], otpFails: false, slots: [] });
   window.localStorage.clear();
   window.sessionStorage.clear();
   window.matchMedia = (() => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
});

describe('the code screen', () => {
   it('finds the code in whatever was typed or pasted', () => {
      expect(codeFromText('123 456', 6)).toBe('123456');
      expect(codeFromText('12-34', 6)).toBe('1234');
      expect(codeFromText('654321 is your Moodeng code. Good for 10 minutes.', 6)).toBe('654321');
      expect(codeFromText('Unisoft 09170000000: 654321 is your Moodeng code', 6)).toBe('654321');
      expect(codeFromText('Your code: 654 321. Valid 10 min', 6)).toBe('654321');
      expect(codeFromText('Moodeng 24/7. Code 12345678', 8)).toBe('12345678');
   });
   const open = (mode: 'signup' | 'signin' | null) => {
      if (mode) savePendingCode({ channel: 'sms', target: '+639170000000', mode });
      return show(h(AuthVerifyCodePage), '/x?phone=%2B639170000000');
   };
   it('Continue says what is missing instead of being grey', async () => {
      await open('signup');
      await tap('Continue');
      expect(text()).toContain('Enter the 6-digit code from the text.');
   });
   it('Back and "Use email instead" take a new person to sign-up, and anyone else to sign-in', async () => {
      await open('signup');
      expect(host.querySelector('a[aria-label="Back"]')?.getAttribute('href')).toBe('/sign-up?method=phone');
      expect(button('Use email instead')?.getAttribute('href')).toBe('/sign-up?method=email');
      window.localStorage.clear();
      await act(async () => root.render(null));
      await open('signin');
      expect(host.querySelector('a[aria-label="Back"]')?.getAttribute('href')).toBe('/sign-in');
   });
   it('a new code refused for "no account" offers to make one', async () => {
      await open(null);
      server.otpFails = true;
      await tap('Resend code');
      expect(text()).toContain('No Moodeng account uses this number.');
      server.otpFails = false;
      await tap('Create account');
      expect(server.dispatched.at(-1)).toEqual({ ask: { channel: 'sms', phone: '+639170000000', mode: 'signup' } });
   });
   it('sign-up sent here for email opens on the email box', async () => {
      await show(h(SignUp, { initialChannel: 'sms', phoneFirst: true }), '/x?method=email');
      expect(host.querySelector('#otp-input')?.getAttribute('type')).toBe('email');
   });
   it('two taps in one moment ask for one code', async () => {
      // Sent back for the phone box: a new account gets none, so the form opens on email.
      await show(h(SignUp, { initialChannel: 'sms', phoneFirst: true }), '/x?method=phone');
      const input = host.querySelector<HTMLInputElement>('#otp-input')!;
      expect(input.getAttribute('type')).toBe('email');
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'new.person@example.com');
         input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const form = host.querySelector('form')!;
      await act(async () => {
         form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
         form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(server.dispatched).toHaveLength(1);
   });
});

describe('an answer sent without a signal', () => {
   const lost = { error: { message: 'TypeError: Failed to fetch' } };
   it('is sent again until it arrives, and the page says so meanwhile', async () => {
      let online = false;
      const send = vi.fn(async () => (online ? { error: null } : lost));
      await show(h(UnsavedLine));
      act(() => keepSaving('a', send));
      await wait(3000);
      expect(at('unsaved-line')).not.toBeNull();
      await wait(60_000);
      const before = send.mock.calls.length;
      expect(before).toBeGreaterThan(4);
      online = true;
      await act(async () => void window.dispatchEvent(new Event('online')));
      await wait(10);
      expect(send.mock.calls.length).toBe(before + 1);
      expect(at('unsaved-line')).toBeNull();
      await wait(120_000);
      expect(send.mock.calls.length).toBe(before + 1);
   });
   it('a newer answer takes the place of the older one', async () => {
      const old = vi.fn(async () => lost);
      const now = vi.fn(async () => ({ error: null }));
      keepSaving('a', old);
      await wait(10);
      keepSaving('a', now);
      await wait(60_000);
      expect(old).toHaveBeenCalledTimes(1);
      expect(now).toHaveBeenCalledTimes(1);
   });
   it('what the server refuses is tried once more and then let go, as before', async () => {
      const send = vi.fn(async () => ({ error: { message: 'bad_value' } }));
      keepSaving('a', send);
      await wait(120_000);
      expect(send).toHaveBeenCalledTimes(2);
   });
   it('nothing waits for it for ever', async () => {
      keepSaving('a', async () => lost);
      await wait(10);
      let done = false;
      void savesSettled(5000).then(() => (done = true));
      await wait(5100);
      expect(done).toBe(true);
   });
});

describe('a button never just stays grey', () => {
   it('names the first open field of every card with more than one', () => {
      const need = (card: string, v: unknown, full = true) => missingOn(card as never, v, {} as never, full)?.en ?? null;
      expect(need('worktime', { type: 'full' })).toBe('Days a week');
      expect(need('worktime', { type: 'full', days: 5 })).toBe('Hours a day');
      expect(need('worktime', { type: 'full', days: 5 }, false)).toBeNull();
      expect(need('side', { has: 'yes', from: [] })).toBe('From what?');
      expect(need('debts', { has: 'yes', who: ['bank'], monthly: 500 })).toBe('Is any payment late?');
      expect(need('rent', { mode: 'pay' })).toBe('Rent each month');
      expect(need('bills', {})).toBe('Bills each month');
      expect(need('purpose', { v: 'other' })).toBe('What for?');
   });
   it('says it on the card, and nothing is sent', async () => {
      const onCommit = vi.fn();
      await show(
         h(IntakeCard, {
            card: 'bills',
            answers: {},
            lang: 'en',
            onCommit,
            onUpload: () => undefined,
            onSkipUpload: () => undefined,
            uploadState: 'idle',
            uploadError: null
         } as never)
      );
      await tap('Next');
      expect(at('intake-missing')?.textContent).toBe('Still needed: Bills each month');
      expect(onCommit).not.toHaveBeenCalled();
   });
   it('an interview question asks for a tap first', async () => {
      const onNext = vi.fn();
      await show(
         h(AskCard, { lang: 'en', said: true, busy: false, options: [{ id: 'a', label: 'Yes' }], allowType: false, onNext } as never)
      );
      await tap('Next');
      expect(at('need-line')?.textContent).toBe('Tap an answer first.');
      await tap('Yes');
      expect(at('need-line')).toBeNull();
      await tap('Next');
      expect(onNext).toHaveBeenCalledWith({ id: 'a' });
   });
});

describe('the call calendar', () => {
   const inHours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
   const open = async () => {
      const onBooked = vi.fn();
      await show(h(VideoCallStep, { userId: 'u1', onBack: () => undefined, onContinue: () => undefined, onBooked }));
      await tap('be ready');
      return onBooked;
   };
   const tapTime = async () => {
      const el = [...host.querySelectorAll('button')].find((b) => /\d:\d\d/.test(b.textContent ?? ''))!;
      await act(async () => el.click());
      await wait(100);
   };
   it('a booking whose answer got lost is shown as booked, never asked for twice', async () => {
      server.slots = [inHours(20)];
      const onBooked = await open();
      server.book = { data: null, error: { message: 'Failed to fetch' } };
      const real = inHours(20);
      const click = tapTime();
      server.booked = real;
      await click;
      expect(onBooked).toHaveBeenCalledTimes(1);
      expect(text()).not.toContain('Couldn');
      expect(server.books).toBe(1);
   });
   it('a booking that really failed says so, and the time can be tapped again', async () => {
      server.slots = [inHours(20)];
      await open();
      await tapTime();
      expect(text()).toContain("Couldn't book that time. Check your signal and try again.");
      await tapTime();
      expect(server.books).toBe(2);
   });
   it('no times: a person is one tap away', async () => {
      await open();
      expect(at('call-no-times')?.textContent).toContain('Message us');
      expect(text()).not.toContain('Pick a time above');
   });
   it('times left open for a while are asked for again', async () => {
      server.slots = [inHours(20)];
      await open();
      server.slots = [inHours(44)];
      const before = text();
      vi.setSystemTime(Date.now() + 6 * 60_000);
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
      await wait(50);
      expect(text()).not.toBe(before);
   });
});

it('what to change in the work box stands right under it', async () => {
   await show(
      h(BorrowerContextLoanStep, {
         page: 1,
         context: { incomeSetup: 'contract', profession: 'x', incomeDescription: '' },
         fieldNote: { field: 'work', text: 'Say what you do there.' },
         profileName: '',
         profileSaveError: '',
         isSubmitting: false,
         isSavingProfile: false,
         monthlyIncome: '',
         monthlyExpenses: ''
      } as never)
   );
   const box = host.querySelector('input[aria-label="What do you do for work?"]');
   expect(box?.nextElementSibling?.textContent).toBe('Say what you do there.');
});
