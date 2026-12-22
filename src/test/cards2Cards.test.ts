import { act, createElement, type FunctionComponent, type ReactNode } from 'react';

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AtTopCard from '@/components/cards2/AtTopCard';
import { CARDS2_BANNED, CARDS2_COPY, type Cards2Copy } from '@/components/cards2/copy';
import EarlyPayerCard from '@/components/cards2/EarlyPayerCard';
import EarnCard from '@/components/cards2/EarnCard';
import ShareCard from '@/components/cards2/ShareCard';
import { shareInvite } from '@/components/cards2/shareInvite';
import SpinRestingCard from '@/components/cards2/SpinRestingCard';
import { FeeDiscountLine } from '@/components/feeDiscount/FeeDiscountLine';

import { whichLoanView } from '@/lib/whichLoan';
import '@/test/showRaiseAmounts';
import LimitClaimCard from '@/views/dashboard-v2/components/LimitClaimCard';
import LimitSpinWheel, { FIRST_LADDER_SLICE_VALUES } from '@/views/dashboard-v2/components/LimitSpinWheel';
import { getLostSpinView, tierWheelSlices } from '@/views/dashboard-v2/limitSpinDisplay';
import WhichLoanCard from '@/views/dashboard/components/WhichLoanCard';

// Cards v2 with VITE_CARDS_V2=true: every card and state renders from the props the existing hooks give,
// in English and Filipino, with no banned words, nothing red and no sound. Made-up numbers.

const state = {
   locale: 'en',
   claims: { total: 10, sureWaiting: false },
   claimAnswer: { claimed: 10, newLimit: 25 } as { claimed: number; newLimit: number } | null,
   ceiling: { ceiling: 45 } as { ceiling: number } | null,
   borrowAgain: null as number | null
};
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: state.locale }) }));
vi.mock('@/hooks/useLimitClaims', () => ({
   useLimitClaims: () => ({ claims: state.claims, known: true }),
   useClaimLimitIncrease: () => ({
      isPending: false,
      isError: false,
      mutate: (_: unknown, options?: { onSuccess?: (answer: unknown) => void }) => {
         state.claims = { total: 0, sureWaiting: false };
         options?.onSuccess?.(state.claimAnswer);
      }
   })
}));
vi.mock('@/hooks/useBorrowAgain', () => ({ useBorrowAgain: ({ enabled }: { enabled: boolean }) => (enabled ? state.borrowAgain : null) }));
vi.mock('@/hooks/useLimitCeiling', () => ({
   useLimitCeilingState: () => ({ ceiling: state.ceiling, known: true }),
   LIMIT_CEILING_QUERY_KEY: ['my-limit-ceiling']
}));

const LANGS = ['en', 'fil'] as const;
const text = (markup: string) =>
   markup
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#x27;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
const ssr = (type: unknown, props: Record<string, unknown>) =>
   renderToStaticMarkup(createElement(type as FunctionComponent<Record<string, unknown>>, props));
const expectClean = (words: string) => {
   for (const banned of CARDS2_BANNED) expect(words).not.toMatch(banned);
};

let container: HTMLDivElement;
let root: Root | null = null;
const mount = async (node: ReactNode) => {
   root = createRoot(container);
   await act(async () => root?.render(node));
};
const click = async (el: Element | null) => {
   expect(el).not.toBeNull();
   await act(async () => (el as HTMLElement).click());
};
const q = (selector: string) => container.querySelector(selector);
const reduced = (on: boolean) => {
   Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({ matches: on && query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} })
   });
};

beforeEach(() => {
   vi.stubEnv('VITE_CARDS_V2', 'true');
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   container = document.createElement('div');
   document.body.appendChild(container);
   Object.assign(state, {
      locale: 'en',
      claims: { total: 10, sureWaiting: false },
      claimAnswer: { claimed: 10, newLimit: 25 },
      ceiling: { ceiling: 45 },
      borrowAgain: null
   });
   reduced(true);
});
afterEach(() => {
   if (root) act(() => root?.unmount());
   root = null;
   container.remove();
   vi.unstubAllEnvs();
   vi.useRealTimers();
});

