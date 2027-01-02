// Admin → Repay from abroad → The float. The wallet a borrower is paid from, by itself, the moment the team marks an
// order "The USDT arrived" (supabase/functions/_shared/payAbroadFloat.ts).
//
// What the owner does here, once: say which of his wallets is the float, and approve how much the server may move out
// of it. No key of that wallet is ever on the server; he can approve more, or set it back to 0, at any time. After that
// he only keeps USDC in it (from Binance, on Base, in one batch whenever he likes).
import { useCallback, useEffect, useState } from 'react';

import { useConnectModal } from '@rainbow-me/rainbowkit';
import { readContract, waitForTransactionReceipt, writeContract } from '@wagmi/core';
import { Wallet } from 'lucide-react';
import { parseUnits } from 'viem';
import { useAccount } from 'wagmi';

import { BentoState } from '@/app/admin/bento/Bento';
import { MoneyNote } from '@/app/admin/moneyLook';
import PayAbroadTryChange from '@/app/admin/PayAbroadTryChange';
import { USDC_ADDRESS } from '@/config/loanFundingConfig';
import { ALLOWED_CHAIN_ID, config } from '@/config/wagmiConfig';
import { type Float, floatLine, loadFloat, usd } from '@/lib/payAbroad';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { txExplorerUrl } from '@/lib/txExplorer';
import { ERC20_ABI } from '@/lib/web3/loanManager/abi';

