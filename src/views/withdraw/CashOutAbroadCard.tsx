// "To your bank account or GCash": our own cash-out, first on the Withdraw screen and the recommended one wherever it is
// offered (the owner, 2027-01-02). It began as the way for people abroad; at home in the Philippines it pays pesos.
//
// They choose an amount and the app or bank they use, and give the name and number of THEIR account. Their USDC goes to
// Moodeng first; then someone pays their account in local money; they tap "I got it" with a screenshot. The card is one
// component that fills itself from the server at every step (supabase/functions/_shared/payAbroadCashOut.ts, cashCard), so
// closing the app in the middle loses nothing.
//
// The send itself is the Withdraw page's own `send()` (face gate, sponsored send, recordWithdrawal), to the wallet the
// server names, for exactly the amount asked. Nothing is shown from Binance: no buyer, no order.
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';

import { Banknote, ChevronRight, ImageUp } from 'lucide-react';

import { GCashTile } from '@/components/brand/ProviderLogos';
import {
   ASK_WHY,
   askCashOut,
   type CashCard,
   cashNumberProblem,
   loadCashCard,
   paidByPhone,
   readableNumber,
   reportSent,
   sameNumber,
   sendProof
} from '@/lib/payAbroadCashOut';
import { payAppLogo, payAppName } from '@/lib/payAppNames';
import { GoldButton } from '@/views/indonesia/walt/waltUi';

type Props = {
   isPreview: boolean;
   spendable: number | null;
   send: (
      toAddress: string,
      amount: string,
      exchange: string,
      onSubmitted?: () => void
   ) => Promise<{ hash: string; confirmed: boolean } | null>;
   /** A card to show as it is, with no server behind it (tests, pictures). */
   preview?: CashCard;
   /** Tells the list whether this way is there, so only ONE way carries "Recommended". */
   onShown?: (shown: CashShown) => void;
};

/** asking = not known yet (nobody is called recommended); open = on the screen; none = not offered to this person now. */
export type CashShown = 'asking' | 'open' | 'none';

/** What they get, in the name: never the program's own word for it. GCash only where somebody pays into GCash. */
export const cashTitle = (fiat: string, apps: { app: string }[]): string =>
   fiat !== 'PHP'
      ? 'To your bank account or e-wallet'
      : apps.some((a) => payAppName(a.app) === 'GCash')
        ? 'To your bank account or GCash'
        : 'To your bank account';

const POLL_MS = 8000;
// Approved in the wallet for this cash-out, and Base has not shown it to the server yet. It survives a reload, so the
// same cash-out is never paid twice from a second tap (the same guard as the Maya cash-out).
const SUBMITTED_KEY = 'moodeng:cash-abroad-submitted';
const readSubmitted = (): string | null => {
   try {
      return window.localStorage.getItem(SUBMITTED_KEY);
   } catch {
      return null;
   }
};
const writeSubmitted = (id: string | null) => {
   try {
      if (id) window.localStorage.setItem(SUBMITTED_KEY, id);
      else window.localStorage.removeItem(SUBMITTED_KEY);
   } catch {
      // storage blocked: the in-memory state still guards this visit
   }
};
const SIGN: Record<string, string> = {
   MOP: 'MOP$',
   HKD: 'HK$',
   PHP: '₱',
   SGD: 'S$',
   AED: 'AED',
   SAR: 'SAR',
   QAR: 'QAR',
   KWD: 'KWD',
   MYR: 'RM',
   JPY: '¥'
};
const sign = (fiat: string) => SIGN[fiat] ?? fiat;
const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (n: number) => `$${n.toFixed(2)}`;

const BOX = 'rounded-[18px] border-2 border-[var(--border-card)] bg-[var(--surface)] p-[16px] text-left text-[var(--ink)]';
const FIELD =
   'mt-[6px] min-h-[52px] w-full rounded-[14px] border-2 border-[var(--border-2)] bg-[var(--surface-1)] px-[14px] text-[18px] font-semibold text-[var(--ink)] outline-none focus:border-[var(--primary)]';
const INK_BUTTON =
   'flex min-h-[52px] w-full items-center justify-center gap-[8px] rounded-[36px] bg-[var(--ink)] px-[16px] text-[16px] font-bold text-[var(--surface)] disabled:opacity-60';