describe('A1 your limit grew (claim card)', () => {
   it.each(LANGS)('claim, then the tap: the dial ends on the server’s new limit (%s)', async (lang) => {
      state.locale = lang;
      await mount(createElement(LimitClaimCard));
      expect(q('[data-testid="limit-claim-card"]')).not.toBeNull();
      const button = q('[data-testid="limit-claim-button"]');
      expect(button?.textContent).toBe(lang === 'en' ? 'Claim' : 'Kunin');
      // How much is never said before the tap (George, 2026-12-17).
      expect(q('[data-testid="cards2-tag"]')?.textContent).toBe('+$?');
      expect(container.textContent).not.toMatch(/\$\d/);
      await click(button);
      const done = q('[data-testid="limit-claim-done"]');
      expect(done?.getAttribute('data-state')).toBe('after');
      expect(done?.className).toContain(' on');
      expect(q('[data-testid="cards2-tag"]')?.textContent).toBe('+$10');
      expect(q('[data-testid="growing-dial-number"]')?.textContent).toBe('$25');
      expect(q('[data-testid="limit-dial"]')?.getAttribute('data-fraction')).toBe('1.000');
      // The amounts are shown in this suite, and still never how high it can go ($45).
      expect(container.innerHTML).not.toContain('$45');
      expect(container.textContent).toContain(lang === 'en' ? 'Your limit grew.' : 'Lumaki ang limit mo.');
      expect(container.textContent).toContain(lang === 'en' ? 'New limit: $25' : 'Bagong limit: $25');
      expectClean(container.textContent ?? '');
      await click(q('[data-testid="cards2-nice"]'));
      expect(container.innerHTML).toBe('');
   });

   it.each(LANGS)('after the tap: confetti and ONE step, "Request a new loan", that opens the loan form (%s)', async (lang) => {
      state.locale = lang;
      state.borrowAgain = 15;
      const assign = vi.fn();
      vi.stubGlobal('location', { ...window.location, assign });
      await mount(createElement(LimitClaimCard));
      // Before the tap: only Claim.
      expect(q('[data-testid="limit-claim-request"]')).toBeNull();
      expect(q('.confetti')).toBeNull();
      await click(q('[data-testid="limit-claim-button"]'));
      expect(q('.confetti')).not.toBeNull();
      const request = q('[data-testid="limit-claim-request"]');
      expect(request?.textContent).toBe(lang === 'en' ? 'Request a new loan' : 'Mag-request ng bagong loan');
      expectClean(container.textContent ?? '');
      await click(request);
      expect(assign).toHaveBeenCalledWith('/request-board?applyLoan=1');
      // "Later" only closes the card.
      await click(q('[data-testid="cards2-nice"]'));
      expect(container.innerHTML).toBe('');
      vi.unstubAllGlobals();
   });

   it('a loan is still open (a request would be refused): no request button, only "Nice"', async () => {
      await mount(createElement(LimitClaimCard));
      await click(q('[data-testid="limit-claim-button"]'));
      expect(q('[data-testid="limit-claim-request"]')).toBeNull();
      expect(q('[data-testid="cards2-nice"]')?.textContent).toBe('Nice');
   });

   it('nothing claimed (another tab): no celebration; no top known: the same card', async () => {
      state.claimAnswer = null;
      await mount(createElement(LimitClaimCard));
      await click(q('[data-testid="limit-claim-button"]'));
      // The server's fresh answer (nothing waiting) re-renders the card.
      await act(async () => root?.render(createElement(LimitClaimCard)));
      expect(container.innerHTML).toBe('');
      act(() => root?.unmount());
      state.claims = { total: 3, sureWaiting: false };
      state.claimAnswer = { claimed: 3, newLimit: 18 };
      state.ceiling = null;
      await mount(createElement(LimitClaimCard));
      await click(q('[data-testid="limit-claim-button"]'));
      expect(q('[data-testid="growing-dial-number"]')?.textContent).toBe('$18');
   });

   it('with motion, the moment plays once after the answer', async () => {
      reduced(false);
      vi.useFakeTimers();
      await mount(createElement(LimitClaimCard));
      await click(q('[data-testid="limit-claim-button"]'));
      expect(q('[data-testid="limit-claim-done"]')?.getAttribute('data-state')).toBe('claimed');
      await act(async () => {
         await vi.advanceTimersByTimeAsync(80);
      });
      expect(q('[data-testid="limit-claim-done"]')?.getAttribute('data-state')).toBe('after');
   });
});

