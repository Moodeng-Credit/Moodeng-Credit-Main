// "💸 Repay my loan" in the Messenger menu (George, 2027-01-02: "she came to repay but it didn't work to tap menu, add the
// info about the new repay system in there"). The menu only had verify, how to borrow and language: a borrower with a loan
// due the next day tapped it twice and found nothing about paying.
//
// So for somebody with an open loan, the menu answers with what they owe and every way they can pay RIGHT NOW, read from
// the same place as their Repay page, and a card with the buttons (a card stays in the chat; the row of quick replies is
// gone with the next message):
//   - the money they have where they are (pesos by GCash, ...): "Pay with the money you have here" on Repay, and its hours.
//     Said only when their Repay page really offers it at this moment (payAbroadAskRun.ts, myChoice);
//   - USDC from GCrypto or PDAX, with the guide of each, filled in with their amount. Not while the switch is on "cash only"
//     (payAbroadAskRun.ts, cashOnly) and they can pay in their own money.
// A payment that is already on its way is never asked for again.
import type { BotLocale } from './messengerSupport.ts';
import type { BeforeCard } from './payAbroadAsk.ts';
import { cashOnly, myChoice } from './payAbroadAskRun.ts';
import { LIVE } from './payAbroadOrders.ts';
import { formatDue, loadLoanState, type LoanState, money, type NextStepReply, withLang } from './botNextStep.ts';
import { SITE_URL } from './loanAccess.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type OpenLoan = NonNullable<LoanState['active']>;

/** Where a payment in their own money stands: being set up (nothing sent yet), sent and being checked, or out of time. */
export type Running = 'setting_up' | 'sent' | 'time_up' | null;
export type OrderLook = { status: string; pay_by?: string | null; updated_at?: string | null };
/** As long as their Repay page says "the time ran out" (payAbroadOrdersRun.ts). */
const TIME_UP_MS = 24 * 3600_000;

/** The order's state as the borrower needs it. Before their receipt: not paid. From their receipt on: never pay again. Pure. */
export const runningFrom = (orders: OrderLook[], now = Date.now()): Running => {
   if (orders.some((o) => o.status !== 'picked' && o.status !== 'open' && (LIVE as readonly string[]).includes(o.status))) return 'sent';
   const shut = (o: OrderLook) => o.status === 'open' && Boolean(o.pay_by) && Date.parse(o.pay_by as string) <= now;
   if (orders.some((o) => o.status === 'picked' || (o.status === 'open' && !shut(o)))) return 'setting_up';
   if (orders.some((o) => shut(o) || (o.status === 'expired' && Date.parse(o.updated_at ?? '') > now - TIME_UP_MS))) return 'time_up';
   return null;
};

const hoursFil = (place: string) => (place === 'Philippine' ? 'oras sa Pilipinas' : `${place} time`);