/** Local money, big: the number they care about. The sign and the digits never go to the translator. */
function Local({ fiat, amount }: { fiat: string; amount: number | null }) {
   if (amount === null) return null;
   return (
      <p className="mt-[2px] text-[28px] font-extrabold leading-tight tabular-nums" data-i18n-skip="">
         {sign(fiat)} {money(amount)}
      </p>
   );
}

function Problem({ children }: { children: string }) {
   return (
      <p
         className="mt-[10px] rounded-[12px] bg-[#fdecea] p-[10px] text-[15px] font-bold text-[#9b1c1c] dark:bg-[#3a1620] dark:text-[#ffc9c9]"
         role="alert"
      >
         {children}
      </p>
   );
}

/** The last button says where the money goes, in their own app's name. The coin is never named: the app sends the right one. */
function SendTo({ app }: { app: string }) {
   if (/^bank transfer$/i.test(app.trim())) return <span>Send to my bank account</span>;
   return (
      <span>
         <span>Send to my</span> <span data-i18n-skip="">{payAppName(app)}</span>
      </span>
   );
}

/** "I got it": their own screenshot of the money in their account. Not the gold button: nothing is paid by this tap. */
function GotIt({ id, onDone }: { id: string; onDone: () => void }) {
   const fileRef = useRef<HTMLInputElement | null>(null);
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState<string | null>(null);
   const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      setBusy(true);
      setProblem(null);
      const got = await sendProof(id, file);
      setBusy(false);
      if (got === 'ok') onDone();
      else
         setProblem(
            got === 'too_big'
               ? 'That picture is too big. Take a screenshot instead of a photo.'
               : got === 'wrong_type'
                 ? 'Please add a picture: a screenshot of the money in your account.'
                 : 'That did not go through. Check your connection and try again.'
         );
   };
   return (
      <>
         <input accept="image/*" hidden onChange={(e) => void onFile(e)} ref={fileRef} type="file" />
         <button
            className={`${INK_BUTTON} mt-[14px]`}
            data-testid="cash-abroad-got"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            type="button"
         >
            <ImageUp aria-hidden className="size-[20px]" strokeWidth={2.4} />
            {busy ? 'Sending your screenshot…' : 'I got it: add a screenshot'}
         </button>
         {problem ? <Problem>{problem}</Problem> : null}
      </>
   );
}