describe('A2 / B4 at the top', () => {
   const card = (banked: number, variant: 'steps' | 'flag' = 'flag', showIncome = true, copy: Cards2Copy = CARDS2_COPY.en) =>
      ssr(AtTopCard, { copy, variant, limit: 35, banked, showIncome, onIncome: () => undefined, onLater: () => undefined });

   it('0 boosts: no bar', () => {
      const html = card(0);
      expect(html).not.toContain('cards2-boosts');
      expect(text(html)).toContain('There’s more to unlock');
      expect(text(html)).toContain('$35 is your limit for now.');
      expect(text(html)).toContain('Show my income');
   });
   it.each([2, 5])('%i boosts: that many gold segments of 5', (count) => {
      const html = card(count, 'steps');
      expect(html).toContain('data-testid="cards2-boosts"');
      expect(html.match(/<i class="on"/g)?.length).toBe(count);
      expect(text(html)).toContain(`${count} saved`);
      expect(text(html)).toContain('Your boosts land when your limit can grow.');
   });
   it('no income offer: one purple "Nice" instead; Filipino', () => {
      const html = card(0, 'flag', false, CARDS2_COPY.fil);
      expect(text(html)).toContain('May mas mataas pa');
      expect(text(html)).not.toContain('Ipakita ang kita ko');
      expect(html.match(/class="[^"]*\bgo\b/g)?.length).toBe(1);
   });
});

