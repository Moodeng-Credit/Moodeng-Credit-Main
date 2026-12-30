import { getPaymentStatus } from '@base-org/account';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
   clearPendingBasePayment,
   hasPendingPaymentForLoan,
   isPaymentHeld,
   isPermanentPaymentRefusal,
   listPendingBasePayments,
   markPendingBasePaymentHeld,
   type ReconcileHandlers,
   reconcilePendingBasePayments,
   registerPendingBasePayment
} from '@/lib/basePayReconciliation';

vi.mock('@base-org/account', () => ({ getPaymentStatus: vi.fn() }));

const mockStatus = vi.mocked(getPaymentStatus);

const MIN_AGE = 2 * 60 * 1000;
const handlers = (): ReconcileHandlers => ({
   completeFund: vi.fn().mockResolvedValue(undefined),
   completeRepay: vi.fn().mockResolvedValue(undefined),
   completeInterest: vi.fn().mockResolvedValue(undefined),
   completeWithdraw: vi.fn().mockResolvedValue(undefined)
});

beforeEach(() => {
   window.localStorage.clear();
   vi.clearAllMocks();
});

describe('pending Base payment store', () => {
   it('registers, lists and clears entries idempotently by id', () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xa', loanId: 'L1', userId: 'U1' });
      registerPendingBasePayment({ kind: 'fund', id: '0xa', loanId: 'L1', userId: 'U1' }); // dup id
      expect(listPendingBasePayments()).toHaveLength(1);

      registerPendingBasePayment({ kind: 'repay', id: '0xb', loanId: 'L2', repaidAmount: 5, repaymentStatus: 'Partial' });
      expect(listPendingBasePayments()).toHaveLength(2);

      clearPendingBasePayment('0xa');
      expect(listPendingBasePayments().map((e) => e.id)).toEqual(['0xb']);
   });
});

