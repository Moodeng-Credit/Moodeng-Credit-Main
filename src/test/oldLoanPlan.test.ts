import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'fs';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { contractLine, limitLine, newLoanLine, type OldLoanPlanRow, planState, planTotals, undoLimit } from '@/app/admin/oldLoanPlans';
import type { LocaleCode } from '@/i18n/translations';
import { fixedRepayment, maximumRepayment } from '@/lib/loanPricing';
import { OLD_LOAN_CONTRACT_SAMPLE } from '@/lib/oldLoanContractSample';
import { type OldLoanPlan, oldLoanSample, oldLoanSplitLine, oldLoanWords, parseOldLoanPlan, withOldLoanExtra } from '@/lib/oldLoanPlan';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: (...a: unknown[]) => rpc(...a) }) }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
const { default: OldLoanPlansSection } = await import('@/app/admin/OldLoanPlansSection');
const { default: OldLoanContractNote } = await import('@/components/funding/OldLoanContractNote');
const { default: OldLoanCard } = await import('@/views/dashboard-v2/components/OldLoanCard');

const LOCALES: LocaleCode[] = ['en', 'fil', 'id', 'th', 'vi'];
const offered = { status: 'offered', owed: 16.5, paid: 0, left: 16.5, per_loan: 1, extra: 0, limit: 15, borrow: 15 };
// Made-up people.
const row = (more: Partial<OldLoanPlanRow> = {}): OldLoanPlanRow => ({
   id: 'p1',
   user_id: 'u1',
   name: 'Test Person',
   username: 'test.person',
   status: 'offered',
   owed: 16.5,
   paid: 0,
   left: 16.5,
   per_loan: 1,
   offered_at: '2026-12-24T03:00:00Z',
   started_at: null,
   started_via: null,
   blocked: false,
   old_loan: { id: 'l1', tracking_id: 'T1', amount: 15, total: 16.5, due_date: '2026-12-28T00:00:00Z', vault: true },
   loans: [],
   ...more
});

describe('what they pay back', () => {
   it('is $1 more than the 10%, and never more on a loan in 2 parts', () => {
      expect(withOldLoanExtra(fixedRepayment(15), 1, false)).toBe(17.5);
      expect(withOldLoanExtra(fixedRepayment(13), 1, false)).toBe(15.3);
      expect(withOldLoanExtra(fixedRepayment(15), 0.5, false)).toBe(17);
      expect(withOldLoanExtra(fixedRepayment(100, { split: true }), 1, true)).toBe(107.5);
      expect(withOldLoanExtra(fixedRepayment(15), 0, false)).toBe(16.5);
      expect(withOldLoanExtra(null, 1, false)).toBeNull();
   });

   it('passes the form’s 20% ceiling once the extra is allowed for, also on the smallest loans', () => {
      for (const amount of [5, 10, 15, 25, 60]) {
         const total = withOldLoanExtra(fixedRepayment(amount), 1, false) ?? 0;
         expect(total).toBeLessThanOrEqual((maximumRepayment(amount, null) ?? 0) + 1);
      }
   });
});

describe('the server’s answer', () => {
   it('reads a plan and drops anything else', () => {
      expect(parseOldLoanPlan({ ...offered, status: 'active', paid: '1', left: '15.5', extra: 1 })).toEqual({
         status: 'active',
         owed: 16.5,
         paid: 1,
         left: 15.5,
         perLoan: 1,
         extra: 1,
         limit: 15,
         borrow: 15,
         contract: null
      });
      const contract = { en: 'My old loan\nI pay it back', fil: 'Ang old loan ko' };
      expect(parseOldLoanPlan({ ...offered, contract })?.contract).toEqual(contract);
      expect(parseOldLoanPlan({ ...offered, contract: { en: contract.en } })?.contract?.fil).toBe(contract.en);
      for (const odd of ['x', {}, { en: ' ' }, { fil: 'Ang old loan ko' }])
         expect(parseOldLoanPlan({ ...offered, contract: odd })?.contract).toBeNull();
      for (const bad of [null, undefined, 'x', {}, { ...offered, status: 'cancelled' }, { ...offered, left: null }])
         expect(parseOldLoanPlan(bad)).toBeNull();
   });
});

