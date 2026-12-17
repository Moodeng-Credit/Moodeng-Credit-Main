// A saved risk check keeps its own words. When our own look found the pay, the panels say so under them. Everything is made up.
import { createElement as h } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { withSender } from '@/app/admin/scorecard/notAddingUpInput';
import { payLandingOf, payRouteViewOf } from '@/app/admin/scorecard/payRouteView';
import { LastCheck } from '@/app/admin/TruthFunnel';
import type { RiskVerdictRow } from '@/app/admin/user/limitHistoryModel';
import { RiskVerdictsView } from '@/app/admin/user/RiskVerdictsPanel';

import { ownLook, saysNotLanded } from '../../supabase/functions/_shared/payLanded';

const landing = { status: 'landed', payslip_net: 8100, landed_on: '2026-11-30', landed_in: 'Sample Bank' };
const FOUND = 'Our own look: the payslip’s pay, ₱8,100, landed on 30 Nov in Sample Bank. Who sent it is not checked.';

describe('a saved check that says the pay is not landing', () => {
   it('knows the AI’s ways of saying the pay does not arrive, and nothing else', () => {
      for (const t of [
         'Income not seen landing in account statements.',
         'Payslip salary is not seen landing in his bank statement, and he repaid early.',
         'doesn’t fit: salary not landed, story mismatch',
         'The pay doesn’t land in this account.'
      ])
         expect(saysNotLanded(t), t).toBe(true);
      for (const t of [
         'Pays no rent, the landlord is family.',
         'Pay seen landing on 30 Nov.',
         'No payslip on file.',
         'Repaid very early.',
         ''
      ])
         expect(saysNotLanded(t), t).toBe(false);
   });
   it('adds the line only when the pay was really found', () => {
      const old = ['Repaid early.', 'Income not seen landing in account statements.'];
      expect(ownLook(old, landing)).toBe(FOUND);
      for (const none of [null, undefined, {}, { ...landing, status: 'not_landed' }]) expect(ownLook(old, none)).toBeNull();
      expect(ownLook([null, undefined, 'Repaid early.'], landing)).toBeNull();
   });
   it('reads it from the person’s own papers', () => {
      expect(payLandingOf({ screening_papers: { landing } })).toBe(landing);
      for (const user of [null, {}, { screening_papers: null }, { screening_papers: 'x' }]) expect(payLandingOf(user) ?? null).toBeNull();
   });
   it('a check for a request that is gone says so, and that the next one gets its own', () => {
      const row = { id: 'r1', verdict: 'careful', stage: 'pre_fund', loan_id: '11111111-aaaa', checks: [], ai: null };
      const html = (over: object) =>
         renderToStaticMarkup(
            h(RiskVerdictsView, { rows: [{ ...row, loan_amount: null, tracking_id: null, ...over } as unknown as RiskVerdictRow] })
         );
      expect(html({})).toContain('Old check: that request is gone. Their next request gets a new check by itself.');
      expect(html({})).not.toContain('11111111');
      for (const there of [{ loan_amount: 20, tracking_id: 'ABC123' }, { loan_id: null }]) expect(html(there)).not.toContain('gone');
   });
   it('the same in the Truth funnel: only when the request is really missing from their loans', () => {
      const last = {
         stage: 'pre_fund' as const,
         verdict: 'careful' as const,
         rule_verdict: 'careful',
         ai: { summary: 'Payslip salary is not seen landing in the statement.' },
         created_at: '2026-12-01T00:00:00Z'
      };
      const html = (loanId: string | null | undefined, loans: { id: string }[] | null) =>
         renderToStaticMarkup(h(LastCheck, { last: { ...last, loan_id: loanId }, loans, landing }));
      const gone = html('loan-b', [{ id: 'loan-a' }]);
      expect(gone).toContain('Old check: that request is gone.');
      expect(gone).toContain(FOUND);
      // Still there, a check before the call, an older server, loans not loaded: nothing is said about it.
      for (const there of [html('loan-a', [{ id: 'loan-a' }]), html(null, []), html(undefined, []), html('loan-b', null)])
         expect(there).not.toContain('Old check');
   });
   it('the saved words stay, with our own look under them', () => {
      const row = {
         id: 'r1',
         verdict: 'careful',
         rule_verdict: 'careful',
         stage: 'pre_fund',
         created_at: '2026-12-01T00:00:00Z',
         loan_id: null,
         loan_amount: null,
         tracking_id: null,
         by: null,
         checks: [],
         ai: { summary: 'Their salary is not seen landing.', worries: [], ask_on_call: [] }
      } as unknown as RiskVerdictRow;
      const html = (l: unknown) => renderToStaticMarkup(h(RiskVerdictsView, { rows: [row], landing: l }));
      expect(html(landing)).toContain('Their salary is not seen landing.');
      expect(html(landing)).toContain(FOUND);
      expect(html(null)).not.toContain('Our own look');
   });
   it('words the sender as the "What doesn’t add up" box does, on every line about that pay', () => {
      const at = '2026-12-16T01:00:00Z';
      const route = { where: 'bank', account: 'Sample Bank', when: 'twice', days: [15, 30], amount: 22000, who: 'employer', from: 'Sample Trading' };
      const person = (name: string | null) =>
         ({
            kyc: [{ session_status: 'Approved', full_name: name }],
            user: {
               pay_route: route,
               pay_route_at: at,
               pay_route_check: { status: 'not_found', detail: 'No pay like that in it.', payday: '2026-11-30', route_at: at },
               screening_papers: { history_days: 31, landing }
            }
         }) as unknown as Parameters<typeof withSender>[0];
      const docs = (description: string) => [
         {
            doc_type: 'bank_statement',
            created_at: at,
            decision: null,
            files: [{ path: 'u/a.png' }],
            extracted: { readable: true, currency: 'PHP', transactions: [{ date: '2026-11-30', amount: 8100, description, page: 1 }] }
         }
      ];
      const words = (d: Parameters<typeof withSender>[0]) => [
         ownLook(['Income not seen landing.'], payLandingOf(d?.user)),
         payRouteViewOf(d?.user as never)?.seen
      ];
      const andres = person('Andres Demo Santos Reyes');
      for (const t of words(withSender(andres, docs('Andres Demo Santos Reyes — Transfer'))))
         expect(t).toMatch(/landed on 30 Nov in Sample Bank\. It came in under their own name\.$/);
      // The rest of the papers stay; a brother, no ID name, papers not in yet: the dossier as it came.
      expect(withSender(andres, docs('Andres Reyes'))?.user.screening_papers).toMatchObject({ history_days: 31, landing });
      for (const [d, list] of [
         [andres, docs('Jo Santos Reyes — Transfer')],
         [person(null), docs('Andres Reyes')],
         [andres, null],
         [andres, []]
      ] as const) {
         expect(withSender(d, list as never)).toBe(d);
         for (const t of words(d)) expect(t).toMatch(/Who sent it is not checked\.$/);
      }
      expect(withSender(null, docs('Andres Reyes'))).toBeNull();
   });
});
