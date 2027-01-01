'use client';

import { type ChangeEvent, type ClipboardEvent, useCallback, useEffect, useRef, useState } from 'react';

import { Copy, ExternalLink, ImageUp } from 'lucide-react';

import { BentoState } from '@/app/admin/bento/Bento';
import { MoneyNote } from '@/app/admin/moneyLook';
import PersonLink from '@/app/admin/trail/PersonLink';
import { clock, loadOrders, localMoney, moveOrder, openOrder, readOrderShot, type Shot, type TeamOrder, usd } from '@/lib/payAbroad';

import { buyLink } from '../../../supabase/functions/_shared/payAbroad';

// The orders that are running, on top of Admin → Repay from abroad. One box an order, and in each box only the ONE thing to
// do next, in large type: give the seller's details (a screenshot of the Binance order fills them in), wait for the
// receipt, tell the seller in Binance, send the USDC on. The page never taps anything in Binance.

const LIVE = ['picked', 'open', 'sent', 'told_seller', 'arrived'];
const first = (name: string) => name.trim().split(/\s+/)[0] || 'the borrower';
const FITS: Record<string, string> = {
   other_amount: 'The amount on the screenshot is not the amount of this order. Check that it is the right order.',
   other_currency: 'The currency on the screenshot is not the currency of this order. Check that it is the right order.'
};

function CopyLine({ text, label }: { text: string; label: string }) {
   const [done, setDone] = useState(false);
   return (
      <button
         className="bento-btn"
         onClick={() =>
            void navigator.clipboard.writeText(text).then(
               () => setDone(true),
               () => setDone(false)
            )
         }
         type="button"
      >
         <Copy aria-hidden className="size-[20px]" strokeWidth={2.4} />
         {done ? 'Copied' : label}
      </button>
   );
}

