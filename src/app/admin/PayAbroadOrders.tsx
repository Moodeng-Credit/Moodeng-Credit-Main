'use client';

import { type ChangeEvent, type ClipboardEvent, useCallback, useEffect, useRef, useState } from 'react';

import { Copy, ExternalLink, ImageUp } from 'lucide-react';

import { BentoState } from '@/app/admin/bento/Bento';
import { MoneyNote } from '@/app/admin/moneyLook';
import PersonLink from '@/app/admin/trail/PersonLink';
import {
   type BinanceLink,
   callBorrower,
   clock,
   closePayoutByHand,
   floatSendNow,
   floatWhy,
   loadTeam,
   localMoney,
   moveOrder,
   openOrder,
   type OrderProblem,
   readOrderShot,
   refillWords,
   type Shot,
   type TeamOrder,
   usd
} from '@/lib/payAbroad';
import { txExplorerUrl } from '@/lib/txExplorer';

import { buyLink } from '../../../supabase/functions/_shared/payAbroad';

// The orders that are running, on top of Admin → Repay from abroad. One box an order, and in each box only the ONE thing to
// do next, in large type: give the seller's details (a screenshot of the Binance order fills them in), wait for the
// receipt, tell the seller in Binance, send the USDC on. The page never taps anything in Binance.

const LIVE = ['picked', 'open', 'sent', 'told_seller', 'arrived', 'problem'];
const first = (name: string) => name.trim().split(/\s+/)[0] || 'the borrower';
/** The end of an account number: enough to compare with the Binance order at a glance. */
const accountEnd = (number: string | null) => {
   const plain = (number ?? '').replace(/[^0-9A-Za-z]/g, '');
   return plain.length <= 4 ? plain : plain.slice(-4);
};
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
         // The button says it: the seller said yes in the order chat. Tapping it is the team's word for that.
         await openOrder(order.id, { sellerSaidYes: true, name, number, note, minutesLeft: Number(minutes) || null });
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
         {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}
         <button
            className="bento-btn"
            data-kind="go"
            disabled={busy !== null || !name.trim() || !number.trim()}
            onClick={() => void save()}
            type="button"
         >
            {busy === 'save' ? 'Opening…' : `The seller said yes: show ${first(order.name)} where to pay`}
         </button>
      </div>
   );
}

const WRONG: ReadonlyArray<{ kind: OrderProblem; label: string }> = [
   { kind: 'seller_waits', label: 'The seller has not released' },
   { kind: 'amount', label: 'The amount is not right' },
   { kind: 'receipt', label: 'I can’t read the receipt' }
];
const WRONG_SAYS: Record<OrderProblem, string> = {
   seller_waits: 'The seller has not released the USDT. Their card says: the money changer has not confirmed yet, do not pay again.',
   amount: 'The amount is not the order’s. Their card asks them to message us with the receipt, and not to pay again.',
   receipt: 'The receipt can’t be read. Their card asks for a clearer picture.'
};

/** "Something is wrong": which of the three it is. The borrower's card then says it in its own words. */
function SomethingWrong({ busy, onPick }: { busy: boolean; onPick: (kind: OrderProblem) => void }) {
   const [open, setOpen] = useState(false);
   if (!open) {
      return (
         <button className="bento-btn" data-testid="order-wrong" disabled={busy} onClick={() => setOpen(true)} type="button">
            Something is wrong
         </button>
      );
   }
   return (
      <div className="abroad-acts" data-testid="order-wrong-kinds">
         {WRONG.map((w) => (
            <button className="bento-btn" disabled={busy} key={w.kind} onClick={() => onPick(w.kind)} type="button">
               {w.label}
            </button>
         ))}
      </div>
   );
}

/** How the float's own refill for this order stands (swap in Binance, withdrawal to the float). Nothing when there is none. */
function RefillNote({ order }: { order: TeamOrder }) {
   if (!order.refill) return null;
   const line = refillWords(order.refill);
   return (
      <p data-state={order.refill.state} data-testid="order-refill">
         <BentoState tone={line.tone}>{line.text}</BentoState>
         {order.refill.tx ? (
            <>
               {' '}
               <a className="bento-link" href={txExplorerUrl(order.refill.tx)} rel="noopener noreferrer" target="_blank">
                  See it on Base
               </a>
            </>
         ) : null}
      </p>
   );
}