/** The offer and the form: how much, which app, and THEIR account. */
function Ask({
   card,
   spendable,
   onAsked
}: {
   card: Extract<CashCard, { state: 'offer' }>;
   spendable: number | null;
   onAsked: (next: CashCard) => void;
}) {
   const [open, setOpen] = useState(false);
   const [amount, setAmount] = useState(String(card.usd));
   const [app, setApp] = useState(card.apps[0]?.app ?? '');
   const [name, setName] = useState('');
   const [number, setNumber] = useState('');
   /** The same number once more, like a password: one wrong digit is money sent to a stranger. */
   const [again, setAgain] = useState('');
   const [pasted, setPasted] = useState(false);
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState<string | null>(null);

   const chosen = card.apps.find((a) => a.app === app) ?? card.apps[0];
   const typed = Number(amount);
   // The offer was worked out for `card.usd` dollars: another amount gets the same price, as an estimate.
   const share = Number.isFinite(typed) && typed > 0 && card.usd > 0 ? typed / card.usd : 0;
   const most = Math.min(100, spendable ?? card.balance, card.balance);
   const least = card.least ?? 5;
   const pesos = card.fiat === 'PHP';
   const byPhone = paidByPhone(card.fiat, app);
   const title = cashTitle(card.fiat, card.apps);
   const numberLabel = !pesos
      ? 'Number of your account'
      : !byPhone
        ? 'Bank account number'
        : payAppName(app) === 'GCash'
          ? 'Your GCash number'
          : 'Mobile number of that account';

   if (!open) {
      return (
         <button
            className="relative w-full rounded-[18px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            data-testid="cash-abroad-offer"
            onClick={() => setOpen(true)}
            type="button"
         >
            <span className="absolute -top-[11px] left-[14px] z-10 rounded-full bg-[var(--primary)] px-[9px] py-[4px] text-[12px] font-bold leading-none text-white">
               Recommended
            </span>
            <div
               className="flex items-center gap-[14px] rounded-[18px] border-2 border-[var(--primary)] bg-[var(--surface)] p-[14px] pt-[16px]"
               style={{ boxShadow: '0px 1px 3px rgba(27,28,29,0.05)' }}
            >
               <span className="flex size-[46px] shrink-0 items-center justify-center rounded-[12px] bg-[var(--surface-2)] text-[var(--primary)]">
                  <Banknote aria-hidden className="size-[26px]" strokeWidth={2.2} />
               </span>
               <span className="min-w-0 flex-1">
                  <span className="block text-[17px] leading-[21px] text-[var(--ink)]" style={{ fontWeight: 650 }}>
                     {title}
                  </span>
                  <span className="mt-[3px] block text-[14px] leading-[18px] text-[var(--text-muted)]">
                     {pesos ? 'Pesos straight to your account. No other app needed.' : 'Paid straight to your account where you are'}
                  </span>
                  <span className="mt-[3px] block text-[15px] font-bold leading-[19px] text-[var(--ink)]">
                     <span>For your</span>{' '}
                     <span className="tabular-nums" data-i18n-skip="">
                        {usd(card.usd)}
                     </span>{' '}
                     <span>you get about</span>{' '}
                     <span className="tabular-nums" data-i18n-skip="">
                        {sign(card.fiat)} {money(card.apps[0].local)}
                     </span>
                  </span>
               </span>
               <ChevronRight aria-hidden className="size-[20px] shrink-0 text-[var(--text-faint)]" />
            </div>
         </button>
      );
   }

   const wrongNumber = number.trim() ? cashNumberProblem(card.fiat, app, number) : null;
   const same = sameNumber(card.fiat, number, again);
   // Said while they type only when the second one is as long as the first, so nobody is corrected halfway.
   const differs = !same && again.replace(/\D/g, '').length >= Math.max(4, number.replace(/\D/g, '').length);
   const checked = same && !wrongNumber && name.trim().length > 1;

   const submit = async () => {
      // A wrong number here is money sent to a stranger: said before anything is asked, and checked again by the server.
      const wrong = cashNumberProblem(card.fiat, app, number);
      if (wrong) {
         setProblem(ASK_WHY[wrong]);
         return;
      }
      if (!same) return;
      setBusy(true);
      setProblem(null);
      const got = await askCashOut({ usd: amount.trim(), app, name, number }, least);
      setBusy(false);
      if ('card' in got) onAsked(got.card);
      else setProblem(got.error);
   };

   return (
      <section className={BOX} data-state="form" data-testid="cash-abroad-card">
         <h2 className="text-[20px] font-extrabold">{title}</h2>
         <p className="mt-[6px] text-[15px] leading-[21px]">
            {pesos
               ? 'We turn your money into pesos and send the pesos to your account.'
               : 'We turn it into the money of the country you are in and send it to your account.'}
         </p>

         <label className="mt-[14px] block text-[15px] font-bold" htmlFor="cash-abroad-amount">
            How much? (in dollars)
         </label>
         <input
            autoComplete="off"
            className={FIELD}
            data-testid="cash-abroad-amount"
            id="cash-abroad-amount"
            inputMode="decimal"
            onChange={(e) => setAmount(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''))}
            value={amount}
         />
         <p className="mt-[4px] text-[14px] text-[var(--text-muted)]">
            <span>{least === 5 ? 'The least is $5.' : `The least is $${least}.`}</span> <span>The most you can cash out now:</span>{' '}
            <span data-i18n-skip="">{usd(Math.max(least, most))}</span>
         </p>

         <p className="mt-[14px] text-[15px] font-bold">Where do you want to be paid?</p>
         <div className="mt-[6px] grid gap-[8px]" role="radiogroup">
            {card.apps.map((a) => {
               return (
                  <button
                     aria-checked={a.app === app}
                     className={`flex min-h-[52px] items-center gap-[10px] rounded-[14px] border-2 px-[14px] text-left text-[17px] font-bold ${
                        a.app === app ? 'border-[var(--primary)] bg-[var(--surface-2)]' : 'border-[var(--border-2)] bg-[var(--surface-1)]'
                     }`}
                     data-app={a.app}
                     key={a.app}
                     onClick={() => {
                        // Another app is another account: its number is typed new.
                        if (a.app !== app) {
                           setNumber('');
                           setAgain('');
                        }
                        setApp(a.app);
                        setProblem(null);
                     }}
                     role="radio"
                     type="button"
                  >
                     {payAppLogo(a.app) === 'gcash' ? <GCashTile className="size-[28px] shrink-0" /> : null}
                     <span data-i18n-skip="">{payAppName(a.app)}</span>
                  </button>
               );
            })}
         </div>

         <p className="mt-[14px] text-[15px] font-bold">
            {pesos ? (
               <>
                  <span>Your account at</span> <span data-i18n-skip="">{payAppName(app)}</span>
               </>
            ) : (
               'Your account there'
            )}
         </p>
         <p className="text-[14px] text-[var(--text-muted)]">This is where your money is sent. Check it twice.</p>
         <input
            aria-label="Name on your account"
            autoComplete="name"
            className={FIELD}
            data-testid="cash-abroad-name"
            onChange={(e) => setName(e.target.value)}
            placeholder="Name on your account"
            value={name}
         />
         <input
            aria-label={numberLabel}
            autoComplete="off"
            className={FIELD}
            data-testid="cash-abroad-number"
            inputMode={pesos ? 'numeric' : 'text'}
            onBlur={() => setProblem(wrongNumber ? ASK_WHY[wrongNumber] : null)}
            onChange={(e) => {
               setNumber(e.target.value);
               setProblem(null);
            }}
            placeholder={numberLabel}
            value={number}
         />
         <input
            aria-invalid={differs || undefined}
            aria-label="Type the number again"
            autoComplete="off"
            className={`${FIELD} ${differs ? 'border-[#c0392b] focus:border-[#c0392b]' : ''}`}
            data-testid="cash-abroad-number-again"
            inputMode={pesos ? 'numeric' : 'text'}
            onChange={(e) => {
               setAgain(e.target.value);
               setPasted(false);
            }}
            onPaste={(e) => {
               // A copy of the first box would copy its mistake.
               e.preventDefault();
               setPasted(true);
            }}
            placeholder="Type the number again"
            value={again}
         />
         {differs ? <Problem>The two numbers are not the same. Check them with your own app.</Problem> : null}
         {pasted ? (
            <p className="mt-[8px] text-[15px] font-semibold" role="status">
               Please type it here, do not paste. This catches mistakes.
            </p>
         ) : null}

         {chosen && share > 0 ? (
            <div className="mt-[16px] rounded-[14px] bg-[var(--surface-2)] p-[12px]" data-testid="cash-abroad-estimate">
               <p className="text-[15px] text-[var(--text-muted)]">You get about</p>
               <Local amount={Math.round(chosen.local * share * 100) / 100} fiat={card.fiat} />
               <p className="mt-[6px] text-[14px]">
                  <span>The money changer’s price takes about</span>{' '}
                  <span data-i18n-skip="">{usd(Math.round(chosen.extraUsd * share * 100) / 100)}</span>
               </p>
               <p className="text-[14px] font-bold">As always, Moodeng’s fees are 0.</p>
            </div>
         ) : null}

         <p className="mt-[12px] text-[14px] leading-[20px] text-[var(--text-muted)]">
            A person on our team does this by hand. At night it can take until morning.
         </p>
         {checked ? (
            <div className="mt-[14px] rounded-[14px] border-2 border-[var(--primary)] p-[12px]" data-testid="cash-abroad-readback">
               <p className="text-[15px] font-bold">Your money goes here. Is it right?</p>
               <p className="mt-[4px] text-[16px]" data-i18n-skip="">
                  {payAppName(app)}
               </p>
               <p className="text-[22px] font-extrabold leading-tight tabular-nums [overflow-wrap:anywhere]" data-i18n-skip="">
                  {readableNumber(card.fiat, app, number)}
               </p>
               <p className="text-[16px] font-semibold [overflow-wrap:anywhere]" data-i18n-skip="">
                  {name.trim()}
               </p>
               <p className="mt-[6px] text-[14px] leading-[20px] text-[var(--text-muted)]">
                  Money sent to a wrong number may not come back.
               </p>
            </div>
         ) : null}
         {problem ? <Problem>{problem}</Problem> : null}
         <button
            className={`${INK_BUTTON} mt-[14px]`}
            data-testid="cash-abroad-continue"
            disabled={busy || !checked || !(share > 0)}
            onClick={() => void submit()}
            type="button"
         >
            {busy ? 'One moment…' : checked ? 'Yes, this is my account' : 'Continue'}
         </button>
      </section>
   );
}

