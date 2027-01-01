// "A few questions about your money" on the dashboard (GAPS2.md part B, switch returning_card_home). Supabase mocked,
// a made-up borrower. The server decides who sees it (home_checkin_card, tested in
// supabase/tests/signup_no_papers.test.sql); here: what the card does with that answer.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MoneyNowHomeCard, {
   MONEY_CARD_COPY,
   MONEY_CARD_SNOOZE_MS,
   moneyCardSnoozed,
   readMoneyCardLater
} from '@/views/dashboard-v2/components/MoneyNowHomeCard';
import dashboardSource from '@/views/dashboard-v2/DashboardV2.tsx?raw';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   const calls: Array<{ fn: string; args: unknown }> = [];
   const state = { answered: false, switchOn: true };
   const client = {
      rpc: (fn: string, args?: unknown) => {
         calls.push({ fn, args });
         if (fn === 'home_checkin_card') {
            return Promise.resolve({
               data:
                  state.switchOn && !state.answered
                     ? { show: true, known: { work: 'job', rent: { mode: 'pay', amount: 3500 } } }
                     : { show: false },
               error: null
            });
         }
         if (fn === 'save_loan_checkin') {
            state.answered = true;
            return Promise.resolve({ data: true, error: null });
         }
         return Promise.resolve({ data: null, error: null });
      }
   };
   return { calls, client, state };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => true }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

// The full "Your money now" screens are tested with the loan form; here a stand-in that finishes the way it does:
// one save_loan_checkin through the real saveLoanCheckin, then onDone(saved).
vi.mock('@/components/aboutYou/MoneyNowStep', async () => {
   const { saveLoanCheckin } = await import('@/lib/loanCheckin');
   const React = await import('react');
   return {
      default: ({ onDone, onClose, known }: { onDone: (saved: boolean) => void; onClose?: () => void; known: Record<string, unknown> }) =>
         React.createElement(
            'div',
            { 'data-testid': 'money-step', 'data-known': JSON.stringify(known) },
            React.createElement(
               'button',
               {
                  'data-testid': 'finish',
                  onClick: async () => {
                     const ok = await saveLoanCheckin(
                        {
                           work: 'job',
                           jobstart: 'gt12',
                           worktime: { type: 'full', days: 6, hours: 8 },
                           side: { has: 'yes', from: ['ride'], amount: 2000 },
                           rent: { mode: 'share', amount: 2500 },
                           bills: { none: false, amount: 1200 },
                           debts: { has: 'yes', who: ['app', 'p56'], monthly: 1500, late: 'no' },
                           app: { used: 'yes', total: 4000, why: 'limit', gscore: 610 },
                           payback: 'payday',
                           backup: 'wait'
                        } as never,
                        false
                     );
                     onDone(ok);
                  }
               },
               'finish'
            ),
            onClose ? React.createElement('button', { 'data-testid': 'close', onClick: onClose }, 'later') : null
         )
   };
});

// A new made-up borrower each test: "Later" is also kept for the visit in memory.
let n = 0;
let USER = '';
let root: Root;
let el: HTMLDivElement;
const flush = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const mount = async (props: { locked?: boolean; language?: 'en' | 'fil' } = {}) => {
   await act(async () => {
      root.render(h(MoneyNowHomeCard, { userId: USER, language: props.language ?? 'en', locked: props.locked ?? false }));
   });
   await flush();
};
const card = () => el.querySelector('[data-testid="money-card-home"]');
const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement | undefined;
const click = async (b: Element | null | undefined) => {
   await act(async () => {
      (b as HTMLElement).click();
   });
   await flush();
};
const remount = async (props: { locked?: boolean } = {}) => {
   await act(async () => root.unmount());
   root = createRoot(el);
   await mount(props);
};

beforeEach(() => {
   USER = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
   window.localStorage.clear();
   supa.calls.length = 0;
   supa.state.answered = false;
   supa.state.switchOn = true;
   el = document.createElement('div');
   document.body.appendChild(el);
   root = createRoot(el);
});
afterEach(async () => {
   vi.useRealTimers();
   await act(async () => root.unmount());
   el.remove();
});