/** By hand, as before the float: convert in Binance and send on Base to their wallet. */
function ByHand({ order }: { order: TeamOrder }) {
   return (
      <>
         <p className="abroad-next" data-testid="order-by-hand">
            Convert all of it to USDC and send all of it on Base to their Moodeng wallet. The loan takes {usd(Number(order.owed_usd))}.
         </p>
         {order.wallet ? (
            <p className="abroad-wallet">
               <span className="money-mono">{order.wallet}</span>
               <CopyLine label="Copy the wallet" text={order.wallet} />
            </p>
         ) : null}
      </>
   );
}

/**
 * After "The USDT arrived": the borrower's USDC. With the float it went out by itself, and this says how it stands;
 * without it (not set up, switched off) the by-hand steps show, as before.
 */
function Payout({ order, who, onChange }: { order: TeamOrder; who: string; onChange: () => void }) {
   const [busy, setBusy] = useState(false);
   const [said, setSaid] = useState<string | null>(null);
   const payout = order.payout ?? null;
   const again = async () => {
      setBusy(true);
      setSaid(null);
      try {
         setSaid(await floatSendNow(order.id));
         onChange();
      } catch (err) {
         setSaid((err as Error).message);
      } finally {
         setBusy(false);
      }
   };

   // The owner looked, or paid from Binance himself: close the payout so the float never pays this order after that.
   const byHand = async () => {
      const note = window.prompt('What happened? (kept with the payout)');
      if (!note || note.trim().length < 3) return;
      const hash = (window.prompt('If the USDC went out in a transaction, paste its hash. Leave empty if not.') ?? '').trim();
      setBusy(true);
      setSaid(null);
      try {
         await closePayoutByHand(order.id, note.trim(), hash);
         onChange();
      } catch (err) {
         setSaid((err as Error).message);
      } finally {
         setBusy(false);
      }
   };
   const closeByHand = (
      <button className="bento-link" data-testid="order-payout-by-hand" disabled={busy} onClick={() => void byHand()} type="button">
         I paid it by hand (owner)
      </button>
   );

   // Binance pays them straight: the line below this (RefillNote) says how that stands. Nothing to tap here.
   if (payout?.state === 'direct') {
      return (
         <div className="abroad-payout" data-state="direct" data-testid="order-payout">
            <p className="abroad-next">
               Binance pays {who} straight: the swap, then {usd(payout.amount)} USDC to their wallet on Base.
            </p>
            {order.refill?.needsPerson || order.refill?.why ? <ByHand order={order} /> : null}
         </div>
      );
   }

   if (payout?.state === 'sent' || payout?.state === 'by_hand') {
      return (
         <div className="abroad-payout" data-state={payout.state} data-testid="order-payout">
            <BentoState tone="good">
               {payout.state === 'sent'
                  ? `${usd(payout.amount)} USDC went to ${who}’s wallet from the float.`
                  : `${usd(payout.amount)} USDC was paid by hand.`}
            </BentoState>
            {payout.txHash ? (
               <a className="bento-link" href={txExplorerUrl(payout.txHash)} rel="noopener noreferrer" target="_blank">
                  See it on Base
               </a>
            ) : null}
         </div>
      );
   }
   if (payout?.needsPerson) {
      return (
         <div className="abroad-payout" data-state="needs_person" data-testid="order-payout">
            <MoneyNote tone="bad">
               We cannot tell whether {usd(payout.amount)} USDC reached {who}. Nothing more is sent for this order. Look at the float wallet
               on Basescan; the owner then closes it.
            </MoneyNote>
            <ByHand order={order} />
            {closeByHand}
            {said ? <p className="abroad-order-line">{said}</p> : null}
         </div>
      );
   }
   if (payout) {
      return (
         <div className="abroad-payout" data-state="waiting" data-testid="order-payout">
            <MoneyNote tone="warn">
               {payout.why
                  ? `${usd(payout.amount)} USDC for ${who} is waiting: ${floatWhy(payout.why)}. It is tried again every 5 minutes.`
                  : `Sending ${usd(payout.amount)} USDC to ${who} from the float…`}
            </MoneyNote>
            <button className="bento-btn" data-testid="order-payout-again" disabled={busy} onClick={() => void again()} type="button">
               {busy ? 'Trying…' : 'Try again now'}
            </button>
            {closeByHand}
            {said ? <p className="abroad-order-line">{said}</p> : null}
         </div>
      );
   }
   // No payout on file. With the float set up it is being made this second, or it was refused ("Pay from the float now" says why).
   return (
      <div className="abroad-payout" data-state="none" data-testid="order-payout">
         {order.float ? (
            <>
               <button
                  className="bento-btn"
                  data-kind="go"
                  data-testid="order-payout-again"
                  disabled={busy}
                  onClick={() => void again()}
                  type="button"
               >
                  {busy ? 'Sending…' : 'Pay from the float now'}
               </button>
               {said ? <p className="abroad-order-line">{said}</p> : null}
               <p className="bento-dim">Or by hand:</p>
            </>
         ) : null}
         <ByHand order={order} />
      </div>
   );
}