export default function CashOutAbroadCard({ isPreview, spendable, send, preview, onShown }: Props) {
   const [card, setCard] = useState<CashCard | null>(preview ?? null);
   const [asked, setAsked] = useState(Boolean(preview) || isPreview);
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState<string | null>(null);
   /** Sent from the wallet, and Base has not shown it to us yet: the server keeps looking, the card waits. */
   const [sentUnseen, setSentUnseen] = useState(false);
   const submitted = useRef(false);
   const askId = card?.state === 'send' ? card.id : null;
   useEffect(() => {
      // Back on the screen after a reload: was this very cash-out already paid from the wallet?
      if (askId && readSubmitted() === askId) setSentUnseen(true);
      // Past "send": the server has it, the note is no longer needed.
      if (card && card.state !== 'send' && card.state !== 'none' && card.state !== 'offer') writeSubmitted(null);
   }, [askId, card]);

   const load = useCallback(async () => {
      if (preview || isPreview) return;
      const next = await loadCashCard();
      if (next) setCard(next);
      setAsked(true);
   }, [preview, isPreview]);

   useEffect(() => {
      void load();
   }, [load]);

   const live = card !== null && card.state !== 'none' && card.state !== 'offer' && card.state !== 'done' && card.state !== 'given_back';
   useEffect(() => {
      if (!live || preview) return;
      const timer = setInterval(() => void load(), POLL_MS);
      return () => clearInterval(timer);
   }, [live, load, preview]);

   const shown: CashShown = card && card.state !== 'none' ? 'open' : asked ? 'none' : 'asking';
   useEffect(() => onShown?.(shown), [onShown, shown]);

   // The price is read from the market and takes a moment: hold its place, so the list does not jump under a finger.
   if (shown === 'asking' && (spendable === null || spendable >= 5))
      return (
         <div
            aria-live="polite"
            className="flex min-h-[98px] items-center rounded-[18px] border-2 border-[var(--border-card)] bg-[var(--surface-1)] px-[16px] text-[15px] font-semibold text-[var(--text-muted)]"
            data-testid="cash-abroad-asking"
         >
            Checking today’s price…
         </div>
      );
   if (!card || card.state === 'none') return null;

   if (card.state === 'offer') return <Ask card={card} onAsked={setCard} spendable={spendable} />;

   if (card.state === 'send') {
      const start = async () => {
         setBusy(true);
         setProblem(null);
         submitted.current = false;
         let sent: { hash: string } | null = null;
         try {
            sent = await send(card.floatWallet, card.usd.toFixed(2), 'Cash out abroad', () => {
               submitted.current = true;
               if (!isPreview) writeSubmitted(card.id);
            });
         } catch (err) {
            console.error('[cash out abroad] send failed', err);
         }
         if (!sent) {
            setBusy(false);
            // Approved in the wallet but no answer came back: it may be on its way. The server looks on Base itself.
            if (submitted.current) setSentUnseen(true);
            else setProblem('Not sent. Your money is safe: nothing left your wallet.');
            return;
         }
         const got = await reportSent(card.id, sent.hash);
         setBusy(false);
         if (got === 'bad') setProblem('We could not match that payment. Please message us: your money is safe.');
         else if (got === 'later') setSentUnseen(true);
         await load();
      };
      return (
         <section aria-live="polite" className={BOX} data-state="send" data-testid="cash-abroad-card">
            <h2 className="text-[20px] font-extrabold">{sentUnseen ? 'We are checking your payment' : 'Is this right?'}</h2>
            {sentUnseen ? (
               <p className="mt-[8px] text-[16px]">This takes a minute. Keep this page open. Do not send again.</p>
            ) : (
               <>
                  <p className="mt-[8px] text-[16px]">
                     {card.fiat === 'PHP'
                        ? 'Your money goes to Moodeng first. Then the pesos are sent to your account.'
                        : 'Your money goes to Moodeng first. Then it is sent to your account.'}
                  </p>
                  <p className="mt-[12px] text-[15px] text-[var(--text-muted)]">You send</p>
                  <p className="text-[24px] font-extrabold leading-tight tabular-nums" data-i18n-skip="">
                     {usd(card.usd)}
                  </p>
                  <p className="mt-[10px] text-[15px] text-[var(--text-muted)]">
                     <span>You get about, paid to your</span> <span data-i18n-skip="">{payAppName(card.app)}</span>
                  </p>
                  <Local amount={card.local} fiat={card.fiat} />
                  {problem ? <Problem>{problem}</Problem> : null}
                  <div className="mt-[14px]" data-testid="cash-abroad-send">
                     <GoldButton busy={busy} onClick={() => void start()}>
                        <SendTo app={card.app} />
                     </GoldButton>
                  </div>
                  <p className="mt-[8px] text-[14px] text-[var(--text-muted)]">
                     <span>Minutes left to send:</span> <span data-i18n-skip="">{card.minutes}</span>
                  </p>
               </>
            )}
         </section>
      );
   }

   if (card.state === 'waiting') {
      return (
         <section aria-live="polite" className={BOX} data-state="waiting" data-testid="cash-abroad-card">
            <h2 className="text-[20px] font-extrabold">We are finding someone to pay you</h2>
            <p className="mt-[8px] text-[16px]">
               We have your money. A person on our team does this by hand, so at night it can take until morning.
            </p>
            <p className="mt-[12px] text-[15px] text-[var(--text-muted)]">
               <span>You get about, paid to your</span> <span data-i18n-skip="">{payAppName(card.app)}</span>
            </p>
            <Local amount={card.local} fiat={card.fiat} />
         </section>
      );
   }

   if (card.state === 'paying') {
      return (
         <section aria-live="polite" className={BOX} data-state="paying" data-testid="cash-abroad-card">
            <h2 className="text-[20px] font-extrabold">{card.paid ? 'Your money was sent' : 'Your money is on its way'}</h2>
            <p className="mt-[10px] text-[15px] text-[var(--text-muted)]">
               <span>Look for it in your</span> <span data-i18n-skip="">{payAppName(card.app)}</span>
            </p>
            <Local amount={card.local} fiat={card.fiat} />
            <p className="mt-[10px] text-[16px] font-bold">When you see it there, tap “I got it”.</p>
            <p className="text-[15px] text-[var(--text-muted)]">Tap only when the money is really in your account.</p>
            <GotIt id={card.id} onDone={() => void load()} />
         </section>
      );
   }

   if (card.state === 'checking') {
      return (
         <section aria-live="polite" className={BOX} data-state="checking" data-testid="cash-abroad-card">
            <h2 className="text-[20px] font-extrabold">Thank you. We are closing your cash-out</h2>
            <p className="mt-[8px] text-[16px]">You do not need to do anything more.</p>
         </section>
      );
   }

   if (card.state === 'done') {
      return (
         <section className={BOX} data-state="done" data-testid="cash-abroad-card">
            <h2 className="text-[20px] font-extrabold">You got your money</h2>
            <Local amount={card.local} fiat={card.fiat} />
         </section>
      );
   }

   if (card.state === 'given_back') {
      return (
         <section className={BOX} data-state="given_back" data-testid="cash-abroad-card">
            <h2 className="text-[20px] font-extrabold">Your money is back in your wallet</h2>
            <p className="mt-[8px] text-[16px]">We could not pay you this time, so we sent it back.</p>
         </section>
      );
   }

   // problem
   return (
      <section aria-live="polite" className={BOX} data-kind={card.kind} data-state="problem" data-testid="cash-abroad-card">
         <h2 className="text-[20px] font-extrabold">We are checking your cash-out</h2>
         <p className="mt-[8px] text-[16px]">
            {card.kind === 'released_early'
               ? 'Did the money reach your account? If it did, tap “I got it”. If not, please message us.'
               : card.kind === 'amount'
                 ? 'The amount that was paid is not the amount of your cash-out. Please message us with a screenshot.'
                 : 'A person on our team is looking at it. Your money is safe, and you do not need to do anything.'}
         </p>
         {card.canConfirm ? <GotIt id={card.id} onDone={() => void load()} /> : null}
      </section>
   );
}
