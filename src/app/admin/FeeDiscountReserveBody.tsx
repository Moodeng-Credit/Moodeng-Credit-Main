'use client';

import { useCallback, useEffect, useState } from 'react';

import { useConnectModal } from '@rainbow-me/rainbowkit';
import { readContract, waitForTransactionReceipt, writeContract } from '@wagmi/core';
import { parseUnits } from 'viem';
import { useAccount } from 'wagmi';

import { USDC_ADDRESS } from '@/config/loanFundingConfig';
import { ALLOWED_CHAIN_ID, config } from '@/config/wagmiConfig';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { txExplorerUrl } from '@/lib/txExplorer';
import { ERC20_ABI } from '@/lib/web3/loanManager/abi';

// Admin → Finance → Fee discount reserve (spec 6k, migration 20261130090000_fee_discount.sql).
//
// The reserve is the owner's own wallet. He signs ONE approval here, from that wallet, letting the server's
// small wallet (the "spender") move up to the amount he types, in USDC on Base. At each discounted repayment
// the server pulls exactly the discount from his wallet to the loan's lender wallet. Nothing else can leave,
// he can approve more or set it back to 0 here at any time, and no key of his is ever on the server.

type Pending = {
   loan_id: string;
   tracking_id: string | null;
   state: string;
   amount: number | null;
   destination: string | null;
   vault: boolean;
   used_at: string | null;
   last_error: string | null;
   needs_person?: boolean;
   needs_person_note?: string | null;
   attempt: { attempt_no: number; outcome: string; tx_hash: string | null; created_at: string } | null;
};

type ErrorRow = { id: number; at: string; loan_id: string | null; place: string; message: string | null };

type LedgerRow = { id: number; at: string; kind: string; loan_id: string | null; amount: number | null; tx_hash: string | null; detail: Record<string, unknown> | null };

type Status = {
   mode: string;
   test_user_ids: string;
   reserve_wallet: string;
   spender_wallet: string;
   max_top_up: number;
   daily_cap: number;
   low_allowance: number;
   used_today: number;
   committed: number;
   credits_available: number;
   pending: Pending[];
   recent: LedgerRow[];
   errors?: ErrorRow[];
   server_wallet: string | null;
   allowance_micros: string | null;
   balance_micros: string | null;
   server_eth_wei: string | null;
   chain_error: string | null;
   spender_matches: boolean;
   error?: string;
};

const cardClass = 'rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6';
const usd = (n: number | null | undefined) => `$${Number(n ?? 0).toFixed(2)}`;
const microsToUsd = (micros: string | null) => (micros === null ? null : Number(BigInt(micros)) / 1e6);
const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '—');
const isAddress = (a?: string | null) => /^0x[0-9a-fA-F]{40}$/.test(a ?? '');
const when = (iso: string | null) =>
   iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

const invoke = async <T,>(body: Record<string, unknown>): Promise<T> => {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('confirm-loan-payment', { body });
   if (error) throw new Error(error.message);
   return data as T;
};

const WHY: Record<string, string> = {
   allowance_low: 'the approved amount has run out',
   balance_low: 'the reserve wallet has too little USDC',
   daily_cap: 'the daily cap was reached',
   over_max: 'above the max for one top-up',
   no_reserve: 'no reserve wallet is set',
   spender_mismatch: 'the spender in settings is not the server wallet',
   bad_destination: 'the loan has no lender wallet'
};