describe('reconcilePendingBasePayments', () => {
   it('does not touch an entry younger than the guard window (avoids racing the live poll)', async () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xa', loanId: 'L1', userId: 'U1' });
      const h = handlers();

      await reconcilePendingBasePayments(h); // now ~= createdAt

      expect(mockStatus).not.toHaveBeenCalled();
      expect(h.completeFund).not.toHaveBeenCalled();
      expect(listPendingBasePayments()).toHaveLength(1);
   });

   it('completes a confirmed fund with the on-chain payer and clears it', async () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xa', loanId: 'L1', userId: 'U1' });
      mockStatus.mockResolvedValue({ status: 'completed', id: '0xa', message: 'ok', sender: '0xlender' } as never);
      const h = handlers();

      await reconcilePendingBasePayments(h, Date.now() + MIN_AGE + 1000);

      expect(h.completeFund).toHaveBeenCalledWith({ loanId: 'L1', userId: 'U1', wallet: '0xlender', hash: '0xa', method: 'base' });
      expect(listPendingBasePayments()).toHaveLength(0);
   });

   it('completes a confirmed repay with the stored amount/status', async () => {
      registerPendingBasePayment({ kind: 'repay', id: '0xb', loanId: 'L2', repaidAmount: 7.5, repaymentStatus: 'Paid' });
      mockStatus.mockResolvedValue({ status: 'completed', id: '0xb', message: 'ok', sender: '0xborrower' } as never);
      const h = handlers();

      await reconcilePendingBasePayments(h, Date.now() + MIN_AGE + 1000);

      expect(h.completeRepay).toHaveBeenCalledWith({ loanId: 'L2', repaidAmount: 7.5, repaymentStatus: 'Paid', hash: '0xb', method: 'base' });
      expect(listPendingBasePayments()).toHaveLength(0);
   });

   it('completes a confirmed interest return', async () => {
      registerPendingBasePayment({ kind: 'interest', id: '0xc', loanId: 'L3' });
      mockStatus.mockResolvedValue({ status: 'completed', id: '0xc', message: 'ok', sender: '0xlender' } as never);
      const h = handlers();

      await reconcilePendingBasePayments(h, Date.now() + MIN_AGE + 1000);

      expect(h.completeInterest).toHaveBeenCalledWith({ loanId: 'L3', hash: '0xc', method: 'base' });
      expect(listPendingBasePayments()).toHaveLength(0);
   });

   it('completes a confirmed withdrawal with its stored details', async () => {
      registerPendingBasePayment({ kind: 'withdraw', id: '0xd', userId: 'U1', amount: 20, exchange: 'Binance', address: '0xexch' });
      mockStatus.mockResolvedValue({ status: 'completed', id: '0xd', message: 'ok', sender: '0xuser' } as never);
      const h = handlers();

      await reconcilePendingBasePayments(h, Date.now() + MIN_AGE + 1000);

      expect(h.completeWithdraw).toHaveBeenCalledWith({ userId: 'U1', amount: 20, exchange: 'Binance', address: '0xexch', hash: '0xd' });
      expect(listPendingBasePayments()).toHaveLength(0);
   });

   it('drops a failed payment only once it has stayed failed (Base Pay can briefly say failed)', async () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xa', loanId: 'L1', userId: 'U1' });
      mockStatus.mockResolvedValue({ status: 'failed', id: '0xa', message: 'reverted' } as never);
      const h = handlers();
      const firstPass = Date.now() + MIN_AGE + 1000;

      // First failed read: kept (and marked), nothing written.
      await reconcilePendingBasePayments(h, firstPass);
      expect(h.completeFund).not.toHaveBeenCalled();
      expect(listPendingBasePayments()).toHaveLength(1);

      // Still failed 10+ minutes later: dropped, still nothing written (the money never moved).
      await reconcilePendingBasePayments(h, firstPass + 10 * 60 * 1000 + 1);
      expect(h.completeFund).not.toHaveBeenCalled();
      expect(listPendingBasePayments()).toHaveLength(0);
   });

   it("skips another user's pending payment on a shared device", async () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xb', loanId: 'L2', userId: 'A' });
      mockStatus.mockResolvedValue({ status: 'completed', id: '0xb', sender: '0xs' } as never);
      const h = handlers();

      await reconcilePendingBasePayments(h, Date.now() + MIN_AGE + 1000, 'B');

      expect(h.completeFund).not.toHaveBeenCalled();
      expect(listPendingBasePayments()).toHaveLength(1);
   });

   it('keeps a still-pending payment for a later pass', async () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xa', loanId: 'L1', userId: 'U1' });
      mockStatus.mockResolvedValue({ status: 'pending', id: '0xa', message: 'pending' } as never);
      const h = handlers();

      await reconcilePendingBasePayments(h, Date.now() + MIN_AGE + 1000);

      expect(h.completeFund).not.toHaveBeenCalled();
      expect(listPendingBasePayments()).toHaveLength(1);
   });

   it('keeps the entry if the DB write throws, so a later pass retries', async () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xa', loanId: 'L1', userId: 'U1' });
      mockStatus.mockResolvedValue({ status: 'completed', id: '0xa', message: 'ok', sender: '0xlender' } as never);
      const h: ReconcileHandlers = { ...handlers(), completeFund: vi.fn().mockRejectedValue(new Error('db down')) };

      await reconcilePendingBasePayments(h, Date.now() + MIN_AGE + 1000);

      expect(h.completeFund).toHaveBeenCalled();
      expect(listPendingBasePayments()).toHaveLength(1);
   });

   it('completes a wallet (wagmi) entry without polling Base Pay — the server verifies on-chain', async () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xtx', loanId: 'L1', userId: 'U1', method: 'wallet' });
      const h = handlers();

      await reconcilePendingBasePayments(h, Date.now() + MIN_AGE + 1000);

      expect(mockStatus).not.toHaveBeenCalled();
      expect(h.completeFund).toHaveBeenCalledWith({ loanId: 'L1', userId: 'U1', wallet: undefined, hash: '0xtx', method: 'wallet' });
      expect(listPendingBasePayments()).toHaveLength(0);
   });

   it('keeps a wallet entry whose DB write throws (server says retry-later), for a later pass', async () => {
      registerPendingBasePayment({ kind: 'repay', id: '0xtx', loanId: 'L2', repaidAmount: 5, repaymentStatus: 'Paid', method: 'wallet' });
      const h: ReconcileHandlers = { ...handlers(), completeRepay: vi.fn().mockRejectedValue(new Error('not confirmed yet')) };

      await reconcilePendingBasePayments(h, Date.now() + MIN_AGE + 1000);

      expect(h.completeRepay).toHaveBeenCalled();
      expect(listPendingBasePayments()).toHaveLength(1);
   });

   it('drops an entry older than the max age (never going to confirm now)', async () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xa', loanId: 'L1', userId: 'U1' });
      const h = handlers();

      await reconcilePendingBasePayments(h, Date.now() + 25 * 60 * 60 * 1000);

      expect(mockStatus).not.toHaveBeenCalled();
      expect(listPendingBasePayments()).toHaveLength(0);
   });
});

describe('reconcile: old Base entries the status endpoints cannot see', () => {
   it('hands an entry older than 20 minutes to the server instead of waiting on not_found', async () => {
      registerPendingBasePayment({ kind: 'repay', id: '0xold', loanId: 'L9', repaidAmount: 21, repaymentStatus: 'Paid' });
      mockStatus.mockResolvedValue({ status: 'not_found', id: '0xold', message: 'nope' } as never);
      const completeRepay = vi.fn().mockResolvedValue(undefined);
      const h = { completeFund: vi.fn(), completeRepay, completeInterest: vi.fn(), completeWithdraw: vi.fn() };

      await reconcilePendingBasePayments(h, Date.now() + 21 * 60 * 1000);

      expect(completeRepay).toHaveBeenCalledWith(expect.objectContaining({ loanId: 'L9', hash: '0xold', method: 'base' }));
   });

   it('still waits on a young not_found entry', async () => {
      registerPendingBasePayment({ kind: 'repay', id: '0xnew', loanId: 'L8', repaidAmount: 21, repaymentStatus: 'Paid' });
      mockStatus.mockResolvedValue({ status: 'not_found', id: '0xnew', message: 'nope' } as never);
      const completeRepay = vi.fn();
      const h = { completeFund: vi.fn(), completeRepay, completeInterest: vi.fn(), completeWithdraw: vi.fn() };

      await reconcilePendingBasePayments(h, Date.now() + 5 * 60 * 1000);

      expect(completeRepay).not.toHaveBeenCalled();
   });
});

