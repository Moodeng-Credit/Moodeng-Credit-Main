// The small loan line on Connect Messenger (sign-up) and "Before you record": shown only to someone the server says
// never had a loan; hidden when the answer is "no", slow or failed, after a missed call and when the call comes first;
// no pesos without a rate; the numbers come from FIRST_LOAN; the screen waits a moment for the answer, so a quick "no"
// leaves no empty room; a slower answer fills the room that was kept and moves nothing; the screen is counted once,
// after the answer is settled; every English text on it has a translation in the four other languages.
import { act, createElement } from 'react';

import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIRST_LOAN, pesos, usd } from '@/app/screen/deal/dealCopy';
import FirstLoanLine from '@/app/screen/deal/FirstLoanLine';
import { filipinoByScreen } from '@/i18n/coverage/byScreen/fil';
import { indonesianByScreen } from '@/i18n/coverage/byScreen/id';
import { thaiByScreen } from '@/i18n/coverage/byScreen/th';
import { vietnameseByScreen } from '@/i18n/coverage/byScreen/vi';
import { readDeal } from '@/lib/firstLoanDeal';
import { keepsLoanLineRoom, LOAN_LINE_WAIT_MS, loanLineView, previewLoanDeal, SAMPLE_RATE, signupLoanDeal } from '@/lib/firstLoanLine';
import { interviewProblemOf, isInterviewScreen } from '@/lib/signupStuck';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

const counted = vi.hoisted(() => ({ posthog: vi.fn(), step: vi.fn() }));
vi.mock('posthog-js', () => ({ default: { capture: counted.posthog } }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: counted.step }));
vi.mock('@/hooks/usePushNotifications', () => ({
   usePushNotifications: () => ({
      isSupported: false,
      permission: 'unsupported',
      isSubscribed: false,
      isBusy: false,
      enable: async () => 'unsupported',
      disable: async () => undefined
   })
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      from: () => ({
         select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: { whatsapp_verified_at: null, messenger_verified_at: null } }) })
         })
      }),
      rpc: vi.fn(async () => ({ data: { enabled: false }, error: null })),
      functions: { invoke: vi.fn(async () => ({ data: null, error: null })) },
      auth: { getSession: async () => ({ data: { session: null } }) },
      channel: () => ({
         on(this: object) {
            return this;
         },
         subscribe(this: object) {
            return this;
         }
      }),
      removeChannel: vi.fn(async () => 'ok')
   })
}));

const { default: RecordReadyCard, READY_TIPS } = await import('@/app/screen/RecordReadyCard');
const { default: ConnectStep } = await import('@/views/dashboard/components/ConnectStep');

const DEAL = { rate: SAMPLE_RATE };
const AMOUNT = usd(FIRST_LOAN.amount);
const TOTAL = usd(FIRST_LOAN.total);
const line = (el: ParentNode) => el.querySelector('[data-testid="first-loan-line"]');

