import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
   BEFORE_EXECUTION_TOPIC,
   decodeUserOps,
   ENTRY_POINTS,
   type RawLog,
   resolveBasePayment,
   resolveWalletPayment,
   TRANSFER_TOPIC,
   transferSpendKey,
   USER_OPERATION_EVENT_TOPIC
} from '../../supabase/functions/_shared/paymentTransfers';

// Payments read from made-up Base receipts, laid out like real ones: BeforeExecution, then each smart-account
// payment's own logs followed by its UserOperationEvent. Every address and hash here is made up.

const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const [ENTRY_POINT] = [...ENTRY_POINTS]; // v0.6, what Base Account and the Instant Wallet use
const OTHER_CONTRACT = `0x${'9'.repeat(40)}`;
const ANA = `0x${'a1'.repeat(20)}`;
const BEN = `0x${'b2'.repeat(20)}`;
const LENDER = `0x${'c3'.repeat(20)}`;
const LINKED = `0x${'d4'.repeat(20)}`;
const TX = `0x${'e5'.repeat(32)}`;
const OP1 = `0x${'01'.repeat(32)}`;
const OP2 = `0x${'02'.repeat(32)}`;

const word = (v: string | number | bigint) => (typeof v === 'string' ? v.replace(/^0x/, '') : v.toString(16)).padStart(64, '0');
const pay = (from: string, to: string, usd: number): RawLog => ({
   address: USDC,
   topics: [TRANSFER_TOPIC, `0x${word(from)}`, `0x${word(to)}`],
   data: `0x${word(BigInt(usd * 1e6))}`
});
const begin = (address = ENTRY_POINT): RawLog => ({ address, topics: [BEFORE_EXECUTION_TOPIC], data: '0x' });
const opDone = (hash: string, sender: string, { address = ENTRY_POINT, ok = true } = {}): RawLog => ({
   address,
   topics: [USER_OPERATION_EVENT_TOPIC, hash, `0x${word(sender)}`, `0x${word(0)}`],
   data: `0x${word(7)}${word(ok ? 1 : 0)}${word(1000)}${word(1000)}`
});
const noise: RawLog = { address: OTHER_CONTRACT, topics: [`0x${word(5)}`], data: '0x' };

/** The Base Pay payment `hash`, read out of one transaction's logs. */
const base = (logs: RawLog[], hash: string, sender = ANA) =>
   resolveBasePayment({ logs, token: USDC, txHash: TX, hash, sender, recipient: LENDER });
/** The same transaction, sent in by its own hash. */
const wallet = (logs: RawLog[]) => resolveWalletPayment({ logs, token: USDC, txHash: TX, hash: TX });

/** used_payment_hashes: a payment is recorded only when nothing it spends is there yet. */
const ledger = (spent: string[] = []) => {
   const used = new Set(spent);
   return (hashes: string[]) => {
      if (hashes.some((h) => used.has(h))) return false;
      hashes.forEach((h) => used.add(h));
      return true;
   };
};

