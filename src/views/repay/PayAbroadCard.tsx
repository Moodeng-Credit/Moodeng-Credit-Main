import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';

import { Check, Clock, Copy, MessageCircle } from 'lucide-react';

import { GCashTile } from '@/components/brand/ProviderLogos';

import { askToPay, type Card, type CardLook, loadMyCard, sayReady, sendReceipt } from '@/lib/payAbroadCard';
import { payAppLogo, payAppName } from '@/lib/payAppNames';
import { signOf } from '@/lib/payCurrency';
import { openSupportChat } from '@/lib/support/liveChat';

// Repay → "Send your payment": the card of a borrower abroad who pays a money changer in the money of the country they
// are in, for an order the team opened for them. It is made once and fills itself from that order: the exact amount, who
// to send it to, the minutes left, every cost with whose it is, and one button for the receipt. No order = nothing here.
//
// Few words a step, one gold button (George). The fee on the loan is the LENDER's: Moodeng takes none, and the card says so.
// The static sentences are in src/i18n/coverage/byScreen/fil/repay.ts; amounts and names stand in their own elements so the
// sentences around them stay the same for everyone.

const POLL_MS = 5000;
/** The sign in front of an amount. Pesos have none in payCurrency (there, no currency means pesos), so they get theirs here. */
const moneySign = (fiat: string) => (fiat === 'PHP' ? '₱' : signOf(fiat));
const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (n: number) => `$${n.toFixed(2)}`;
const clock = (seconds: number) => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, '0')}`;

const PROBLEM: Record<string, string> = {
   too_big: 'That file is too big. Send a screenshot of the receipt.',
   wrong_type: 'Send a photo or screenshot of the receipt.',
   time_up: 'The time ran out. Do not send money now. Message us and we set it up again.',
   failed: 'That did not go through. Check your connection and try again.'
};

function CopyButton({ value, label }: { value: string; label: string }) {
   const [done, setDone] = useState(false);
   return (
      <button
         aria-label={label}
         className="grid size-11 shrink-0 place-items-center rounded-[12px] border border-[#f0e6c8] bg-[#fffaf0] text-[#6b4a00] dark:border-[#3a2f4d] dark:bg-[#221b2e] dark:text-[#ffd98a]"
         onClick={() =>
            void navigator.clipboard.writeText(value).then(
               () => {
                  setDone(true);
                  setTimeout(() => setDone(false), 2000);
               },
               () => undefined
            )
         }
         type="button"
      >
         {done ? <Check aria-hidden className="size-5" /> : <Copy aria-hidden className="size-5" />}
      </button>
   );
}

function CostLine({ label, whose, amount }: { label: string; whose?: string; amount: number }) {
   return (
      <div className="flex items-baseline justify-between gap-3 py-[3px]">
         <span>
            {label}
            {whose ? <span className="text-[#7a6a52] dark:text-[#b8aac9]"> {whose}</span> : null}
         </span>
         <span className="tabular-nums" data-i18n-skip="">
            {usd(amount)}
         </span>
      </div>
   );
}

const BOX =
   'rounded-[22px] border border-[#f0e6c8] bg-white p-5 text-[#2b2116] shadow-[0_2px_0_#f0e6c8] dark:border-[#3a2f4d] dark:bg-[#1a1524] dark:text-[#f5efe3] dark:shadow-none';

/**
 * The picture of this card, in the look of the app's other card pictures: Moodeng holds out her notes and the coins fly
 * into a purse with a tick on its tag. Shown while that is what is happening (sending, and on its way), never before money
 * is handed over. `small` keeps it low on the step with the amount, so the amount stays near the top of the screen. The band
 * behind it has the picture's own cream, so the picture has no edge.
 */
function Scene({ small = false }: { small?: boolean }) {
   return (
      <div className="mb-4 overflow-hidden rounded-[16px] bg-[#fdf7eb]" data-testid="pay-abroad-scene">
         <img
            alt=""
            className={small ? 'mx-auto h-[124px] w-auto' : 'h-auto w-full'}
            decoding="async"
            height={540}
            src="/pay-abroad/sending.webp"
            width={960}
         />
      </div>
   );
}

/**
 * The scam guard, on every step where a name and number are shown or about to be: "send money to this number" in a chat is
 * exactly what a scammer writes, so the details live in the app only, and the card says so in plain words.
 */
function OnlyHere() {
   return (
      <p className="mt-3 text-[15px]" data-testid="pay-abroad-only-here">
         The name and number to send to show only here, in the app. We never send them in a chat.
      </p>
   );
}

/**
 * The ready check. The money changer gives only a few minutes from the moment we buy, so we buy only when the borrower is
 * at their phone and says so. A dark button, not the gold one: nothing is paid by this tap.
 */
type Hours = { open: boolean; from: number; to: number; time: string };

/**
 * When this way works, in the time of the place the money is used in (the owner, 2027-01-02: "hours matter, most only work
 * during the daytime in their local time"). Nothing for a currency with no hours kept.
 */
function HoursLine({ hours }: { hours: Hours | null | undefined }) {
   if (!hours) return null;
   return (
      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[15px] text-[#7a6a52] dark:text-[#b8aac9]" data-testid="pay-abroad-hours">
         <Clock aria-hidden className="size-[18px] shrink-0" strokeWidth={2.4} />
         <span>Open every day from 9 in the morning to 9 at night.</span>
         <span data-i18n-skip="">({hours.time} time)</span>
      </p>
   );
}

/** Night where the money is used: nobody is there to take it, so there is no button, only when to come back. */
function ClosedNow() {
   return (
      <p
         className="mt-4 rounded-[12px] bg-[#fff3d1] p-3 text-[16px] font-bold text-[#5c4300] dark:bg-[#33290f] dark:text-[#ffe9a8]"
         data-testid="pay-abroad-closed"
         role="status"
      >
         It is night there now. Come back after 9 in the morning.
      </p>
   );
}

/** What their first message says by itself, where Messenger lets us write it for them. */
const HI = 'Hi Moodeng! I am here and ready to pay my loan.';
const HI_KEY = 'moodeng.cash.hi.';
const saidHi = (id: string) => {
   try {
      return window.sessionStorage.getItem(HI_KEY + id) === '1';
   } catch {
      return false;
   }
};
const keepHi = (id: string) => {
   try {
      window.sessionStorage.setItem(HI_KEY + id, '1');
   } catch {
      // Storage blocked: they may have to tap it once more.
   }
};

/** The chat on our Facebook page, small: for a question while they wait or pay. */
function TalkToUs() {
   return (
      <button
         className="mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[14px] text-[16px] font-bold text-[#0a5fd1] underline underline-offset-4 dark:text-[#8ab8ff]"
         data-testid="pay-abroad-talk"
         onClick={() => openSupportChat(HI)}
         type="button"
      >
         <MessageCircle aria-hidden="true" className="size-5 shrink-0" />
         Talk to us on Messenger
      </button>
   );
}

function ReadyCheck({ card, onReady }: { card: Extract<Card, { state: 'ready_check' }>; onReady: () => void }) {
   // First hi on our Facebook page, then "ready" (George, 2027-01-02: "make them tap moodeng facebook page too so we can
   // confirm we are here"): the team buys only when somebody is there to answer.
   const [hi, setHi] = useState(() => saidHi(card.id));
   const sayHi = () => {
      openSupportChat(HI);
      keepHi(card.id);
      setHi(true);
   };
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const ready = async () => {
      setBusy(true);
      setFailed(false);
      const ok = await sayReady(card.id);
      setBusy(false);
      if (ok) onReady();
      else setFailed(true);
   };
   return (
      <section className={BOX} data-state="ready_check" data-testid="pay-abroad-card">
         <h2 className="text-[20px] font-extrabold">Ready to send your payment?</h2>
         <p className="mt-3 text-[15px] text-[#7a6a52] dark:text-[#b8aac9]">You will send</p>
         <p className="text-[30px] font-extrabold leading-tight tabular-nums" data-i18n-skip="">
            {moneySign(card.fiat)} {money(card.local)}
         </p>
         <p className="mt-3 text-[16px]">
            <span>After your tap you have about</span>{' '}
            <span className="font-extrabold" data-i18n-skip="">
               {card.minutes}
            </span>{' '}
            <span>minutes to send it.</span>
         </p>
         <p className="mt-2 text-[16px] font-bold">Tap only when you are at your phone and can send right away.</p>
         <HoursLine hours={card.hours} />
         {failed ? (
            <p
               className="mt-3 rounded-[12px] bg-[#ffe9e9] p-3 text-[15px] font-bold text-[#8a1010] dark:bg-[#3a1620] dark:text-[#ffc9c9]"
               role="alert"
            >
               That did not go through. Check your connection and try again.
            </p>
         ) : null}
         {card.hours?.open === false ? (
            <ClosedNow />
         ) : (
            <>
               <p className="mt-5 text-[17px] font-extrabold">1. Say hi on our Facebook page</p>
               <p className="mt-1 text-[16px]">So we know you are here. We stay with you in that chat while you pay.</p>
               <button
                  className={`mt-3 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-[16px] px-4 text-[18px] font-extrabold ${
                     hi
                        ? 'border-2 border-[#bfe5cb] bg-[#eefaf1] text-[#13703a] dark:border-[#1f4a30] dark:bg-[#12301e] dark:text-[#8fe3a8]'
                        : 'bg-[#0a66e0] text-white'
                  }`}
                  data-testid="pay-abroad-hi"
                  onClick={sayHi}
                  type="button"
               >
                  {hi ? (
                     <Check aria-hidden="true" className="size-5 shrink-0" strokeWidth={3} />
                  ) : (
                     <MessageCircle aria-hidden="true" className="size-5 shrink-0" />
                  )}
                  <span>{hi ? 'Messenger opened' : 'Open Messenger'}</span>
               </button>
               <p className="mt-5 text-[17px] font-extrabold">2. Come back here and tap ready</p>
               <button
                  className="mt-3 min-h-[56px] w-full rounded-[16px] bg-[#2b2116] px-4 text-[18px] font-extrabold text-white disabled:opacity-40 dark:bg-[#ffd98a] dark:text-[#2b2116]"
                  data-testid="pay-abroad-ready"
                  disabled={busy || !hi}
                  onClick={() => void ready()}
                  type="button"
               >
                  {busy ? 'One moment…' : 'I’m ready now'}
               </button>
            </>
         )}
         <OnlyHere />
      </section>
   );
}

/**
 * Before there is an order: a borrower whose sign-ins are in another country is offered that country's money, with the
 * payment apps somebody would take it by today (George, 2027-01-01: pesos first, "the second choice is the currency of
 * the country that they live in"). They pick their app and ask; the team sets it up. Not a gold button: nothing is paid
 * by this tap.
 */
function Offer({ card, onAsked }: { card: Extract<Card, { state: 'offer' }>; onAsked: () => void }) {
   const [app, setApp] = useState(card.apps[0]?.app ?? '');
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const picked = card.apps.find((a) => a.app === app) ?? card.apps[0];
   if (!picked) return null;
   const ask = async () => {
      setBusy(true);
      setFailed(false);
      const ok = await askToPay(picked.app);
      setBusy(false);
      if (ok) onAsked();
      else setFailed(true);
   };
   return (
      <section className={BOX} data-state="offer" data-testid="pay-abroad-card">
         <h2 className="text-[20px] font-extrabold">Pay with the money you have here</h2>
         {/* Which money, by its full name: a three-letter code is not a thing people pay with. */}
         {card.money ? (
            <p className="mt-2 text-[17px]" data-testid="pay-abroad-money">
               <span>You pay in</span>{' '}
               <span className="font-extrabold" data-i18n-skip="">
                  {card.money}
               </span>
            </p>
         ) : null}
         <p className="mt-2 text-[16px]">Send it from an app you already use. A money changer takes it, and your loan is repaid.</p>
         <HoursLine hours={card.hours} />
         <p className="mt-4 text-[16px] font-extrabold">Which app would you send it with?</p>
         <div className="mt-2 grid gap-2" role="radiogroup">
            {card.apps.map((a) => {
               const on = a.app === picked.app;
               return (
                  <button
                     aria-checked={on}
                     className={`flex min-h-[56px] items-center justify-between gap-3 rounded-[14px] border-2 px-4 text-left text-[17px] ${
                        on
                           ? 'border-[#2b2116] bg-[#fffaf0] font-extrabold dark:border-[#ffd98a] dark:bg-[#221b2e]'
                           : 'border-[#f0e6c8] bg-white dark:border-[#3a2f4d] dark:bg-[#1a1524]'
                     }`}
                     data-app={a.app}
                     key={a.app}
                     onClick={() => setApp(a.app)}
                     role="radio"
                     type="button"
                  >
                     <span className="flex min-w-0 items-center gap-2" data-i18n-skip="">
                        {payAppLogo(a.app) === 'gcash' ? <GCashTile className="size-7 shrink-0" /> : null}
                        <span className="min-w-0">{payAppName(a.app)}</span>
                     </span>
                     <span className="shrink-0 tabular-nums" data-i18n-skip="">
                        {moneySign(card.fiat)} {money(a.local)}
                     </span>
                  </button>
               );
            })}
         </div>
         <p className="mt-2 text-[14px] text-[#7a6a52] dark:text-[#b8aac9]">
            The amount is for today. You see the exact one before you send.
         </p>
         {failed ? (
            <p
               className="mt-3 rounded-[12px] bg-[#ffe9e9] p-3 text-[15px] font-bold text-[#8a1010] dark:bg-[#3a1620] dark:text-[#ffc9c9]"
               role="alert"
            >
               That did not go through. Check your connection and try again.
            </p>
         ) : null}
         {card.hours?.open === false ? (
            <ClosedNow />
         ) : (
            <button
               className="mt-4 min-h-[56px] w-full rounded-[16px] bg-[#2b2116] px-4 text-[18px] font-extrabold text-white disabled:opacity-60 dark:bg-[#ffd98a] dark:text-[#2b2116]"
               data-testid="pay-abroad-ask"
               disabled={busy}
               onClick={() => void ask()}
               type="button"
            >
               {busy ? 'Asking…' : 'Ask to pay this way'}
            </button>
         )}
      </section>
   );
}

export default function PayAbroadCard({ preview, onLook }: { preview?: Card; onLook?: (look: CardLook) => void }) {
   const [card, setCard] = useState<Card | null>(preview ?? null);
   const [left, setLeft] = useState<number | null>(null);
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState<string | null>(null);
   const fileRef = useRef<HTMLInputElement>(null);
   const asked = useRef(false);
   const onLookRef = useRef(onLook);
   onLookRef.current = onLook;

   const load = useCallback(async () => {
      if (preview) return;
      const next = await loadMyCard();
      if (next) setCard(next.card);
      // Could not ask: the page shows the other ways, as if there was no card.
      if (next || !asked.current)
         onLookRef.current?.(next ? { state: next.card.state, cashOnly: next.cashOnly } : { state: 'none', cashOnly: false });
      if (next) asked.current = true;
   }, [preview]);
   useEffect(() => {
      if (preview) onLookRef.current?.({ state: preview.state, cashOnly: true });
   }, [preview]);

   // Ask once; keep asking only while there is an order that can still change.
   // Not while it is only an offer: nothing changes there by itself, and every ask reads Binance's list.
   const live = card !== null && card.state !== 'none' && card.state !== 'done' && card.state !== 'offer';
   useEffect(() => {
      void load();
   }, [load]);
   useEffect(() => {
      if (!live || preview) return;
      const timer = setInterval(() => void load(), POLL_MS);
      return () => clearInterval(timer);
   }, [live, load, preview]);

   // The clock counts down here between two asks. From the SECONDS the server gave, not from its time of day: a phone whose
   // own clock is a few minutes off would otherwise show the wrong time left, or "the time ran out" while it still runs.
   const payBy = card?.state === 'pay' ? card.payBy : null;
   const secondsGiven = card?.state === 'pay' ? card.secondsLeft : null;
   useEffect(() => {
      if (payBy === null || secondsGiven === null) return setLeft(null);
      const endsAt = Date.now() + secondsGiven * 1000;
      const tick = () => setLeft(Math.floor((endsAt - Date.now()) / 1000));
      tick();
      const timer = setInterval(tick, 1000);
      return () => clearInterval(timer);
   }, [payBy, secondsGiven]);

   const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      // Also after the clock ran out: the money may already be with the money changer.
      const again = card?.state === 'problem' && card.kind === 'receipt';
      if (!file || (card?.state !== 'pay' && card?.state !== 'time_up' && !again)) return;
      setBusy(true);
      setProblem(null);
      const result = await sendReceipt(card.id, file);
      setBusy(false);
      if (result === 'ok') void load();
      else setProblem(PROBLEM[result]);
   };

   if (!card || card.state === 'none') return null;

   if (card.state === 'offer') return <Offer card={card} onAsked={() => void load()} />;

   if (card.state === 'asked') {
      return (
         <section aria-live="polite" className={BOX} data-state="asked" data-testid="pay-abroad-card">
            <h2 className="text-[20px] font-extrabold">We are setting up your payment</h2>
            <p className="mt-3 text-[15px] text-[#7a6a52] dark:text-[#b8aac9]">You asked to pay with</p>
            <p className="text-[24px] font-extrabold leading-tight" data-i18n-skip="" data-testid="pay-abroad-asked">
               {payAppName(card.app)}
               {card.local !== null ? ` · ${moneySign(card.fiat)} ${money(card.local)}` : ''}
            </p>
            <p className="mt-3 text-[16px]">Keep this page open. In a few minutes it shows who to send your money to.</p>
            <p className="mt-2 text-[16px]">Our team sets it up by hand. At night it can take until the morning.</p>
            <p className="mt-2 text-[16px] font-bold">Do not send anything yet.</p>
            <TalkToUs />
         </section>
      );
   }

   if (card.state === 'ready_check') return <ReadyCheck card={card} onReady={() => void load()} />;

   if (card.state === 'getting_ready') {
      return (
         <section aria-live="polite" className={BOX} data-state="getting_ready" data-testid="pay-abroad-card">
            <h2 className="text-[20px] font-extrabold">We are setting up your payment</h2>
            <p className="mt-2 text-[16px]">Keep this page open. In a few minutes it shows who to send your money to.</p>
            <p className="mt-3 text-[15px] text-[#7a6a52] dark:text-[#b8aac9]">You will send</p>
            <p className="text-[30px] font-extrabold leading-tight tabular-nums" data-i18n-skip="">
               {moneySign(card.fiat)} {money(card.local)}
            </p>
            <p className="mt-2 text-[16px] font-bold">Do not send anything yet.</p>
            <OnlyHere />
            <TalkToUs />
         </section>
      );
   }

   if (card.state === 'problem') {
      const receipt = card.kind === 'receipt';
      return (
         <section aria-live="polite" className={BOX} data-kind={card.kind} data-state="problem" data-testid="pay-abroad-card">
            <h2 className="text-[20px] font-extrabold">We are checking your payment</h2>
            <p className="mt-2 text-[16px]">
               {card.kind === 'amount'
                  ? 'The amount that arrived is not the amount of your payment. Please message us with your receipt.'
                  : receipt
                    ? 'We could not read your receipt. Please add a clearer picture of it.'
                    : 'The money changer has not confirmed your payment yet. We are on it, and you do not need to do anything.'}
            </p>
            <p className="mt-2 text-[16px] font-bold">Do not pay again.</p>
            {problem ? (
               <p
                  className="mt-3 rounded-[12px] bg-[#ffe9e9] p-3 text-[15px] font-bold text-[#8a1010] dark:bg-[#3a1620] dark:text-[#ffc9c9]"
                  role="alert"
               >
                  {problem}
               </p>
            ) : null}
            {receipt ? (
               <>
                  <input accept="image/*,application/pdf" hidden onChange={(e) => void onFile(e)} ref={fileRef} type="file" />
                  <button
                     className="mt-4 min-h-[56px] w-full rounded-[16px] bg-[#ffd23f] px-4 text-[18px] font-extrabold text-[#3a2a00] shadow-[0_4px_0_#c08a00] disabled:opacity-60"
                     data-testid="pay-abroad-clearer"
                     disabled={busy}
                     onClick={() => fileRef.current?.click()}
                     type="button"
                  >
                     {busy ? 'Sending your receipt…' : 'Add a clearer receipt'}
                  </button>
               </>
            ) : null}
         </section>
      );
   }

   if (card.state === 'time_up' || (card.state === 'pay' && left !== null && left <= 0)) {
      return (
         <section aria-live="polite" className={BOX} data-state="time_up" data-testid="pay-abroad-card">
            <h2 className="text-[20px] font-extrabold">The time ran out</h2>
            <p className="mt-2 text-[16px]">Do not send money now. Message us and we set it up again.</p>
            {problem ? (
               <p
                  className="mt-3 rounded-[12px] bg-[#ffe9e9] p-3 text-[15px] font-bold text-[#8a1010] dark:bg-[#3a1620] dark:text-[#ffc9c9]"
                  role="alert"
               >
                  {problem}
               </p>
            ) : null}
            <input accept="image/*,application/pdf" hidden onChange={(e) => void onFile(e)} ref={fileRef} type="file" />
            <button
               className="mt-4 min-h-[52px] w-full rounded-[16px] border-2 border-[#f0e6c8] bg-white px-4 text-[17px] font-extrabold text-[#3a2a00] disabled:opacity-60 dark:border-[#3a2f4d] dark:bg-[#221b2e] dark:text-[#f5efe3]"
               data-testid="pay-abroad-late"
               disabled={busy}
               onClick={() => fileRef.current?.click()}
               type="button"
            >
               {busy ? 'Sending your receipt…' : 'I already sent it. Add my receipt'}
            </button>
            <TalkToUs />
         </section>
      );
   }

   if (card.state === 'checking') {
      return (
         <section aria-live="polite" className={BOX} data-state="checking" data-testid="pay-abroad-card">
            <Scene />
            <h2 className="text-[20px] font-extrabold">We got your receipt</h2>
            <p className="mt-2 text-[16px]">Your money is on its way to your loan. This can take up to an hour.</p>
            {card.needsTap ? (
               <p className="mt-2 text-[16px]" data-testid="pay-abroad-needs-tap">
                  When it arrives, come back here and tap Repay to close your loan.
               </p>
            ) : null}
            <p className="mt-2 text-[16px] font-bold">Do not pay again.</p>
         </section>
      );
   }

   if (card.state === 'done') {
      return (
         <section aria-live="polite" className={BOX} data-state="done" data-testid="pay-abroad-card">
            <h2 className="text-[20px] font-extrabold">Your loan is paid</h2>
            <p className="mt-2 text-[16px]">Thank you. Your payment arrived.</p>
         </section>
      );
   }

   const sign = moneySign(card.fiat);
   const amount = money(card.local);
   const seconds = left ?? card.secondsLeft;
   return (
      <section className={BOX} data-state="pay" data-testid="pay-abroad-card">
         <Scene small />
         <h2 className="text-[20px] font-extrabold">Send your payment</h2>

         <p className="mt-3 text-[15px] text-[#7a6a52] dark:text-[#b8aac9]">Send exactly</p>
         <div className="flex items-center justify-between gap-2">
            <span className="text-[36px] font-extrabold leading-tight tabular-nums" data-i18n-skip="" data-testid="pay-abroad-amount">
               {sign} {amount}
            </span>
            <CopyButton label="Copy the amount" value={String(card.local.toFixed(2))} />
         </div>
         {card.apps.length ? (
            <p className="text-[16px]">
               <span>with</span> <span data-i18n-skip="">{card.apps.map(payAppName).join(' / ')}</span>
            </p>
         ) : null}

         <div className="mt-4 rounded-[16px] border border-[#f0e6c8] bg-[#fffaf0] p-4 dark:border-[#3a2f4d] dark:bg-[#221b2e]">
            <p className="text-[14px] text-[#7a6a52] dark:text-[#b8aac9]">Send it to</p>
            <p className="text-[20px] font-extrabold" data-i18n-skip="" data-testid="pay-abroad-name">
               {card.name}
            </p>
            <div className="mt-1 flex items-center justify-between gap-2">
               <span className="break-all text-[24px] font-extrabold tabular-nums" data-i18n-skip="" data-testid="pay-abroad-number">
                  {card.number}
               </span>
               <CopyButton label="Copy the number" value={card.number} />
            </div>
            {card.note ? (
               <p className="mt-1 text-[15px]" data-i18n-skip="">
                  {card.note}
               </p>
            ) : null}
         </div>
         <OnlyHere />

         <p className="mt-3 flex items-center gap-2 text-[17px]" role="timer">
            <Clock aria-hidden className="size-5 text-[#6b4a00] dark:text-[#ffd98a]" />
            <span className="font-extrabold tabular-nums" data-i18n-skip="" data-testid="pay-abroad-clock">
               {clock(seconds)}
            </span>
            <span>left to send it</span>
         </p>
         <p className="mt-1 text-[15px]">Leave the note of the payment empty.</p>

         <div className="mt-4 border-t border-[#f0e6c8] pt-3 text-[15px] dark:border-[#3a2f4d]" data-testid="pay-abroad-cost">
            <p className="mb-1 text-[16px] font-extrabold">What is in that amount</p>
            <CostLine amount={card.cost.loanUsd} label="You borrowed" />
            <CostLine amount={card.cost.lenderFeeUsd} label="Lender’s fee" />
            <CostLine amount={card.cost.sellerUsd} label="Money changer’s rate" whose="(theirs)" />
            {card.cost.sendFeeUsd > 0 ? <CostLine amount={card.cost.sendFeeUsd} label="Sending fee" whose="(Binance’s)" /> : null}
            {card.cost.keptUsd > 0 ? <CostLine amount={card.cost.keptUsd} label="Stays in your wallet" /> : null}
            <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-[#f0e6c8] pt-2 font-extrabold dark:border-[#3a2f4d]">
               <span>You send</span>
               <span className="tabular-nums" data-i18n-skip="">
                  {usd(card.cost.paysUsd)} = {sign} {amount}
               </span>
            </div>
            {/* George, 2027-01-01: "as always, Moodeng fees are 0". Said in full ink, not small and grey: it is the one line about us. */}
            <p className="mt-3 text-[16px] font-extrabold" data-testid="pay-abroad-zero">
               As always, Moodeng’s fees are 0.
            </p>
         </div>

         {problem ? (
            <p
               className="mt-3 rounded-[12px] bg-[#ffe9e9] p-3 text-[15px] font-bold text-[#8a1010] dark:bg-[#3a1620] dark:text-[#ffc9c9]"
               role="alert"
            >
               {problem}
            </p>
         ) : null}
         <input accept="image/*,application/pdf" hidden onChange={(e) => void onFile(e)} ref={fileRef} type="file" />
         <button
            className="mt-4 min-h-[56px] w-full rounded-[16px] bg-[#ffd23f] px-4 text-[18px] font-extrabold text-[#3a2a00] shadow-[0_4px_0_#c08a00] disabled:opacity-60"
            data-testid="pay-abroad-sent"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            type="button"
         >
            {busy ? 'Sending your receipt…' : 'I sent it. Add my receipt'}
         </button>
         <TalkToUs />
      </section>
   );
}
