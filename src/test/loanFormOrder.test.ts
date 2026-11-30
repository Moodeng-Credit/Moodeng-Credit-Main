import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderLoanForm } from './loanFormRender.helper';

// The loan request form's order (integration 2026-11-30): Why now? → ONE front step (income ask when the proof
// is missing or stale; the 30-day statement step mounts there) → Which loan? → amount and terms. Each part
// behind its own switch. With every switch off the markup is BYTE-IDENTICAL to staging's form: the fixture
// was rendered from staging's LoanRequestModal (cabcbcba5) with these same props and stand-ins.

const ask = vi.hoisted(() => ({
   value: { dashboard: false, loanRequest: false, required: false, reason: null } as Record<string, unknown>
}));
vi.mock('@/hooks/useIncomeAsk', () => ({ useIncomeAsk: () => ask.value }));

const { default: LoanRequestModal } = await import('@/views/dashboard/components/LoanRequestModal');
const Modal = LoanRequestModal as unknown as Parameters<typeof renderLoanForm>[0];

const WHICH = {
   amount: 20,
   title: 'Which loan do you want?',
   options: [
      { choice: 'full', tag: null, title: 'The full $20', body: 'b', main: true },
      { choice: 'small', tag: null, title: 'A smaller loan', body: 'b', main: false }
   ],
   slide: 's',
   tapAgain: 't',
   chosen: 'c',
   back: 'Back',
   lessThan: 'Less than $20'
};

beforeEach(() => {
   ask.value = { dashboard: false, loanRequest: false, required: false, reason: null };
});

describe('loan request form order', () => {
   it('all switches off: byte-identical to staging', () => {
      expect(renderLoanForm(Modal)).toBe(readFileSync('src/test/fixtures/loan-form/staging-switches-off.html', 'utf8'));
   });
   it('income ask on (proof missing): the front step comes BEFORE Which loan?, with the statement-step mount', () => {
      ask.value = { dashboard: false, loanRequest: true, required: false, reason: 'no_proof' };
      const html = renderLoanForm(Modal, { whichLoan: WHICH });
      expect(html).toContain('data-testid="loan-front-step"');
      expect(html).not.toContain('Which loan do you want?');
   });
   it('a stale proof: the front step is required (no "Not now")', () => {
      ask.value = { dashboard: false, loanRequest: true, required: true, reason: 'refresh' };
      const req = renderLoanForm(Modal);
      ask.value = { dashboard: false, loanRequest: true, required: false, reason: 'no_proof' };
      const inv = renderLoanForm(Modal);
      expect(req).toContain('data-testid="loan-front-step"');
      expect(req.length).not.toBe(inv.length);
   });
   it('Why now? comes first, before the front step', () => {
      ask.value = { dashboard: false, loanRequest: true, required: false, reason: 'no_proof' };
      const html = renderLoanForm(Modal, { whyNowCard: true, whichLoan: WHICH });
      expect(html).not.toContain('data-testid="loan-front-step"');
      expect(html).not.toContain('Which loan do you want?');
   });
   it('no front step to show: Which loan? comes first (its switch on)', () => {
      expect(renderLoanForm(Modal, { whichLoan: WHICH })).toContain('Which loan do you want?');
   });
   it('exactly one statement-step mount, inside the front step', () => {
      const src = readFileSync('src/views/dashboard/components/LoanRequestModal.tsx', 'utf8');
      expect(src.match(/\{\/\* statement-step mount \*\/\}/g)).toHaveLength(1);
      const front = src.indexOf('data-testid="loan-front-step"');
      expect(src.indexOf('{/* statement-step mount */}')).toBeGreaterThan(front);
   });
});