/** The answer: what they owe and how to pay it today. Filipino lines NEED A NATIVE SPEAKER CHECK (2027-01-02). Pure. */
export const repayReply = (
   p: { loan: OpenLoan; choice: BeforeCard; running: Running; indonesia?: boolean; cashOnly?: boolean },
   locale: BotLocale,
   firstName: string | null = null,
   now = Date.now()
): NextStepReply => {
   const say = (en: string, tl: string) => (locale === 'fil' ? tl : en);
   const hi = firstName ? `Hi ${firstName}! ` : '';
   const cardTitle = say('👇 Pay your loan', '👇 Bayaran ang loan mo');
   const repay = withLang(`${SITE_URL}/repay`, locale);
   const open = (title: string) => [{ title, url: repay }];

   if (p.running === 'sent') {
      return {
         text: `${hi}${say(
            '💜 We got your receipt and we are checking your payment. Please do not pay again. The Repay page shows where it is.',
            '💜 Natanggap namin ang resibo mo at tinitingnan na namin ang bayad mo. Huwag nang magbayad ulit. Makikita sa Repay page kung nasaan na ito.'
         )}`,
         cardTitle: say('👇 Your payment', '👇 Ang bayad mo'),
         buttons: open(say('See my payment', 'Tingnan ang bayad'))
      };
   }

   const due = formatDue(p.loan.due, p.loan.timeZone, locale);
   // Late only from the day after: on the day itself it is still "by Jan 3".
   const late = p.loan.due ? Date.parse(p.loan.due) < now && due !== formatDue(new Date(now).toISOString(), p.loan.timeZone, locale) : false;
   const owes = say(
      `you have ${money(p.loan.owed)} to pay back${due ? (late ? `. It was due ${due}` : ` by ${due}`) : ''}.`,
      `${money(p.loan.owed)} ang babayaran mo${due ? (late ? `. Ang due date ay ${due}` : ` hanggang ${due}`) : ''}.`
   );
   const head = `💸 ${hi}${owes[0].toUpperCase()}${owes.slice(1)}`;
   const stuck = say('Stuck? Just type it here and we help you.', 'May problema? I-type lang dito at tutulungan ka namin.');

   if (p.running === 'setting_up' || p.choice.state === 'asked') {
      return {
         text: `${head}\n\n${say(
            '⏳ We are setting up your payment. Open the Repay page and keep it open: it shows who to send your money to, and when. Do not send anything before that.',
            '⏳ Inihahanda na namin ang pagbabayad mo. Buksan ang Repay page at huwag isara: doon lalabas kung kanino ipapadala ang pera mo, at kung kailan. Huwag munang magpadala bago iyon.'
         )}\n\n${stuck}`,
         cardTitle,
         buttons: open(say('Open Repay', 'Buksan ang Repay'))
      };
   }

   // Indonesia pays its own way, and the Repay page shows it.
   if (p.indonesia) return { text: `${head}\n\n${stuck}`, cardTitle, buttons: open('Repay now') };

   const parts = [head];
   // Out of time: their page says so and offers nothing else, and money sent now would reach a seller whose order is over.
   const c: BeforeCard = p.running === 'time_up' ? { state: 'none' } : p.choice;
   if (p.running === 'time_up') {
      parts.push(
         say(
            '⏰ The time for the payment you started ran out. Do not send money there now. Did you send it already? Tell us here, and do not pay again.',
            '⏰ Naubos na ang oras ng sinimulan mong bayad. Huwag nang magpadala ng pera doon. Naipadala mo na ba? Sabihin sa amin dito, at huwag nang magbayad ulit.'
         )
      );
   }
   /** Their own money is the one way we name. Without an offer for them the apps stay: nobody is left with no way at all. */
   const cash = Boolean(p.cashOnly) && c.state === 'offer';
   const one = cash ? '💵' : '1️⃣';
   if (c.state === 'offer') {
      const gcash = c.apps.some((a) => /gcash/i.test(a.app));
      const h = c.hours;
      parts.push(
         [
            say(
               `${one} Pay in ${c.money}${gcash ? ' with GCash or another app you have' : ' with an app you already use'}:`,
               `${one} Magbayad sa ${c.money}${gcash ? ' gamit ang GCash o ibang app mo' : ' gamit ang app na mayroon ka na'}:`
            ),
            // The card and its buttons by the names they see on the page.
            say('• Tap "Repay now" below.', '• I-tap ang "Repay now" sa ibaba.'),
            say(
               '• On "Pay with the money you have here", pick your app and tap "Ask to pay this way".',
               '• Sa "Magbayad gamit ang perang hawak mo diyan", piliin ang app mo at i-tap ang "Hilingin na ganito magbayad".'
            ),
            say(
               '• Say hi here in this chat when you start, so we know you are here. We help you while you pay.',
               '• Mag-hi dito sa chat kapag magsisimula ka na, para alam naming nandito ka. Tutulungan ka namin habang nagbabayad.'
            ),
            say(
               '• Tap "I’m ready now" when you are at your phone and can send right away.',
               '• I-tap ang "Handa na ako" kapag hawak mo ang phone mo at makakapagpadala ka agad.'
            ),
            ...(h
               ? [
                    h.open
                       ? say(`🕘 Open every day, 9 AM to 9 PM (${h.time} time).`, `🕘 Bukas araw-araw, 9 AM hanggang 9 PM (${hoursFil(h.time)}).`)
                       : say(
                            `🌙 Closed for the night. Open again at 9 AM (${h.time} time).`,
                            `🌙 Sarado muna ngayong gabi. Magbubukas ulit ng 9 AM (${hoursFil(h.time)}).`
                         )
                 ]
               : [])
         ].join('\n')
      );
   }
   if (!cash) parts.push(
      c.state === 'offer'
         ? say('2️⃣ Or pay with USDC from GCrypto or PDAX, day or night. The guides are below.', '2️⃣ O magbayad ng USDC mula sa GCrypto o PDAX, araw o gabi. Nasa ibaba ang mga gabay.')
         : say(
              'Tap "Repay now": the page shows every way you can pay today. To pay with USDC from GCrypto or PDAX, the guides are below.',
              'I-tap ang "Repay now": nasa page ang lahat ng paraan para magbayad ngayon. Kung USDC mula sa GCrypto o PDAX, nasa ibaba ang mga gabay.'
           )
   );
   if (c.state === 'offer') {
      parts.push(
         say(
            '🔒 The name and number to send to show only in the app. We never send them in a chat.',
            '🔒 Sa app lang lalabas ang pangalan at numerong padadalhan. Hindi namin ito ipinapadala sa chat.'
         )
      );
   }
   parts.push(stuck);
   const amount = p.loan.owed.toFixed(2).replace(/\.00$/, '');
   return {
      text: parts.join('\n\n'),
      cardTitle,
      buttons: [
         { title: 'Repay now', url: repay },
         ...(cash
            ? []
            : [
                 { title: say('GCrypto guide', 'Gabay sa GCrypto'), url: withLang(`${SITE_URL}/gcrypto/${amount}`, locale) },
                 { title: say('PDAX guide', 'Gabay sa PDAX'), url: withLang(`${SITE_URL}/pdax/${amount}`, locale) }
              ])
      ]
   };
};

