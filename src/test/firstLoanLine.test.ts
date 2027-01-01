// The small loan line on Connect Messenger (sign-up) and above the tips on the first record screen: shown only to someone the server says
// never had a loan; hidden when the answer is "no", slow or failed, after a missed call and when the call comes first;
// no pesos without a rate; the numbers come from FIRST_LOAN; the screen waits a moment for the answer, so a quick "no"
// leaves no empty room; a slower answer fills the room that was kept and moves nothing; the screen is counted once,
// after the answer is settled; every English text on it has a translation in the four other languages.
import { act, createElement } from 'react';

import { readFileSync, statSync } from 'node:fs';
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
import { keepsLoanLineRoom, type LoanLineAnswer, LOAN_LINE_WAIT_MS, loanLineView, previewLoanDeal, SAMPLE_RATE, signupLoanDeal } from '@/lib/firstLoanLine';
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

const { default: RecordTips, READY_TIPS } = await import('@/app/screen/RecordTips');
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
      const files = ['src/app/screen/deal/FirstLoanLine.tsx', 'src/app/screen/RecordTips.tsx', 'src/lib/firstLoanLine.ts'];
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

describe('the tips on the record screen', () => {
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
   const draw = (answer: LoanLineAnswer, quiet = false) => act(() => root.render(createElement(RecordTips, { answer, quiet })));
   const steps = (name: string) => counted.step.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);
   const both = (seen: object[]) => {
      expect(steps('ready_card')).toEqual(seen);
      expect(steps('ready_tapped')).toEqual(seen);
   };

   it('the amount, the four tips and Emma’s line; counted once under both old names', () => {
      draw(DEAL);
      expect(line(container)?.textContent).toContain(AMOUNT);
      expect(line(container)?.textContent).toContain(TOTAL);
      expect(READY_TIPS).toHaveLength(4);
      for (const [picture, tip] of READY_TIPS) {
         expect(container.textContent).toContain(tip);
         expect(container.querySelector(`img[src="${picture}"]`)).not.toBeNull();
         expect(statSync(`public${picture}`).size).toBeLessThan(20_000);
      }
      expect(container.textContent).toContain('Just be yourself.');
      // The one button is Record, under it.
      expect(container.querySelector('button')).toBeNull();
      tick();
      draw(DEAL);
      tick();
      both([{ amount_shown: true }]);
   });

   it('nothing to show: no line and no empty room, and it never comes later', () => {
      draw(null);
      expect(line(container)).toBeNull();
      expect(container.textContent).not.toContain('$');
      tick();
      both([{ amount_shown: false }]);
      draw(DEAL);
      expect(line(container)).toBeNull();
   });

   it('a late answer fills the room that was kept; counted when it is settled', () => {
      draw(undefined);
      expect(line(container)?.getAttribute('aria-hidden')).toBe('true');
      tick();
      both([]);
      draw(DEAL);
      expect(line(container)?.getAttribute('aria-hidden')).toBeNull();
      tick();
      both([{ amount_shown: true }]);
   });

   it('counts nothing in the preview', () => {
      draw(DEAL, true);
      tick();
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
   const drawn = () => {
      const box = document.createElement('div');
      const root = createRoot(box);
      act(() =>
         root.render(
            createElement(RecordTips, { quiet: true, answer: DEAL })
         )
      );
      const words = wordsOn(box);
      act(() => root.unmount());
      return words;
   };

   it('has every English text on the card and the loan line in Filipino, Indonesian, Thai and Vietnamese', () => {
      const texts = [...new Set([...drawn(), 'Up to 45 seconds', 'Up to 15 seconds'])];
      // What is really on the screen, not a list typed by hand: four tips, Emma’s line, the loan line; the seconds stand with what to say.
      expect(texts).toEqual(
         expect.arrayContaining(['First loans are usually', 'You pay back', 'Up to 45 seconds', 'Up to 15 seconds', 'Quiet place'])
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