describe('the words', () => {
   it('say the amounts in every language and never name the scammer', () => {
      for (const locale of LOCALES) {
         const words = oldLoanWords(locale, oldLoanSample('offered'));
         expect(words.body, locale).toContain('$16.50');
         expect(words.body, locale).toContain('$1');
         expect(words.example, locale).toContain('$15');
         expect(words.example, locale).toContain('$17.50');
         expect(oldLoanWords(locale, oldLoanSample('active')).left, locale).toContain('$12.50');
         expect(oldLoanSplitLine(locale, 17.5, 1), locale).toMatch(/\$16\.50.*\$1/);
         expect(oldLoanWords(locale, oldLoanSample('high')).restart, locale).toContain('$15');
         expect(oldLoanWords(locale, oldLoanSample('active')).why, locale).toContain('$1');
         expect(JSON.stringify(words)).not.toMatch(/mahjid|scam|forgiv/i);
      }
   });
});

describe('their own numbers', () => {
   const plan = (more: Record<string, unknown>) => {
      const read = parseOldLoanPlan({ ...offered, ...more });
      if (!read) throw new Error('no plan');
      return oldLoanWords('en', read);
   };
   it('$15 pays back $17.50, a $10 limit pays back $12', () => {
      expect(plan({}).example).toBe('Borrow $15, pay back $17.50');
      expect(plan({ limit: 10, borrow: 10, owed: 11, left: 11 }).example).toBe('Borrow $10, pay back $12');
      expect(plan({ status: 'active', extra: 1, borrow: 20, limit: 20 }).example).toBe('Borrow $20, pay back $23');
      expect(plan({ status: 'active', extra: 0.5, left: 0.5 }).example).toBe('Borrow $15, pay back $17');
   });
   it('says the limit starts again only to people whose limit goes down', () => {
      expect(plan({ limit: 25 }).restart).toBe('Your limit starts again at $15.');
      expect(plan({}).restart).toBeNull();
      expect(plan({ limit: 10, borrow: 10 }).restart).toBeNull();
   });
   it('leaves the example out when there is nothing to show', () => {
      for (const more of [{ borrow: undefined }, { borrow: 0 }, { status: 'active', extra: 0 }]) expect(plan(more).example).toBeNull();
   });
});

describe('the admin list', () => {
   it('shows the limit, and what starting or undoing does to it', () => {
      const at = (more: Partial<OldLoanPlanRow>) => row({ start_limit: 15, ...more });
      expect(limitLine(at({ limit: 25 }))).toBe('Limit $25, starts again at $15');
      expect(limitLine(at({ limit: 10 }))).toBe('Limit $10');
      expect(limitLine(at({ limit: 15, limit_before: 25, status: 'active' }))).toBe('Limit $15, was $25');
      expect(limitLine(at({ limit: 15, limit_before: null, status: 'active' }))).toBe('Limit $15');
      expect(limitLine(row())).toBeNull();
      expect(undoLimit(at({ limit: 15, limit_before: 25, status: 'active' }))).toBe(25);
      expect(undoLimit(at({ limit: 20, limit_before: 25, status: 'active' }))).toBeNull();
   });

   it('adds up what was closed and what came back', () => {
      const rows = [
         row(),
         row({ id: 'p2', status: 'active', paid: 1, left: 15.5 }),
         row({ id: 'p3', status: 'done', owed: 11, paid: 11, left: 0 })
      ];
      expect(planTotals(rows)).toEqual({ people: 2, waiting: 1, closed: 27.5, paid: 12, left: 15.5, unsigned: 1 });
      expect(planState(rows[1]).text).toBe('$15.50 of $16.50 left, $1 a loan');
      expect(
         newLoanLine({ loan_id: 'n', amount: 15, total: 17.5, extra: 1, due_date: '2027-01-24T00:00:00Z', funded: true, paid: false })
      ).toBe('New loan $15 → $17.50 ($1 for the old one), due 24 Jan: open');
   });
});

