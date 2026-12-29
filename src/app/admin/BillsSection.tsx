'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { useConnectModal } from '@rainbow-me/rainbowkit';
import { CircleAlert, Wallet } from 'lucide-react';
import { useAccount } from 'wagmi';

import { markPayoutsPaid } from '@/app/admin/affiliatePayouts';
import { BentoPageHead } from '@/app/admin/bento/BentoPage';
import BillRow, { billPerson } from '@/app/admin/BillRow';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import { MoneyNote, MoneyWait } from '@/app/admin/moneyLook';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import { type Bill, type BillsDue, billsTotal, buildBills, usdText } from '@/lib/bills';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { readVaultLoan, readVaultStatus, type VaultLoan } from '@/lib/web3/bitrepoVault';
import { payBills, usdcBalanceOf } from '@/lib/web3/payBills';

// Admin → Finance → Bills: everything the team owes right now in one list, paid in one tap from the
// connected wallet (Base Account signs once). Overdue BitRepo vault loans, affiliate payouts whose payday
// has come, and lenders whose borrower is 7+ days late. Pinged to the team chat on Sundays 18:00 BKK.

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const errorText = (err: unknown, fallback: string) =>
   (err as { shortMessage?: string })?.shortMessage || (err as Error)?.message || fallback;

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
   const [loading, setLoading] = useState(false);
   const [done, setDone] = useState<{ paid: Record<string, string>; unrecorded: Bill[]; payer: string } | null>(null);

   const load = useCallback(async () => {
      setError(null);
      setLoading(true);
      try {
         const next = await loadBills();
         setData(next.data);
         setBills(next.bills);
         setPicked(new Set(next.bills.filter((b) => b.due && !b.blocked).map((b) => b.key)));
      } catch (err) {
         setError(errorText(err, 'Couldn’t load the bills. Try again.'));
      } finally {
         setLoading(false);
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
   const trail = { label: 'Bills', ids: bills.map(billPerson) };
   const groups = [
      { id: 'now', title: 'Pay now', quiet: false, words: null, list: bills.filter((b) => b.due && !b.blocked) },
      {
         id: 'wait',
         title: 'Can wait',
         quiet: true,
         words: 'Not due yet, or the borrower has not paid us. Tick one to pay it with the others.',
         list: bills.filter((b) => !b.due && !b.blocked)
      },
      {
         id: 'blocked',
         title: 'Cannot be paid here',
         quiet: true,
         words: null,
         list: bills.filter((b) => Boolean(b.blocked))
      }
   ].filter((group) => group.list.length);

   return (
      <section className="bento money" data-testid="bills">
         <BentoPageHead
            help={
               <>
                  <p>
                     What we owe right now: the BitRepo vault, partners, and lenders whose borrower is late. One tap pays all ticked bills.
                  </p>
                  <p className="mt-2">
                     Lenders show up once their borrower is {data?.cover_after_days ?? 7} or more days late. You pay them what the borrower
                     owed, and later repayments come to your wallet. A partner’s $5 for a funded friend waits for the 15th or the 30th. The
                     team chat gets this list every Sunday at 18:00.
                  </p>
               </>
            }
            loading={loading || busy}
            onRefresh={() => void load()}
            tab="bills"
            title="Bills"
         >
            {address ? (
               <span className="money-wallet" data-testid="bills-wallet">
                  <BentoIcon inline name="wallet" size={28} />
                  <span className="money-mono">{short(address)}</span>
                  {balance != null ? <small>{usdText(balance)} USDC</small> : null}
               </span>
            ) : (
               <button className="bento-btn" onClick={() => openConnectModal?.()} type="button">
                  <Wallet aria-hidden className="size-[18px]" strokeWidth={2.4} />
                  Connect wallet
               </button>
            )}
         </BentoPageHead>

         {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}

         {done && done.unrecorded.length > 0 ? (
            <MoneyNote testid="bills-unrecorded" tone="warn">
               The money went, but saving {done.unrecorded.map((b) => b.title).join(', ')} as paid failed. Don’t pay again.{' '}
               <button className="bento-link" disabled={busy} onClick={() => void retryRecord()} type="button">
                  Save again
               </button>
            </MoneyNote>
         ) : null}

         {!data ? (
            error ? null : (
               <MoneyWait>Reading the bills and the vault on Base</MoneyWait>
            )
         ) : bills.length === 0 ? (
            <p className="bento-tray money-none">
               <BentoIcon name="tick" size={44} />
               Nothing owed right now
            </p>
         ) : (
            <>
               <div className="bento-tray money-top" data-slim="">
                  <div className="bento-box money-hero" data-tone="nori">
                     <p className="money-hero-label">Due now</p>
                     <span className="money-num" data-testid="bills-due">
                        {usdText(dueTotal)}
                     </span>
                     <p>
                        {groups[0]?.id === 'now'
                           ? `${groups[0].list.length} bill${groups[0].list.length === 1 ? '' : 's'}`
                           : 'Nothing is due'}
                     </p>
                  </div>
                  <div className="bento-box money-pay" data-tone="white">
                     <p className="money-pay-line" data-tone={problem ? 'warn' : undefined}>
                        {problem ? <CircleAlert aria-hidden strokeWidth={2.6} /> : null}
                        <span>{problem ?? `${chosen.length} payment${chosen.length === 1 ? '' : 's'}, one signature`}</span>
                     </p>
                     {address ? (
                        <button
                           className="bento-btn"
                           data-kind="go"
                           disabled={busy || Boolean(problem)}
                           onClick={() => void pay()}
                           type="button"
                        >
                           {busy ? 'Paying…' : `Pay ${usdText(total)}`}
                        </button>
                     ) : (
                        <button className="bento-btn" data-kind="ink" onClick={() => openConnectModal?.()} type="button">
                           Connect wallet to pay
                        </button>
                     )}
                  </div>
               </div>

               {groups.map((group) => (
                  <section className="money-section" data-group={group.id} data-quiet={group.quiet ? '' : undefined} key={group.id}>
                     <header>
                        <h2>
                           {group.title}
                           <span className="money-count" data-tone={group.id === 'now' ? 'warn' : undefined}>
                              {group.list.length}
                           </span>
                        </h2>
                        {group.id === 'now' ? (
                           <span className="money-dim">Ticked ones are paid together</span>
                        ) : group.words ? (
                           <span className="money-dim">{group.words}</span>
                        ) : null}
                     </header>
                     <ul className="money-rows">
                        {group.list.map((b) => (
                           <BillRow
                              bill={b}
                              busy={busy}
                              data={data}
                              key={b.key}
                              onToggle={() => toggle(b.key)}
                              paidTx={done?.paid[b.key]}
                              ticked={picked.has(b.key)}
                              trail={trail}
                           />
                        ))}
                     </ul>
                  </section>
               ))}
            </>
         )}
      </section>
   );
}