describe('one USDC transfer spends one key', () => {
   it('is 0x + 64 hex, the same in any letter case, and different per transfer', async () => {
      const key = await transferSpendKey(TX, 1);
      expect(key).toMatch(/^0x[0-9a-f]{64}$/);
      expect(await transferSpendKey(TX.toUpperCase().replace('0X', '0x'), 1)).toBe(key);
      expect(await transferSpendKey(TX, 2)).not.toBe(key);
   });

   it('records a normal Base Pay payment', async () => {
      const { paid, spendHashes, unproven } = await base([noise, begin(), pay(ANA, LENDER, 22), opDone(OP1, ANA)], OP1);
      expect(paid).toMatchObject({ from: ANA, to: LENDER, value: 22_000_000n });
      expect(unproven).toBe(false);
      expect(spendHashes).toEqual([OP1, await transferSpendKey(TX, 2)]);
   });

   it('gives the Base payment and its transaction hash the same key, so it counts once', async () => {
      const logs = [begin(), pay(ANA, LENDER, 22), opDone(OP1, ANA)];
      const key = await transferSpendKey(TX, 1);
      const [asBase, asWallet] = [await base(logs, OP1), await wallet(logs)];
      expect(asBase.spendHashes).toContain(key);
      expect(asWallet.spendHashes).toContain(key);
      const record = ledger();
      expect(record(asWallet.spendHashes)).toBe(true);
      expect(record(asBase.spendHashes)).toBe(false);
   });

   it('does not give one payment to a second operation of the same account', async () => {
      const logs = [begin(), pay(ANA, LENDER, 1), opDone(OP1, ANA), opDone(OP2, ANA)];
      expect((await base(logs, OP1)).paid.value).toBe(1_000_000n);
      await expect(base(logs, OP2)).rejects.toThrow('No USDC transfer found');
   });

   it('counts one payment once when two EntryPoint versions wrap it', async () => {
      const [v6, v7] = [...ENTRY_POINTS];
      const logs = [begin(v6), begin(v7), pay(ANA, LENDER, 1), opDone(OP2, ANA, { address: v7 }), opDone(OP1, ANA, { address: v6 })];
      const [outer, inner] = [await base(logs, OP1), await base(logs, OP2)];
      expect(outer.paid.position).toBe(inner.paid.position);
      const record = ledger();
      expect(record(outer.spendHashes)).toBe(true);
      expect(record(inner.spendHashes)).toBe(false);
      expect(record((await wallet(logs)).spendHashes)).toBe(false);
   });

   it('gives a transfer made outside every operation to none of them', async () => {
      const logs = [pay(ANA, LENDER, 1), begin(), opDone(OP1, ANA), opDone(OP2, ANA)];
      await expect(base(logs, OP1)).rejects.toThrow('No USDC transfer found');
      await expect(base(logs, OP2)).rejects.toThrow('No USDC transfer found');
   });

   it('records two borrowers whose payments share a transaction', async () => {
      const logs = [begin(), pay(ANA, LENDER, 22), opDone(OP1, ANA), pay(BEN, LENDER, 30), opDone(OP2, BEN)];
      const [ana, ben] = [await base(logs, OP1), await base(logs, OP2, BEN)];
      expect([ana.paid.from, ana.paid.value, ben.paid.from, ben.paid.value]).toEqual([ANA, 22_000_000n, BEN, 30_000_000n]);
      const record = ledger();
      expect(record(ana.spendHashes)).toBe(true);
      expect(record(ben.spendHashes)).toBe(true);
   });

   it('records two real payments by one account in one transaction', async () => {
      const logs = [begin(), pay(ANA, LENDER, 5), opDone(OP1, ANA), pay(ANA, LENDER, 6), opDone(OP2, ANA)];
      const record = ledger();
      expect(record((await base(logs, OP1)).spendHashes)).toBe(true);
      const second = await base(logs, OP2);
      expect(second.paid.value).toBe(6_000_000n);
      expect(record(second.spendHashes)).toBe(true);
   });

   it('takes the payment to the lender, not a fee the account paid first', async () => {
      const { paid } = await base([begin(), pay(ANA, OTHER_CONTRACT, 0.1), pay(ANA, LENDER, 22), opDone(OP1, ANA)], OP1);
      expect(paid).toMatchObject({ to: LENDER, value: 22_000_000n });
   });

   it('names the wallet the money left when the account pays from a linked one, and says it is not the account', async () => {
      const { paid, unproven } = await base([begin(), pay(LINKED, LENDER, 22), opDone(OP1, ANA)], OP1);
      expect(paid).toMatchObject({ from: LINKED, to: LENDER, value: 22_000_000n });
      expect(unproven).toBe(true);
   });

   it('does not read a swap that ends at the lender as a payment to them', async () => {
      const logs = [begin(), pay(OTHER_CONTRACT, LINKED, 5), pay(LINKED, LENDER, 4.9), opDone(OP1, LENDER)];
      expect((await base(logs, OP1, LENDER)).paid.to).toBe(LINKED);
   });
});