describe('the contract', () => {
   it('the preview shows the words the database writes', () => {
      const sql = readFileSync('supabase/migrations/20261225130000_old_loan_contract.sql', 'utf8');
      const filled = sql.replaceAll('{owed}', '$16.50').replaceAll('{step}', '$1').replaceAll('{back}', '$17.50');
      for (const words of Object.values(OLD_LOAN_CONTRACT_SAMPLE)) {
         expect(filled).toContain(`'${words}'`);
         for (const s of ['$16.50', '$17.50', '$1 ', 'police report']) expect(words).toContain(s);
         expect(words).not.toMatch(/mahjid|scam/i);
      }
   });

   it('the team sees who signed and who still has to', () => {
      const contract = { name: 'Test Person', at: '2026-12-25T03:00:00Z', lang: 'en', body: 'My old loan' };
      expect(contractLine(row({ status: 'active', contract }))).toBe('Contract signed 25 Dec as “Test Person”');
      expect(contractLine(row({ status: 'active' }))).toBe('Contract not signed yet');
      for (const status of ['offered', 'closed', 'done'] as const) expect(contractLine(row({ status }))).toBeNull();
      expect(planTotals([row({ status: 'active', contract }), row({ status: 'active' }), row()]).unsigned).toBe(1);
   });
});

