'use client';

import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';

import { Copy, ExternalLink } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';

import { BentoState } from '@/app/admin/bento/Bento';
import { BentoChips, BentoFold, BentoPageHead } from '@/app/admin/bento/BentoPage';
import '@/app/admin/bento/payAbroad.css';
import { MoneyNote, MoneyWait, whenWords } from '@/app/admin/moneyLook';
import PayAbroadCashOuts from '@/app/admin/PayAbroadCashOuts';
import PayAbroadFloat from '@/app/admin/PayAbroadFloat';
import PayAbroadOrders from '@/app/admin/PayAbroadOrders';
import PersonLink from '@/app/admin/trail/PersonLink';
import {
   type Choice,
   countryName,
   loadPeopleAbroad,
   loadSellers,
   localMoney,
   messageFor,
   moneyName,
   percent,
   type PersonAbroad,
   type Sellers,
   type Side,
   startOrder,
   usd
} from '@/lib/payAbroad';

import { realCost } from '../../../supabase/functions/_shared/payAbroad';

// Admin → All tools → Repay from abroad (George, 2027-01-01). Some borrowers work abroad and cannot repay the usual way: no
// GCash, no PDAX, only the money of the country they are in. The team buys the USDT for them on Binance P2P and they pay the
// seller from their own account. Working that out by hand in a chat takes an evening: which seller takes their payment
// app, how much local money exactly, what it costs them on top of the lender's fee. This page does that part. It buys nothing: it
// shows the seller and a link, and the team member taps Buy in their own Binance.
//
// Sellers whose own terms say the payer must be the buyer are kept out of the top: they write "no coins, no refund".

const DIRECTIONS = [
   { id: 'pay_in', label: 'They repay us' },
   { id: 'cash_out', label: 'They cash out' }
] as const;
const CURRENCIES = [
   'MOP',
   'HKD',
   'AED',
   'SAR',
   'QAR',
   'KWD',
   'BHD',
   'OMR',
   'SGD',
   'MYR',
   'TWD',
   'JPY',
   'KRW',
   'THB',
   'CNY',
   'ILS',
   'EUR',
   'GBP',
   'CAD',
   'AUD',
   'NZD',
   'USD'
];

const bangkokToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const record = (c: Choice) => `${c.monthOrders.toLocaleString('en-US')} orders in 30 days, ${Math.round(c.finishRate * 100)}% finished`;
const firstName = (p: PersonAbroad | null) => p?.name.trim().split(/\s+/)[0] || 'the borrower';

async function copyText(text: string): Promise<boolean> {
   try {
      await navigator.clipboard.writeText(text);
      return true;
   } catch {
      return false;
   }
}

function CopyButton({ text, children, testid }: { text: string; children: string; testid?: string }) {
   const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
   return (
      <button
         className="bento-btn"
         data-testid={testid}
         onClick={() => void copyText(text).then((ok) => setState(ok ? 'done' : 'failed'))}
         type="button"
      >
         <Copy aria-hidden className="size-[20px]" strokeWidth={2.4} />
         {state === 'done' ? 'Copied' : state === 'failed' ? 'Copy did not work: select it by hand' : children}
      </button>
   );
}

function SellerRow({ choice, fiat, side, showTerms }: { choice: Choice; fiat: string; side: Side; showTerms: boolean }) {
   return (
      <li className="money-row abroad-row" data-seller={choice.advNo} data-tone={showTerms ? 'quiet' : undefined}>
         <div className="money-row-who">
            <h3>{choice.seller}</h3>
            <p>
               {choice.apps.join(', ')}. {choice.payMinutes ?? 15} minutes to pay. {record(choice)}.
            </p>
         </div>
         <div className="money-row-amount">
            <span className="money-num">{localMoney(choice.local, fiat)}</span>
            <small>
               {usd(choice.extraUsd)} {side === 'pay_in' ? 'over' : 'under'} the market rate
            </small>
         </div>
         {showTerms ? (
            <p className="abroad-terms">
               <BentoState tone="warn">Their terms say the payer must be the buyer</BentoState>
               {choice.terms ? <> “{choice.terms.replace(/\s+/g, ' ').slice(0, 220)}”</> : ' Their terms could not be read.'}
            </p>
         ) : (
            <div className="money-row-more">
               <a className="bento-link" href={choice.link} rel="noreferrer" target="_blank">
                  <ExternalLink aria-hidden className="size-[18px]" strokeWidth={2.4} />
                  Open in Binance
               </a>
            </div>
         )}
      </li>
   );
}