function OrderBox({ order, onChange, auto }: { order: TeamOrder; onChange: () => void; auto: boolean }) {
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [again, setAgain] = useState(false);
   const [anyway, setAnyway] = useState(false);
   const [byHand, setByHand] = useState(false);
   const [called, setCalled] = useState<boolean | null>(null);
   const move = async (to: 'told_seller' | 'arrived' | 'done' | 'cancelled' | 'problem', problem?: OrderProblem) => {
      setBusy(true);
      setError(null);
      try {
         await moveOrder(order.id, to, problem);
         onChange();
      } catch (err) {
         setError((err as Error).message);
      } finally {
         setBusy(false);
      }
   };
   const call = async () => {
      setBusy(true);
      setError(null);
      try {
         setCalled(await callBorrower(order.id));
      } catch (err) {
         setError((err as Error).message);
      } finally {
         setBusy(false);
      }
   };
   const amount = localMoney(Number(order.local_amount), order.fiat);
   const who = first(order.name);
   const ready = (order.readySeconds ?? 0) > 0;
   const picked = order.status === 'picked';
   // The box that needs the team now stands out: they are at their phone, the receipt is in, or something is wrong.
   const needsUs = (picked && ready) || order.status === 'sent' || order.status === 'problem';
   // The seller's account is on file: Buy in Binance is the whole step, unless the team wants to type the details.
   const byItself = picked && Boolean(order.onFile) && !byHand && !again;

   return (
      <li className="bento-box abroad-order" data-order={order.id} data-state={order.status} data-tone={needsUs ? 'butter' : 'white'}>
         <header>
            <h3>
               <PersonLink userId={order.user_id}>{order.name}</PersonLink>
            </h3>
            <span className="money-num">{amount}</span>
         </header>
         <p className="abroad-order-line">
            {order.seller}, {order.app || (order.pay_apps ?? []).join(' or ')}. Buy {Number(order.usdt)} USDT.
         </p>

         {picked && !ready && !anyway && !again ? (
            <>
               <p className="abroad-next" data-testid="order-waits-ready">
                  Waiting for {who} to tap “I’m ready now”. Do not buy yet: the seller’s clock starts when you buy.
               </p>
               {order.toldReady === false ? (
                  <MoneyNote testid="order-not-told" tone="warn">
                     The message did not reach {who} on Messenger. Tell them yourself: open the Moodeng app, tap Repay, tap “I’m ready now”.
                  </MoneyNote>
               ) : (
                  <p className="abroad-order-line">{who} got a message asking to open the app.</p>
               )}
               {/* Not a step: a quiet way to nudge them, for when a team member happens to be at Binance. */}
               <button className="bento-link" disabled={busy} onClick={() => void call()} type="button">
                  I’m at Binance now: ask {who} to come
               </button>
               {called === true ? (
                  <MoneyNote testid="order-called" tone="good">
                     Asked. You get a Telegram post the moment {who} taps “I’m ready now”.
                  </MoneyNote>
               ) : null}
               {called === false ? (
                  <MoneyNote testid="order-not-called" tone="warn">
                     The message did not reach {who} on Messenger. Tell them yourself.
                  </MoneyNote>
               ) : null}
               <button className="bento-link" onClick={() => setAnyway(true)} type="button">
                  {who} told me they are ready
               </button>
            </>
         ) : null}

         {(picked && (ready || anyway)) || again ? (
            <>
               <p className="abroad-next" data-testid={ready ? 'order-ready' : undefined}>
                  {again
                     ? `Give ${who} the details again`
                     : ready
                       ? byItself
                          ? `${who} is at their phone now (${clock(order.readySeconds ?? 0)} left). Tap Buy in Binance. That is all.`
                          : `${who} is at their phone now (${clock(order.readySeconds ?? 0)} left). Buy in Binance, ask the seller if a friend may pay, then add the details here.`
                       : byItself
                         ? 'Tap Buy in Binance. That is all.'
                         : 'Buy in Binance, ask the seller if a friend may pay, then add the details here.'}
               </p>
               <a className="bento-link" href={buyLink(order.adv_no)} rel="noreferrer" target="_blank">
                  <ExternalLink aria-hidden className="size-[18px]" strokeWidth={2.4} />
                  Open this seller in Binance
               </a>
               {byItself ? (
                  <>
                     {/* This seller released for a borrower's payment before: their account is on file. */}
                     <MoneyNote testid="order-on-file" tone="good">
                        This seller’s account is on file. {who}’s card opens by itself within a minute of your Buy: no screenshot, no
                        question to the seller.
                     </MoneyNote>
                     <button className="bento-link" onClick={() => setByHand(true)} type="button">
                        Add the details by hand instead
                     </button>
                  </>
               ) : (
                  <PayToForm
                     onSaved={() => {
                        setAgain(false);
                        onChange();
                     }}
                     order={order}
                  />
               )}
            </>
         ) : null}

         {order.status === 'open' && !again ? (
            <>
               <p className="abroad-next" data-testid="order-open">
                  {who} sees where to pay. {order.secondsLeft !== null ? `${clock(order.secondsLeft)} left.` : ''} Waiting for the receipt.
               </p>
               {order.from_file ? (
                  <>
                     <MoneyNote testid="order-from-file" tone="warn">
                        Opened by itself with the account on file, ending {accountEnd(order.pay_to_number)}. Look once at the Binance order:
                        the account there must end the same.
                     </MoneyNote>
                     <button className="bento-link" onClick={() => setAgain(true)} type="button">
                        The Binance order shows another account
                     </button>
                  </>
               ) : (
                  <p className="abroad-order-line">{who} got a message that the details are in the app. Never send them in a chat.</p>
               )}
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
                  {auto ? ' This box moves on by itself when Binance shows it.' : ''}
               </p>
               {order.receiptUrl ? (
                  <a className="abroad-receipt" href={order.receiptUrl} rel="noreferrer" target="_blank">
                     <img alt={`Receipt from ${order.name}`} src={order.receiptUrl} />
                  </a>
               ) : null}
               <div className="abroad-acts">
                  {/* With Binance linked nobody has to say so here: it is a way out for when Binance does not show it. */}
                  <button
                     className={auto ? 'bento-link' : 'bento-btn'}
                     data-kind={auto ? undefined : 'go'}
                     data-testid="order-tapped"
                     disabled={busy}
                     onClick={() => void move('told_seller')}
                     type="button"
                  >
                     {auto ? 'Binance does not show it? I tapped it' : 'I tapped it in Binance'}
                  </button>
                  <SomethingWrong busy={busy} onPick={(kind) => void move('problem', kind)} />
               </div>
            </>
         ) : null}

         {order.status === 'told_seller' ? (
            <>
               <p className="abroad-next">
                  Waiting for the seller to release the USDT in Binance.
                  {auto ? ` ${who}’s USDC goes out by itself the moment Binance shows the release.` : ''}
               </p>
               <div className="abroad-acts">
                  <button
                     className={auto ? 'bento-link' : 'bento-btn'}
                     data-kind={auto ? undefined : 'go'}
                     data-testid="order-arrived"
                     disabled={busy}
                     onClick={() => void move('arrived')}
                     type="button"
                  >
                     {auto ? 'Binance does not show it? The USDT arrived' : 'The USDT arrived'}
                  </button>
                  <SomethingWrong busy={busy} onPick={(kind) => void move('problem', kind)} />
               </div>
            </>
         ) : null}

         {order.status === 'problem' && !again ? (
            <>
               <p className="abroad-next" data-testid="order-problem">
                  {WRONG_SAYS[order.problem ?? 'seller_waits']}
               </p>
               {order.receiptUrl ? (
                  <a className="abroad-receipt" href={order.receiptUrl} rel="noreferrer" target="_blank">
                     <img alt={`Receipt from ${order.name}`} src={order.receiptUrl} />
                  </a>
               ) : null}
               <div className="abroad-acts">
                  <button className="bento-btn" data-kind="go" disabled={busy} onClick={() => void move('arrived')} type="button">
                     Solved: the USDT arrived
                  </button>
                  <button className="bento-btn" disabled={busy} onClick={() => void move('told_seller')} type="button">
                     Solved: I told the seller
                  </button>
                  <button className="bento-btn" disabled={busy} onClick={() => setAgain(true)} type="button">
                     Open their card again
                  </button>
               </div>
            </>
         ) : null}

         {order.status === 'arrived' ? (
            <>
               <Payout onChange={onChange} order={order} who={who} />
               <RefillNote order={order} />
               {order.closes === false ? (
                  <MoneyNote testid="order-no-auto" tone="warn">
                     This loan does not close by itself. After the USDC lands, {who} has to tap Repay; their card tells them so.
                  </MoneyNote>
               ) : (
                  <p className="bento-dim" data-testid="order-auto">
                     The loan closes by itself when the USDC lands, and this box with it.
                  </p>
               )}
            </>
         ) : null}

         {order.status === 'done' ? (
            <>
               <BentoState tone="good">Paid. The loan is closed.</BentoState>
               <RefillNote order={order} />
            </>
         ) : null}
         {order.status === 'cancelled' ? <BentoState tone="plain">Stopped.</BentoState> : null}

         {error ? <MoneyNote tone="bad">{error}</MoneyNote> : null}
         {['picked', 'open', 'sent', 'told_seller', 'problem', 'expired'].includes(order.status) ? (
            <button className="bento-link" data-tone="bad" disabled={busy} onClick={() => void move('cancelled')} type="button">
               Stop this order
            </button>
         ) : null}
      </li>
   );
}