describe('B1–B3 the spin', () => {
   const landedValue = () => {
      const wheel = q('[data-testid="cards2-wheel"]');
      const n = Number(wheel?.querySelector('svg')?.getAttribute('data-slices'));
      const angle = Number(wheel?.getAttribute('data-angle'));
      const under = (((-angle % 360) + 360) % 360) / (360 / n);
      const index = Math.round(under) % n;
      return wheel?.querySelector(`[data-slice="${index}"]`)?.getAttribute('data-value');
   };

   it('the wheel shows exactly the server’s slices, lands on the drawn amount, the sign pushes to the new limit', async () => {
      const slices = tierWheelSlices([1, 2], 2);
      await mount(
         createElement(LimitSpinWheel, { amount: 2, toLimit: 17, ceiling: 25, sliceValues: slices, teaser: false, sharkOffer: false })
      );
      const values = [...container.querySelectorAll('[data-slice]')].map((g) => g.getAttribute('data-value'));
      expect(values).toEqual(slices?.map(String));
      expect(new Set(text(q('svg')?.outerHTML ?? '').split(' '))).toEqual(new Set(['+$1', '+$2', 'again']));
      await click(q('[data-testid="cards2-spin-hub"]'));
      expect(landedValue()).toBe('2');
      expect(q('[data-testid="cards2-ticket"]')?.textContent).toContain('+$2');
      expect(q('[data-sign] .old')?.textContent).toBe('$15');
      expect(q('[data-sign] .new')?.textContent).toBe('$17');
      expect(container.textContent).toContain('Nice spin!');
      // On their rule since the switch: no "bonus spin" offer.
      expect(container.textContent).not.toContain('Shark Chomp');
   });

   it('no list from the server: the first spin ladder’s own slices; a raise that waits for Claim never moves the sign', async () => {
      await mount(createElement(LimitSpinWheel, { amount: 3, toLimit: 18, ceiling: 35, teaser: false, claimWaits: true }));
      const values = [...container.querySelectorAll('[data-slice]')].map((g) => g.getAttribute('data-value'));
      expect(values).toEqual(FIRST_LADDER_SLICE_VALUES.map(String));
      await click(q('[data-testid="cards2-spin-hub"]'));
      expect(landedValue()).toBe('3');
      expect(q('[data-sign] .old')).toBeNull();
      expect(q('[data-sign] .new')?.textContent).toBe('$15');
      expect(container.textContent).toContain('Play Shark Chomp for a bonus spin');
   });

   it('a +$1 no slice shows: the slice it stops on is relabelled to match', async () => {
      await mount(createElement(LimitSpinWheel, { amount: 1, toLimit: 35, ceiling: 35, teaser: false }));
      await click(q('[data-testid="cards2-spin-hub"]'));
      expect(landedValue()).toBe('1');
      expect(q('[data-testid="cards2-ticket"]')?.textContent).toContain('+$1');
   });

   it.each(LANGS)('a miss: lands on "again", "Try again next time", no notch bar (%s)', async (lang) => {
      state.locale = lang;
      const lost = getLostSpinView({ locale: lang });
      await mount(
         createElement(LimitSpinWheel, {
            amount: 0,
            toLimit: 15,
            ceiling: 25,
            sliceValues: tierWheelSlices([1, 2]),
            teaser: false,
            lost,
            sharkOffer: false
         })
      );
      await click(q('[data-testid="cards2-spin-hub"]'));
      expect(landedValue()).toBe('again');
      expect(q('[data-testid="limit-spin-lost"]')?.textContent).toBe(lang === 'en' ? 'Try again next time' : 'Subukan ulit sa susunod');
      expect(q('[data-testid="cards2-ticket"]')).toBeNull();
      // The bar to a sure +$1 is gone (2026-12-06).
      expect(q('[data-testid="cards2-notch"]')).toBeNull();
      expect(container.textContent).not.toMatch(/for sure|sigurado/);
      expect(container.textContent).toContain(
         lang === 'en' ? 'No raise this time. Thank you for paying.' : 'Walang dagdag ngayon. Salamat sa pagbabayad.'
      );
      expect(q('[data-sign] .new')?.textContent).toBe('$15');
      expectClean(container.textContent ?? '');
   });

   it('a miss with no slice list: no wheel, the words only', async () => {
      const lost = getLostSpinView({ locale: 'en' });
      await mount(createElement(LimitSpinWheel, { amount: 0, toLimit: 15, lost }));
      expect(q('[data-testid="cards2-wheel"]')).toBeNull();
      expect(q('[data-testid="limit-spin-lost"]')).not.toBeNull();
   });

   it('Shark bonus on the ticket; the save fails once, then the card gives up; no sound, no buzz', async () => {
      const audio = vi.fn();
      const vibrate = vi.fn();
      (window as unknown as { AudioContext: unknown }).AudioContext = audio;
      Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
      const onDone = vi.fn(async () => false);
      const onGiveUp = vi.fn();
      await mount(createElement(LimitSpinWheel, { amount: 3, bonus: 1, toLimit: 19, ceiling: 35, teaser: false, onDone, onGiveUp }));
      await click(q('[data-testid="cards2-spin-hub"]'));
      expect(container.textContent).toContain('🦈 Shark bonus +$1');
      expect(q('[data-sign] .new')?.textContent).toBe('$19');
      await click(q('[data-testid="cards2-nice"]'));
      expect(container.textContent).toContain('Couldn’t save. Try again.');
      await click(q('[data-testid="cards2-nice"]'));
      expect(onGiveUp).toHaveBeenCalledTimes(1);
      expect(audio).not.toHaveBeenCalled();
      expect(vibrate).not.toHaveBeenCalled();
   });

   it('a raise that is all Shark bonus: no wheel to spin, the bonus on the ticket and labelled', async () => {
      await mount(createElement(LimitSpinWheel, { amount: 0, bonus: 1, toLimit: 16, ceiling: 35 }));
      expect(q('[data-testid="cards2-wheel"]')).toBeNull();
      expect(q('[data-testid="cards2-ticket"]')?.textContent).toContain('+$1');
      expect(q('[data-testid="cards2-ticket"]')?.textContent).toContain('🦈 Shark bonus +$1');
      expect(q('[data-sign] .old')?.textContent).toBe('$15');
      expect(q('[data-sign] .new')?.textContent).toBe('$16');
   });

   it('the teaser: the first spin may stop on "again", then "One more spin!", then the real result', async () => {
      const random = vi.spyOn(Math, 'random').mockReturnValue(0.1);
      await mount(createElement(LimitSpinWheel, { amount: 4, toLimit: 19, ceiling: 35 }));
      await click(q('[data-testid="cards2-spin-hub"]'));
      expect(landedValue()).toBe('again');
      expect(container.textContent).toContain('One more spin!');
      await click(q('[data-testid="cards2-spin-hub"]'));
      expect(landedValue()).toBe('4');
      random.mockRestore();
   });

   describe('resting', () => {
      const card = (props: Record<string, unknown>, copy: Cards2Copy = CARDS2_COPY.en) =>
         ssr(SpinRestingCard, { copy, wait: 'countdown', label: 'Fri, Dec 4', bonus: true, onPlay: () => undefined, ...props });
      it.each(LANGS)('the open date on the chalkboard (%s)', (lang) => {
         const html = card({}, CARDS2_COPY[lang]);
         expect(html).toContain('data-testid="cards2-chalk"');
         expect(text(html)).toContain('Fri, Dec 4');
         expect(text(html)).toContain(lang === 'en' ? 'Your spin is resting' : 'Nagpapahinga ang spin mo');
         expect(text(html)).not.toMatch(/\+\$\d/);
         expectClean(text(html));
      });
      it('no readable date: no chalkboard; almost ready; 8 AM; the plain game line', () => {
         expect(card({ label: null })).not.toContain('cards2-chalk');
         expect(text(card({ label: null }))).toContain('Your spin opens soon');
         expect(card({ wait: 'almost' })).not.toContain('cards2-chalk');
         expect(text(card({ wait: 'opens8' }))).toContain('8 AM');
         expect(text(card({ bonus: false }))).not.toContain('Earn a bonus');
      });
   });
});