const isAddress = (a?: string | null) => /^0x[0-9a-fA-F]{40}$/.test(a ?? '');
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
/** Under this the server wallet may not have the gas for a payout (a payout costs a fraction of a cent on Base). */
const LOW_GAS_ETH = 0.00005;
export default function PayAbroadFloat() {
   const { address } = useAccount();
   const { openConnectModal } = useConnectModal();
   const [float, setFloat] = useState<Float | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [note, setNote] = useState<string | null>(null);
   const [busy, setBusy] = useState<string | null>(null);
   const [amount, setAmount] = useState('150');
   const [approveTx, setApproveTx] = useState<string | null>(null);
   const [mine, setMine] = useState<number | null>(null);

   const load = useCallback(async () => {
      try {
         setFloat(await loadFloat());
         setError(null);
      } catch (err) {
         setError((err as Error).message);
      }
   }, []);
   useEffect(() => {
      void load();
   }, [load]);

   const server = float?.serverWallet ?? '';
   const wallet = float?.wallet ?? '';
   const connected = (address ?? '').toLowerCase();
   const connectedIsFloat = isAddress(wallet) && connected === wallet;
   const spenderOk = isAddress(server) && (float?.spender ?? '').toLowerCase() === server.toLowerCase();

   // What the connected wallet has approved, read by the browser itself: a second opinion on the server's number.
   useEffect(() => {
      let cancelled = false;
      setMine(null);
      if (!address || !isAddress(server)) return;
      void readContract(config, {
         address: USDC_ADDRESS as `0x${string}`,
         abi: ERC20_ABI,
         functionName: 'allowance',
         args: [address, server as `0x${string}`],
         chainId: ALLOWED_CHAIN_ID
      })
         .then((value) => {
            if (!cancelled) setMine(Number(value as bigint) / 1e6);
         })
         .catch(() => undefined);
      return () => {
         cancelled = true;
      };
   }, [address, server, approveTx]);

   const run = async (key: string, work: () => Promise<void>) => {
      setBusy(key);
      setError(null);
      setNote(null);
      try {
         await work();
      } catch (err) {
         setError((err as Error).message || 'That did not work.');
      } finally {
         setBusy(null);
      }
   };

   const useConnected = () =>
      run('wallet', async () => {
         if (!address) return;
         const { data, error: rpcError } = await getSupabaseBrowserClient().rpc(
            'pay_abroad_float_set_wallet' as never,
            { p_wallet: address } as never
         );
         if (rpcError) throw new Error(rpcError.message);
         if ((data as { error?: string } | null)?.error) throw new Error('That is not a wallet address.');
         setNote('This wallet is the float now. Next: approve an amount.');
         await load();
      });

   const approve = () =>
      run('approve', async () => {
         if (!address || !connectedIsFloat || !spenderOk) return;
         const value = Number(amount);
         if (!Number.isFinite(value) || value < 0 || value > 2000) throw new Error('Type an amount between 0 and 2000.');
         // The owner's wallet opens here: approve(server wallet, amount) on the USDC contract on Base.
         const hash = await writeContract(config, {
            address: USDC_ADDRESS as `0x${string}`,
            abi: ERC20_ABI,
            functionName: 'approve',
            args: [server as `0x${string}`, parseUnits(value.toFixed(6), 6)],
            chainId: ALLOWED_CHAIN_ID
         });
         const receipt = await waitForTransactionReceipt(config, { hash, chainId: ALLOWED_CHAIN_ID });
         if (receipt.status !== 'success') throw new Error('The approval failed on Base. Nothing changed.');
         setApproveTx(hash);
         setNote(
            value === 0
               ? 'Approval taken back: the server can no longer move anything.'
               : `Approved: the server can pay out up to ${usd(value)} in all.`
         );
         await load();
      });

   if (!float) {
      return error ? (
         <section className="money-section" data-testid="abroad-float">
            <MoneyNote tone="bad">{error}</MoneyNote>
         </section>
      ) : null;
   }

   const line = floatLine(float);
   return (
      <section className="money-section" data-testid="abroad-float">
         <header>
            <h2>The float</h2>
         </header>
         <div className="bento-box abroad-float" data-tone="white">
            <p className="abroad-next">
               When you mark an order “The USDT arrived”, the borrower’s USDC goes out of this wallet by itself. No button, no signature.
            </p>
            <p data-testid="float-line">
               <BentoState tone={line.tone}>{line.text}</BentoState>
            </p>
            <dl className="abroad-facts">
               <div>
                  <dt>Float wallet</dt>
                  <dd className="money-mono" data-testid="float-wallet">
                     {isAddress(wallet) ? short(wallet) : 'not set'}
                  </dd>
               </div>
               <div>
                  <dt>USDC in it</dt>
                  <dd>{float.inWalletUsd === null ? '—' : usd(float.inWalletUsd)}</dd>
               </div>
               <div>
                  <dt>You approved</dt>
                  <dd>{float.approvedUsd === null ? '—' : usd(float.approvedUsd)}</dd>
               </div>
               <div>
                  <dt>Paid out in the last 24 hours</dt>
                  <dd>
                     {usd(float.used_today)} of {usd(float.daily_cap)}
                  </dd>
               </div>
               <div>
                  <dt>Most for one payout</dt>
                  <dd>{usd(float.max)}</dd>
               </div>
            </dl>
            {float.gasEth !== null && float.gasEth < LOW_GAS_ETH ? (
               <MoneyNote testid="float-gas" tone="warn">
                  The server wallet is low on gas (ETH on Base). A payout may wait until it is topped up.
               </MoneyNote>
            ) : null}

            {float.owner ? (
               <div className="abroad-float-setup" data-testid="float-setup">
                  <h3>{isAddress(wallet) ? 'Change it' : 'Set it up, once'}</h3>
                  {!address ? (
                     <button className="bento-btn" data-kind="ink" onClick={() => openConnectModal?.()} type="button">
                        <Wallet aria-hidden className="size-[20px]" strokeWidth={2.4} />
                        Connect the wallet that holds the float
                     </button>
                  ) : (
                     <>
                        <p className="abroad-order-line">
                           Connected: <span className="money-mono">{short(address)}</span>
                           {connectedIsFloat ? ' (this is the float)' : ''}
                           {mine !== null ? `, approved now: ${usd(mine)}` : ''}
                        </p>
                        {!connectedIsFloat ? (
                           <button
                              className="bento-btn"
                              data-kind="ink"
                              data-testid="float-use"
                              disabled={busy !== null}
                              onClick={useConnected}
                              type="button"
                           >
                              {busy === 'wallet' ? 'Saving…' : 'Use this wallet as the float'}
                           </button>
                        ) : (
                           <div className="abroad-float-approve">
                              <label>
                                 <span>The server may pay out up to (USDC, in all)</span>
                                 <input
                                    className="bento-field"
                                    data-testid="float-amount"
                                    inputMode="decimal"
                                    onChange={(e) => setAmount(e.target.value)}
                                    value={amount}
                                 />
                              </label>
                              <button
                                 className="bento-btn"
                                 data-kind="go"
                                 data-testid="float-approve"
                                 disabled={busy !== null || !spenderOk}
                                 onClick={approve}
                                 type="button"
                              >
                                 {busy === 'approve' ? 'Waiting for your wallet…' : 'Approve in my wallet'}
                              </button>
                              <p className="bento-dim">Type 0 to take the approval back. Your wallet asks you to confirm.</p>
                           </div>
                        )}
                     </>
                  )}
                  {approveTx ? (
                     <a className="bento-link" href={txExplorerUrl(approveTx)} rel="noopener noreferrer" target="_blank">
                        See the approval on Base
                     </a>
                  ) : null}
               </div>
            ) : (
               <p className="bento-dim">Only the owner can set up or change the float.</p>
            )}
            {float.owner ? <PayAbroadTryChange /> : null}
            {note ? <MoneyNote tone="good">{note}</MoneyNote> : null}
            {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}
         </div>
      </section>
   );
}