export default function PayAbroadSection() {
   const [params] = useSearchParams();
   const cashId = params.get('cash');
   const [people, setPeople] = useState<PersonAbroad[] | null>(null);
   const [peopleError, setPeopleError] = useState<string | null>(null);
   const [loadingPeople, setLoadingPeople] = useState(false);
   const [person, setPerson] = useState<PersonAbroad | null>(null);
   const [fiat, setFiat] = useState('MOP');
   const [amount, setAmount] = useState('');
   const [side, setSide] = useState<Side>('pay_in');
   const [sellers, setSellers] = useState<Sellers | null>(null);
   const [finding, setFinding] = useState(false);
   const [findError, setFindError] = useState<string | null>(null);
   const [ordersVersion, setOrdersVersion] = useState(0);
   const [starting, setStarting] = useState(false);
   const [startError, setStartError] = useState<string | null>(null);

   const load = useCallback(async () => {
      setPeopleError(null);
      setLoadingPeople(true);
      try {
         setPeople(await loadPeopleAbroad());
      } catch (err) {
         setPeopleError((err as Error)?.message || 'The list could not be read. Try again.');
      } finally {
         setLoadingPeople(false);
      }
   }, []);

   useEffect(() => {
      void load();
   }, [load]);

   const find = useCallback(async (nextFiat: string, owedUsd: number, nextSide: Side) => {
      setFindError(null);
      setSellers(null);
      setFinding(true);
      try {
         setSellers(await loadSellers(nextFiat.trim().toUpperCase(), owedUsd, nextSide));
      } catch (err) {
         setFindError((err as Error)?.message || 'The sellers could not be read. Try again.');
      } finally {
         setFinding(false);
      }
   }, []);

   // The seller is saved as this person's order: from here the Orders box on top carries it, and their app shows a card.
   const start = async (p: PersonAbroad, orderFiat: string, advNo: string) => {
      setStarting(true);
      setStartError(null);
      try {
         await startOrder(p.loanId, orderFiat, advNo);
         setOrdersVersion((v) => v + 1);
         window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
         setStartError((err as Error)?.message || 'The order could not be saved. Try again.');
      } finally {
         setStarting(false);
      }
   };

   const pick = (p: PersonAbroad) => {
      setPerson(p);
      setFiat(p.currency);
      setAmount(p.owedUsd.toFixed(2));
      setSide('pay_in');
      void find(p.currency, p.owedUsd, 'pay_in');
   };

   const submit = (event: FormEvent) => {
      event.preventDefault();
      // Typed by hand: it is only that person's order while the currency and amount are still theirs.
      if (
         person &&
         (person.currency !== fiat.trim().toUpperCase() || person.owedUsd.toFixed(2) !== Number(amount).toFixed(2) || side !== 'pay_in')
      )
         setPerson(null);
      void find(fiat, Number(amount), side);
   };

   // The sellers the team may use, cheapest first; for a person who asked with one payment app, the sellers that take it first.
   const wantedApp = person?.asked?.app ?? null;
   const may = useMemo(() => {
      const list = (sellers?.choices ?? []).filter((c) => c.rule === 'silent');
      return wantedApp ? [...list.filter((c) => c.apps.includes(wantedApp)), ...list.filter((c) => !c.apps.includes(wantedApp))] : list;
   }, [sellers, wantedApp]);
   const refuse = useMemo(() => (sellers?.choices ?? []).filter((c) => c.rule === 'refuses'), [sellers]);
   const best = may[0] ?? null;
   const cost =
      best && person && sellers && sellers.side === 'pay_in' ? realCost(person.loanUsd, person.owedUsd, sellers.usdt, best) : null;
   const today = bangkokToday();
   const trail = { label: 'Repay and cash out', ids: (people ?? []).map((p) => p.userId) };
   const payingIn = (sellers?.side ?? side) === 'pay_in';

   const asked = people?.filter((p) => p.asked) ?? null;
   const others = people?.filter((p) => !p.asked) ?? null;
   const personRow = (p: PersonAbroad) => (
      <li className="money-row abroad-row" data-open={person?.loanId === p.loanId ? '' : undefined} data-person={p.userId} key={p.loanId}>
         <div className="money-row-who">
            <h3>
               <PersonLink trail={trail} userId={p.userId}>
                  {p.name}
               </PersonLink>
            </h3>
            <p>
               {countryName(p.country)}, has {moneyName(p.currency)}.{p.facebookName ? ` Facebook: ${p.facebookName}.` : ''}
            </p>
            {p.asked ? (
               <BentoState className="abroad-asked" tone="warn">
                  Asked to pay with {p.asked.app}
               </BentoState>
            ) : null}
         </div>
         <div className="money-row-amount">
            <span className="money-num">{usd(p.owedUsd)}</span>
            {p.dueDate ? <small>Due {whenWords(p.dueDate, today)}</small> : null}
         </div>
         <div className="money-row-more">
            <button className="bento-btn" data-kind="ink" disabled={finding} onClick={() => pick(p)} type="button">
               Find a seller for {firstName(p)}
            </button>
         </div>
      </li>
   );

   // From the button in a Telegram post: this one cash-out and nothing else, so nobody has to look for it in a long page.
   if (cashId)
      return (
         <section className="bento money" data-testid="pay-abroad-one">
            <BentoPageHead tab="pay-abroad" title="Cash-out" />
            <PayAbroadCashOuts only={cashId} />
            <Link className="bento-link" to="/admin/pay-abroad">
               See all cash-outs and repayments
            </Link>
         </section>
      );

   return (
      <section className="bento money" data-testid="pay-abroad">
         <BentoPageHead
            help={
               <>
                  <p>
                     For borrowers who work abroad and have no GCash or PDAX, only the money of the country they are in. You buy the USDT
                     for them on Binance P2P, they pay the seller from their own account, and the USDC goes on to their Moodeng wallet.
                  </p>
                  <p className="mt-2">
                     This page finds the seller, works out the exact amount and what it costs. It buys nothing: the Buy tap is yours, in
                     your own Binance. Sellers whose terms say the payer must be the buyer are kept apart, because they keep the money and
                     give no coins.
                  </p>
               </>
            }
            loading={loadingPeople}
            onRefresh={() => void load()}
            tab="pay-abroad"
            title="Repay and cash out"
         />

         {/* Who asked to cash out comes first: their money is with us already (George, 2027-01-02). */}
         <PayAbroadCashOuts />
         <PayAbroadOrders version={ordersVersion} />
         <PayAbroadFloat />

         {/* Only people who ASKED to pay this way (George, 2027-01-02: "this is a list of just loans, it's kind of pointless").
             Their order starts by itself, so somebody is here only when no seller could be found for them. */}
         <section className="money-section" data-testid="abroad-people">
            <header>
               <h2>
                  Asked to pay this way
                  {asked ? (
                     <span className="money-count" data-tone={asked.length ? 'warn' : undefined}>
                        {asked.length}
                     </span>
                  ) : null}
               </h2>
            </header>
            {peopleError ? <MoneyNote tone="bad">{peopleError}</MoneyNote> : null}
            {!people ? (
               peopleError ? null : (
                  <MoneyWait>Reading who asked</MoneyWait>
               )
            ) : asked?.length ? (
               <>
                  <p className="money-words">No seller was free for them when they asked. Find one here.</p>
                  <ul className="money-rows">{asked.map(personRow)}</ul>
               </>
            ) : (
               <p className="money-words" data-testid="abroad-nobody">
                  Nobody is waiting. When someone asks, you get a Telegram post and their order starts by itself.
               </p>
            )}
            {others?.length ? (
               <details className="money-code" data-testid="abroad-others">
                  <summary>Someone told you in a chat instead? Start it for them ({others.length})</summary>
                  <ul className="money-rows">{others.map(personRow)}</ul>
               </details>
            ) : null}
         </section>

         <section className="money-section">
            <header>
               <h2>Any currency, any amount</h2>
            </header>
            <BentoChips chips={DIRECTIONS} label="Which way the money goes" onPick={(id) => setSide(id)} picked={side} />
            <form className="abroad-form" onSubmit={submit}>
               <label>
                  Their currency
                  <input
                     autoCapitalize="characters"
                     className="bento-field"
                     list="abroad-currencies"
                     maxLength={3}
                     onChange={(e) => setFiat(e.target.value.toUpperCase())}
                     required
                     value={fiat}
                  />
                  <datalist id="abroad-currencies">
                     {CURRENCIES.map((code) => (
                        <option key={code} value={code}>
                           {moneyName(code)}
                        </option>
                     ))}
                  </datalist>
               </label>
               <label>
                  {side === 'pay_in' ? 'Dollars that must reach their wallet' : 'USDT they sell'}
                  <input
                     className="bento-field"
                     inputMode="decimal"
                     max={2000}
                     min={1}
                     onChange={(e) => setAmount(e.target.value)}
                     placeholder="38.50"
                     required
                     step="0.01"
                     type="number"
                     value={amount}
                  />
               </label>
               <button className="bento-btn" data-kind="ink" disabled={finding} type="submit">
                  {finding ? 'Reading Binance…' : 'Find sellers'}
               </button>
            </form>
         </section>

         {findError ? <MoneyNote tone="bad">{findError}</MoneyNote> : null}
         {finding ? <MoneyWait>Reading the sellers and their terms on Binance</MoneyWait> : null}

         {sellers && !finding ? (
            <>
               {best ? (
                  <div className="bento-tray money-top abroad-top" data-slim="" data-testid="abroad-best">
                     <div className="bento-box abroad-pick" data-tone="nori">
                        <div>
                           <p className="abroad-pick-label">
                              {payingIn
                                 ? `${person ? firstName(person) : 'The borrower'} sends`
                                 : `${person ? firstName(person) : 'The borrower'} gets`}
                           </p>
                           <span className="money-num" data-testid="abroad-local">
                              {localMoney(best.local, sellers.fiat)}
                           </span>
                           <p className="abroad-pick-seller">
                              {best.seller} <span>by {best.apps.join(' or ')}</span>
                           </p>
                        </div>
                        <div className="abroad-do">
                           {/* With a borrower picked, the first step is theirs: the card asks if they are at their phone. Buying comes after. */}
                           {payingIn && person ? (
                              <button
                                 className="bento-btn"
                                 data-kind="go"
                                 data-testid="abroad-start"
                                 disabled={starting}
                                 onClick={() => void start(person, sellers.fiat, best.advNo)}
                                 type="button"
                              >
                                 {starting ? 'Saving…' : `Use this seller for ${firstName(person)}`}
                              </button>
                           ) : null}
                           <a
                              className="bento-btn"
                              data-kind={payingIn && person ? undefined : 'go'}
                              data-testid="abroad-open"
                              href={best.link}
                              rel="noreferrer"
                              target="_blank"
                           >
                              <ExternalLink aria-hidden className="size-[22px]" strokeWidth={2.6} />
                              {payingIn && person ? 'Look at this seller in Binance' : 'Open this seller in Binance'}
                           </a>
                           {startError ? <MoneyNote tone="bad">{startError}</MoneyNote> : null}
                           {payingIn ? (
                              <CopyButton testid="abroad-copy" text={messageFor(person, best, sellers.fiat, cost)}>
                                 {`Copy the message for ${firstName(person)}`}
                              </CopyButton>
                           ) : null}
                        </div>
                     </div>
                     <div className="bento-box" data-tone="white">
                        <dl className="abroad-facts">
                           <div>
                              <dt>{payingIn ? 'You buy in Binance' : 'You sell in Binance'}</dt>
                              <dd data-testid="abroad-usdt">{Math.round(sellers.usdt * 100) / 100} USDT</dd>
                           </div>
                           <div>
                              <dt>Seller’s price</dt>
                              <dd>
                                 {best.price} {moneyName(sellers.fiat)} for 1 USDT
                              </dd>
                           </div>
                           <div>
                              {/* George, 2027-01-01: nobody gets "the bank rate". This is the market's middle rate, a yardstick only; what matters is
                                  the comparison with GCrypto and PDAX, which have no public price (not built yet). */}
                              <dt>Market rate today</dt>
                              <dd>{sellers.bankRate.toFixed(3)}</dd>
                           </div>
                           <div>
                              <dt>{payingIn ? 'Seller takes over the market rate' : 'Seller pays under the market rate'}</dt>
                              <dd>
                                 {usd(best.extraUsd)} ({percent(best.extraShare)})
                              </dd>
                           </div>
                           <div>
                              <dt>Time to pay</dt>
                              <dd>{best.payMinutes ?? 15} minutes</dd>
                           </div>
                           <div>
                              <dt>Seller’s record</dt>
                              <dd>{record(best)}</dd>
                           </div>
                           {cost && person ? (
                              <>
                                 <div data-sum="">
                                    <dt>Lender’s fee on the {usd(person.loanUsd)} loan</dt>
                                    <dd>
                                       {usd(cost.lenderFeeUsd)} ({percent(cost.lenderShare)})
                                    </dd>
                                 </div>
                                 <div>
                                    <dt>The seller’s rate</dt>
                                    <dd>{usd(cost.sellerUsd)}</dd>
                                 </div>
                                 {cost.sendFeeUsd > 0 ? (
                                    <div>
                                       <dt>Binance’s sending fee</dt>
                                       <dd>{usd(cost.sendFeeUsd)}</dd>
                                    </div>
                                 ) : null}
                                 <div>
                                    <dt>The loan really costs {firstName(person)}</dt>
                                    <dd data-testid="abroad-real">
                                       {usd(cost.totalUsd)} ({percent(cost.share)})
                                    </dd>
                                 </div>
                                 {cost.keptUsd > 0 ? (
                                    <div>
                                       <dt>Spare, stays in their wallet</dt>
                                       <dd>{usd(cost.keptUsd)}</dd>
                                    </div>
                                 ) : null}
                              </>
                           ) : null}
                        </dl>
                     </div>
                  </div>
               ) : (
                  <MoneyNote testid="abroad-none" tone="warn">
                     {sellers.choices.length === 0
                        ? `No seller on Binance takes an order of this size in ${moneyName(sellers.fiat)} right now (${sellers.listed} offers read).`
                        : `All ${refuse.length} sellers that fit write that the payer must be the buyer. Paying them from the borrower’s account risks the money. Try again later, or another amount.`}
                  </MoneyNote>
               )}

               {best && payingIn ? (
                  <section className="money-section">
                     <header>
                        <h2>Then, in this order</h2>
                     </header>
                     <ol className="abroad-steps">
                        <li>
                           Tap <b>Use this seller for {firstName(person)}</b>.{' '}
                           {firstName(person) === 'the borrower' ? 'They get' : `${firstName(person)} gets`} a message and a card in the app
                           that asks: are you at your phone?
                        </li>
                        <li>
                           Wait for the post <b>“Ready to pay from abroad”</b> in the team chat. Only then, in Binance, type{' '}
                           <b>{localMoney(best.local, sellers.fiat)}</b> and tap Buy. The seller’s clock starts when you buy.
                        </li>
                        <li>
                           In the order chat, ask the seller: may a friend pay from their own account? Go on only after a yes. On a no,
                           cancel the order.
                        </li>
                        <li>
                           Add the screenshot of the order to the box under “Orders running”. The seller’s name and number then show in{' '}
                           {firstName(person) === 'the borrower' ? 'their' : `${firstName(person)}’s`} app.{' '}
                           <b>Never send them in a chat.</b>
                        </li>
                        <li>
                           {firstName(person) === 'the borrower' ? 'They send' : `${firstName(person)} sends`} exactly{' '}
                           <b>{localMoney(best.local, sellers.fiat)}</b> and adds the receipt in the app. With the receipt in hand, tap
                           “Transferred, notify seller” in Binance.
                        </li>
                        <li>
                           When the USDT is in your Binance, tap <b>The USDT arrived</b> in the order’s box. With the float set up, their
                           USDC goes to their Moodeng wallet by itself. Without it, the box shows how to send it from Binance. The loan
                           takes <b>{person ? usd(person.owedUsd) : 'what is owed'}</b>, and the few cents left stay theirs.
                        </li>
                     </ol>
                     {person ? (
                        person.closes === false ? (
                           <MoneyNote testid="abroad-no-auto" tone="warn">
                              This loan does not close by itself. After the USDC lands, {firstName(person)} has to tap Repay in the app. The
                              card tells them so.
                           </MoneyNote>
                        ) : (
                           <MoneyNote testid="abroad-auto" tone="good">
                              This loan closes by itself when the USDC lands. {firstName(person)} has nothing more to tap.
                           </MoneyNote>
                        )
                     ) : null}
                     {person?.wallet ? (
                        <p className="abroad-wallet">
                           <span className="money-mono" data-testid="abroad-wallet">
                              {person.wallet}
                           </span>
                           <CopyButton text={person.wallet}>Copy the wallet</CopyButton>
                        </p>
                     ) : null}
                  </section>
               ) : null}

               {may.length > 1 ? (
                  <section className="money-section" data-testid="abroad-more">
                     <header>
                        <h2>
                           Other sellers you can use
                           <span className="money-count">{may.length - 1}</span>
                        </h2>
                     </header>
                     <ul className="money-rows">
                        {may.slice(1).map((c) => (
                           <SellerRow choice={c} fiat={sellers.fiat} key={c.advNo} showTerms={false} side={sellers.side} />
                        ))}
                     </ul>
                  </section>
               ) : null}

               {refuse.length ? (
                  <BentoFold art="no" hint="Their own terms say the payer must be the buyer" title={`${refuse.length} sellers left out`}>
                     <ul className="money-rows" data-testid="abroad-refuse">
                        {refuse.map((c) => (
                           <SellerRow choice={c} fiat={sellers.fiat} key={c.advNo} showTerms side={sellers.side} />
                        ))}
                     </ul>
                  </BentoFold>
               ) : null}
            </>
         ) : null}
      </section>
   );
}
