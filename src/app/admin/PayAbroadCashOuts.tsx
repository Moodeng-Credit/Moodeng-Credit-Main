// Admin → Repay from abroad → Cash-outs. A borrower abroad turns USDC into the money of the country they are in: their
// USDC is in the float first, then the team sells the same USDT on Binance P2P to a buyer who pays the BORROWER's account,
// and releases once the borrower says "I got it" (supabase/functions/_shared/payAbroadCashOut.ts).
//
// Each box says the ONE next thing. The two taps inside Binance (Sell, Release) are the team's; with the reading key linked
// the box moves on by itself when Binance shows the sale open, paid and released.
import { useCallback, useEffect, useRef, useState } from 'react';

import { Copy, ExternalLink } from 'lucide-react';

import { BentoState } from '@/app/admin/bento/Bento';
import { MoneyNote, MoneyWait } from '@/app/admin/moneyLook';
import PersonLink from '@/app/admin/trail/PersonLink';
import { localMoney, usd } from '@/lib/payAbroad';
import { type CashMove, type CashProblem, loadCashOuts, moveCashOut, type TeamCashOut } from '@/lib/payAbroadCashOut';

import { buyLink } from '../../../supabase/functions/_shared/payAbroad';

const LIVE = ['asked', 'locked', 'selling', 'paid', 'got', 'problem'];
const first = (name: string) => name.trim().split(/\s+/)[0] || 'them';

function CopyLine({ text, label }: { text: string; label: string }) {
   const [copied, setCopied] = useState(false);
   return (
      <button
         className="bento-btn"
         onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => {
               setCopied(true);
               setTimeout(() => setCopied(false), 1500);
            });
         }}
         type="button"
      >
         <Copy aria-hidden className="size-[18px]" strokeWidth={2.4} />
         {copied ? 'Copied' : label}
      </button>
   );
}

const WRONG: ReadonlyArray<{ kind: CashProblem; label: string }> = [
   { kind: 'buyer_waits', label: 'The buyer has not paid' },
   { kind: 'amount', label: 'The amount is not right' },
   { kind: 'other', label: 'Something else' }
];
const WRONG_SAYS: Record<CashProblem, string> = {
   buyer_waits: 'The buyer has not paid, or the sale is in appeal. Their card says a person is looking at it.',
   amount: 'The amount paid is not the cash-out’s. Their card asks them to message us with a screenshot.',
   released_early: 'The USDT was released before they said the money arrived. Ask them now; their card asks them to tap “I got it”.',
   other: 'Needs a look. Their card says a person is looking at it.'
};

/**
 * THEIR account. Always on the box while the cash-out runs: the owner looked for it while the money was still being changed
 * and found nothing (George, 2027-01-02). Only once it can be sold does it say to give it to the buyer.
 */
function TheirAccount({ row, early = false }: { row: TeamCashOut; early?: boolean }) {
   if (!row.pay_to_name || !row.pay_to_number) return null;
   return (
      <div className="abroad-payout" data-testid="cash-account">
         <p className="abroad-order-line">
            {early
               ? `${first(row.name)}’s account (${row.app}), for later. Do not give it to anybody yet:`
               : `Give the buyer ${first(row.name)}’s account (${row.app}):`}
         </p>
         <p className="abroad-wallet">
            <span className="money-num">{row.pay_to_name}</span>
            <CopyLine label="Copy the name" text={row.pay_to_name} />
         </p>
         <p className="abroad-wallet">
            <span className="money-mono">{row.pay_to_number}</span>
            <CopyLine label="Copy the number" text={row.pay_to_number} />
         </p>
      </div>
   );
}