export const nothingToRepayText = (locale: BotLocale) =>
   locale === 'fil' ? '💜 Wala kang babayaran ngayon.' : '💜 You have nothing to pay back right now.';

// The sellers are read from outside (Binance). Slow or down = the answer goes out without that way, never late or not at all.
const CHOICE_MS = 6000;
const inTime = <T>(work: Promise<T>, ms: number, otherwise: T): Promise<T> => {
   let timer: ReturnType<typeof setTimeout> | undefined;
   const late = new Promise<T>((resolve) => (timer = setTimeout(() => resolve(otherwise), ms)));
   return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

/** The repay answer for this account, or null when nothing of theirs is open. */
export const loadRepay = async (
   svc: Svc,
   user: { id: string; market?: string | null } | null | undefined,
   locale: BotLocale,
   firstName: string | null
): Promise<NextStepReply | null> => {
   if (!user) return null;
   const loan = (await loadLoanState(svc, user.id)).dueFirst;
   if (!loan || !(loan.owed > 0)) return null;
   const [{ data: orders }, choice, only] = await Promise.all([
      svc.from('pay_abroad_orders').select('status, pay_by, updated_at').eq('user_id', user.id).in('status', [...LIVE, 'expired']),
      inTime<BeforeCard>(myChoice(svc, user.id), CHOICE_MS, { state: 'none' }),
      cashOnly(svc)
   ]);
   const running = runningFrom((orders ?? []) as OrderLook[]);
   return repayReply({ loan, choice, running, indonesia: user.market === 'ID', cashOnly: only }, locale, firstName);
};
