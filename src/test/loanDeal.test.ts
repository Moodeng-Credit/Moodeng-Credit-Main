import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import OldLoanLine from '@/components/OldLoanLine';

import type { LocaleCode } from '@/i18n/translations';
import { LOAN_DEAL_KEY, loanDealSample, loanDealSplitLine, loanDealWords, parseLoanDeal } from '@/lib/loanDeal';
import { LOAN_DEAL_CONTRACT_SAMPLE } from '@/lib/loanDealSample';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: (...a: unknown[]) => rpc(...a) }) }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
const { default: LoanDealCard } = await import('@/views/dashboard/components/LoanDealCard');

const LOCALES: LocaleCode[] = ['en', 'fil', 'id', 'th', 'vi'];

describe('the server’s answer', () => {
   it('reads the extra and the contract, and drops anything else', () => {
      const contract = { en: 'My next loan', fil: 'Ang susunod na loan ko' };
      expect(parseLoanDeal({ extra: 1, contract })).toEqual({ extra: 1, contract });
      expect(parseLoanDeal({ extra: '0.5' })).toEqual({ extra: 0.5, contract: null });
      expect(parseLoanDeal({ extra: 1, contract: { en: contract.en } })?.contract?.fil).toBe(contract.en);
      for (const none of [null, undefined, 'x', {}, { extra: 0 }, { extra: 'x' }]) expect(parseLoanDeal(none)).toBeNull();
   });
});

describe('the words', () => {
   it('say both parts in every language, and never an old loan', () => {
      for (const locale of LOCALES) {
         const line = loanDealSplitLine(locale, 17.5, 1);
         expect(line, locale).toMatch(/\$16\.50.*\$1/);
         expect(line + JSON.stringify(loanDealWords(locale)), locale).not.toMatch(/old loan|lama|เก่า|cũ/i);
      }
   });

   it('the preview shows the contract the database writes', () => {
      const sql = readFileSync('supabase/migrations/20261225235000_loan_deal.sql', 'utf8');
      const filled = sql.replaceAll('{amount}', '$15').replaceAll('{step}', '$1').replaceAll('{back}', '$17.50');
      for (const [words, cut] of [
         [LOAN_DEAL_CONTRACT_SAMPLE.en, '\nIt is not for'],
         [LOAN_DEAL_CONTRACT_SAMPLE.fil, '\nHindi ito para']
      ]) {
         // One piece for a deal on one loan, then the shared rest.
         const at = words.indexOf(cut);
         expect(at).toBeGreaterThan(0);
         expect(filled).toContain(`'${words.slice(0, at)}'`);
         expect(filled).toContain(`'${words.slice(at)}'`);
      }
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
   const paper = () => document.querySelector('[data-testid=loan-deal-contract]');
   const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement | null | undefined)?.click());

   it('signing keeps the name, and then there is nothing left to sign', async () => {
      const client = new QueryClient();
      await act(async () =>
         root.render(
            createElement(QueryClientProvider, { client }, createElement(LoanDealCard, { deal: loanDealSample('sign'), locale: 'en' }))
         )
      );
      expect(box.textContent).toBe('Sign your agreementRead and sign this before your next loan.Read and sign');
      await click(box.querySelector('button'));
      for (const line of LOAN_DEAL_CONTRACT_SAMPLE.en.split('\n')) expect(paper()?.textContent).toContain(line);
      await act(async () => {
         const input = paper()?.querySelector('input');
         if (!input) throw new Error('no field for the name');
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'Test Person');
         input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      rpc.mockResolvedValue({ data: { ok: false, reason: 'name' }, error: null });
      await click(paper()?.querySelector('[data-testid=agreement-sign]'));
      expect(paper()?.querySelector('[role=alert]')?.textContent).toBe('Type your first and last name, same as on your ID.');
      expect(client.getQueryData(LOAN_DEAL_KEY)).toBeUndefined();
      rpc.mockResolvedValue({ data: { ok: true, deal: { extra: 1 } }, error: null });
      await click(paper()?.querySelector('[data-testid=agreement-sign]'));
      expect(rpc).toHaveBeenLastCalledWith('sign_loan_deal', { p_name: 'Test Person', p_lang: 'en' });
      expect(client.getQueryData(LOAN_DEAL_KEY)).toEqual({ extra: 1, contract: null });
      expect(paper()).toBeNull();
   });

   it('under the total: their own words, and the old loan words stay for the others', async () => {
      const line = async (agreed: boolean) => {
         await act(async () => root.render(createElement(OldLoanLine, { total: 17.5, extra: 1, agreed })));
         return box.textContent;
      };
      expect(await line(true)).toBe('$16.50 for this loan + the $1 you agreed to');
      expect(await line(false)).toBe('$16.50 for this loan + $1 for your old loan');
   });
});