describe('on screen', () => {
   let box: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      rpc.mockReset();
      box = document.createElement('div');
      document.body.append(box);
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
   });
   const press = async (text: string) => {
      const button = [...box.querySelectorAll('button')].find((b) => b.textContent === text);
      expect(button, text).toBeTruthy();
      await act(async () => button?.click());
   };

   it('admin: "They said yes" says what it costs before it closes the loan', async () => {
      rpc.mockImplementation((fn: string) => Promise.resolve({ data: fn === 'admin_old_loan_plans' ? [row()] : null, error: null }));
      await act(async () => root.render(createElement(MemoryRouter, null, createElement(OldLoanPlansSection))));
      await press('They said yes');
      expect(box.textContent).toContain('You then pay the vault $16.50');
      expect(rpc).not.toHaveBeenCalledWith('admin_old_loan_plan_set', expect.anything());
      await press('Yes, close the old loan');
      expect(rpc).toHaveBeenCalledWith('admin_old_loan_plan_set', { p_plan: 'p1', p_action: 'start' });
   });

   it('Fund window: a red line while the contract is not signed, nothing for anybody else', async () => {
      const contract = { name: 'Test Person', at: '2026-12-25T03:00:00Z', lang: 'en', body: 'My old loan' };
      const show = async (answer: unknown, userId: string) => {
         rpc.mockResolvedValue(answer);
         await act(async () => root.render(createElement(OldLoanContractNote, { userId })));
         return box.textContent;
      };
      expect(await show({ data: [row({ status: 'active' })], error: null }, 'u1')).toContain('contract not signed yet');
      expect(await show({ data: [row({ status: 'active', contract })], error: null }, 'u2')).toBe('');
      expect(await show({ data: [], error: null }, 'u3')).toBe('');
      expect(await show({ data: null, error: { message: 'not authorized' } }, 'u4')).toBe('');
   });

   it('admin: no undo once a new loan carries the extra', async () => {
      const loans = [{ loan_id: 'n', amount: 15, total: 17.5, extra: 1, due_date: null, funded: true, paid: false }];
      rpc.mockResolvedValue({ data: [row({ status: 'active', loans })], error: null });
      await act(async () => root.render(createElement(MemoryRouter, null, createElement(OldLoanPlansSection))));
      expect([...box.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Offer it']);
   });

   it('admin: starting says when it lowers their limit', async () => {
      rpc.mockResolvedValue({ data: [row({ limit: 25, start_limit: 15 })], error: null });
      await act(async () => root.render(createElement(MemoryRouter, null, createElement(OldLoanPlansSection))));
      await press('They said yes');
      expect(box.textContent).toContain('Their limit starts again at $15.');
   });

   it('borrower: the big card only while they can borrow, else the thin line', async () => {
      const show = (canBorrow: boolean) =>
         act(async () =>
            root.render(
               createElement(
                  QueryClientProvider,
                  { client: new QueryClient() },
                  createElement(OldLoanCard, { plan: oldLoanSample('active'), locale: 'en' as LocaleCode, canBorrow, onStarted: vi.fn() })
               )
            )
         );
      await show(true);
      expect(box.textContent).toBe(
         'Your old loan is closedBorrow $15, pay back $17.50The extra $1 pays your old loan.Old loan: $12.50 left'
      );
      await show(false);
      expect(box.textContent).toBe('Old loan: $12.50 left$1 of it is paid with each new loan.');
   });

   it('borrower we can’t lend to: only what is left, nothing about a next loan and nothing to say yes to or sign', async () => {
      for (const id of ['offered', 'active', 'sign'] as const) {
         await act(async () =>
            root.render(
               createElement(
                  QueryClientProvider,
                  { client: new QueryClient() },
                  createElement(OldLoanCard, {
                     plan: oldLoanSample(id),
                     locale: 'en' as LocaleCode,
                     canBorrow: true,
                     closed: true,
                     onStarted: vi.fn()
                  })
               )
            )
         );
         expect(box.textContent, id).toMatch(/^Old loan: \$[\d.]+ left$/);
         expect(box.querySelector('button'), id).toBeNull();
      }
   });

   // `plan`: without a contract unless the test gives one (the switch is off, or it is signed).
   const card = (onStarted: () => void, plan = { ...oldLoanSample('offered'), contract: null } as OldLoanPlan) =>
      createElement(
         QueryClientProvider,
         { client: new QueryClient() },
         createElement(OldLoanCard, { plan, locale: 'en' as LocaleCode, onStarted })
      );
   const paper = () => document.querySelector('[data-testid=old-loan-contract]');
   const type = (name: string) =>
      act(async () => {
         const input = paper()?.querySelector('input');
         if (!input) throw new Error('no field for the name');
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, name);
         input.dispatchEvent(new Event('input', { bubbles: true }));
      });
   const signIt = () => act(async () => paper()?.querySelector<HTMLButtonElement>('[data-testid=agreement-sign]')?.click());

   it('borrower: their yes opens the contract, and signing it is the yes', async () => {
      const onStarted = vi.fn();
      rpc.mockResolvedValue({ data: { ok: true, plan: { ...offered, status: 'active', extra: 1 } }, error: null });
      await act(async () => root.render(card(onStarted, oldLoanSample('offered'))));
      await press('OK, close it');
      expect(rpc).not.toHaveBeenCalled();
      for (const line of OLD_LOAN_CONTRACT_SAMPLE.en.split('\n')) expect(paper()?.textContent).toContain(line);
      await signIt();
      expect(rpc).not.toHaveBeenCalled(); // no name yet
      await type('Test Person');
      await signIt();
      expect(rpc).toHaveBeenCalledExactlyOnceWith('sign_old_loan_contract', { p_name: 'Test Person', p_lang: 'en' });
      expect(onStarted).toHaveBeenCalledOnce();
      expect(paper()).toBeNull();
   });

   it('borrower: another name than on the ID says so, and nothing starts', async () => {
      const onStarted = vi.fn();
      rpc.mockResolvedValue({ data: { ok: false, reason: 'name' }, error: null });
      await act(async () => root.render(card(onStarted, oldLoanSample('offered'))));
      await press('OK, close it');
      await type('Other Name');
      await signIt();
      expect(paper()?.querySelector('[role=alert]')?.textContent).toBe('Type your first and last name, same as on your ID.');
      rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
      await signIt();
      expect(paper()?.querySelector('[role=alert]')?.textContent).toBe('Not saved. Check your internet and try again.');
      expect(onStarted).not.toHaveBeenCalled();
   });

   it('borrower: started by the team, not signed yet: only that, and Back closes the contract', async () => {
      await act(async () => root.render(card(vi.fn(), oldLoanSample('sign'))));
      expect(box.textContent).toBe('Sign your agreementYour old loan is closed. Read and sign this before your next loan.Read and sign');
      await press('Read and sign');
      expect(paper()).toBeTruthy();
      await act(async () => paper()?.querySelector<HTMLButtonElement>('[data-testid=agreement-back]')?.click());
      expect(paper()).toBeNull();
      expect(rpc).not.toHaveBeenCalled();
   });

   it('borrower: one button, and their yes starts it', async () => {
      const onStarted = vi.fn();
      rpc.mockResolvedValue({ data: { ...offered, status: 'active', extra: 1 }, error: null });
      await act(async () => root.render(card(onStarted)));
      expect(box.querySelectorAll('button')).toHaveLength(1);
      await press('OK, close it');
      expect(rpc).toHaveBeenCalledWith('accept_old_loan_plan');
      expect(onStarted).toHaveBeenCalledOnce();
   });

   it('borrower: a failed yes says so and changes nothing', async () => {
      const onStarted = vi.fn();
      rpc.mockResolvedValue({ data: null, error: { message: 'no' } });
      await act(async () => root.render(card(onStarted)));
      await press('OK, close it');
      expect(box.querySelector('[role=alert]')?.textContent).toBe('That did not work. Try again.');
      expect(onStarted).not.toHaveBeenCalled();
   });
});