/**
 * How the link to Binance stands. With the owner's read-only key the server sees by itself when an order is marked paid and
 * when the seller released, so two of the team's taps go away. The key can only read; the two taps inside Binance (Buy,
 * "Transferred, notify seller") stay a person's.
 */
function BinanceLine({ link }: { link: BinanceLink | null }) {
   if (!link) return null;
   if (link.linked && link.ok === false) {
      return (
         <MoneyNote testid="abroad-binance" tone="bad">
            Binance is linked but could not be read: {link.why ?? 'no answer'} Until it can, use the buttons in each box.
         </MoneyNote>
      );
   }
   if (link.linked) {
      return (
         <div className="abroad-binance">
            <p data-testid="abroad-binance">
               <BentoState tone="good">
                  Binance is linked: an order moves on by itself when you tap “Transferred” and when the seller releases.
               </BentoState>
            </p>
            <RefillKey move={link.move} />
         </div>
      );
   }
   return (
      <div className="abroad-binance" data-testid="abroad-binance">
         <MoneyNote tone="warn">
            Binance is not linked. Link it once and two steps run by themselves: “I tapped it in Binance” and “The USDT arrived”.
         </MoneyNote>
         <details className="money-code">
            <summary>How to link it (the owner, once)</summary>
            <ol className="abroad-steps">
               <li>
                  In Binance: Profile → API Management → Create API. Leave only <b>Enable Reading</b> ticked. Nothing else.
               </li>
               <li>
                  In Supabase: Edge Functions → Secrets. Add <b>BINANCE_READ_KEY</b> (the API key) and <b>BINANCE_READ_SECRET</b> (the
                  secret key).
               </li>
               <li>Come back here. This line turns green at the next order.</li>
            </ol>
            <p className="bento-dim">
               A reading key cannot buy, sell, confirm or withdraw. Buy and “Transferred” stay your taps in Binance.
            </p>
         </details>
         <RefillKey move={link.move} />
      </div>
   );
}

