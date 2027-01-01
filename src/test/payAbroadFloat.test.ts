// @vitest-environment jsdom
// Repay from abroad: the float. The borrower's USDC goes out of a wallet the owner keeps, by itself, when the team marks
// the order "The USDT arrived". All names, wallets and amounts are made up.
import { act, createElement as h } from 'react';

import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PayAbroadFloat from '@/app/admin/PayAbroadFloat';
import PayAbroadOrders from '@/app/admin/PayAbroadOrders';
import { canPayNow, type Float, floatLine, type TeamOrder } from '@/lib/payAbroad';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FLOAT = '0x00000000000000000000000000000000000000f1';
const SERVER = '0x00000000000000000000000000000000000000c1';
const OTHER = '0x00000000000000000000000000000000000000b2';

const io = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn(), address: undefined as string | undefined, write: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ functions: { invoke: io.invoke }, rpc: io.rpc }) }));
vi.mock('wagmi', () => ({ useAccount: () => ({ address: io.address }) }));
vi.mock('@rainbow-me/rainbowkit', () => ({ useConnectModal: () => ({ openConnectModal: vi.fn() }) }));
vi.mock('@wagmi/core', () => ({
   readContract: vi.fn(async () => 0n),
   waitForTransactionReceipt: vi.fn(async () => ({ status: 'success' })),
   writeContract: io.write
}));
vi.mock('@/config/wagmiConfig', () => ({ config: {}, ALLOWED_CHAIN_ID: 8453 }));
vi.mock('@/config/loanFundingConfig', () => ({ USDC_ADDRESS: '0x00000000000000000000000000000000000000dc' }));
vi.mock('@/lib/web3/loanManager/abi', () => ({ ERC20_ABI: [] }));

const float = (over: Partial<Float> = {}): Float => ({
   on: true,
   wallet: FLOAT,
   spender: SERVER,
   serverWallet: SERVER,
   max: 100,
   daily_cap: 250,
   used_today: 33.1,
   approvedUsd: 150,
   inWalletUsd: 120,
   gasEth: 0.002,
   owner: true,
   ...over
});

const order = (over: Partial<TeamOrder> = {}): TeamOrder =>
   ({
      id: '33333333-3333-4333-8333-333333333333',
      user_id: '11111111-1111-4111-8111-111111111111',
      loan_id: '22222222-2222-4222-8222-222222222222',
      status: 'arrived',
      fiat: 'MOP',
      local_amount: 281.72,
      usdt: 33.3,
      owed_usd: 33,
      seller: 'wallet-one',
      adv_no: '33333333333333333333',
      pay_apps: ['M Pay'],
      pay_minutes: 15,
      name: 'Maria Santos',
      wallet: '0x00000000000000000000000000000000000000a1',
      receiptUrl: null,
      secondsLeft: null,
      closes: true,
      float: true,
      payout: null,
      created_at: '2027-02-10T10:00:00Z',
      updated_at: '2027-02-10T10:00:00Z',
      ...over
   }) as TeamOrder;

let box: HTMLDivElement;
let root: Root;
const show = async (node: ReturnType<typeof h>) => {
   await act(async () => root.render(h(MemoryRouter, null, node)));
   for (let i = 0; i < 5; i++) await act(async () => void (await Promise.resolve()));
};
const text = (sel: string) => box.querySelector(sel)?.textContent ?? '';
const answer = (f: Float, orders: TeamOrder[] = []) =>
   io.invoke.mockImplementation(async (_n: string, { body }: { body: Record<string, unknown> }) =>
      body.payAbroad === 'float'
         ? { data: { float: f }, error: null }
         : body.payAbroad === 'orders'
           ? { data: { orders }, error: null }
           : { data: { ok: false, status: 'pending', why: 'balance_low' }, error: null }
   );
beforeEach(() => {
   io.invoke.mockReset();
   io.rpc.mockReset();
   io.write.mockReset();
   io.address = undefined;
   box = document.createElement('div');
   document.body.appendChild(box);
   root = createRoot(box);
});
afterEach(() => {
   act(() => root.unmount());
   box.remove();
});