describe('C1 Early Payer medal', () => {
   it.each(LANGS)('the earned amount on the price tag (%s)', (lang) => {
      const html = ssr(EarlyPayerCard, { amount: 1, copy: CARDS2_COPY[lang] });
      expect(html).toContain('data-testid="early-payer-medal"');
      expect(text(html)).toContain('−$1');
      expect(text(html)).toContain(lang === 'en' ? 'on your next fee' : 'sa susunod mong fee');
      expectClean(text(html));
   });
});

describe('D1 / D2 Earn with Moodeng (auto-playing explainer, one real action: share)', () => {
   const LINK = 'https://moodeng.app/invite/SAMPLE0';
   const earn = (props: Record<string, unknown> = {}) =>
      createElement(EarnCard, {
         copy: CARDS2_COPY.en,
         rewardUsd: 2,
         bonusEvery: 10,
         bonusUsd: 20,
         stamps: 3,
         link: LINK,
         onShare: async () => 'shared' as const,
         ...props
      });
   const card = () => q('[data-testid="cards2-earn"]');
   const tick = async (ms: number) => {
      await act(async () => {
         await vi.advanceTimersByTimeAsync(ms);
      });
   };

   it.each([
      [2, 10, 20, 3],
      [5, 8, 15, 8]
   ])(
      'each step plays by itself, once, with the server’s amounts (%i per friend, every %i stamps %i more, %i filled)',
      async (reward, every, bonus, filled) => {
         reduced(false);
         vi.useFakeTimers();
         await mount(earn({ rewardUsd: reward, bonusEvery: every, bonusUsd: bonus, stamps: filled }));
         // Step 1: the plane has not flown yet, then flies by itself.
         expect(card()?.getAttribute('data-step')).toBe('1');
         expect(q('.st.s1')?.className).not.toContain('sent');
         await tick(400);
         expect(q('.st.s1')?.className).toContain('sent');
         // Step 2: the calendar ticks by itself.
         await click(q('[data-testid="cards2-next"]'));
         expect(q('.st.s2')?.className).not.toContain('paid');
         await tick(400);
         expect(q('.st.s2')?.className).toContain('paid');
         // Step 3: the stamp lands with the real amount.
         await click(q('[data-testid="cards2-next"]'));
         await tick(400);
         expect(q('.st.s3')?.className).toContain('stamped');
         expect(q('.st.s3 .plus2')?.textContent).toBe(`+$${reward}`);
         expect(q('.st.s3 .cap')?.textContent).toBe(`You get a stamp and $${reward}.`);
         // A tap on the picture replays it.
         await click(q('[data-testid="cards2-stage-3"]'));
         expect(q('.st.s3')?.className).not.toContain('stamped');
         await tick(400);
         expect(q('.st.s3')?.className).toContain('stamped');
         // The last step: their link, their real stamp card, ONE purple "Share my link".
         await click(q('[data-testid="cards2-next"]'));
         expect(card()?.getAttribute('data-step')).toBe('4');
         expect(q('[data-testid="cards2-link"]')?.textContent).toBe(LINK);
         expect(container.textContent).toContain(`$${reward} for each friend who pays on time.`);
         expect(q('.st.s4 .stamps')?.querySelectorAll('li').length).toBe(every);
         expect(q('.st.s4 .stamps')?.querySelectorAll('li.on').length).toBe(filled);
         expect(q('.st.s4 .gift b')?.textContent).toBe(`+$${bonus}`);
         expect(q('[data-testid="cards2-share"]')?.textContent).toBe('Share my link');
         expect(container.querySelectorAll('.go').length).toBe(1);
         expectClean(container.textContent ?? '');
      }
   );

   it('the dots and back move between steps; nothing is a drag handle or hints at one', async () => {
      await mount(earn());
      await click(container.querySelectorAll('.dots .dot')[2]);
      expect(card()?.getAttribute('data-step')).toBe('3');
      await click(q('.bk'));
      expect(card()?.getAttribute('data-step')).toBe('2');
      expect(container.querySelector('.tapme, button.plane, button.stamper, [draggable="true"]')).toBeNull();
      expect(container.textContent).not.toMatch(/drag|slide|tap|press|i-drag|i-tap/i);
      // "Share now" is there from the first steps.
      expect(q('[data-testid="cards2-share-now"]')?.textContent).toBe('Share now');
   });

   it('reduced motion: every step shows its end frame at once', async () => {
      reduced(true);
      vi.useFakeTimers();
      await mount(earn());
      expect(q('.st.s1')?.className).toContain('sent');
      await click(q('[data-testid="cards2-next"]'));
      expect(q('.st.s2')?.className).toContain('paid');
      await click(q('[data-testid="cards2-next"]'));
      expect(q('.st.s3')?.className).toContain('stamped');
   });

   it('share: the result "copied" shows "Copied"; no link yet = nothing to share', async () => {
      const onShare = vi.fn(async () => 'copied' as const);
      await mount(earn({ onShare, initialStep: 4 }));
      await click(q('[data-testid="cards2-share"]'));
      expect(onShare).toHaveBeenCalledTimes(1);
      expect(q('[data-testid="cards2-share-note"]')?.textContent).toBe('Copied');
      act(() => root?.unmount());
      await mount(earn({ onShare, link: '' }));
      expect((q('[data-testid="cards2-share-now"]') as HTMLButtonElement).disabled).toBe(true);
   });

   it('no share sheet and no clipboard: it shows the link to copy, never nothing', async () => {
      await mount(earn({ onShare: async () => 'failed' as const }));
      await click(q('[data-testid="cards2-share-now"]'));
      expect(card()?.getAttribute('data-step')).toBe('4');
      expect(q('[data-testid="cards2-link"]')?.textContent).toBe(LINK);
      expect(q('[data-testid="cards2-share-note"]')?.textContent).toBe('Copy your link above and send it.');
   });

   it('the share picture is drawn ahead once the link is known', async () => {
      const onPrepare = vi.fn();
      await mount(earn({ onPrepare }));
      expect(onPrepare).toHaveBeenCalledTimes(1);
   });

   describe('shareInvite', () => {
      const set = (key: string, value: unknown) => Object.defineProperty(navigator, key, { configurable: true, value });
      afterEach(() => {
         for (const key of ['share', 'canShare', 'clipboard']) set(key, undefined);
      });
      const draw = async () => new Blob(['x'], { type: 'image/png' });
      const args = { copy: CARDS2_COPY.en, code: 'SAMPLE0', link: LINK, caption: `Join me ${LINK}`, draw };

      it('no share sheet: the link is copied', async () => {
         const writeText = vi.fn(async () => undefined);
         set('clipboard', { writeText });
         expect(await shareInvite(args)).toBe('copied');
         expect(writeText).toHaveBeenCalledWith(LINK);
      });
      it('a share sheet that takes pictures gets the D2 picture and the message', async () => {
         const share = vi.fn(async () => undefined);
         set('share', share);
         set('canShare', () => true);
         expect(await shareInvite(args)).toBe('shared');
         const sent = share.mock.calls[0] as unknown as [{ files?: File[]; text: string }];
         expect(sent[0].files?.[0]?.type).toBe('image/png');
         expect(sent[0].text).toContain(LINK);
      });
      it('a share sheet without pictures gets the message and the link; closing it is not an error', async () => {
         const share = vi.fn(async () => undefined);
         set('share', share);
         set('canShare', () => false);
         expect(await shareInvite(args)).toBe('shared');
         expect(share).toHaveBeenCalledWith({ text: args.caption, url: LINK });
         set(
            'share',
            vi.fn(async () => Promise.reject(new DOMException('closed', 'AbortError')))
         );
         expect(await shareInvite(args)).toBe('cancelled');
      });
      it('a share sheet that refuses: falls back to copying', async () => {
         const writeText = vi.fn(async () => undefined);
         set(
            'share',
            vi.fn(async () => Promise.reject(new Error('not allowed')))
         );
         set('clipboard', { writeText });
         expect(await shareInvite(args)).toBe('copied');
         expect(writeText).toHaveBeenCalledWith(LINK);
      });
   });

   it.each(LANGS)('the share picture: no face, the code, the line (%s)', (lang) => {
      const html = ssr(ShareCard, { copy: CARDS2_COPY[lang], code: 'SAMPLE0' });
      expect(text(html)).toContain(
         lang === 'en' ? 'Small loans. No illegal OLAs, no 5-6.' : 'Maliit na loan. Hindi illegal OLA, walang 5-6.'
      );
      expect(text(html)).toContain('SAMPLE0');
      expect(html).not.toMatch(/selfie|shark-fighter|stamp-\d/);
   });
});