describe('only a known EntryPoint can say an operation happened', () => {
   it('reads every official version', async () => {
      for (const address of ENTRY_POINTS) {
         const { paid, unproven } = await base([begin(address), pay(ANA, LENDER, 22), opDone(OP1, ANA, { address })], OP1);
         expect([paid.value, unproven]).toEqual([22_000_000n, false]);
      }
   });

   it('ignores the same event from another contract, and lets it spend nothing', async () => {
      const logs = [pay(ANA, LENDER, 1), opDone(OP2, ANA, { address: OTHER_CONTRACT })];
      expect(decodeUserOps(logs)).toEqual([]);
      expect((await wallet(logs)).spendHashes).toEqual([TX, await transferSpendKey(TX, 0)]);
   });

   it('leaves a payment to the team when no known EntryPoint logged it, with the same key', async () => {
      const paid = await base([begin(OTHER_CONTRACT), pay(ANA, LENDER, 22), opDone(OP1, ANA, { address: OTHER_CONTRACT })], OP1);
      expect(paid.unproven).toBe(true);
      expect(paid.spendHashes).toContain(await transferSpendKey(TX, 1));
   });

   it('refuses a failed operation', async () => {
      await expect(base([begin(), pay(ANA, LENDER, 22), opDone(OP1, ANA, { ok: false })], OP1)).rejects.toThrow('Payment failed on-chain');
   });
});

describe('payments recorded before transfers had a key', () => {
   const logs = [begin(), pay(ANA, LENDER, 22), opDone(OP1, ANA), opDone(OP2, ANA)];

   it('sent as Base Pay (its own hash was spent): no other hash counts it again', async () => {
      expect(ledger([OP1])((await base(logs, OP1)).spendHashes)).toBe(false);
      expect(ledger([OP1])((await wallet(logs)).spendHashes)).toBe(false);
   });

   it('sent as a transaction hash (it and its operations were spent): the same', async () => {
      expect(ledger([TX, OP1, OP2])((await base(logs, OP1)).spendHashes)).toBe(false);
   });
});

describe('every function that records a transfer spends the shared key', () => {
   const read = (name: string) => readFileSync(`supabase/functions/${name}/index.ts`, 'utf8');

   it('confirm-loan-payment checks and spends all of it, and holds what it cannot tell apart', () => {
      const source = read('confirm-loan-payment');
      expect(source).toContain('const spendHashes = [...new Set([normalizedHash, ...transfer.spendHashes])];');
      expect(source).toContain("select('hash').in('hash', spendHashes)");
      expect(source).toContain('p_spend_hashes: spendHashes');
      expect(source).toContain('const isUnclear = alreadyListed || (transfer.unproven === true && !senderIsProven)');
   });

   it('admin-refund-loan and admin-fund-loan use the same source', () => {
      expect(read('admin-refund-loan')).toContain("from '../_shared/usdcTransfer.ts'");
      expect(read('admin-refund-loan')).toContain('...transfer.spendHashes');
      expect(read('admin-refund-loan')).not.toContain('eth_getUserOperationReceipt');
      expect(read('admin-fund-loan')).toContain('transferSpendKey(receipt.transactionHash ?? txHash, paid.position)');
      expect(read('admin-fund-loan')).toContain('drawUsed && drawUsed.loan_id !== loanId');
   });
});

describe('record-withdrawal', () => {
   const source = readFileSync('supabase/functions/record-withdrawal/index.ts', 'utf8');

   it('takes only a wallet a funded loan of theirs was paid out to', () => {
      expect(source).toMatch(/\.select\('borrower_wallet'\)\s+\.eq\('borrower_user_id', callerId\)\s+\.not\('funded_at', 'is', null\)/);
      for (const typed of ['wallet_usage_log', 'embedded_wallet_grants', "select('wallet_address')"]) expect(source).not.toContain(typed);
   });

   it('refuses an old transfer, only when its time could be read', () => {
      expect(source).toContain('sentAt !== null && sentAt < Date.now() - MAX_CASHOUT_AGE_MS');
   });
});