describe('how the float stands, in one line', () => {
   it('pays the smaller of what is approved and what is in the wallet', () => {
      expect(canPayNow(float())).toBe(120);
      expect(canPayNow(float({ approvedUsd: 40 }))).toBe(40);
      expect(canPayNow(float({ inWalletUsd: null }))).toBeNull();
   });

   it('says ready, low, empty, not set up, switched off, and never guesses when Base could not be read', () => {
      expect(floatLine(float())).toEqual({ tone: 'good', text: 'Ready: it can pay $120.00 now.' });
      expect(floatLine(float({ inWalletUsd: 35 }))).toEqual({ tone: 'warn', text: 'Low: it can pay $35.00 now.' });
      expect(floatLine(float({ inWalletUsd: 0 })).text).toBe('The float wallet is empty. Put USDC in it.');
      expect(floatLine(float({ approvedUsd: 0 })).text).toBe('Nothing is approved. Approve an amount below.');
      expect(floatLine(float({ wallet: null })).text).toContain('Not set up yet');
      expect(floatLine(float({ on: false })).text).toContain('Switched off');
      expect(floatLine(float({ approvedUsd: null })).tone).toBe('warn');
      // The server signs with another wallet than the one in settings: an approval would go to the wrong one.
      expect(floatLine(float({ serverWallet: OTHER })).tone).toBe('bad');
   });
});

describe('the float on the team page', () => {
   it('shows what it can pay, what is in it, what is approved and the caps', async () => {
      answer(float());
      await show(h(PayAbroadFloat));
      expect(text('[data-testid="float-line"]')).toBe('Ready: it can pay $120.00 now.');
      expect(text('[data-testid="float-wallet"]')).toBe('0x0000…00f1');
      for (const words of ['$120.00', '$150.00', '$33.10 of $250.00', '$100.00', 'No button, no signature.'])
         expect(box.textContent).toContain(words);
   });

   it('only the owner sees the set-up, and nobody else can change the float', async () => {
      answer(float({ owner: false }));
      await show(h(PayAbroadFloat));
      expect(box.querySelector('[data-testid="float-setup"]')).toBeNull();
      expect(box.textContent).toContain('Only the owner can set up or change the float.');
   });

   it('the owner says which wallet is the float with one tap, and the database decides who may', async () => {
      io.address = OTHER;
      io.rpc.mockResolvedValue({ data: { ok: true }, error: null });
      answer(float({ wallet: null, approvedUsd: null, inWalletUsd: null }));
      await show(h(PayAbroadFloat));
      // No approve button before the wallet is the float: an approval from the wrong wallet would do nothing.
      expect(box.querySelector('[data-testid="float-approve"]')).toBeNull();
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="float-use"]')?.click());
      expect(io.rpc).toHaveBeenCalledWith('pay_abroad_float_set_wallet', { p_wallet: OTHER });
   });

   it('the approval is the owner’s own signature, to the server wallet as it is, for the amount typed', async () => {
      io.address = FLOAT;
      io.write.mockResolvedValue(`0x${'2'.repeat(64)}`);
      answer(float());
      await show(h(PayAbroadFloat));
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="float-approve"]')?.click());
      expect(io.write).toHaveBeenCalledTimes(1);
      const call = io.write.mock.calls[0][1] as { functionName: string; args: [string, bigint] };
      expect(call.functionName).toBe('approve');
      expect(call.args).toEqual([SERVER, 150_000_000n]);
   });

   it('will not ask for an approval while the server wallet is not the spender in settings', async () => {
      io.address = FLOAT;
      answer(float({ serverWallet: OTHER }));
      await show(h(PayAbroadFloat));
      expect(box.querySelector<HTMLButtonElement>('[data-testid="float-approve"]')?.disabled).toBe(true);
   });
});

