import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { isPaidToScammer, PAID_SCAMMER_HOLD } from '@/lib/paidScammerHold';
import type { Loan } from '@/types/loanTypes';

import { askToPay, PAID_SCAMMER_HOLD as SERVER_HOLD } from '../../supabase/functions/_shared/paidScammerHold';

const loan = (over: Partial<Loan>) => ({ loanStatus: 'Lent', repaymentStatus: 'Unpaid', ...over }) as Loan;
const read = (file: string) => readFileSync(`supabase/functions/${file}`, 'utf8');

describe('a loan already paid to someone who pretended to be us', () => {
   it('is only a funded, unpaid loan with that hold', () => {
      expect(isPaidToScammer(loan({ onHoldReason: PAID_SCAMMER_HOLD }))).toBe(true);
      expect(isPaidToScammer(loan({}))).toBe(false);
      expect(isPaidToScammer(loan({ onHoldReason: 'team_check' }))).toBe(false);
      expect(isPaidToScammer(loan({ onHoldReason: PAID_SCAMMER_HOLD, repaymentStatus: 'Paid' as Loan['repaymentStatus'] }))).toBe(false);
   });
   it('the server leaves out that loan and no other', () => {
      expect(SERVER_HOLD).toBe(PAID_SCAMMER_HOLD);
      const rows = [{ on_hold_reason: SERVER_HOLD }, { on_hold_reason: null }, { on_hold_reason: 'team_check' }, {}];
      expect(rows.map(askToPay)).toEqual([false, true, true, true]);
   });
   it('every function that asks for money checks it', () => {
      for (const file of [
         'loan-due-notifications/index.ts',
         'loan-overdue-notifications/index.ts',
         'loan-weekly-digest/index.ts',
         'withdrawal-notification/index.ts',
         '_shared/walletArrivalRun.ts',
         '_shared/messengerRewardReply.ts',
         '_shared/messengerLoanTiming.ts'
      ])
         expect(read(file).match(/askToPay/g)?.length, file).toBeGreaterThan(1);
   });
});
