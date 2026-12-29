import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { encodeAbiParameters, encodeEventTopics, parseAbi } from 'npm:viem@2';

import {
   BEFORE_EXECUTION_TOPIC,
   ENTRY_POINTS,
   type RawLog,
   TRANSFER_TOPIC,
   transferSpendKey,
   USER_OPERATION_EVENT_TOPIC
} from './paymentTransfers.ts';
import { findVaultRepay, PaymentNotConfirmedError, USDC_ADDRESS, verifyPayment } from './usdcTransfer.ts';

// The chain reads around paymentTransfers.ts (its rules are covered in src/test/paymentSpendKey.test.ts), and vault
// repayments. Laid out like real ones: the vault logs Repaid first, then takes the money. Every address, hash and loan is made up.

const VAULT = `0x${'f6'.repeat(20)}`;
const ANA = `0x${'a1'.repeat(20)}`;
const TX = `0x${'e5'.repeat(32)}`;
const OP = `0x${'01'.repeat(32)}`;
const [ENTRY_POINT] = [...ENTRY_POINTS];
const word = (v: string | number | bigint) => (typeof v === 'string' ? v.replace(/^0x/, '') : v.toString(16)).padStart(64, '0');

const abi = parseAbi([
   'event Repaid(string loanId, address indexed payer, uint256 amount, uint256 toInterest, uint256 toPrincipal, uint256 toCover, bytes data)'
]);
const repaid = (loanId: string, amount: bigint): RawLog => ({
   address: VAULT,
   topics: encodeEventTopics({ abi, eventName: 'Repaid', args: { payer: ANA as `0x${string}` } }) as string[],
   data: encodeAbiParameters(
      [{ type: 'string' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'bytes' }],
      [loanId, amount, 0n, amount, 0n, '0x']
   )
});
const pay = (to: string, amount: bigint): RawLog => ({
   address: USDC_ADDRESS,
   topics: [TRANSFER_TOPIC, `0x${word(ANA)}`, `0x${word(to)}`],
   data: `0x${word(amount)}`
});
const begin: RawLog = { address: ENTRY_POINT, topics: [BEFORE_EXECUTION_TOPIC], data: '0x' };
const opDone: RawLog = {
   address: ENTRY_POINT,
   topics: [USER_OPERATION_EVENT_TOPIC, OP, `0x${word(ANA)}`, `0x${word(0)}`],
   data: `0x${word(1)}${word(1)}${word(1)}${word(1)}`
};

const withReceipt = async (logs: RawLog[], run: () => Promise<void>) => {
   const real = globalThis.fetch;
   globalThis.fetch = (() =>
      Promise.resolve(
         new Response(JSON.stringify({ result: { status: '0x1', blockNumber: '0x10', transactionHash: TX, logs } }))
      )) as typeof fetch;
   try {
      await run();
   } finally {
      globalThis.fetch = real;
   }
};

Deno.test('a vault repayment spends the key of the transfer into the vault, the same one a plain check gives', async () => {
   await withReceipt([begin, repaid('loan-1', 22_000_000n), pay(VAULT, 22_000_000n), opDone], async () => {
      const paid = await findVaultRepay(TX, VAULT, 'loan-1');
      assertEquals([paid?.from, paid?.to, paid?.micros], [ANA, VAULT, 22_000_000n]);
      assertEquals(paid?.spendHashes, [TX, OP, await transferSpendKey(TX, 2)]);
      assert((await verifyPayment('wallet', TX)).spendHashes.includes(await transferSpendKey(TX, 2)));
   });
});

Deno.test('two loans repaid in one transaction have their own keys, equal amounts included', async () => {
   await withReceipt(
      [repaid('loan-1', 5_000_000n), pay(VAULT, 5_000_000n), repaid('loan-2', 5_000_000n), pay(VAULT, 5_000_000n)],
      async () => {
         assertEquals((await findVaultRepay(TX, VAULT, 'loan-1'))?.spendHashes.at(-1), await transferSpendKey(TX, 1));
         assertEquals((await findVaultRepay(TX, VAULT, 'loan-2'))?.spendHashes.at(-1), await transferSpendKey(TX, 3));
         assertEquals(await findVaultRepay(TX, VAULT, 'loan-3'), null);
      }
   );
});

const LENDER = `0x${'c3'.repeat(20)}`;

/** Answers per method, so each step of verifyPayment('base') can be steered. */
const withChain = async (answers: Record<string, () => unknown>, run: () => Promise<void>) => {
   const real = globalThis.fetch;
   globalThis.fetch = ((_url: string, init: { body: string }) => {
      const { method } = JSON.parse(init.body) as { method: string };
      return Promise.resolve(new Response(JSON.stringify({ result: answers[method]?.() ?? null })));
   }) as typeof fetch;
   try {
      await run();
   } finally {
      globalThis.fetch = real;
   }
};
const paidLogs = [begin, pay(LENDER, 22_000_000n), opDone];
const receiptOf = (logs: RawLog[]) => ({ status: '0x1', blockNumber: '0x10', transactionHash: TX, logs });
const history = { eth_blockNumber: () => '0x1000000', alchemy_getAssetTransfers: () => ({ transfers: [{ hash: TX }] }) };

Deno.test("a Base payment is read from the transaction's own receipt, not the bundler's copy", async () => {
   const bundler = { success: true, sender: ANA, receipt: { transactionHash: TX, logs: [pay(LENDER, 99_000_000n)] } };
   let asks = 0;
   // The first look comes a moment too early: it waits instead of giving up.
   const receipt = () => (asks++ ? receiptOf(paidLogs) : null);
   await withChain({ eth_getUserOperationReceipt: () => bundler, eth_getTransactionReceipt: receipt }, async () => {
      const paid = await verifyPayment('base', OP, LENDER);
      assertEquals([paid.from, paid.to, paid.micros, paid.txHash, paid.unproven], [ANA, LENDER, 22_000_000n, TX, false]);
      assertEquals(paid.spendHashes, [OP, await transferSpendKey(TX, 1)]);
   });
});

Deno.test('a payment whose transaction cannot be read is "not confirmed yet", never recorded without its key', async () => {
   await withChain({ eth_getUserOperationReceipt: () => ({ success: true, sender: ANA, receipt: { transactionHash: TX } }) }, async () => {
      await assertRejects(() => verifyPayment('base', OP, LENDER), PaymentNotConfirmedError);
   });
   await withChain({ eth_getUserOperationReceipt: () => ({ success: true, sender: ANA, receipt: {} }) }, async () => {
      await assertRejects(() => verifyPayment('base', OP, LENDER), PaymentNotConfirmedError);
   });
});

Deno.test("a payment the bundlers forgot is found in the recipient's history, by a known EntryPoint's event only", async () => {
   await withChain({ ...history, eth_getTransactionReceipt: () => receiptOf(paidLogs) }, async () => {
      assertEquals((await verifyPayment('base', OP, LENDER)).micros, 22_000_000n);
   });
   const elsewhere = paidLogs.map((log) => (log === opDone ? { ...log, address: VAULT } : log));
   await withChain({ ...history, eth_getTransactionReceipt: () => receiptOf(elsewhere) }, async () => {
      await assertRejects(() => verifyPayment('base', OP, LENDER), PaymentNotConfirmedError);
   });
});