describe('reconcile: a payment the server holds for the team', () => {
   const HELD = 'Sent. Our team will check it.';
   const held = (message = HELD) => ({ name: 'PaymentHeldError', message }); // what .unwrap() rejects with

   it('is asked about only once an hour, says so once, and keeps its hash and the double-payment guard', async () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xheld', loanId: 'L1', userId: 'U1', method: 'wallet' });
      const onHeld = vi.fn();
      const h: ReconcileHandlers = { ...handlers(), completeFund: vi.fn().mockRejectedValue(held()), onHeld };
      const firstPass = Date.now() + MIN_AGE + 1000;

      await reconcilePendingBasePayments(h, firstPass);
      await reconcilePendingBasePayments(h, firstPass + 5 * 60 * 1000);
      await reconcilePendingBasePayments(h, firstPass + 55 * 60 * 1000);
      expect(h.completeFund).toHaveBeenCalledTimes(1);

      await reconcilePendingBasePayments(h, firstPass + 60 * 60 * 1000);
      await reconcilePendingBasePayments(h, firstPass + 65 * 60 * 1000);
      expect(h.completeFund).toHaveBeenCalledTimes(2);
      expect(onHeld).toHaveBeenCalledTimes(1);
      expect(onHeld).toHaveBeenCalledWith(HELD);
      expect(listPendingBasePayments()).toEqual([expect.objectContaining({ id: '0xheld', held: true })]);
      expect(hasPendingPaymentForLoan('L1')).toBe(true);
   });

   it('is finished, and the guard lifted, at the hourly look after the team recorded it', async () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xheld', loanId: 'L1', userId: 'U1', method: 'wallet' });
      const completeFund = vi.fn().mockRejectedValueOnce(held()).mockResolvedValue(undefined);
      const h: ReconcileHandlers = { ...handlers(), completeFund };
      const firstPass = Date.now() + MIN_AGE + 1000;

      await reconcilePendingBasePayments(h, firstPass);
      expect(hasPendingPaymentForLoan('L1')).toBe(true);
      await reconcilePendingBasePayments(h, firstPass + 60 * 60 * 1000);

      expect(completeFund).toHaveBeenCalledTimes(2);
      expect(listPendingBasePayments()).toHaveLength(0);
      expect(hasPendingPaymentForLoan('L1')).toBe(false);
   });

   it('a Base Pay entry just marked held is not even polled, and still expires', async () => {
      registerPendingBasePayment({ kind: 'repay', id: '0xheld', loanId: 'L2', repaidAmount: 5, repaymentStatus: 'Paid' });
      markPendingBasePaymentHeld('0xheld', Date.now() + 30 * 60 * 1000);
      const h = handlers();

      await reconcilePendingBasePayments(h, Date.now() + 60 * 60 * 1000);
      expect(mockStatus).not.toHaveBeenCalled();
      expect(h.completeRepay).not.toHaveBeenCalled();
      expect(listPendingBasePayments()).toHaveLength(1);

      await reconcilePendingBasePayments(h, Date.now() + 25 * 60 * 60 * 1000);
      expect(listPendingBasePayments()).toHaveLength(0);
   });

   it('is recognised by its flag or its text, and is not a refusal', () => {
      expect(isPaymentHeld(held('We got your payment, don\'t pay again.'))).toBe(true);
      expect(isPaymentHeld(new Error(HELD))).toBe(true);
      expect(isPermanentPaymentRefusal(held())).toBe(false);
      for (const other of [new Error('db down'), { name: 'PaymentNotConfirmedError', message: 'x' }, null, undefined]) {
         expect(isPaymentHeld(other)).toBe(false);
      }
   });

   it('an ordinary temporary error is still sent again', async () => {
      registerPendingBasePayment({ kind: 'fund', id: '0xtmp', loanId: 'L1', userId: 'U1', method: 'wallet' });
      const onHeld = vi.fn();
      const h: ReconcileHandlers = { ...handlers(), completeFund: vi.fn().mockRejectedValue(new Error('Failed to load loan')), onHeld };
      const firstPass = Date.now() + MIN_AGE + 1000;

      await reconcilePendingBasePayments(h, firstPass);
      await reconcilePendingBasePayments(h, firstPass + 5 * 60 * 1000);

      expect(h.completeFund).toHaveBeenCalledTimes(2);
      expect(onHeld).not.toHaveBeenCalled();
   });

   it.each([
      'This transaction has already been used to update a loan',
      "This payment couldn't be applied because it was already funded. Contact support for a refund.",
      'You cannot fund your own loan request',
      'Only the lender can return interest on this loan',
      'Interest has already been returned for this loan',
      'This loan has no interest to return',
      'Transaction failed on-chain'
   ])('stops on a final refusal: %s', (message) => {
      expect(isPermanentPaymentRefusal({ message })).toBe(true);
   });
});