function CashBox({ row, auto, onChange }: { row: TeamCashOut; auto: boolean; onChange: () => void }) {
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [wrong, setWrong] = useState(false);
   const [back, setBack] = useState(false);
   const move = async (to: CashMove, extra: { problem?: CashProblem; backTx?: string } = {}) => {
      setBusy(true);
      setError(null);
      try {
         await moveCashOut(row.id, to, extra);
         setWrong(false);
         setBack(false);
         onChange();
      } catch (err) {
         setError((err as Error).message);
      } finally {
         setBusy(false);
      }
   };
   const who = first(row.name);
   const gets = row.local_amount === null ? row.fiat : localMoney(Number(row.local_amount), row.fiat);
   const usdt = Number(row.usd);
   /** Their USDC went straight into Binance (payAbroadCashIn.ts), and is it USDT that can be sold yet? */
   const inBinance = Boolean(row.coin_state);
   const changing = row.status === 'locked' && inBinance && row.coin_state !== 'ready' && row.coin_state !== 'by_hand';
   const stuck = changing && Boolean(row.coin_person_at);
   const needsUs = (row.status === 'locked' && !row.waitsFor && (!changing || stuck)) || row.status === 'got' || row.status === 'problem';
   /** Links instead of buttons once Binance shows these steps by itself. */
   const step = (label: string, fallback: string, to: CashMove, testid: string) => (
      <button
         className={auto ? 'bento-link' : 'bento-btn'}
         data-kind={auto ? undefined : 'go'}
         data-testid={testid}
         disabled={busy}
         onClick={() => void move(to)}
         type="button"
      >
         {auto ? fallback : label}
      </button>
   );

   return (
      <li className="bento-box abroad-order" data-cash={row.id} data-state={row.status} data-tone={needsUs ? 'butter' : 'white'}>
         <header>
            <h3>
               <PersonLink userId={row.user_id}>{row.name}</PersonLink>
            </h3>
            <span className="money-num">{usd(usdt)}</span>
         </header>
         <p className="abroad-order-line">
            {who} sends {usd(usdt)} and gets about {gets} in their {row.app}.
         </p>

         {row.status === 'asked' ? (
            <p className="abroad-next" data-testid="cash-asked">
               Waiting for {who} to send their USDC{inBinance ? '' : ' to the float'}
               {row.minutesLeft ? ` (${row.minutesLeft} min left)` : ''}. Nothing to do yet.
            </p>
         ) : null}

         {changing && !back ? (
            stuck ? (
               <>
                  <p className="abroad-next" data-testid="cash-coins-stuck">
                     {who}’s USDC is in your Binance, but the program stopped. Press “Try again by itself”. If it stops again, do it in Binance:
                     change {usdt} USDC to USDT, then move it from Spot to Funding.
                  </p>
                  {row.coin_error ? <p className="abroad-order-line">What Binance said: {row.coin_error}</p> : null}
                  <div className="abroad-acts">
                     <button
                        className="bento-btn"
                        data-kind="go"
                        data-testid="cash-coins-retry"
                        disabled={busy}
                        onClick={() => void move('coins_retry')}
                        type="button"
                     >
                        Try again by itself
                     </button>
                     <button
                        className="bento-btn"
                        data-testid="cash-coins-ready"
                        disabled={busy}
                        onClick={() => void move('coins_ready')}
                        type="button"
                     >
                        I did it by hand: the USDT is ready
                     </button>
                  </div>
               </>
            ) : (
               <p className="abroad-next" data-testid="cash-coins">
                  {who} sent their USDC. It is changed to USDT in your Binance by itself, and moved to Funding when Binance frees the deposit: that can take more than half
                  an hour. Nothing to do yet. Telegram tells you when you can sell.
               </p>
            )
         ) : null}
         {changing && !back && row.buyer && row.local_amount !== null ? (
            <p className="abroad-order-line" data-testid="cash-best-now">
               Best buyer right now: {row.buyer}, {localMoney(Number(row.local_amount) / usdt, row.fiat)} for 1 USDT. It is checked again before you
               sell, and then the button to that buyer is here.
            </p>
         ) : null}
         {(row.status === 'asked' || changing || (row.status === 'locked' && !row.adv_no && !row.waitsFor) || row.status === 'paid' || row.status === 'got') &&
         !back ? (
            <TheirAccount early={row.status !== 'paid' && row.status !== 'got'} row={row} />
         ) : null}

         {row.status === 'locked' && !changing && !back ? (
            <>
               {row.buyer && row.adv_no ? (
                  <>
                     <p className="abroad-next" data-testid="cash-locked">
                        {inBinance ? `${who}’s money is in your Binance as USDT.` : `${who}’s USDC is in the float.`} Sell {usdt} USDT to{' '}
                        {row.buyer} in Binance.
                     </p>
                     <a className="bento-link" href={buyLink(row.adv_no)} rel="noreferrer" target="_blank">
                        <ExternalLink aria-hidden className="size-[18px]" strokeWidth={2.4} />
                        Open this buyer in Binance
                     </a>
                     <TheirAccount row={row} />
                     <p className="abroad-order-line">
                        In the order chat, ask the buyer: will you pay a friend’s account? Go on only after a yes. On a no, cancel the sale
                        and find another buyer.
                     </p>
                  </>
               ) : row.waitsFor ? (
                  <p className="abroad-next" data-testid="cash-waits">
                     {who} is next. {first(row.waitsFor)}’s sale is the same amount with the same buyer, so finish {first(row.waitsFor)}’s
                     first. Then this box gets its buyer by itself and Telegram tells you. Nothing to do yet.
                  </p>
               ) : (
                  <p className="abroad-next" data-testid="cash-no-buyer">
                     {inBinance ? `${who}’s money is in your Binance` : `${who}’s USDC is in the float`}, and nobody is buying for {row.app}{' '}
                     right now. The program looks again every minute.
                  </p>
               )}
               <div className="abroad-acts">
                  {row.buyer ? step('I opened the sale', 'Binance does not show it? I opened the sale', 'selling', 'cash-selling') : null}
                  <button
                     className="bento-btn"
                     data-testid="cash-refresh"
                     disabled={busy}
                     onClick={() => void move('refresh')}
                     type="button"
                  >
                     Find another buyer
                  </button>
               </div>
            </>
         ) : null}

         {row.status === 'selling' && !back ? (
            <>
               <p className="abroad-next" data-testid="cash-selling-line">
                  The sale is open. Waiting for {row.buyer ?? 'the buyer'} to pay {who}.
                  {auto ? ' This box moves on by itself when Binance shows it.' : ''}
               </p>
               <TheirAccount row={row} />
               <div className="abroad-acts">{step('The buyer paid', 'Binance does not show it? The buyer paid', 'paid', 'cash-paid')}</div>
            </>
         ) : null}

         {row.status === 'paid' ? (
            <>
               <p className="abroad-next" data-testid="cash-paid-line">
                  The buyer says they paid. Do NOT release yet: wait for {who} to tap “I got it”. {who} got a message to look.
               </p>
               <button className="bento-link" data-testid="cash-told" disabled={busy} onClick={() => void move('got')} type="button">
                  {who} told me the money arrived
               </button>
            </>
         ) : null}

         {row.status === 'got' ? (
            <>
               <p className="abroad-next" data-testid="cash-got-line">
                  {who} says the money is in their account. Look at the screenshot, then release the USDT in Binance.
               </p>
               {row.proofUrl ? (
                  <a className="abroad-receipt" href={row.proofUrl} rel="noreferrer" target="_blank">
                     <img alt={`Screenshot from ${row.name}`} src={row.proofUrl} />
                  </a>
               ) : null}
               <div className="abroad-acts">{step('I released it', 'Binance does not show it? I released it', 'done', 'cash-done')}</div>
            </>
         ) : null}

         {row.status === 'problem' && !back ? (
            <>
               <p className="abroad-next" data-testid="cash-problem">
                  {WRONG_SAYS[row.problem ?? 'other']}
               </p>
               <TheirAccount row={row} />
               <div className="abroad-acts">
                  <button className="bento-btn" disabled={busy} onClick={() => void move('locked')} type="button">
                     Solved: sell it again
                  </button>
                  <button className="bento-btn" disabled={busy} onClick={() => void move('got')} type="button">
                     Solved: {who} got the money
                  </button>
               </div>
            </>
         ) : null}

         {back ? (
            <div className="abroad-payout" data-testid="cash-back">
               <p className="abroad-next">
                  {inBinance
                     ? `In Binance, change ${usdt} USDT back to USDC if it was changed already. Then withdraw ${usd(usdt)} USDC on BASE to ${who}’s wallet, and tap “I sent it back”.`
                     : `Send ${usd(usdt)} USDC on Base from the float back to ${who}’s wallet, then tap “I sent it back”.`}
               </p>
               {row.wallet ? (
                  <p className="abroad-wallet">
                     <span className="money-mono">{row.wallet}</span>
                     <CopyLine label="Copy the wallet" text={row.wallet} />
                  </p>
               ) : null}
               <div className="abroad-acts">
                  <button
                     className="bento-btn"
                     data-kind="ink"
                     data-testid="cash-sent-back"
                     disabled={busy}
                     onClick={() => {
                        const hash = (window.prompt('Paste the transaction that sent it back (or leave empty).') ?? '').trim();
                        void move('given_back', hash ? { backTx: hash } : {});
                     }}
                     type="button"
                  >
                     I sent it back
                  </button>
                  <button className="bento-link" onClick={() => setBack(false)} type="button">
                     Not now
                  </button>
               </div>
            </div>
         ) : null}

         {row.status === 'done' ? <BentoState tone="good">Paid out and released.</BentoState> : null}
         {row.status === 'cancelled' ? <BentoState tone="plain">Stopped before any money moved.</BentoState> : null}
         {row.status === 'given_back' ? <BentoState tone="plain">Stopped. Their USDC was sent back.</BentoState> : null}

         {wrong ? (
            <div className="abroad-acts" data-testid="cash-wrong-kinds">
               {WRONG.map((w) => (
                  <button
                     className="bento-btn"
                     disabled={busy}
                     key={w.kind}
                     onClick={() => void move('problem', { problem: w.kind })}
                     type="button"
                  >
                     {w.label}
                  </button>
               ))}
            </div>
         ) : null}
         {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}

         {['locked', 'selling', 'paid', 'got'].includes(row.status) && !wrong && !back ? (
            <button className="bento-link" data-testid="cash-wrong" disabled={busy} onClick={() => setWrong(true)} type="button">
               Something is wrong
            </button>
         ) : null}
         {row.status === 'asked' ? (
            <button className="bento-link" data-tone="bad" disabled={busy} onClick={() => void move('cancelled')} type="button">
               Stop this cash-out
            </button>
         ) : null}
         {/* Their USDC is with us: it cannot just be dropped. And once the buyer paid them, giving it back would pay them twice. */}
         {['locked', 'selling', 'problem'].includes(row.status) && !back ? (
            <button
               className="bento-link"
               data-testid="cash-give-back"
               data-tone="bad"
               disabled={busy}
               onClick={() => setBack(true)}
               type="button"
            >
               Stop and give {who} the USDC back
            </button>
         ) : null}
      </li>
   );
}