/**
 * The second key: with it the float refills itself after every payment (the USDT is swapped to USDC in Binance and the USDC
 * is withdrawn to the float wallet). Binance only lets such a key work from a fixed address, so the page shows ours.
 */
function RefillKey({ move }: { move?: { linked: boolean; address: string | null } }) {
   if (!move) return null;
   if (move.linked) {
      return (
         <p data-testid="abroad-refill-key">
            <BentoState tone="good">
               The float refills itself: after each payment the USDT is swapped and sent back to the float wallet.
            </BentoState>
         </p>
      );
   }
   return (
      <details className="money-code" data-testid="abroad-refill-key">
         <summary>Let the float refill itself (the owner, once)</summary>
         <ol className="abroad-steps">
            <li>
               In Binance: Security → turn on <b>Withdrawal Whitelist</b> and add the float wallet, coin USDC, network Base. Binance then
               sends nowhere else.
            </li>
            <li>
               In Binance: API Management → Create API (system generated). Under “Restrict access to trusted IPs only” type{' '}
               <b className="money-mono" data-testid="abroad-server-address">
                  {move.address ?? 'our server’s address (reload this page to see it)'}
               </b>
               .
            </li>
            <li>
               Tick <b>Enable Reading</b>, <b>Enable Spot &amp; Margin Trading</b> and <b>Enable Withdrawals</b>. Nothing else.
            </li>
            <li>
               In Supabase: Edge Functions → Secrets. Add <b>BINANCE_MOVE_KEY</b> and <b>BINANCE_MOVE_SECRET</b>.
            </li>
         </ol>
         <p className="bento-dim">
            The key works from our server only. Each refill is one payment’s own USDT, at most $120, and $300 in 24 hours. Until this is
            set, you swap and withdraw in Binance by hand.
         </p>
      </details>
   );
}