describe('dashboard money card', () => {
   it('switch off (the server says no): nothing shows', async () => {
      supa.state.switchOn = false;
      await mount();
      expect(card()).toBeNull();
      expect(el.innerHTML).toBe('');
   });

   it('on: the title, one line, one button and a small Later; no promise of a loan or a bigger limit', async () => {
      await mount();
      expect(card()).not.toBeNull();
      const text = card()?.textContent ?? '';
      expect(text).toContain('A few questions about your money');
      expect(text).toContain('Takes 2 minutes. It saves time on your next request.');
      expect(button('Answer now')).toBeTruthy();
      expect(button('Later')).toBeTruthy();
      for (const copy of Object.values(MONEY_CARD_COPY)) {
         expect(`${copy.title} ${copy.body} ${copy.button}`).not.toMatch(/limit|approv|bigger|higher|loan/i);
      }
   });

   it('locked to /repay (a loan past its day): nothing shows, and the server is not even asked', async () => {
      await mount({ locked: true });
      expect(card()).toBeNull();
      expect(supa.calls.filter((c) => c.fn === 'home_checkin_card')).toHaveLength(0);
   });

   it('a late or due-today loan comes first: the card sits after what to pay on the dashboard', () => {
      const dues = dashboardSource.indexOf('{anyLate || payFirst ? null : payBlock}');
      const moneyCard = dashboardSource.indexOf('<MoneyNowHomeCard');
      expect(dues).toBeGreaterThan(0);
      expect(moneyCard).toBeGreaterThan(dues);
      // ...and it is told about a late loan, so it hides itself then.
      expect(dashboardSource).toMatch(
         /<MoneyNowHomeCard userId=\{userId\} language=\{language\} locked=\{model\.dues\.some\(\(due\) => due\.isOverdue\)\}/
      );
   });

   it('Later hides it for 3 days, and after the 3rd Later it stops for good', async () => {
      const t0 = Date.UTC(2026, 11, 15, 2);
      vi.useFakeTimers({ shouldAdvanceTime: true, now: t0 });
      await mount();
      await click(button('Later'));
      expect(card()).toBeNull();
      expect(readMoneyCardLater(USER).n).toBe(1);

      expect(moneyCardSnoozed(readMoneyCardLater(USER), t0 + MONEY_CARD_SNOOZE_MS - 60_000)).toBe(true);
      expect(moneyCardSnoozed(readMoneyCardLater(USER), t0 + MONEY_CARD_SNOOZE_MS + 60_000)).toBe(false);
      expect(moneyCardSnoozed({ n: 3, at: t0 }, t0 + 365 * 86_400_000)).toBe(true);
      expect(moneyCardSnoozed({ n: 2, at: t0 }, t0 + MONEY_CARD_SNOOZE_MS + 1)).toBe(false);

      // Fresh page load the next day (stored on this phone): still hidden.
      vi.setSystemTime(t0 + 86_400_000);
      await remount();
      expect(card()).toBeNull();
   });

   it('Later x3 across visits: gone for good', async () => {
      window.localStorage.setItem(`md_money_card_later:${USER}`, JSON.stringify({ n: 3, at: Date.now() - 30 * 86_400_000 }));
      await mount();
      expect(card()).toBeNull();
      expect(supa.calls.filter((c) => c.fn === 'home_checkin_card')).toHaveLength(0);
   });

   it('Answer now opens Your money now with what they told us; finishing saves once, says thanks, and the card is gone', async () => {
      await mount();
      await click(button('Answer now'));
      const step = el.querySelector('[data-testid="money-step"]');
      expect(step).not.toBeNull();
      expect(JSON.parse(step?.getAttribute('data-known') ?? '{}')).toEqual({ work: 'job', rent: { mode: 'pay', amount: 3500 } });
      await click(el.querySelector('[data-testid="finish"]'));
      expect(supa.calls.filter((c) => c.fn === 'save_loan_checkin')).toHaveLength(1);
      expect(el.querySelector('[data-testid="money-step"]')).toBeNull();
      expect(card()?.textContent).toContain('Thanks, saved.');
      expect(button('Answer now')).toBeUndefined();

      // Next visit: the server says answered, so no card (and the loan form's loan_checkin_state says 'none').
      await remount();
      expect(card()).toBeNull();
      expect(supa.calls.filter((c) => c.fn === 'save_loan_checkin')).toHaveLength(1);
   });

   it('closing the questions without finishing saves nothing and leaves the card', async () => {
      await mount();
      await click(button('Answer now'));
      await click(el.querySelector('[data-testid="close"]'));
      expect(el.querySelector('[data-testid="money-step"]')).toBeNull();
      expect(supa.calls.filter((c) => c.fn === 'save_loan_checkin')).toHaveLength(0);
      expect(button('Answer now')).toBeTruthy();
   });

   it('Filipino: everyday Taglish words', async () => {
      await mount({ language: 'fil' });
      expect(card()?.textContent).toContain(MONEY_CARD_COPY.fil.title);
      expect(button(MONEY_CARD_COPY.fil.button)).toBeTruthy();
   });
});