/** `only`: the one cash-out a Telegram button names (?cash=…). Nothing else is on the page then. */
export default function PayAbroadCashOuts({ only }: { only?: string }) {
   const [rows, setRows] = useState<TeamCashOut[] | null>(null);
   /** The reading key is linked and Binance answers: the steps it can see are links, not buttons. */
   const [auto, setAuto] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

   const load = useCallback(async () => {
      try {
         const next = await loadCashOuts();
         setRows(next.cashOuts);
         setAuto(next.auto);
         setError(null);
         return next.cashOuts;
      } catch (err) {
         setError((err as Error).message);
         return null;
      }
   }, []);

   useEffect(() => {
      let stopped = false;
      const tick = async () => {
         const next = await load();
         // While one is running, every 8 seconds; else every 30, so a new ask shows up by itself.
         if (!stopped) timer.current = setTimeout(() => void tick(), next?.some((r) => LIVE.includes(r.status)) ? 8000 : 30_000);
      };
      void tick();
      return () => {
         stopped = true;
         if (timer.current) clearTimeout(timer.current);
      };
   }, [load]);

   if (error && !rows) return <MoneyNote tone="bad">{error}</MoneyNote>;
   if (only) {
      if (!rows) return <MoneyWait>Opening this cash-out</MoneyWait>;
      const one = rows.find((r) => r.id === only);
      return (
         <section className="money-section" data-testid="abroad-one-cash-out">
            {one ? (
               <ul className="abroad-orders">
                  <CashBox auto={auto} onChange={() => void load()} row={one} />
               </ul>
            ) : (
               <MoneyNote tone="warn">This cash-out was finished or stopped more than two days ago.</MoneyNote>
            )}
         </section>
      );
   }
   if (!rows?.length) return null;
   return (
      <section className="money-section" data-testid="abroad-cash-outs">
         <header>
            <h2>
               Cash-outs
               <span
                  className="money-count"
                  data-tone={rows.some((r) => ['locked', 'got', 'problem'].includes(r.status)) ? 'warn' : undefined}
               >
                  {rows.filter((r) => LIVE.includes(r.status)).length}
               </span>
            </h2>
         </header>
         <ul className="abroad-orders">
            {rows.map((r) => (
               <CashBox auto={auto} key={r.id} onChange={() => void load()} row={r} />
            ))}
         </ul>
      </section>
   );
}