/** `version` changes when the page made a new order, so the list reads again. */
export default function PayAbroadOrders({ version }: { version: number }) {
   const [orders, setOrders] = useState<TeamOrder[] | null>(null);
   const [binance, setBinance] = useState<BinanceLink | null>(null);
   const [error, setError] = useState<string | null>(null);
   const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

   const load = useCallback(async () => {
      try {
         const next = await loadTeam();
         setOrders(next.orders);
         setBinance(next.binance);
         setError(null);
         return next.orders;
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
         // With nothing running, every 30: an order now starts by itself when a borrower asks, and it should show up here.
         if (!stopped) timer.current = setTimeout(() => void tick(), next?.some((o) => LIVE.includes(o.status)) ? 8000 : 30_000);
      };
      void tick();
      return () => {
         stopped = true;
         if (timer.current) clearTimeout(timer.current);
      };
   }, [load, version]);

   if (error && !orders) return <MoneyNote tone="bad">{error}</MoneyNote>;
   const auto = Boolean(binance?.linked && binance.ok !== false);
   if (!orders?.length) return <BinanceLine link={binance} />;
   return (
      <section className="money-section" data-testid="abroad-orders">
         <header>
            <h2>
               Orders
               <span
                  className="money-count"
                  data-tone={
                     orders.some((o) => o.status === 'sent' || o.status === 'problem' || (o.readySeconds ?? 0) > 0) ? 'warn' : undefined
                  }
               >
                  {orders.filter((o) => LIVE.includes(o.status)).length}
               </span>
            </h2>
         </header>
         <ul className="abroad-orders">
            {orders.map((o) => (
               <OrderBox auto={auto} key={o.id} onChange={() => void load()} order={o} />
            ))}
         </ul>
         <BinanceLine link={binance} />
      </section>
   );
}
