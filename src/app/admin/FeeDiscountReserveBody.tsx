'use client';

import { useCallback, useEffect, useState } from 'react';

import { useConnectModal } from '@rainbow-me/rainbowkit';
import { readContract, waitForTransactionReceipt, writeContract } from '@wagmi/core';
import { parseUnits } from 'viem';
import { useAccount } from 'wagmi';

import { BentoState } from '@/app/admin/bento/Bento';
import { LoanCode, MoneyNote } from '@/app/admin/moneyLook';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';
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

type LedgerRow = {
   id: number;
   at: string;
   kind: string;
   loan_id: string | null;
   amount: number | null;
   tx_hash: string | null;
   detail: Record<string, unknown> | null;
};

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

const usd = (n: number | null | undefined) => `$${Number(n ?? 0).toFixed(2)}`;
const microsToUsd = (micros: string | null) => (micros === null ? null : Number(BigInt(micros)) / 1e6);
const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '—');
const isAddress = (a?: string | null) => /^0x[0-9a-fA-F]{40}$/.test(a ?? '');
const when = (iso: string | null) =>
   iso
      ? new Date(iso).toLocaleString('en-GB', {
           timeZone: 'Asia/Bangkok',
           day: 'numeric',
           month: 'short',
           hour: '2-digit',
           minute: '2-digit'
        })
      : '—';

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
         const { data, error: rpcError } = await getSupabaseBrowserClient().rpc(
            'fee_discount_admin_set_reserve' as never,
            { p_wallet: address } as never
         );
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
         setNote(
            amount === 0
               ? 'Approval cancelled: the server can no longer move anything.'
               : `Approved: the server can move up to ${usd(amount)} in all.`
         );
         await load();
      });

   const sendTopUp = (loanId: string) =>
      run(`send:${loanId}`, async () => {
         const { result } = await invoke<{ result: { status: string; error?: string; txHash?: string } }>({
            action: 'fee_discount_send',
            loanId
         });
         const said: Record<string, string> = {
            sent: 'Sent.',
            absorbed: 'Nothing to send: the lender wallet is the reserve.',
            in_flight:
               result.error && result.error.length > 12
                  ? result.error
                  : 'Already on its way. Check again in a few minutes; nothing was sent twice.',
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
         const hash = (
            window.prompt(
               'If the dollar reached the lender, paste that transaction hash. Leave empty if it was settled another way.',
               row.attempt?.tx_hash ?? ''
            ) ?? ''
         ).trim();
         const { data, error: rpcError } = await getSupabaseBrowserClient().rpc(
            'fee_discount_admin_resolve' as never,
            { p_loan_id: row.loan_id, p_note: noteText.trim(), p_tx_hash: hash || null } as never
         );
         if (rpcError) throw new Error(rpcError.message);
         const failed = (data as { error?: string } | null)?.error;
         if (failed)
            throw new Error(
               failed === 'hash_belongs_to_another_loan' ? 'That transaction is another loan’s top-up.' : failed.replace(/_/g, ' ')
            );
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
      <div className="money" data-testid="fee-discount-reserve">
         <p className="money-dim max-w-[68ch]">
            Early payers get $1 off their next fee. The loan stays at its full amount; the missing dollar is pulled from the reserve wallet
            to the lender when the borrower repays. Switch:{' '}
            <b className="text-[color:var(--bento-ink)]">{status ? status.mode || 'off' : '…'}</b>
            {status?.mode === 'test' ? <span> (only the listed test users)</span> : null}
         </p>

         {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}
         {note ? <MoneyNote tone="good">{note}</MoneyNote> : null}

         <section>
            <div className="money-box-title">
               <h3>Reserve status</h3>
               <button className="bento-link" onClick={() => void load()} type="button">
                  Refresh
               </button>
            </div>
            <StatGrid className="money-tiles-3">
               <Stat label="Approved amount left" testid="fee-discount-allowance" tone={low ? 'butter' : 'rice'}>
                  {allowance === null ? '—' : usd(allowance)}
               </Stat>
               <Stat label="USDC in the reserve wallet">{balance === null ? '—' : usd(balance)}</Stat>
               <Stat label="Promised to open loans">{status ? usd(status.committed) : '—'}</Stat>
               <Stat label="Sent in the last 24 hours">{status ? `${usd(status.used_today)} of ${usd(status.daily_cap)}` : '—'}</Stat>
               <Stat label="Most per top-up">{status ? usd(status.max_top_up) : '—'}</Stat>
               <Stat label="Discounts waiting to be used">{status ? String(status.credits_available) : '—'}</Stat>
            </StatGrid>
            {low ? (
               <p className="mt-2">
                  <BentoState tone="warn">Low. At $0 no new discounts are offered.</BentoState>
               </p>
            ) : null}
            {status?.chain_error ? (
               <p className="mt-2">
                  <BentoState tone="bad">Couldn’t read Base: {status.chain_error}</BentoState>
               </p>
            ) : null}
         </section>

         <section className="bento-box" data-tone="white">
            <h3>Who approves whom</h3>
            <dl className="money-facts mt-3" data-stack="">
               <div>
                  <dt>Reserve wallet (the owner’s own; it signs the approval)</dt>
                  <dd className="money-mono" data-testid="fee-discount-reserve-wallet">
                     {isAddress(reserve) ? reserve : 'not set'}
                  </dd>
               </div>
               <div>
                  <dt>Spender (the server wallet that is approved)</dt>
                  <dd className="money-mono" data-testid="fee-discount-spender-wallet">
                     {isAddress(spender) ? spender : 'not set'}
                  </dd>
                  <dd>
                     <span className="money-dim font-medium">The server signs with: </span>
                     <span className="money-mono">{status?.server_wallet ?? '—'}</span>{' '}
                     {status ? (
                        status.spender_matches ? (
                           <BentoState tone="good">same</BentoState>
                        ) : (
                           <BentoState tone="bad">not the same: no discounts until this is fixed</BentoState>
                        )
                     ) : null}
                  </dd>
               </div>
               <div>
                  <dt>Token</dt>
                  <dd>
                     USDC on Base <span className="money-mono">{USDC_ADDRESS}</span>
                  </dd>
               </div>
            </dl>
            <div className="money-acts mt-3">
               {status && !status.spender_matches && status.server_wallet ? (
                  <button className="bento-btn" disabled={busy !== null} onClick={useServerWalletAsSpender} type="button">
                     {busy === 'spender' ? 'Saving…' : 'Use the server wallet as spender'}
                  </button>
               ) : null}
               {address && !connectedIsReserve ? (
                  <button className="bento-btn !whitespace-normal" disabled={busy !== null} onClick={useConnectedAsReserve} type="button">
                     {busy === 'reserve' ? 'Saving…' : `Make my connected wallet (${short(address)}) the reserve`}
                  </button>
               ) : null}
            </div>
            <p className="money-dim mt-3">Only the owner can change these two.</p>
         </section>

         <section className="bento-box" data-tone="white">
            <h3>Approve</h3>
            <p className="money-dim mt-2 max-w-[68ch]">
               Your wallet opens and asks you to let the spender above move up to this much USDC from the reserve wallet, in all. It
               replaces the earlier amount. Type 0 to cancel it.
            </p>
            {!address ? (
               <button className="bento-btn mt-3" data-kind="ink" onClick={() => openConnectModal?.()} type="button">
                  Connect the reserve wallet
               </button>
            ) : (
               <>
                  <div className="money-form mt-3">
                     <label className="money-field">
                        Amount (USDC)
                        <input
                           className="bento-field"
                           data-testid="fee-discount-approve-amount"
                           inputMode="decimal"
                           onChange={(event) => setApproveAmount(event.target.value.replace(/[^0-9.]/g, ''))}
                           value={approveAmount}
                        />
                     </label>
                     <button
                        className="bento-btn"
                        data-kind="ink"
                        data-testid="fee-discount-approve"
                        disabled={busy !== null || !connectedIsReserve || !ready}
                        onClick={approve}
                        type="button"
                     >
                        {busy === 'approve' ? 'Waiting for your wallet…' : 'Approve in my wallet'}
                     </button>
                  </div>
                  <p className="money-dim mt-2">
                     Connected: <span className="money-mono">{short(address)}</span>
                     {walletAllowance !== null ? <>, approved now: {usd(walletAllowance)}</> : null}
                  </p>
               </>
            )}
            {address && !connectedIsReserve ? (
               <p className="mt-3">
                  <BentoState tone="warn">
                     The connected wallet is not the reserve wallet. Connect the reserve wallet, or make this one the reserve above.
                  </BentoState>
               </p>
            ) : null}
            {address && connectedIsReserve && !ready ? (
               <p className="mt-3">
                  <BentoState tone="warn">Set the spender first (above): it must be the wallet the server signs with.</BentoState>
               </p>
            ) : null}
            {approveTx ? (
               <a className="bento-link mt-2" href={txExplorerUrl(approveTx)} rel="noopener noreferrer" target="_blank">
                  See the approval on Base
               </a>
            ) : null}
         </section>

         <section>
            <div className="money-box-title">
               <h3>Top-ups waiting</h3>
               <button className="bento-btn" disabled={busy !== null} onClick={runHourlyCheckNow} type="button">
                  {busy === 'tick' ? 'Checking…' : 'Run the hourly check now'}
               </button>
            </div>
            <p className="money-dim max-w-[68ch]">
               These loans are paid by their borrowers, who owe nothing more. Our part has not reached the lender wallet yet. They are
               retried every hour. “Send top-up” checks Base first and never sends twice. If it cannot tell whether a transfer landed it
               stops and says “Needs a person”: look at the transaction, then the owner marks it resolved.
            </p>
            {status && status.pending.length === 0 ? <p className="mt-3 font-bold">None.</p> : null}
            <ul className="money-rows mt-3">
               {(status?.pending ?? []).map((row) => (
                  <li
                     className="money-row"
                     data-testid="fee-discount-pending-row"
                     data-wide=""
                     data-tone={row.needs_person ? 'ask' : 'quiet'}
                     key={row.loan_id}
                  >
                     <div className="money-row-who">
                        <h3>To {short(row.destination)}</h3>
                        <p>
                           Paid {when(row.used_at)}
                           {row.attempt
                              ? ` · attempt ${row.attempt.attempt_no} ${row.attempt.tx_hash ? 'sent, not confirmed' : 'started, not sent'}`
                              : ''}
                           {row.last_error ? ` · ${WHY[row.last_error] ?? row.last_error}` : ''}
                        </p>
                        {row.vault ? (
                           <p className="money-tags">
                              <span className="money-tag">vault loan: then press Pay vault</span>
                           </p>
                        ) : null}
                        {row.needs_person ? (
                           <BentoState className="font-extrabold" tone="warn">
                              <span data-testid="fee-discount-needs-person">
                                 Needs a person: {row.needs_person_note ?? 'we cannot tell whether it landed'}
                              </span>
                           </BentoState>
                        ) : null}
                        <LoanCode code={row.tracking_id ?? row.loan_id.slice(0, 8)} />
                     </div>
                     <div className="money-row-amount">
                        <span className="money-num">{usd(row.amount)}</span>
                     </div>
                     <div className="money-row-rest">
                        <div className="money-row-acts">
                           {row.attempt?.tx_hash ? (
                              <a className="bento-link" href={txExplorerUrl(row.attempt.tx_hash)} rel="noopener noreferrer" target="_blank">
                                 See it on Basescan
                              </a>
                           ) : null}
                           {row.needs_person ? (
                              <button className="bento-btn" disabled={busy !== null} onClick={() => resolveByHand(row)} type="button">
                                 {busy === `resolve:${row.loan_id}` ? 'Saving…' : 'Mark resolved by hand'}
                              </button>
                           ) : null}
                           <button
                              className="bento-btn"
                              data-kind="ink"
                              disabled={busy !== null}
                              onClick={() => sendTopUp(row.loan_id)}
                              type="button"
                           >
                              {busy === `send:${row.loan_id}` ? 'Checking…' : 'Send top-up'}
                           </button>
                        </div>
                     </div>
                  </li>
               ))}
            </ul>
         </section>

         {(status?.errors ?? []).length > 0 ? (
            <section className="bento-box" data-tone="white">
               <h3>Internal errors (latest 10)</h3>
               <p className="money-dim mt-2">
                  No borrower was affected: a loan whose borrower paid their side is closed in full either way.
               </p>
               <ul className="money-list mt-3">
                  {(status?.errors ?? []).map((row) => (
                     <li key={row.id}>
                        <span className="money-dim">{when(row.at)}</span>
                        <b>{row.place}</b>
                        <span>{row.message ?? '—'}</span>
                     </li>
                  ))}
               </ul>
            </section>
         ) : null}

         <section className="bento-box" data-tone="white">
            <h3>Ledger (latest 40)</h3>
            <ul className="money-list mt-3">
               {(status?.recent ?? []).map((row) => (
                  <li key={row.id}>
                     <span className="money-dim">{when(row.at)}</span>
                     <b>{row.kind.replace(/_/g, ' ')}</b>
                     <span>{row.amount === null ? '' : usd(row.amount)}</span>
                     {row.tx_hash ? (
                        <a
                           className="money-mono underline underline-offset-2"
                           href={txExplorerUrl(row.tx_hash)}
                           rel="noopener noreferrer"
                           target="_blank"
                        >
                           {short(row.tx_hash)}
                        </a>
                     ) : null}
                     {row.detail && typeof row.detail.why === 'string' ? <span>{WHY[row.detail.why] ?? row.detail.why}</span> : null}
                  </li>
               ))}
               {status && status.recent.length === 0 ? <li>Nothing yet.</li> : null}
            </ul>
         </section>
      </div>
   );
}