describe('who gets the loan line', () => {
   const signup = { context: 'kyc', missedCall: false, callFirst: false } as const;

   it('is for sign-up only: not after a missed call, not when the call comes first, not in the loan flow', () => {
      expect(signupLoanDeal(signup, DEAL)).toBe(DEAL);
      expect(signupLoanDeal({ ...signup, missedCall: true }, DEAL)).toBeNull();
      expect(signupLoanDeal({ ...signup, callFirst: true }, DEAL)).toBeNull();
      expect(signupLoanDeal({ ...signup, context: 'loan' }, DEAL)).toBeNull();
      // Not known yet stays not known yet; "nothing to show" stays that.
      expect(signupLoanDeal(signup, undefined)).toBeUndefined();
      expect(signupLoanDeal(signup, null)).toBeNull();
   });

   it('comes from the server only: had a loan, switched off or an odd answer = nothing', () => {
      expect(readDeal({ needed: false })).toBeNull();
      expect(readDeal(null)).toBeNull();
      expect(readDeal({ needed: true, rate: 58.5, text: { en: 'words' } })?.rate).toBe(58.5);
      // A rate that makes no sense is dropped: the amount still shows, without pesos.
      expect(readDeal({ needed: true, rate: 5, text: { en: 'words' } })?.rate).toBeNull();
   });

   it('keeps no room for a known "no", and never moves anything for a late answer', () => {
      // Known "nothing to show" when the screen opens: no line, and none later either.
      expect(keepsLoanLineRoom(null)).toBe(false);
      expect(loanLineView(false, DEAL)).toBe('none');
      // Still on its way: the room is kept empty, a late answer fills it, a slow or failed one leaves it empty.
      expect(keepsLoanLineRoom(undefined)).toBe(true);
      expect(loanLineView(true, undefined)).toBe('hold');
      expect(loanLineView(true, DEAL)).toBe('show');
      expect(loanLineView(true, null)).toBe('hold');
      expect(keepsLoanLineRoom(DEAL)).toBe(true);
   });

   it('previews use a sample rate and can hide it', () => {
      expect(previewLoanDeal(null)).toEqual({ rate: SAMPLE_RATE });
      expect(previewLoanDeal('0')).toBeNull();
      expect(previewLoanDeal('wait')).toBeUndefined();
      expect(previewLoanDeal('norate')).toEqual({ rate: null });
   });
});

describe('the loan line', () => {
   const html = (view: 'none' | 'hold' | 'show', rate: number | null) => renderToStaticMarkup(createElement(FirstLoanLine, { view, rate }));

   it('shows the usual amount, the pesos and what is paid back, from FIRST_LOAN', () => {
      const out = html('show', SAMPLE_RATE);
      expect(out).toContain('First loans are usually');
      expect(out).toContain(`>${AMOUNT}<`);
      expect(out).toContain(`>${pesos(FIRST_LOAN.amount, SAMPLE_RATE)}<`);
      expect(out).toContain('You pay back');
      expect(out).toContain(`>${TOTAL}<`);
      expect(out).not.toMatch(/^<div aria-hidden/);
   });

   it('shows no pesos without a rate', () => {
      const out = html('show', null);
      expect(out).toContain(`>${AMOUNT}<`);
      expect(out).not.toContain('₱');
      expect(out).not.toContain('first-loan-line-pesos');
   });

   it('keeps the same hidden pesos slot held, shown and without a rate, so the row never wraps differently', () => {
      const slot = (out: string) =>
         out.match(/<span[^>]*data-testid="first-loan-line-slot"[^>]*><span aria-hidden="true" class="invisible">[^<]+<\/span>/)?.[0];
      const held = slot(html('hold', SAMPLE_RATE));
      expect(held).toBeTruthy();
      expect(slot(html('show', SAMPLE_RATE))).toBe(held);
      expect(slot(html('show', null))).toBe(held);
      // The real pesos lie on top of the slot, they do not add to its width.
      expect(html('show', SAMPLE_RATE)).toMatch(/<span class="absolute[^"]*" data-testid="first-loan-line-pesos">/);
   });

   it('draws nothing at all for "none", and keeps hidden room for "hold"', () => {
      expect(html('none', SAMPLE_RATE)).toBe('');
      const held = html('hold', SAMPLE_RATE);
      expect(held).toContain('aria-hidden="true"');
      expect(held).toContain('opacity-0');
      expect(held).not.toContain('₱');
      expect(held).not.toContain('first-loan-line-pesos');
   });

   it('keeps the numbers out of the sentences, so the page translator can match the words', () => {
      const out = html('show', SAMPLE_RATE);
      for (const id of ['first-loan-line-amount', 'first-loan-line-slot', 'first-loan-line-total']) {
         expect(out).toMatch(new RegExp(`<span[^>]*data-i18n-skip[^>]*data-testid="${id}"`));
      }
   });

   it('has one copy of the numbers: none typed into the screens, and never a promise', () => {
      const files = ['src/app/screen/deal/FirstLoanLine.tsx', 'src/app/screen/RecordReadyCard.tsx', 'src/lib/firstLoanLine.ts'];
      for (const file of files) {
         const code = readFileSync(file, 'utf8')
            .split('\n')
            .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('/*'))
            .join('\n');
         expect(code, file).not.toMatch(/\$\d|16\.5|₱\d/);
         expect(code, file).not.toMatch(/approved|guarantee|offer|limit/i);
      }
      expect(readFileSync('src/app/screen/deal/FirstLoanLine.tsx', 'utf8')).toContain('usually');
   });
});

