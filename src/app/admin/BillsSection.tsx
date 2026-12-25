'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { useConnectModal } from '@rainbow-me/rainbowkit';
import { useAccount } from 'wagmi';

import { markPayoutsPaid } from '@/app/admin/affiliatePayouts';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import PersonLink from '@/app/admin/trail/PersonLink';
import { type Bill, type BillsDue, billsTotal, buildBills, usdText } from '@/lib/bills';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { txExplorerUrl } from '@/lib/txExplorer';
import { readVaultLoan, readVaultStatus, type VaultLoan } from '@/lib/web3/bitrepoVault';
import { payBills, usdcBalanceOf } from '@/lib/web3/payBills';

// Admin → Finance → Bills: everything the team owes right now in one list, paid in one tap from the
// connected wallet (Base Account signs once). Overdue BitRepo vault loans, affiliate payouts whose payday
// has come, and lenders whose borrower is 7+ days late. Pinged to the team chat on Sundays 18:00 BKK.

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const errorText = (err: unknown, fallback: string) =>
   (err as { shortMessage?: string })?.shortMessage || (err as Error)?.message || fallback;

/** Who the bill is paid to: the affiliate or the lender. Nobody for a vault loan. */
const billPerson = (b: Bill): string | null => b.ref.affiliate?.user_id ?? b.ref.cover?.lender_user_id ?? null;

async function loadBills(): Promise<{ data: BillsDue; bills: Bill[] }> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_bills_due');
   if (error) throw error;
   const due = data as unknown as BillsDue;
   const reads = await Promise.all(due.vault_loans.map((r) => readVaultLoan(r.id).catch(() => undefined)));
   const onchain: Record<string, VaultLoan | undefined> = Object.fromEntries(due.vault_loans.map((r, i) => [r.id, reads[i]]));
   return { data: due, bills: buildBills(due, onchain) };
}

/** Saves what the chain can't show: affiliate rows paid, lender covers recorded. Vault repays need nothing. */
async function recordPaid(bills: Bill[], paid: Record<string, string>, payer: string): Promise<string[]> {
   const failed: string[] = [];
   for (const b of bills) {
      const tx = paid[b.key];
      if (!tx || b.kind === 'vault') continue;
      try {
         if (b.kind === 'affiliate' && b.ref.affiliate) {
            const a = b.ref.affiliate;
            await markPayoutsPaid(a, a.items, tx);
         } else if (b.kind === 'cover' && b.ref.cover) {
            const { error } = await getSupabaseBrowserClient().rpc('admin_record_lender_cover', {
               p_loan: b.ref.cover.loan_id,
               p_amount: Number(b.amount) / 1e6,
               p_paid_to: b.to,
               p_tx: tx,
               p_new_wallet: payer
            });
            if (error) throw error;
         }
      } catch {
         failed.push(b.key);
      }
   }
   return failed;
}