/** Step 1 after buying: where the borrower pays. A screenshot of the order fills the boxes; the team checks and saves. */
function PayToForm({ order, onSaved }: { order: TeamOrder; onSaved: () => void }) {
   const [name, setName] = useState(order.pay_to_name ?? '');
   const [number, setNumber] = useState(order.pay_to_number ?? '');
   const [note, setNote] = useState(order.pay_to_note ?? '');
   const [minutes, setMinutes] = useState(String(order.pay_minutes ?? 15));
   const [yes, setYes] = useState(false);
   const [busy, setBusy] = useState<'shot' | 'save' | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [warn, setWarn] = useState<string | null>(null);
   const [read, setRead] = useState(false);

   const fill = (shot: Shot) => {
      if (shot.name) setName(shot.name);
      if (shot.number) setNumber(shot.number);
      if (shot.bank) setNote(shot.bank);
      if (shot.minutesLeft) setMinutes(String(shot.minutesLeft));
   };
   const readFile = async (file: File) => {
      setBusy('shot');
      setError(null);
      setWarn(null);
      try {
         const got = await readOrderShot(order.id, file);
         fill(got.shot);
         setRead(true);
         setWarn(FITS[got.fits] ?? null);
      } catch (err) {
         setError((err as Error).message);
      } finally {
         setBusy(null);
      }
   };
   const onShot = (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void readFile(file);
   };
   // A screenshot on the clipboard (⌘⇧⌃4 on a Mac, then ⌘V here): no saving and picking a file. Text pasted into a box stays text.
   const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
      const file = [...(event.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (!file || busy !== null) return;
      event.preventDefault();
      void readFile(file);
   };
   const save = async () => {
      setBusy('save');
      setError(null);
      try {
         await openOrder(order.id, { sellerSaidYes: yes, name, number, note, minutesLeft: Number(minutes) || null });
         onSaved();
      } catch (err) {
         setError((err as Error).message);
      } finally {
         setBusy(null);
      }
   };

   return (
      <div className="abroad-payto" data-testid="abroad-payto" onPaste={onPaste}>
         <label className="bento-btn abroad-shot" data-kind="ink">
            <ImageUp aria-hidden className="size-[22px]" strokeWidth={2.4} />
            {busy === 'shot' ? 'Reading the screenshot…' : 'Add a screenshot of the Binance order'}
            <input accept="image/jpeg,image/png,image/webp" disabled={busy !== null} hidden onChange={onShot} type="file" />
         </label>
         <p className="abroad-paste">Or copy the screenshot and paste it here.</p>
         {read ? <BentoState tone="warn">Read by the computer. Check every letter and digit against Binance.</BentoState> : null}
         {warn ? <MoneyNote tone="warn">{warn}</MoneyNote> : null}
         <div className="abroad-form" data-payto="">
            <label>
               Seller’s real name
               <input className="bento-field" onChange={(e) => setName(e.target.value)} value={name} />
            </label>
            <label>
               Account or wallet number
               <input className="bento-field" inputMode="text" onChange={(e) => setNumber(e.target.value)} value={number} />
            </label>
            <label>
               Bank or app, if it says one
               <input className="bento-field" onChange={(e) => setNote(e.target.value)} value={note} />
            </label>
            <label>
               Minutes left in Binance
               <input
                  className="bento-field"
                  inputMode="numeric"
                  max={120}
                  min={1}
                  onChange={(e) => setMinutes(e.target.value)}
                  type="number"
                  value={minutes}
               />
            </label>
         </div>
         <label className="abroad-yes">
            <span className="money-check">
               <input checked={yes} onChange={(e) => setYes(e.target.checked)} type="checkbox" />
            </span>
            The seller said yes in the order chat: a friend may pay from their own account
         </label>
         {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}
         <button
            className="bento-btn"
            data-kind="go"
            disabled={busy !== null || !yes || !name.trim() || !number.trim()}
            onClick={() => void save()}
            type="button"
         >
            {busy === 'save' ? 'Opening…' : `Show ${first(order.name)} where to pay`}
         </button>
      </div>
   );
}

function OrderBox({ order, onChange }: { order: TeamOrder; onChange: () => void }) {
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [again, setAgain] = useState(false);
   const move = async (to: 'told_seller' | 'arrived' | 'done' | 'cancelled') => {
      setBusy(true);
      setError(null);
      try {
         await moveOrder(order.id, to);
         onChange();
      } catch (err) {
         setError((err as Error).message);
      } finally {
         setBusy(false);
      }
   };
   const amount = localMoney(Number(order.local_amount), order.fiat);
   const who = first(order.name);

   return (
      <li
         className="bento-box abroad-order"
         data-order={order.id}
         data-state={order.status}
         data-tone={order.status === 'sent' ? 'butter' : 'white'}
      >
         <header>
            <h3>
               <PersonLink userId={order.user_id}>{order.name}</PersonLink>
            </h3>
            <span className="money-num">{amount}</span>
         </header>
         <p className="abroad-order-line">
            {order.seller}, {(order.pay_apps ?? []).join(' or ')}. Buy {Number(order.usdt)} USDT.
         </p>

         {order.status === 'picked' || again ? (
            <>
               <p className="abroad-next">
                  {again
                     ? `Give ${who} the details again`
                     : 'Next: buy in Binance, ask the seller if a friend may pay, then add the details here'}
               </p>
               <a className="bento-link" href={buyLink(order.adv_no)} rel="noreferrer" target="_blank">
                  <ExternalLink aria-hidden className="size-[18px]" strokeWidth={2.4} />
                  Open this seller in Binance
               </a>
               <PayToForm
                  onSaved={() => {
                     setAgain(false);
                     onChange();
                  }}
                  order={order}
               />
            </>
         ) : null}

         {order.status === 'open' && !again ? (
            <>
               <p className="abroad-next" data-testid="order-open">
                  {who} sees where to pay. {order.secondsLeft !== null ? `${clock(order.secondsLeft)} left.` : ''} Waiting for the receipt.
               </p>
               <CopyLine
                  label={`Copy a nudge for ${who}`}
                  text={`Your payment details are in the Moodeng app now. Open Repay and send ${amount}. The clock is running.`}
               />
            </>
         ) : null}

         {order.status === 'expired' && !again ? (
            <>
               <p className="abroad-next">The time ran out before {who} sent the money. Nothing was paid.</p>
               <button className="bento-btn" data-kind="ink" onClick={() => setAgain(true)} type="button">
                  Open the card again
               </button>
            </>
         ) : null}

         {order.status === 'sent' && !again ? (
            <>
               <p className="abroad-next" data-testid="order-sent">
                  {who} sent it. Look at the receipt, then tap “Transferred, notify seller” in Binance.
               </p>
               {order.receiptUrl ? (
                  <a className="abroad-receipt" href={order.receiptUrl} rel="noreferrer" target="_blank">
                     <img alt={`Receipt from ${order.name}`} src={order.receiptUrl} />
                  </a>
               ) : null}
               <div className="abroad-acts">
                  <button className="bento-btn" data-kind="go" disabled={busy} onClick={() => void move('told_seller')} type="button">
                     I tapped it in Binance
                  </button>
                  <button className="bento-btn" disabled={busy} onClick={() => setAgain(true)} type="button">
                     The receipt is wrong
                  </button>
               </div>
            </>
         ) : null}

         {order.status === 'told_seller' ? (
            <>
               <p className="abroad-next">Waiting for the seller to release the USDT in Binance.</p>
               <button className="bento-btn" data-kind="go" disabled={busy} onClick={() => void move('arrived')} type="button">
                  The USDT arrived
               </button>
            </>
         ) : null}

         {order.status === 'arrived' ? (
            <>
               <p className="abroad-next">
                  Convert all of it to USDC and send all of it on Base to their Moodeng wallet. The loan takes {usd(Number(order.owed_usd))}{' '}
                  by itself.
               </p>
               {order.wallet ? (
                  <p className="abroad-wallet">
                     <span className="money-mono">{order.wallet}</span>
                     <CopyLine label="Copy the wallet" text={order.wallet} />
                  </p>
               ) : null}
               <p className="bento-dim">This box closes by itself when the loan is paid.</p>
            </>
         ) : null}

         {order.status === 'done' ? <BentoState tone="good">Paid. The loan is closed.</BentoState> : null}
         {order.status === 'cancelled' ? <BentoState tone="plain">Stopped.</BentoState> : null}

         {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}
         {['picked', 'open', 'sent', 'told_seller', 'expired'].includes(order.status) ? (
            <button className="bento-link" data-tone="bad" disabled={busy} onClick={() => void move('cancelled')} type="button">
               Stop this order
            </button>
         ) : null}
      </li>
   );
}

/** `version` changes when the page made a new order, so the list reads again. */
export default function PayAbroadOrders({ version }: { version: number }) {
   const [orders, setOrders] = useState<TeamOrder[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

   const load = useCallback(async () => {
      try {
         const next = await loadOrders();
         setOrders(next);
         setError(null);
         return next;
      } catch (err) {
         setError((err as Error).message);
         return null;
      }
   }, []);

   useEffect(() => {
      let stopped = false;
      const tick = async () => {
         const next = await load();
         // While something is running, look again every 8 seconds: the receipt and the clock come from the borrower's side.
         if (!stopped && next?.some((o) => LIVE.includes(o.status))) timer.current = setTimeout(() => void tick(), 8000);
      };
      void tick();
      return () => {
         stopped = true;
         if (timer.current) clearTimeout(timer.current);
      };
   }, [load, version]);

   if (error && !orders) return <MoneyNote tone="bad">{error}</MoneyNote>;
   if (!orders?.length) return null;
   return (
      <section className="money-section" data-testid="abroad-orders">
         <header>
            <h2>
               Orders
               <span className="money-count" data-tone={orders.some((o) => o.status === 'sent') ? 'warn' : undefined}>
                  {orders.filter((o) => LIVE.includes(o.status)).length}
               </span>
            </h2>
         </header>
         <ul className="abroad-orders">
            {orders.map((o) => (
               <OrderBox key={o.id} onChange={() => void load()} order={o} />
            ))}
         </ul>
      </section>
   );
}