describe('an order after "The USDT arrived"', () => {
   const list = (orders: TeamOrder[]) => answer(float(), orders);

   it('says the USDC went out by itself, with the transaction', async () => {
      list([order({ payout: { state: 'sent', amount: 33.1, txHash: `0x${'1'.repeat(64)}`, why: null, needsPerson: false } })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-payout"]')).toContain('$33.10 USDC went to Maria’s wallet from the float.');
      expect(box.querySelector('[data-testid="order-payout"] a')?.getAttribute('href')).toContain(`0x${'1'.repeat(64)}`);
      // Nothing to convert or send by hand any more.
      expect(box.querySelector('[data-testid="order-by-hand"]')).toBeNull();
   });

   it('says why a payout is waiting and lets the team try again, which never sends twice', async () => {
      list([order({ payout: { state: 'pending', amount: 33.1, txHash: null, why: 'balance_low', needsPerson: false } })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-payout"]')).toContain('the float wallet has too little USDC');
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="order-payout-again"]')?.click());
      expect(io.invoke).toHaveBeenCalledWith('stableyard-deposit-address', {
         body: { payAbroad: 'float_send', orderId: '33333333-3333-4333-8333-333333333333' }
      });
      expect(box.textContent).toContain('Not sent: the float wallet has too little USDC.');
   });

   it('stops and says so when we cannot tell whether the money landed', async () => {
      list([order({ payout: { state: 'claimed', amount: 33.1, txHash: null, why: null, needsPerson: true } })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-payout"]')).toContain('Nothing more is sent for this order.');
      expect(box.querySelector('[data-testid="order-payout-again"]')).toBeNull();
      // The way out is the owner's: he looks on Base and closes it, with a note. The database checks that it is him.
      const prompts = vi.spyOn(window, 'prompt').mockReturnValueOnce('paid from Binance myself').mockReturnValueOnce('');
      io.rpc.mockResolvedValue({ data: { ok: true }, error: null });
      await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="order-payout-by-hand"]')?.click());
      expect(io.rpc).toHaveBeenCalledWith('pay_abroad_payout_by_hand', {
         p_order: '33333333-3333-4333-8333-333333333333',
         p_note: 'paid from Binance myself',
         p_tx_hash: null
      });
      prompts.mockRestore();
   });

   it('without a float shows the by-hand steps, as before', async () => {
      list([order({ float: false })]);
      await show(h(PayAbroadOrders, { version: 0 }));
      expect(text('[data-testid="order-by-hand"]')).toContain('Convert all of it to USDC');
      expect(box.querySelector('[data-testid="order-payout-again"]')).toBeNull();
   });
});

describe('the rules that keep the float safe', () => {
   const sql = readFileSync('supabase/migrations/20270103050000_pay_abroad_float.sql', 'utf8');
   const run = readFileSync('supabase/functions/_shared/payAbroadOrdersRun.ts', 'utf8');
   const handler = readFileSync('supabase/functions/stableyard-deposit-address/payAbroad.ts', 'utf8');

   it('one payout an order and one live attempt, whatever the code believes', () => {
      expect(sql).toMatch(/order_id uuid not null unique references public\.pay_abroad_orders/);
      expect(sql).toMatch(
         /create unique index if not exists pay_abroad_payout_one_live_attempt[\s\S]*where outcome in \('prepared', 'broadcast', 'confirmed'\)/
      );
   });

   it('only for an order the team marked arrived, the order’s own amount, to the wallet on the loan', () => {
      expect(sql).toContain("if o.status <> 'arrived' then return jsonb_build_object('error', 'not_arrived')");
      expect(sql).toContain('v_amount := round(o.usdt - 0.20, 2);');
      expect(sql).toContain('v_amount < o.owed_usd or v_amount > o.owed_usd + 0.50');
      expect(sql).toContain("v_dest := lower(coalesce(v_loan.borrower_wallet, ''));");
      expect(sql).toContain('if v_dest <> p.to_wallet then');
   });

   it('has a max for one payout, a cap for 24 hours and a switch, and saves the hash before anything is broadcast', () => {
      for (const check of [
         "then 'off'",
         "then 'over_max'",
         "then 'daily_cap'",
         "then 'allowance_low'",
         "then 'balance_low'",
         "then 'spender_mismatch'"
      ])
         expect(sql).toContain(check);
      expect(sql).toContain('insert into public.used_payment_hashes (hash, loan_id) values (lower(p_tx_hash), v_attempt.loan_id)');
   });

   it('a second transfer needs the proof that the first moved no money', () => {
      for (const part of [
         'blocks_since_signed',
         'scan1_unexplained',
         'scan2_unexplained',
         "interval '30 seconds'",
         "interval '10 minutes'"
      ])
         expect(sql).toContain(part);
   });

   it('no browser can call the money functions, and only the owner sets the wallet or closes a payout by hand', () => {
      expect(sql).toContain("execute format('revoke all on function %s from public, anon, authenticated', f);");
      expect(sql).toContain('revoke all on public.pay_abroad_payouts, public.pay_abroad_payout_attempts from public, anon, authenticated;');
      expect(sql.match(/Only the owner can/g)?.length).toBe(2);
   });

   it('the payout starts from the team’s "The USDT arrived" and nowhere else; the 5-minute job never begins one', () => {
      expect(run).toMatch(/if \(next === 'arrived'\) \{[\s\S]*payFromFloat\(svc, order\.id, 'auto'/);
      expect(readFileSync('supabase/functions/_shared/payAbroadFloat.ts', 'utf8')).toMatch(/payFromFloat\(svc, order, 'retry'/);
      // The job's door is shut without the team's server token, and shut when no token is set at all.
      expect(handler).toContain("if (!expected || presented.trim() !== expected) return json({ error: 'unauthorized' }, 401);");
   });

   it('no key of the float wallet is on the server: the server wallet only calls transferFrom inside the approved amount', () => {
      const float = readFileSync('supabase/functions/_shared/payAbroadFloat.ts', 'utf8');
      expect(float).not.toMatch(/privateKeyToAccount|mnemonic|PRIVATE_KEY/);
      expect(readFileSync('supabase/functions/_shared/feeDiscountChain.ts', 'utf8')).toContain("functionName: 'transferFrom'");
   });
});