describe('E1–E3 which loan', () => {
   it.each(['grow', 'spin', 'top'] as const)('%s: today’s words, both handles, chosen by pressing twice', async (full) => {
      vi.useFakeTimers();
      const onChoose = vi.fn();
      const view = whichLoanView({ amount: 20, full }, 'en');
      await mount(createElement(WhichLoanCard, { view, onChoose }));
      expect(q('[data-testid="which-loan-card"]')?.className).toContain('which');
      expect(q('#which-loan-title')?.textContent).toBe('Which loan do you want?');
      expect(container.textContent).toContain(view.options[0].body);
      expect(container.textContent).toContain(view.options[1].body);
      expect(q('[data-testid="which-loan-slide-full"]')).not.toBeNull();
      expect(q('[data-testid="which-loan-slide-small"]')).not.toBeNull();
      const knob = q('[data-testid="which-loan-slide-full"] button');
      await click(knob);
      expect(container.textContent).toContain('Tap again to choose');
      await click(knob);
      await act(async () => {
         await vi.advanceTimersByTimeAsync(500);
      });
      expect(onChoose).toHaveBeenCalledWith('full');
   });
   it('Filipino', async () => {
      await mount(createElement(WhichLoanCard, { view: whichLoanView({ amount: 15, full: 'spin' }, 'fil'), onChoose: () => undefined }));
      expect(container.textContent).toContain('Aling loan ang gusto mo?');
      expect(container.textContent).toContain('Hiramin ang buong $15 mo. Bayaran at mag-spin.');
      expectClean(container.textContent ?? '');
   });
});