/** The screen is counted one tick after it is drawn, behind the page's own count. */
const tick = () => act(() => void vi.advanceTimersByTime(1));
const waitOver = () => act(() => void vi.advanceTimersByTime(LOAN_LINE_WAIT_MS + 1));

describe('"Before you record"', () => {
   let container: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      vi.useFakeTimers();
      counted.step.mockClear();
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });
   afterEach(() => {
      act(() => root.unmount());
      container.remove();
      vi.useRealTimers();
   });
   const draw = (props: Record<string, unknown>) =>
      act(() => root.render(createElement(RecordReadyCard, { onReady: () => undefined, maxSeconds: 45, ...props })));
   const steps = (name: string) => counted.step.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);
   const button = () => container.querySelector('button');

   it('shows the amount only when the server asked for it', () => {
      draw({ firstLoan: { answer: DEAL } });
      expect(line(container)?.textContent).toContain(AMOUNT);
      expect(line(container)?.textContent).toContain(TOTAL);
      expect(line(container)?.getAttribute('aria-hidden')).toBeNull();
      tick();
      expect(steps('ready_card')).toEqual([{ amount_shown: true }]);
   });

   it('is a finished card without it: no line, all four tips, one button', () => {
      draw({ firstLoan: { answer: null } });
      expect(line(container)).toBeNull();
      expect(container.textContent).not.toContain('$');
      for (const [, tip] of READY_TIPS) expect(container.textContent).toContain(tip);
      expect(READY_TIPS).toHaveLength(4);
      expect(container.querySelectorAll('button')).toHaveLength(1);
      expect(container.textContent).toContain('Up to 45 seconds');
      tick();
      expect(steps('ready_card')).toEqual([{ amount_shown: false }]);
      // No deal passed at all (the old call) is the same.
      draw({});
      expect(line(container)).toBeNull();
   });

   it('says how long THIS video may be', () => {
      draw({ maxSeconds: 15 });
      expect(container.textContent).toContain('Up to 15 seconds');
      expect(container.textContent).not.toContain('45');
   });

   it('waits a moment for the answer: a quick "no" draws the plain card, with no empty room', () => {
      draw({ firstLoan: { answer: undefined } });
      expect(button()).toBeNull();
      expect(line(container)).toBeNull();
      draw({ firstLoan: { answer: null } });
      expect(button()).not.toBeNull();
      expect(line(container)).toBeNull();
      tick();
      expect(steps('ready_card')).toEqual([{ amount_shown: false }]);
   });

   it('a quick "yes" is counted as seen WITH the amount', () => {
      draw({ firstLoan: { answer: undefined } });
      draw({ firstLoan: { answer: DEAL } });
      expect(line(container)?.getAttribute('aria-hidden')).toBeNull();
      tick();
      expect(steps('ready_card')).toEqual([{ amount_shown: true }]);
   });

   it('an answer slower than the wait fills the room that was kept; counted once, when it is settled', () => {
      draw({ firstLoan: { answer: undefined } });
      waitOver();
      expect(button()).not.toBeNull();
      expect(line(container)?.getAttribute('aria-hidden')).toBe('true');
      // Not counted yet: what it would say about the amount is not final.
      expect(steps('ready_card')).toEqual([]);
      draw({ firstLoan: { answer: DEAL } });
      expect(line(container)?.getAttribute('aria-hidden')).toBeNull();
      tick();
      draw({ firstLoan: { answer: DEAL } });
      tick();
      expect(steps('ready_card')).toEqual([{ amount_shown: true }]);
   });

   it('a failed answer after the wait leaves the room empty; a tap before it counts the card then', () => {
      draw({ firstLoan: { answer: undefined } });
      waitOver();
      act(() => button()?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      expect(steps('ready_card')).toEqual([{ amount_shown: false }]);
      expect(steps('ready_tapped')).toEqual([{ amount_shown: false }]);
      draw({ firstLoan: { answer: null } });
      expect(line(container)?.getAttribute('aria-hidden')).toBe('true');
      tick();
      expect(steps('ready_card')).toHaveLength(1);
   });

   it('a "no" known at the start is never shown later', () => {
      draw({ firstLoan: { answer: null } });
      draw({ firstLoan: { answer: DEAL } });
      expect(line(container)).toBeNull();
   });

   it('counts the tap with what was on the screen, and nothing in the preview', () => {
      const onReady = vi.fn();
      draw({ firstLoan: { answer: DEAL }, onReady });
      act(() => button()?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      expect(onReady).toHaveBeenCalledTimes(1);
      expect(steps('ready_tapped')).toEqual([{ amount_shown: true }]);

      counted.step.mockClear();
      draw({ firstLoan: { answer: DEAL }, onReady, quiet: true });
      tick();
      act(() => button()?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      expect(onReady).toHaveBeenCalledTimes(2);
      expect(counted.step).not.toHaveBeenCalled();
   });

   it('the new step names are not screens: a stopped person stays on the question they are on', () => {
      for (const step of ['ready_card', 'ready_tapped']) {
         expect(isInterviewScreen(step)).toBe(false);
         expect(interviewProblemOf(step, { amount_shown: true })).toBeNull();
      }
      expect(isInterviewScreen('q:intro')).toBe(true);
   });
});

describe('Connect Messenger', () => {
   let container: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      vi.useFakeTimers();
      window.localStorage.clear();
      counted.posthog.mockClear();
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });
   afterEach(() => {
      act(() => root.unmount());
      container.remove();
      vi.useRealTimers();
   });
   const draw = async (props: Record<string, unknown>) => {
      await act(async () => {
         root.render(
            createElement(ConnectStep, {
               userId: 'user-1',
               displayName: 'Maria',
               onBack: vi.fn(),
               onSubmitted: vi.fn(),
               mode: 'call',
               ...props
            })
         );
      });
      await act(async () => {
         await Promise.resolve();
      });
      tick();
   };
   const events = (name: string) => counted.posthog.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

   it('shows the amount at sign-up, under "Connect Facebook", and counts the screen once', async () => {
      await draw({ context: 'kyc', firstLoan: { answer: DEAL } });
      expect(container.textContent).toContain('Connect Facebook');
      expect(line(container)?.textContent).toContain(AMOUNT);
      expect(line(container)?.textContent).toContain(pesos(FIRST_LOAN.amount, SAMPLE_RATE));
      await draw({ context: 'kyc', firstLoan: { answer: DEAL } });
      expect(events('connect_step_seen')).toEqual([{ amount_shown: true, missed_call: false }]);
   });

   it('shows none when the server said no, after a missed call, or outside sign-up', async () => {
      await draw({ context: 'kyc', firstLoan: { answer: null } });
      expect(line(container)).toBeNull();
      expect(container.textContent).not.toContain('$');
      expect(events('connect_step_seen')).toEqual([{ amount_shown: false, missed_call: false }]);

      act(() => root.unmount());
      root = createRoot(container);
      await draw({ context: 'kyc', firstLoan: { answer: DEAL }, missedCall: true });
      expect(container.textContent).toContain('We missed you!');
      expect(line(container)).toBeNull();

      act(() => root.unmount());
      root = createRoot(container);
      counted.posthog.mockClear();
      await draw({ context: 'loan', firstLoan: { answer: DEAL } });
      expect(line(container)).toBeNull();
      await draw({ context: 'loan' });
      expect(line(container)).toBeNull();
      expect(events('connect_step_seen')).toEqual([]);
   });

   it('a slow answer is counted when it is settled, with the amount they then see', async () => {
      await draw({ context: 'kyc', firstLoan: { answer: undefined } });
      expect(line(container)?.getAttribute('aria-hidden')).toBe('true');
      expect(events('connect_step_seen')).toEqual([]);
      await draw({ context: 'kyc', firstLoan: { answer: DEAL } });
      expect(line(container)?.getAttribute('aria-hidden')).toBeNull();
      expect(events('connect_step_seen')).toEqual([{ amount_shown: true, missed_call: false }]);
   });

   it('"Look around first" before the answer counts the screen then, and says what was on it', async () => {
      const onBack = vi.fn();
      await draw({ context: 'kyc', firstLoan: { answer: undefined }, onBack });
      const leave = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Look around first');
      await act(async () => {
         leave?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(onBack).toHaveBeenCalledTimes(1);
      expect(events('connect_step_seen')).toEqual([{ amount_shown: false, missed_call: false }]);
      expect(events('connect_step_left')).toEqual([{ amount_shown: false }]);
      await draw({ context: 'kyc', firstLoan: { answer: DEAL }, onBack });
      expect(events('connect_step_seen')).toHaveLength(1);
   });

   it('counts nothing in the preview', async () => {
      await draw({ context: 'kyc', firstLoan: { answer: DEAL }, quiet: true });
      expect(line(container)).not.toBeNull();
      expect(events('connect_step_seen')).toEqual([]);
   });
});

describe('languages', () => {
   const lists = { fil: filipinoByScreen, id: indonesianByScreen, th: thaiByScreen, vi: vietnameseByScreen };
   /** Every text the page translator would see: text nodes outside data-i18n-skip, and picture descriptions. */
   const wordsOn = (el: Element): string[] => {
      const out: string[] = [];
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
         const text = node.textContent?.trim();
         if (text && !node.parentElement?.closest('[data-i18n-skip]')) out.push(text);
      }
      for (const img of Array.from(el.querySelectorAll('img[alt]'))) out.push(img.getAttribute('alt') ?? '');
      return out;
   };
   const drawn = (seconds: number) => {
      const box = document.createElement('div');
      const root = createRoot(box);
      act(() =>
         root.render(
            createElement(RecordReadyCard, { onReady: () => undefined, maxSeconds: seconds, quiet: true, firstLoan: { answer: DEAL } })
         )
      );
      const words = wordsOn(box);
      act(() => root.unmount());
      return words;
   };

   it('has every English text on the card and the loan line in Filipino, Indonesian, Thai and Vietnamese', () => {
      const texts = [...new Set([...drawn(45), ...drawn(15)])];
      // What is really on the screen, not a list typed by hand: the title, the seconds, four tips, the button, the line.
      expect(texts).toEqual(
         expect.arrayContaining(['First loans are usually', 'You pay back', 'Up to 45 seconds', 'Up to 15 seconds', 'I’m ready'])
      );
      expect(texts.length).toBeGreaterThanOrEqual(10);
      for (const text of texts) {
         // Emoji stand alone and are the same in every language.
         if (!/[a-z]/i.test(text)) continue;
         for (const [lang, list] of Object.entries(lists)) {
            expect(list[text], `${lang}: ${text}`).toBeTruthy();
            expect(list[text], `${lang}: ${text}`).not.toBe(text);
         }
      }
      // The numbers are kept as they are in every language.
      for (const list of Object.values(lists)) {
         expect(list['Up to 45 seconds']).toContain('45');
         expect(list['Up to 15 seconds']).toContain('15');
      }
   });

   it('never reads as a promise, and never as if the video could be left out', () => {
      const all = [...drawn(45), ...Object.values(lists).flatMap((list) => drawn(45).map((text) => list[text] ?? ''))].join(' | ');
      expect(all).toContain('usually');
      expect(all).not.toMatch(/approved|guarantee|offer|skip|optional|will get|limit/i);
   });
});