export default function BillsSection() {
   const { address } = useAccount();
   const { openConnectModal } = useConnectModal();
   const [data, setData] = useState<BillsDue | null>(null);
   const [bills, setBills] = useState<Bill[]>([]);
   const [picked, setPicked] = useState<Set<string>>(new Set());
   const [balance, setBalance] = useState<bigint | null>(null);
   const [isOperator, setIsOperator] = useState<boolean | null>(null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [done, setDone] = useState<{ paid: Record<string, string>; unrecorded: Bill[]; payer: string } | null>(null);

   const load = useCallback(async () => {
      setError(null);
      try {
         const next = await loadBills();
         setData(next.data);
         setBills(next.bills);
         setPicked(new Set(next.bills.filter((b) => b.due && !b.blocked).map((b) => b.key)));
      } catch (err) {
         setError(errorText(err, 'Couldn’t load the bills. Try again.'));
      }
   }, []);

   useEffect(() => {
      void load();
   }, [load]);

   useEffect(() => {
      if (!address) {
         setBalance(null);
         setIsOperator(null);
         return;
      }
      void usdcBalanceOf(address).then(setBalance, () => setBalance(null));
      void readVaultStatus(address).then(
         (s) => setIsOperator(s.canDraw),
         () => setIsOperator(null)
      );
   }, [address, done]);

   const chosen = useMemo(() => bills.filter((b) => picked.has(b.key) && !b.blocked), [bills, picked]);
   const total = billsTotal(chosen);
   const needsOperator = chosen.some((b) => b.kind === 'vault');
   const problem = !chosen.length
      ? 'Tick at least one bill.'
      : !address
        ? null
        : needsOperator && isOperator === false
          ? `The vault only takes repayments from the lending wallet. Connected: ${short(address)}.`
          : balance != null && balance < total
            ? `The wallet has ${usdText(balance)} USDC, ${usdText(total - balance)} short. Top it up first.`
            : null;

   const toggle = (key: string) =>
      setPicked((prev) => {
         const next = new Set(prev);
         if (next.has(key)) next.delete(key);
         else next.add(key);
         return next;
      });

   const pay = async () => {
      if (!address || !chosen.length || problem) return;
      setBusy(true);
      setError(null);
      try {
         // Re-read right before paying: another card may have paid some of these meanwhile.
         const fresh = await loadBills();
         const freshByKey = new Map(fresh.bills.map((b) => [b.key, b]));
         const changed = chosen.filter((b) => freshByKey.get(b.key)?.amount !== b.amount);
         if (changed.length) {
            setData(fresh.data);
            setBills(fresh.bills);
            setPicked(new Set(chosen.map((b) => b.key).filter((k) => freshByKey.has(k))));
            throw new Error(
               `${changed.length === 1 ? 'One bill' : `${changed.length} bills`} changed since you opened this. Nothing was sent: check the list and tap again.`
            );
         }
         const lines = chosen.map((b) => `• ${b.title}: ${usdText(b.amount)}`).join('\n');
         if (!window.confirm(`Pay ${usdText(total)} USDC on Base from ${short(address)}?\n\n${lines}`)) return;
         let paid: Record<string, string>;
         try {
            paid = await payBills(address, chosen);
         } catch (err) {
            const partial = (err as { paid?: Record<string, string> }).paid;
            if (partial && Object.keys(partial).length) {
               const failed = await recordPaid(chosen, partial, address);
               setDone({ paid: partial, unrecorded: chosen.filter((b) => failed.includes(b.key)), payer: address });
               homeWorkDone('bills');
               await load();
            }
            throw err;
         }
         const failed = await recordPaid(chosen, paid, address);
         setDone({ paid, unrecorded: chosen.filter((b) => failed.includes(b.key)), payer: address });
         homeWorkDone('bills');
         await load();
      } catch (err) {
         setError(errorText(err, 'The payment didn’t go through. Nothing was sent.'));
      } finally {
         setBusy(false);
      }
   };

   const retryRecord = async () => {
      if (!done) return;
      setBusy(true);
      const failed = await recordPaid(done.unrecorded, done.paid, done.payer);
      setDone({ ...done, unrecorded: done.unrecorded.filter((b) => failed.includes(b.key)) });
      setBusy(false);
      homeWorkDone('bills');
      await load();
   };

   const dueTotal = billsTotal(bills.filter((b) => b.due && !b.blocked));

   return (
      <div className="space-y-4">
         <div className="rounded-2xl border border-[#2a1453] bg-[#1a0838] p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
               <p className="text-sm text-[#a89bb8]">
                  Due now: <span className="text-lg font-bold text-white">{data ? usdText(dueTotal) : '…'}</span>
                  {' · '}Wallet:{' '}
                  {address ? (
                     <span className="font-mono text-white">
                        {short(address)}
                        {balance != null ? ` · ${usdText(balance)} USDC` : ''}
                     </span>
                  ) : (
                     <button className="text-[#b99cff] underline" onClick={() => openConnectModal?.()} type="button">
                        connect
                     </button>
                  )}
               </p>
               <button className="text-sm text-[#b99cff] underline" disabled={busy} onClick={() => void load()} type="button">
                  Refresh
               </button>
            </div>

            {error ? <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p> : null}

            {!data ? (
               <p className="mt-3 text-sm text-[#a89bb8]">Loading bills and reading the vault on Base…</p>
            ) : bills.length === 0 ? (
               <p className="mt-3 text-sm text-emerald-300">Nothing owed right now ✓</p>
            ) : (
               <ul className="mt-3 divide-y divide-[#2a1453]">
                  {bills.map((b) => {
                     const paidTx = done?.paid[b.key];
                     return (
                        <li className="flex items-start gap-3 py-2.5" key={b.key}>
                           <input
                              aria-label={`Pay ${b.title}`}
                              checked={b.blocked ? false : picked.has(b.key)}
                              className="mt-1 h-4 w-4 accent-[#6d3cff]"
                              disabled={Boolean(b.blocked) || busy}
                              onChange={() => toggle(b.key)}
                              type="checkbox"
                           />
                           <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-white">
                                 <PersonLink
                                    userId={billPerson(b)}
                                    trail={{ label: 'Bills', ids: bills.map(billPerson) }}
                                    className={billPerson(b) ? 'hover:underline' : undefined}
                                 >
                                    {b.title}
                                 </PersonLink>
                                 {b.due ? (
                                    <span className="ml-2 rounded bg-amber-400/15 px-1.5 py-0.5 text-xs text-amber-300">due</span>
                                 ) : null}
                              </p>
                              <p className="text-xs text-[#a89bb8]">{b.blocked ?? b.detail}</p>
                           </div>
                           <div className="text-right">
                              <p className="text-sm font-bold text-white">{usdText(b.amount)}</p>
                              {paidTx ? (
                                 <a
                                    className="text-xs text-emerald-300 underline"
                                    href={txExplorerUrl(paidTx)}
                                    rel="noreferrer"
                                    target="_blank"
                                 >
                                    Paid ✓
                                 </a>
                              ) : null}
                           </div>
                        </li>
                     );
                  })}
               </ul>
            )}

            {bills.length ? (
               <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#2a1453] pt-3">
                  <p className="text-sm text-[#a89bb8]">
                     {problem ?? `${chosen.length} payment${chosen.length === 1 ? '' : 's'}, one signature`}
                  </p>
                  {address ? (
                     <button
                        className="rounded-xl bg-[#f5c542] px-4 py-2 text-sm font-bold text-[#1a0838] disabled:opacity-50"
                        disabled={busy || Boolean(problem)}
                        onClick={() => void pay()}
                        type="button"
                     >
                        {busy ? 'Paying…' : `Pay ${usdText(total)}`}
                     </button>
                  ) : (
                     <button
                        className="rounded-xl bg-[#6d3cff] px-4 py-2 text-sm font-bold text-white"
                        onClick={() => openConnectModal?.()}
                        type="button"
                     >
                        Connect wallet to pay
                     </button>
                  )}
               </div>
            ) : null}

            {done && done.unrecorded.length > 0 ? (
               <div className="mt-3 rounded-lg bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
                  The money went, but saving {done.unrecorded.map((b) => b.title).join(', ')} as paid failed. Don’t pay again.{' '}
                  <button className="underline" disabled={busy} onClick={() => void retryRecord()} type="button">
                     Save again
                  </button>
               </div>
            ) : null}
         </div>
         <p className="text-xs text-[#7d6f91]">
            Lenders show up once their borrower is {data?.cover_after_days ?? 7}+ days late; you pay them what the borrower owed and later
            repayments come to your wallet. Affiliate “funded” $5s wait for the 15th / 30th. The team chat gets this list every Sunday
            18:00.
         </p>
      </div>
   );
}