describe('F1 fee line', () => {
   it.each(LANGS)('the fee from the old amount to the new one, with the angel (%s)', async (lang) => {
      state.locale = lang;
      await mount(createElement(FeeDiscountLine, { amount: 20, total: 22, discount: 1 }));
      const line = q('[data-testid="fee-discount-line"]');
      expect(line?.getAttribute('data-state')).toBe('after');
      expect(q('.feev s')?.textContent).toBe('$2');
      expect(q('[data-testid="fee-discount-new-fee"]')?.textContent).toBe('$1');
      expect(container.textContent).toContain(lang === 'en' ? '−$1 for paying early' : '−$1 dahil maaga ang bayad');
      expect(container.textContent).toContain(
         lang === 'en' ? 'Your discount is used on this loan.' : 'Gagamitin ang discount mo sa loan na ito.'
      );
   });
   it('no discount: nothing', async () => {
      await mount(createElement(FeeDiscountLine, { amount: 20, total: 22, discount: 0 }));
      expect(container.innerHTML).toBe('');
   });
});

describe('words and colours', () => {
   const sample = (value: unknown): string[] =>
      typeof value === 'function' ? [String((value as (...args: number[]) => unknown)(7, 35))] : [String(value)];

   it('English and Filipino have the same strings, all filled in, and none is banned', () => {
      expect(Object.keys(CARDS2_COPY.fil).sort()).toEqual(Object.keys(CARDS2_COPY.en).sort());
      for (const lang of LANGS) {
         for (const [key, value] of Object.entries(CARDS2_COPY[lang])) {
            for (const words of sample(value)) {
               expect(words.trim(), `${lang}.${key}`).not.toBe('');
               expectClean(words);
            }
         }
      }
      // Filipino is really translated (a few words are the same in both: "Fee", "8 AM", the Shark bonus).
      const same = Object.keys(CARDS2_COPY.en).filter(
         (key) => sample(CARDS2_COPY.en[key as keyof Cards2Copy])[0] === sample(CARDS2_COPY.fil[key as keyof Cards2Copy])[0]
      );
      expect(same.sort()).toEqual(['eightAm', 'fee', 'sharkBonus']);
   });

   it('no amount is fixed in the words: every dollar figure comes from a number passed in', () => {
      for (const lang of LANGS) {
         for (const [key, value] of Object.entries(CARDS2_COPY[lang])) {
            if (typeof value === 'string') expect(value, `${lang}.${key}`).not.toMatch(/\$\d/);
         }
      }
   });

   it('nothing red in the cards’ colours', () => {
      const css = readFileSync(resolve(__dirname, '../components/cards2/cards2.css'), 'utf8');
      const sources = ['SpinWheelSvg.tsx', 'EarlyPayerCard.tsx', 'SpinCard.tsx', 'EarnCard.tsx'].map((file) =>
         readFileSync(resolve(__dirname, `../components/cards2/${file}`), 'utf8')
      );
      const hexes = [css, ...sources].join('\n').match(/#[0-9a-f]{6}\b/gi) ?? [];
      const red = hexes.filter((hex) => {
         const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
         return r > 170 && g < 110 && b < 110;
      });
      expect(red).toEqual([]);
   });

   it('the spin plays no sound', () => {
      const source = readFileSync(resolve(__dirname, '../components/cards2/SpinCard.tsx'), 'utf8');
      expect(source).not.toMatch(/AudioContext|\.vibrate\(|new Audio/);
   });
});