export default function FeeDiscountReserveBody() {
   const { address } = useAccount();
   const { openConnectModal } = useConnectModal();
   const [status, setStatus] = useState<Status | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [note, setNote] = useState<string | null>(null);
   const [busy, setBusy] = useState<string | null>(null);
   const [approveAmount, setApproveAmount] = useState('20');
   const [approveTx, setApproveTx] = useState<string | null>(null);
   const [walletAllowance, setWalletAllowance] = useState<number | null>(null);

   const load = useCallback(async () => {
      setError(null);
      try {
         const next = await invoke<Status>({ action: 'fee_discount_status' });
         if (next?.error) setError(next.error);
         else setStatus(next);
      } catch (err) {
         setError((err as Error).message || 'Couldn’t load the reserve status.');
      }
   }, []);

   useEffect(() => {
      void load();
   }, [load]);

   const reserve = status?.reserve_wallet ?? '';
   const spender = status?.spender_wallet ?? '';
   const connected = (address ?? '').toLowerCase();
   const connectedIsReserve = isAddress(reserve) && connected === reserve;
   const ready = Boolean(status?.spender_matches) && isAddress(reserve) && isAddress(spender);

   // What the connected wallet has approved to the spender, read by the browser itself (a second opinion
   // on the server's number, and it works before the wallet is saved as the reserve).
   useEffect(() => {
      let cancelled = false;
      setWalletAllowance(null);
      if (!address || !isAddress(spender)) return;
      void readContract(config, {
         address: USDC_ADDRESS as `0x${string}`,
         abi: ERC20_ABI,
         functionName: 'allowance',
         args: [address, spender as `0x${string}`],
         chainId: ALLOWED_CHAIN_ID
      })
         .then((value) => {
            if (!cancelled) setWalletAllowance(Number(value as bigint) / 1e6);
         })
         .catch(() => undefined);
      return () => {
         cancelled = true;
      };
   }, [address, spender, approveTx]);

   const run = async (key: string, work: () => Promise<void>) => {
      setBusy(key);
      setError(null);
      setNote(null);
      try {
         await work();
      } catch (err) {
         setError((err as Error).message || 'That didn’t work.');
      } finally {
         setBusy(null);
      }
   };

   const useServerWalletAsSpender = () =>
      run('spender', async () => {
         const result = await invoke<{ ok?: boolean; error?: string }>({ action: 'fee_discount_set_spender' });
         if (result?.error) throw new Error(result.error);
         await load();
      });

   const useConnectedAsReserve = () =>
      run('reserve', async () => {
         if (!address) return;
         const { data, error: rpcError } = await getSupabaseBrowserClient().rpc('fee_discount_admin_set_reserve' as never, { p_wallet: address } as never);
         if (rpcError) throw new Error(rpcError.message);
         if ((data as { error?: string } | null)?.error) throw new Error('That is not a wallet address.');
         await load();
      });

   const approve = () =>
      run('approve', async () => {
         if (!address || !connectedIsReserve || !ready) return;
         const amount = Number(approveAmount);
         if (!Number.isFinite(amount) || amount < 0 || amount > 500) throw new Error('Type an amount between 0 and 500.');
         // The owner's wallet opens here: approve(spender, amount) on the USDC contract on Base.
         const hash = await writeContract(config, {
            address: USDC_ADDRESS as `0x${string}`,
            abi: ERC20_ABI,
            functionName: 'approve',
            args: [spender as `0x${string}`, parseUnits(amount.toFixed(6), 6)],
            chainId: ALLOWED_CHAIN_ID
         });
         const receipt = await waitForTransactionReceipt(config, { hash, chainId: ALLOWED_CHAIN_ID });
         if (receipt.status !== 'success') throw new Error('The approval failed on Base. Nothing changed.');
         setApproveTx(hash);
         setNote(amount === 0 ? 'Approval cancelled: the server can no longer move anything.' : `Approved: the server can move up to ${usd(amount)} in all.`);
         await load();
      });

   const sendTopUp = (loanId: string) =>
      run(`send:${loanId}`, async () => {
         const { result } = await invoke<{ result: { status: string; error?: string; txHash?: string } }>({ action: 'fee_discount_send', loanId });
         const said: Record<string, string> = {
            sent: 'Sent.',
            absorbed: 'Nothing to send: the lender wallet is the reserve.',
            in_flight: result.error && result.error.length > 12 ? result.error : 'Already on its way. Check again in a few minutes; nothing was sent twice.',
            needs_person: `Needs a person: ${result.error ?? 'we cannot tell whether it landed'}. Nothing more is sent until the owner marks it resolved.`,
            pending: `Not sent: ${WHY[result.error ?? ''] ?? result.error ?? 'unknown'}.`,
            needs_check: result.error ?? 'Needs a look. Nothing was sent.'
         };
         setNote(said[result.status] ?? result.status);
         await load();
      });

   // Owner only (the database checks): close a top-up that needs a person, with a note and, if the dollar did
   // reach the lender, the transaction it went in.
   const resolveByHand = (row: Pending) =>
      run(`resolve:${row.loan_id}`, async () => {
         const noteText = window.prompt('What happened? (kept in the ledger)');
         if (!noteText || noteText.trim().length < 5) throw new Error('A note of at least 5 characters is needed.');
         const hash = (window.prompt('If the dollar reached the lender, paste that transaction hash. Leave empty if it was settled another way.', row.attempt?.tx_hash ?? '') ?? '').trim();
         const { data, error: rpcError } = await getSupabaseBrowserClient().rpc(
            'fee_discount_admin_resolve' as never,
            { p_loan_id: row.loan_id, p_note: noteText.trim(), p_tx_hash: hash || null } as never
         );
         if (rpcError) throw new Error(rpcError.message);
         const failed = (data as { error?: string } | null)?.error;
         if (failed) throw new Error(failed === 'hash_belongs_to_another_loan' ? 'That transaction is another loan’s top-up.' : failed.replace(/_/g, ' '));
         setNote('Marked resolved.');
         await load();
      });

   const runHourlyCheckNow = () =>
      run('tick', async () => {
         await invoke<{ result: Record<string, unknown> }>({ action: 'fee_discount_tick' });
         setNote('Checked: waiting top-ups were retried and half-finished closes repaired.');
         await load();
      });

   const allowance = microsToUsd(status?.allowance_micros ?? null);
   const balance = microsToUsd(status?.balance_micros ?? null);
   const usable = allowance !== null && balance !== null ? Math.min(allowance, balance) : null;
   const low = usable !== null && status ? usable < status.low_allowance : false;

   return (
      <section className="space-y-6" data-testid="fee-discount-reserve">
         <div>
            <h2 className="break-words text-2xl font-black sm:text-3xl">Fee discount reserve</h2>
            <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
               Early payers get $1 off their next fee. The loan stays at its full amount; the missing dollar is pulled from the
               reserve wallet to the lender when the borrower repays. Switch:{' '}
               <span className="font-black text-white">{status ? status.mode || 'off' : '…'}</span>
               {status?.mode === 'test' ? <span> (only the listed test users)</span> : null}
            </p>
         </div>

         {error ? <p className="rounded-2xl border border-[#7a2d2d] bg-[#12062a] px-4 py-3 text-base text-[#ffb4b4]">{error}</p> : null}
         {note ? <p className="rounded-2xl border border-[#2d6a3a] bg-[#12062a] px-4 py-3 text-base text-[#b4ffc8]">{note}</p> : null}

         <div className="grid gap-4 lg:grid-cols-2">
            <div className={cardClass}>
               <h3 className="text-xl font-black">Who approves whom</h3>
               <dl className="mt-4 space-y-3 text-base">
                  <div>
                     <dt className="text-[#a89bb8]">Reserve wallet (the owner’s own; it signs the approval)</dt>
                     <dd className="break-all font-mono text-white" data-testid="fee-discount-reserve-wallet">
                        {isAddress(reserve) ? reserve : 'not set'}
                     </dd>
                  </div>
                  <div>
                     <dt className="text-[#a89bb8]">Spender (the server wallet that is approved)</dt>
                     <dd className="break-all font-mono text-white" data-testid="fee-discount-spender-wallet">
                        {isAddress(spender) ? spender : 'not set'}
                     </dd>
                     <dd className="mt-1 text-sm text-[#a89bb8]">
                        The server signs with: <span className="break-all font-mono">{status?.server_wallet ?? '—'}</span>{' '}
                        {status ? (
                           status.spender_matches ? (
                              <span className="font-black text-[#7fd68b]">✓ same</span>
                           ) : (
                              <span className="font-black text-[#ff9c9c]">✗ not the same: no discounts until this is fixed</span>
                           )
                        ) : null}
                     </dd>
                  </div>
                  <div>
                     <dt className="text-[#a89bb8]">Token</dt>
                     <dd className="break-all font-mono text-white">USDC on Base · {USDC_ADDRESS}</dd>
                  </div>
               </dl>
               <div className="mt-4 flex flex-wrap gap-3">
                  {status && !status.spender_matches && status.server_wallet ? (
                     <button
                        type="button"
                        onClick={useServerWalletAsSpender}
                        disabled={busy !== null}
                        className="rounded-xl border border-[#8336f0] bg-[#2a1453] px-4 py-2 text-base font-black text-white hover:bg-[#341a63] disabled:opacity-50"
                     >
                        {busy === 'spender' ? 'Saving…' : 'Use the server wallet as spender'}
                     </button>
                  ) : null}
                  {address && !connectedIsReserve ? (
                     <button
                        type="button"
                        onClick={useConnectedAsReserve}
                        disabled={busy !== null}
                        className="rounded-xl border border-[#8336f0] bg-[#2a1453] px-4 py-2 text-base font-black text-white hover:bg-[#341a63] disabled:opacity-50"
                     >
                        {busy === 'reserve' ? 'Saving…' : `Make my connected wallet (${short(address)}) the reserve`}
                     </button>
                  ) : null}
               </div>
               <p className="mt-3 text-sm text-[#a89bb8]">Only the owner can change these two.</p>
            </div>

            <div className={cardClass}>
               <h3 className="text-xl font-black">Reserve status</h3>
               <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-base">
                  <dt className="text-[#a89bb8]">Approved amount left</dt>
                  <dd className={`text-right font-black ${low ? 'text-[#ffcf6b]' : 'text-white'}`} data-testid="fee-discount-allowance">
                     {allowance === null ? '—' : usd(allowance)}
                  </dd>
                  <dt className="text-[#a89bb8]">USDC in the reserve wallet</dt>
                  <dd className="text-right font-black text-white">{balance === null ? '—' : usd(balance)}</dd>
                  <dt className="text-[#a89bb8]">Promised to open loans</dt>
                  <dd className="text-right font-black text-white">{status ? usd(status.committed) : '—'}</dd>
                  <dt className="text-[#a89bb8]">Sent in the last 24 hours</dt>
                  <dd className="text-right font-black text-white">{status ? `${usd(status.used_today)} of ${usd(status.daily_cap)}` : '—'}</dd>
                  <dt className="text-[#a89bb8]">Most per top-up</dt>
                  <dd className="text-right font-black text-white">{status ? usd(status.max_top_up) : '—'}</dd>
                  <dt className="text-[#a89bb8]">Discounts waiting to be used</dt>
                  <dd className="text-right font-black text-white">{status ? status.credits_available : '—'}</dd>
               </dl>
               {low ? <p className="mt-3 text-sm text-[#ffcf6b]">Low. At $0 no new discounts are offered.</p> : null}
               {status?.chain_error ? <p className="mt-3 text-sm text-[#ff9c9c]">Couldn’t read Base: {status.chain_error}</p> : null}
               <button
                  type="button"
                  onClick={() => void load()}
                  className="mt-4 rounded-xl border border-[#2a1453] px-4 py-2 text-base font-black text-white hover:bg-[#2a1453]"
               >
                  Refresh
               </button>
            </div>
         </div>

         <div className={cardClass}>
            <h3 className="text-xl font-black">Approve</h3>
            <p className="mt-2 max-w-3xl text-base text-[#a89bb8]">
               Your wallet opens and asks you to let the spender above move up to this much USDC from the reserve wallet, in all.
               It replaces the earlier amount. Type 0 to cancel it.
            </p>
            {!address ? (
               <button
                  type="button"
                  onClick={() => openConnectModal?.()}
                  className="mt-4 rounded-xl border border-[#8336f0] bg-[#2a1453] px-6 py-3 text-lg font-black text-white hover:bg-[#341a63]"
               >
                  Connect the reserve wallet
               </button>
            ) : (
               <div className="mt-4 flex flex-wrap items-end gap-3">
                  <label className="flex flex-col text-sm text-[#a89bb8]">
                     Amount (USDC)
                     <input
                        inputMode="decimal"
                        value={approveAmount}
                        onChange={(event) => setApproveAmount(event.target.value.replace(/[^0-9.]/g, ''))}
                        className="mt-1 w-40 rounded-xl border border-[#2a1453] bg-[#12062a] px-3 py-2 text-lg font-black text-white"
                        data-testid="fee-discount-approve-amount"
                     />
                  </label>
                  <button
                     type="button"
                     onClick={approve}
                     disabled={busy !== null || !connectedIsReserve || !ready}
                     className="rounded-xl border border-[#8336f0] bg-[#6010d2] px-6 py-3 text-lg font-black text-white hover:bg-[#7424e6] disabled:opacity-50"
                     data-testid="fee-discount-approve"
                  >
                     {busy === 'approve' ? 'Waiting for your wallet…' : 'Approve in my wallet'}
                  </button>
                  <span className="text-sm text-[#a89bb8]">
                     Connected: <span className="font-mono">{short(address)}</span>
                     {walletAllowance !== null ? <> · approved now: {usd(walletAllowance)}</> : null}
                  </span>
               </div>
            )}
            {address && !connectedIsReserve ? (
               <p className="mt-3 text-sm text-[#ffcf6b]">The connected wallet is not the reserve wallet. Connect the reserve wallet, or make this one the reserve above.</p>
            ) : null}
            {address && connectedIsReserve && !ready ? (
               <p className="mt-3 text-sm text-[#ffcf6b]">Set the spender first (above): it must be the wallet the server signs with.</p>
            ) : null}
            {approveTx ? (
               <a href={txExplorerUrl(approveTx)} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm text-[#c4b8ff] underline">
                  See the approval on Base ↗
               </a>
            ) : null}
         </div>

         <div className={cardClass}>
            <h3 className="text-xl font-black">Top-ups waiting</h3>
            <p className="mt-2 max-w-3xl text-base text-[#a89bb8]">
               These loans are paid by their borrowers, who owe nothing more. Our part has not reached the lender wallet yet.
               They are retried every hour. “Send top-up” checks Base first and never sends twice. If it cannot tell whether a
               transfer landed it stops and says “Needs a person”: look at the transaction, then the owner marks it resolved.
            </p>
            <button
               type="button"
               onClick={runHourlyCheckNow}
               disabled={busy !== null}
               className="mt-3 rounded-xl border border-[#2a1453] px-4 py-2 text-base font-black text-white hover:bg-[#2a1453] disabled:opacity-50"
            >
               {busy === 'tick' ? 'Checking…' : 'Run the hourly check now'}
            </button>
            {status && status.pending.length === 0 ? <p className="mt-4 text-base text-white">None.</p> : null}
            <ul className="mt-4 space-y-3">
               {(status?.pending ?? []).map((row) => (
                  <li key={row.loan_id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#2a1453] bg-[#12062a] px-4 py-3" data-testid="fee-discount-pending-row">
                     <div className="min-w-0 flex-1 text-base">
                        <span className="font-black text-white">{row.tracking_id ?? row.loan_id.slice(0, 8)}</span>{' '}
                        <span className="text-white">{usd(row.amount)}</span> <span className="text-[#a89bb8]">→ {short(row.destination)}</span>
                        {row.vault ? <span className="ml-2 rounded bg-[#2a1453] px-2 py-0.5 text-xs font-black text-[#c4b8ff]">vault loan: then press Pay vault</span> : null}
                        <div className="text-sm text-[#a89bb8]">
                           Paid {when(row.used_at)}
                           {row.attempt ? ` · attempt ${row.attempt.attempt_no} ${row.attempt.tx_hash ? 'sent, not confirmed' : 'started, not sent'}` : ''}
                           {row.last_error ? ` · ${WHY[row.last_error] ?? row.last_error}` : ''}
                        </div>
                        {row.needs_person ? (
                           <div className="mt-1 text-sm font-black text-[#ffcf6b]" data-testid="fee-discount-needs-person">
                              Needs a person: {row.needs_person_note ?? 'we cannot tell whether it landed'}
                           </div>
                        ) : null}
                     </div>
                     {row.attempt?.tx_hash ? (
                        <a href={txExplorerUrl(row.attempt.tx_hash)} target="_blank" rel="noopener noreferrer" className="text-sm text-[#c4b8ff] underline">
                           See it on Basescan ↗
                        </a>
                     ) : null}
                     {row.needs_person ? (
                        <button
                           type="button"
                           onClick={() => resolveByHand(row)}
                           disabled={busy !== null}
                           className="rounded-xl border border-[#ffcf6b] px-4 py-2 text-base font-black text-[#ffcf6b] hover:bg-[#2a1453] disabled:opacity-50"
                        >
                           {busy === `resolve:${row.loan_id}` ? 'Saving…' : 'Mark resolved by hand'}
                        </button>
                     ) : null}
                     <button
                        type="button"
                        onClick={() => sendTopUp(row.loan_id)}
                        disabled={busy !== null}
                        className="rounded-xl border border-[#8336f0] bg-[#2a1453] px-4 py-2 text-base font-black text-white hover:bg-[#341a63] disabled:opacity-50"
                     >
                        {busy === `send:${row.loan_id}` ? 'Checking…' : 'Send top-up'}
                     </button>
                  </li>
               ))}
            </ul>
         </div>

         {(status?.errors ?? []).length > 0 ? (
            <div className={cardClass}>
               <h3 className="text-xl font-black">Internal errors (latest 10)</h3>
               <p className="mt-2 text-base text-[#a89bb8]">No borrower was affected: a loan whose borrower paid their side is closed in full either way.</p>
               <ul className="mt-3 space-y-1 text-sm text-[#a89bb8]">
                  {(status?.errors ?? []).map((row) => (
                     <li key={row.id}>
                        {when(row.at)} · <span className="font-black text-white">{row.place}</span> · {row.message ?? '—'}
                     </li>
                  ))}
               </ul>
            </div>
         ) : null}

         <div className={cardClass}>
            <h3 className="text-xl font-black">Ledger (latest 40)</h3>
            <ul className="mt-4 space-y-1 text-sm">
               {(status?.recent ?? []).map((row) => (
                  <li key={row.id} className="flex flex-wrap gap-x-3 text-[#a89bb8]">
                     <span className="w-32 shrink-0">{when(row.at)}</span>
                     <span className="w-36 shrink-0 font-black text-white">{row.kind.replace(/_/g, ' ')}</span>
                     <span className="w-16 shrink-0 text-white">{row.amount === null ? '' : usd(row.amount)}</span>
                     {row.tx_hash ? (
                        <a href={txExplorerUrl(row.tx_hash)} target="_blank" rel="noopener noreferrer" className="text-[#c4b8ff] underline">
                           {short(row.tx_hash)}
                        </a>
                     ) : null}
                     {row.detail && typeof row.detail.why === 'string' ? <span>{WHY[row.detail.why] ?? row.detail.why}</span> : null}
                  </li>
               ))}
               {status && status.recent.length === 0 ? <li className="text-white">Nothing yet.</li> : null}
            </ul>
         </div>
      </section>
   );
}
