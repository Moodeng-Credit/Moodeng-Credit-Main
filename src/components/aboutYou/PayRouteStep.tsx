import { type ChangeEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { Loader2, Upload } from 'lucide-react';
import posthog from 'posthog-js';

import { chip, ChoiceChips, CurrencySwitch, Label, NameBox, Peso } from '@/components/aboutYou/moneyParts';
import PayAccountChange from '@/components/aboutYou/PayAccountChange';
import { NO_PLACE, type PayPlace, PayPlacePicker, placeAccount, placeBad, placeReady } from '@/components/aboutYou/PayPlacePicker';
import { OriginalsOnly } from '@/components/OriginalsOnly';

import { ACCEPT } from '@/app/documents/incomeDocUpload';
import { useLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import { myInterviewAnswers, payWhenFrom, STILL_RIGHT } from '@/lib/earlierAnswers';
import { ANSWER_ICONS } from '@/lib/intake/icons';
import { sendPaper } from '@/lib/papersApi';
import { dayMonthOf } from '@/lib/papersStep';
import { inPesos, maxTyped, signedMoney } from '@/lib/payCurrency';
import {
   accountName,
   amountFromMonth,
   daysWanted,
   eachFromMonth,
   isPayerName,
   PAY_WHEN,
   PAY_WHERE,
   PAY_WHO,
   payApart,
   type PayPick,
   type PayRoute,
   payRouteAsksFrom,
   payRouteMonth,
   type PayRouteState,
   payRouteState,
   type PayWhen,
   type PayWho,
   samePair,
   savePayPick,
   savePayRoute,
   tapPayday,
   validPayRoute
} from '@/lib/payRoute';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

// English and Filipino only (Philippines only); other languages read the English.
// FIL: NEEDS A NATIVE SPEAKER CHECK.
const COPY = {
   en: {
      title: 'How do you get paid?',
      steps: ['Where it arrives', 'Day and amount', 'Who sends it'],
      when: 'How often?',
      often: { once: 'Once a month', twice: 'Twice a month', weekly: 'Every week', changes: 'It changes' },
      day: 'What day?',
      days: 'Tap your 2 paydays',
      lastDay: 'Last day',
      dayLabel: (d: number) => `Day ${d}`,
      amount: 'How much each time?',
      amountMonth: 'How much in a normal month?',
      amountHint: 'What you actually receive.',
      amountOne: 'Just one payday, not the whole month.',
      month: {
         twice: (each: string, month: string) => `${each} each time = ${month} a month. Right?`,
         weekly: (each: string, month: string) => `${each} every week = about ${month} a month. Right?`
      },
      monthYes: 'Yes, that’s right',
      monthNo: 'No, change it',
      which: 'Which is right?',
      apart: {
         once: (each: string, _month: string, said: string) => `You said ${each}, once a month. Earlier you said ${said} a month.`,
         twice: (each: string, month: string, said: string) =>
            `You said ${each} each time, twice a month. That is ${month} a month. Earlier you said ${said} a month.`,
         weekly: (each: string, month: string, said: string) =>
            `You said ${each} every week. That is about ${month} a month. Earlier you said ${said} a month.`,
         changes: (each: string, _month: string, said: string) => `You said ${each} in a normal month. Earlier you said ${said} a month.`
      },
      aMonth: (money: string) => `${money} a month`,
      neither: 'Neither, change it',
      who: 'Who sends it?',
      whoCash: 'Who pays you?',
      people: { employer: 'My employer', customers: 'My customers', family: 'My family' },
      name: 'Name of the company or person',
      nameHint: 'As it shows in your history or payslip.',
      nameBad: 'Type the real name. “Okay”, “my company” or “Mama” won’t work.',
      next: 'Continue',
      back: 'Back',
      error: 'Couldn’t save. Try again.',
      show: (account: string) => `Show us your ${account}`,
      showSub: (day: string) => `From ${day} to today, with your pay on it.`,
      showHint: 'Screenshots or a PDF. The dates must show.',
      upload: 'Add photos or PDF',
      sending: 'Sending…',
      later: 'I’ll send it later',
      tooMany: 'Too many sends today. Try again tomorrow.',
      tooBig: 'That file is too big. Send one under 10 MB.',
      failed: 'That didn’t send. Try again.'
   },
   fil: {
      title: 'Paano ka sinasahuran?',
      steps: ['Saan pumapasok', 'Araw at halaga', 'Sino ang nagpapadala'],
      when: 'Gaano kadalas?',
      often: { once: 'Isang beses sa buwan', twice: 'Dalawang beses sa buwan', weekly: 'Linggo-linggo', changes: 'Paiba-iba' },
      day: 'Anong araw?',
      days: 'I-tap ang 2 araw ng sahod mo',
      lastDay: 'Huling araw',
      dayLabel: (d: number) => `Araw ${d}`,
      amount: 'Magkano kada sahod?',
      amountMonth: 'Magkano sa karaniwang buwan?',
      amountHint: 'Ang talagang natatanggap mo.',
      amountOne: 'Isang sahod lang, hindi ang buong buwan.',
      month: {
         twice: (each: string, month: string) => `${each} kada sahod = ${month} sa isang buwan. Tama ba?`,
         weekly: (each: string, month: string) => `${each} kada linggo = mga ${month} sa isang buwan. Tama ba?`
      },
      monthYes: 'Oo, tama',
      monthNo: 'Hindi, babaguhin ko',
      which: 'Alin ang tama?',
      apart: {
         once: (each: string, _month: string, said: string) =>
            `Sabi mo ${each}, isang beses sa buwan. Kanina, sabi mo ${said} sa isang buwan.`,
         twice: (each: string, month: string, said: string) =>
            `Sabi mo ${each} kada sahod, dalawang beses sa buwan. ${month} iyon sa isang buwan. Kanina, sabi mo ${said} sa isang buwan.`,
         weekly: (each: string, month: string, said: string) =>
            `Sabi mo ${each} kada linggo. Mga ${month} iyon sa isang buwan. Kanina, sabi mo ${said} sa isang buwan.`,
         changes: (each: string, _month: string, said: string) =>
            `Sabi mo ${each} sa karaniwang buwan. Kanina, sabi mo ${said} sa isang buwan.`
      },
      aMonth: (money: string) => `${money} sa isang buwan`,
      neither: 'Wala sa dalawa, babaguhin ko',
      who: 'Sino ang nagpapadala?',
      whoCash: 'Sino ang nagbabayad sa’yo?',
      people: { employer: 'Amo o kumpanya', customers: 'Mga customer', family: 'Pamilya' },
      name: 'Pangalan ng kumpanya o tao',
      nameHint: 'Kung ano ang nakasulat sa history o payslip mo.',
      nameBad: 'I-type ang totoong pangalan. Hindi puwede ang “okay”, “kumpanya ko” o “Mama”.',
      next: 'Tuloy',
      back: 'Bumalik',
      error: 'Hindi na-save. Subukan ulit.',
      show: (account: string) => `Ipakita ang ${account} mo`,
      showSub: (day: string) => `Mula ${day} hanggang ngayon, kita ang sahod mo.`,
      showHint: 'Screenshots o PDF. Dapat kita ang mga petsa.',
      upload: 'Mag-add ng photos o PDF',
      sending: 'Sine-send…',
      later: 'Mamaya ko na i-send',
      tooMany: 'Marami ka nang na-send ngayon. Subukan ulit bukas.',
      tooBig: 'Masyadong malaki ang file. Mag-send ng below 10 MB.',
      failed: 'Hindi na-send. Subukan ulit.'
   }
};
type Copy = (typeof COPY)['en'];
/** The other languages read COPY.en, translated on the page; the page can't translate a sentence built around a name, a date or an amount. */
const SENTENCES: Partial<Record<LocaleCode, Pick<Copy, 'month' | 'show' | 'showSub' | 'apart' | 'aMonth'>>> = {
   id: {
      month: {
         twice: (each, month) => `${each} setiap gajian = ${month} sebulan. Benar?`,
         weekly: (each, month) => `${each} setiap minggu = sekitar ${month} sebulan. Benar?`
      },
      apart: {
         once: (each, _month, said) => `Kamu bilang ${each}, sebulan sekali. Tadi kamu bilang ${said} sebulan.`,
         twice: (each, month, said) =>
            `Kamu bilang ${each} setiap gajian, dua kali sebulan. Itu ${month} sebulan. Tadi kamu bilang ${said} sebulan.`,
         weekly: (each, month, said) =>
            `Kamu bilang ${each} setiap minggu. Itu sekitar ${month} sebulan. Tadi kamu bilang ${said} sebulan.`,
         changes: (each, _month, said) => `Kamu bilang ${each} di bulan biasa. Tadi kamu bilang ${said} sebulan.`
      },
      aMonth: (money) => `${money} sebulan`,
      show: (account) => `Tunjukkan ${account} kamu`,
      showSub: (day) => `Dari ${day} sampai hari ini, gajimu harus terlihat.`
   },
   th: {
      month: {
         twice: (each, month) => `ครั้งละ ${each} = เดือนละ ${month} ใช่ไหม?`,
         weekly: (each, month) => `สัปดาห์ละ ${each} = ประมาณเดือนละ ${month} ใช่ไหม?`
      },
      apart: {
         once: (each, _month, said) => `คุณบอกว่า ${each} เดือนละครั้ง ก่อนหน้านี้คุณบอกว่าเดือนละ ${said}`,
         twice: (each, month, said) =>
            `คุณบอกว่าครั้งละ ${each} เดือนละสองครั้ง รวมเป็นเดือนละ ${month} ก่อนหน้านี้คุณบอกว่าเดือนละ ${said}`,
         weekly: (each, month, said) => `คุณบอกว่าสัปดาห์ละ ${each} รวมประมาณเดือนละ ${month} ก่อนหน้านี้คุณบอกว่าเดือนละ ${said}`,
         changes: (each, _month, said) => `คุณบอกว่าเดือนปกติได้ ${each} ก่อนหน้านี้คุณบอกว่าเดือนละ ${said}`
      },
      aMonth: (money) => `เดือนละ ${money}`,
      show: (account) => `แสดง ${account} ของคุณ`,
      showSub: (day) => `ตั้งแต่ ${day} ถึงวันนี้ ให้เห็นเงินเดือนของคุณ`
   },
   vi: {
      month: {
         twice: (each, month) => `${each} mỗi lần = ${month} một tháng. Đúng không?`,
         weekly: (each, month) => `${each} mỗi tuần = khoảng ${month} một tháng. Đúng không?`
      },
      apart: {
         once: (each, _month, said) => `Bạn nói ${each}, mỗi tháng một lần. Lúc nãy bạn nói ${said} một tháng.`,
         twice: (each, month, said) =>
            `Bạn nói ${each} mỗi lần, hai lần một tháng. Tức là ${month} một tháng. Lúc nãy bạn nói ${said} một tháng.`,
         weekly: (each, month, said) => `Bạn nói ${each} mỗi tuần. Tức là khoảng ${month} một tháng. Lúc nãy bạn nói ${said} một tháng.`,
         changes: (each, _month, said) => `Bạn nói ${each} trong một tháng bình thường. Lúc nãy bạn nói ${said} một tháng.`
      },
      aMonth: (money) => `${money} một tháng`,
      show: (account) => `Cho chúng tôi xem ${account} của bạn`,
      showSub: (day) => `Từ ${day} đến hôm nay, có lương của bạn trong đó.`
   }
};
/** "30 Nov" in the reader's language. */
const dayIn = (day: string, locale: LocaleCode): string =>
   SENTENCES[locale]
      ? new Date(`${day.slice(0, 10)}T00:00:00Z`).toLocaleDateString(locale, {
           day: 'numeric',
           month: locale === 'vi' ? 'long' : 'short',
           timeZone: 'UTC'
        })
      : dayMonthOf(day);

const track = (action: string, extra?: Record<string, unknown>) => {
   try {
      posthog.capture('pay_route_step', { action, ...extra });
   } catch {
      // Analytics must never block the step.
   }
};

/** Should the card show for this signed-in borrower? (switch pay_route_card, default off; once per person.) null = not known yet. */
export function usePayRouteCard(enabled: boolean): { show: boolean | null; done: () => void } {
   const [show, setShow] = useState<boolean | null>(null);
   useEffect(() => {
      if (!enabled) return;
      let live = true;
      void payRouteState().then((s) => {
         if (live) setShow(s.show);
      });
      return () => {
         live = false;
      };
   }, [enabled]);
   return { show: enabled ? show : false, done: () => setShow(false) };
}

const DAYS = Array.from({ length: 30 }, (_, i) => i + 1);

/**
 * "How do you get paid?" — three short screens over the loan request form, once per person: where the pay arrives;
 * which day and how much (paid twice a month or weekly: asked back as a month, because some type their whole month; when it is not what she said on "Your pay", which one is right); who
 * sends it. Saved, then the server looks in the histories it holds: when none shows that account on their payday, one
 * more screen asks for it. "I'll send it later" goes on to the form, where the papers step still asks. A failed save
 * shows one retry, then lets them go on (the card comes back next time).
 */
export default function PayRouteStep({
   onDone,
   preview
}: {
   onDone: () => void;
   /** Dev preview: no calls. `from` = open on the last screen for this payday. */
   preview?: { state: PayRouteState; from: string | null; lang: 'en' | 'fil' };
}) {
   const { locale } = useLocalization();
   const reads: LocaleCode = preview?.lang ?? locale;
   const lang = reads === 'fil' ? 'fil' : 'en';
   const copy: Copy = { ...COPY[lang], ...SENTENCES[reads] };
   const [step, setStep] = useState(0);
   const [known, setKnown] = useState<PayRouteState | null>(preview?.state ?? null);
   const [place, setPlace] = useState<PayPlace>(NO_PLACE);
   const where = place.where;
   const [when, setWhen] = useState<PayWhen | null>(null);
   const [days, setDays] = useState<number[]>([]);
   /** How often and the days came from the interview, and she has not changed them. */
   const [earlier, setEarlier] = useState(false);
   /** null = not touched: what they said lands in a month is filled in. */
   const [typed, setTyped] = useState<string | null>(null);
   /** Someone abroad: pesos or the money of the country they are in. null = not touched. */
   const [pesosPicked, setPesosPicked] = useState<boolean | null>(null);
   /** They typed before we knew their country (a slow line): those are pesos, the sign they saw. */
   const typedYet = useRef(false);
   /** She tapped how often herself: what the interview said comes too late. */
   const touchedWhen = useRef(false);
   /** "₱20,000 each time = ₱40,000 a month. Right?": on screen now; the answer they said yes to; said no, so type it again. */
   const [askMonth, setAskMonth] = useState(false);
   const [sure, setSure] = useState('');
   const [again, setAgain] = useState(false);
   /** "Which is right?" is on screen: each time x how often is not what she said she gets in a month. */
   const [askWhich, setAskWhich] = useState(false);
   /** Her pick, until the server has it: a quiet line is tried once more with the answer itself. */
   const pickWaits = useRef<{ pick: PayPick; saved: Promise<boolean> } | null>(null);
   const amountBox = useRef<HTMLDivElement>(null);
   const [who, setWho] = useState<PayWho | null>(null);
   const [from, setFrom] = useState('');
   const [tried, setTried] = useState(false);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [failedOnce, setFailedOnce] = useState(false);
   /** The history to show us: from which day, of the account they saved. */
   const [ask, setAsk] = useState<{ from: string; account: string } | null>(
      preview?.from ? { from: preview.from, account: 'GCash' } : null
   );

   useEffect(() => {
      track('shown');
      // Asked again here: the "Your pay" card may have been answered a moment ago.
      if (preview) return;
      const state = payRouteState();
      void state.then((s) => {
         setKnown(s);
         if (typedYet.current) setPesosPicked((now) => now ?? true);
      });
      // "When is your payday?" in the interview: filled in here, still hers to change (src/lib/earlierAnswers.ts). The days on her
      // profile, when she gave those, are the better ones.
      void Promise.all([myInterviewAnswers(), state]).then(([{ payday }, s]) => {
         const said = payWhenFrom(payday);
         if (!said || touchedWhen.current) return;
         setWhen(said.when);
         setDays(s.days.length === said.days.length ? s.days : said.days);
         setEarlier(true);
         track('prefilled', { when: said.when });
      });
      // Once per showing.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   // Back from "change it": the box is under the days, off a small screen.
   useEffect(() => {
      if (again && !askMonth && !askWhich) amountBox.current?.scrollIntoView?.({ block: 'center' });
   }, [again, askMonth, askWhich]);

   // The question starts at its first word: the screen before it was scrolled down to its button.
   const page = useRef<HTMLDivElement>(null);
   useLayoutEffect(() => {
      if ((askWhich || askMonth) && page.current) page.current.scrollTop = 0;
   }, [askWhich, askMonth]);

   const want = daysWanted(when);
   const offered = known?.currency ?? null;
   const pesos = pesosPicked ?? known?.pesosPicked ?? false;
   const currency = pesos ? null : offered;
   const most = maxTyped(currency);
   const amountText = typed ?? amountFromMonth((currency ? known?.netTyped : known?.net) ?? null, when);
   /** In the currency on the screen. */
   const amount = amountText === '' ? 0 : Math.min(Number(amountText), most);
   const sureOf = `${when} ${amount} ${currency ?? 'PHP'}`;
   const account = placeAccount(place);
   /** What she said she gets in a month, in the currency on the screen. */
   const said = (currency ? known?.netTyped : known?.net) ?? null;
   const pair = { when: when ?? ('once' as const), each: amount, said: said ?? 0, currency };
   const apart = when ? payApart({ when, amount }, said) : null;
   /** Her pick, put into the other answer: the amount here, or what she gets in a month there (the server does that one). */
   const takePick = (picked: PayPick['picked'], month: number) => {
      const next = picked === 'month' ? eachFromMonth(pair.said, pair.when) : amount;
      setTyped(String(next));
      setSure(`${when} ${next} ${currency ?? 'PHP'}`);
      if (picked === 'each') setKnown((now) => (now ? { ...now, ...(currency ? { netTyped: month } : { net: month }) } : now));
      setAskWhich(false);
      go(2);
   };
   const bankBad = placeBad(place);
   const nameBad = who != null && who !== 'customers' && !isPayerName(from);
   const ready = [
      placeReady(place),
      when != null && days.length === want && amount > 0,
      who != null && (who === 'customers' || from.trim().length > 0)
   ][step];

   const pickWhen = (w: PayWhen) => {
      touchedWhen.current = true;
      if (w !== when) setEarlier(false);
      setWhen(w);
      // "Each time" means another amount now: ₱18,000 a month is not ₱18,000 a week.
      if (w !== when) {
         setTyped(null);
         setAgain(false);
      }
      const n = daysWanted(w);
      // The payday they gave before, when it fits; else they tap it.
      setDays((now) => (now.length === n ? now : known && known.days.length === n ? known.days : []));
   };
   const tapDay = (d: number) => {
      touchedWhen.current = true;
      setEarlier(false);
      setDays((now) => tapPayday(now, d, want));
   };

   const go = (to: number) => {
      setTried(false);
      setError('');
      setStep(to);
   };

   const finish = async () => {
      if (!ready || busy) return;
      if ((step === 0 && bankBad) || (step === 2 && nameBad)) {
         setTried(true);
         track('name_refused', { step });
         return;
      }
      // Her own two numbers do not agree: which one is right? It stands in for "Right?" below, and never comes twice for the same pair.
      if (step === 1 && apart !== null && sure !== sureOf) {
         const before = known?.pick;
         if (before && samePair(before, pair)) return takePick(before.picked, apart);
         setAskWhich(true);
         track('apart_shown', { when });
         return;
      }
      // Paid more than once a month: the amount is easily typed for the whole month (a borrower did, 2026-12-16).
      if (step === 1 && (when === 'twice' || when === 'weekly') && sure !== sureOf) {
         setAskMonth(true);
         track('month_asked', { when });
         return;
      }
      if (step < 2) return go(step + 1);
      const route: Partial<PayRoute> = {
         where: where ?? undefined,
         account,
         when: when ?? undefined,
         days,
         amount: inPesos(amount, currency),
         ...(currency ? { currency, typed: amount } : {}),
         who: who ?? undefined,
         from: who === 'customers' ? null : from.trim().replace(/\s+/g, ' ')
      };
      if (!validPayRoute(route)) return setError(copy.error);
      setBusy(true);
      const waits = pickWaits.current;
      if (waits && !(await waits.saved)) waits.saved = savePayPick(waits.pick);
      const ok = preview ? true : await savePayRoute(route);
      if (!ok) {
         setBusy(false);
         if (failedOnce) return onDone();
         setFailedOnce(true);
         setError(copy.error);
         track('save_failed');
         return;
      }
      // Never the name, the amount or the bank they typed.
      track('answered', { where: route.where, when: route.when, who: route.who, currency: currency ?? 'PHP' });
      const day = preview ? '2026-11-30' : route.where === 'cash' ? null : await payRouteAsksFrom();
      setBusy(false);
      const saved = accountName(route);
      if (!day || !saved) return onDone();
      track('history_asked');
      setAsk({ from: day, account: saved });
   };

   const send = async (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = '';
      if (!files.length || preview) return;
      setBusy(true);
      setError('');
      let result: Awaited<ReturnType<typeof sendPaper>>;
      try {
         result = await sendPaper('papers_pay_lands', files);
      } catch {
         result = { ok: false, error: 'failed' };
      } finally {
         setBusy(false);
      }
      if (result.ok) {
         track('history_sent', { files: files.length });
         return onDone();
      }
      setError(
         result.error === 'too_many' || result.error === 'limit' ? copy.tooMany : result.error === 'too_big' ? copy.tooBig : copy.failed
      );
   };

   const shell = (children: ReactNode, at: number | 'month' | 'which' | 'show') => (
      // Never recorded: their bank, pay and employer's name (ph-no-capture: PostHog, data-clarity-mask: Clarity).
      <div
         className="ph-no-capture fixed inset-0 z-[1000] overflow-y-auto bg-dv2-page"
         data-clarity-mask="true"
         data-step={at}
         data-testid="pay-route-step"
         ref={page}
      >
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            <div className="flex flex-col gap-5 overflow-hidden rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">{children}</div>
         </div>
      </div>
   );

   if (ask) {
      return shell(
         <>
            <ConnectHero image={CONNECT_HIPPOS.cashout} subtitle={copy.showSub(dayIn(ask.from, reads))} title={copy.show(ask.account)} />
            <p className="text-center text-[15px] font-semibold text-[#7b6b8c] dark:text-[#b9abcc]">{copy.showHint}</p>
            <OriginalsOnly lang={lang} />
            {error ? (
               <p className="text-center text-[14px] font-semibold text-[#c2410c]" role="alert">
                  {error}
               </p>
            ) : null}
            <label
               className={`flex min-h-[54px] items-center justify-center gap-2 rounded-[16px] bg-[#6b55f7] px-5 text-[17px] font-bold text-white shadow-[0_4px_0_#4a35c9] focus-within:ring-2 focus-within:ring-[#b9aef9] active:translate-y-[4px] active:shadow-none ${
                  busy ? 'pointer-events-none opacity-70' : 'cursor-pointer'
               }`}
            >
               {busy ? <Loader2 aria-hidden="true" className="animate-spin" size={18} /> : <Upload aria-hidden="true" size={18} />}
               {busy ? copy.sending : copy.upload}
               <input
                  accept={ACCEPT}
                  className="sr-only"
                  data-testid="pay-route-file"
                  disabled={busy}
                  multiple
                  onChange={(e) => void send(e)}
                  type="file"
               />
            </label>
            <PayAccountChange
               account={ask.account}
               lang={lang}
               onChanged={(account, from) => (from ? setAsk({ from, account }) : onDone())}
               place="card"
               preview={Boolean(preview)}
            />
            <button
               // Never off: a send that hangs on a weak line must not keep them here. It goes on in the background.
               className="min-h-[44px] text-center text-[14px] font-bold text-[#7b6b8c] dark:text-[#b9abcc]"
               onClick={() => {
                  track('history_later');
                  onDone();
               }}
               type="button"
            >
               {copy.later}
            </button>
         </>,
         'show'
      );
   }

   if (askWhich && when && apart !== null && said !== null) {
      const pick = (picked: PayPick['picked']) => {
         track('apart_picked', { when, picked });
         const answer: PayPick = { ...pair, picked };
         if (!preview) pickWaits.current = { pick: answer, saved: savePayPick(answer) };
         setKnown((now) => (now ? { ...now, pick: answer } : now));
         takePick(picked, apart);
      };
      // Two answers of the same weight: neither is the one we would like.
      const answer = `${chip(false)} min-h-[60px] w-full !text-[19px] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#6b55f7]`;
      return shell(
         <>
            <ConnectHero image={CONNECT_HIPPOS.cashout} subtitle={`2/3 · ${copy.steps[1]}`} title={copy.which} />
            <p
               className="text-pretty text-[17px] font-semibold leading-[25px] text-[#3b2f4a] dark:text-[#f5f0ff]"
               data-i18n-skip=""
               data-testid="pay-route-apart"
            >
               {copy.apart[when](signedMoney(amount, currency), signedMoney(apart, currency), signedMoney(said, currency))}
            </p>
            <div className="flex flex-col gap-3">
               <button className={answer} data-i18n-skip="" data-testid="pay-route-pick-each" onClick={() => pick('each')} type="button">
                  {copy.aMonth(signedMoney(apart, currency))}
               </button>
               <button className={answer} data-i18n-skip="" data-testid="pay-route-pick-month" onClick={() => pick('month')} type="button">
                  {copy.aMonth(signedMoney(said, currency))}
               </button>
            </div>
            <GhostButton
               onClick={() => {
                  track('apart_picked', { when, picked: 'neither' });
                  setTyped('');
                  setAgain(true);
                  setAskWhich(false);
               }}
            >
               {copy.neither}
            </GhostButton>
         </>,
         'which'
      );
   }

   if (askMonth && (when === 'twice' || when === 'weekly')) {
      return shell(
         <>
            <ConnectHero
               image={CONNECT_HIPPOS.cashout}
               subtitle={`2/3 · ${copy.steps[1]}`}
               title={copy.month[when](signedMoney(amount, currency), signedMoney(payRouteMonth({ when, amount }), currency))}
            />
            <PrimaryButton
               onClick={() => {
                  track('month_right', { when });
                  setSure(sureOf);
                  setAskMonth(false);
                  go(2);
               }}
            >
               {copy.monthYes}
            </PrimaryButton>
            <GhostButton
               onClick={() => {
                  track('month_changed', { when });
                  setTyped('');
                  setAgain(true);
                  setAskMonth(false);
               }}
            >
               {copy.monthNo}
            </GhostButton>
         </>,
         'month'
      );
   }

   return shell(
      <>
         <ConnectHero image={CONNECT_HIPPOS.cashout} subtitle={`${step + 1}/3 · ${copy.steps[step]}`} title={copy.title} />

         {step === 0 ? (
            <PayPlacePicker
               lang={lang}
               onChange={(next) => {
                  setPlace(next);
                  setTried(false);
               }}
               options={PAY_WHERE}
               tried={tried}
               value={place}
            />
         ) : null}

         {step === 1 ? (
            <>
               {earlier ? (
                  <p className="-mb-2 text-[15px] font-semibold text-[#594d65] dark:text-[#d9cfe8]" data-testid="pay-route-earlier">
                     {STILL_RIGHT[lang]}
                  </p>
               ) : null}
               <ChoiceChips
                  icons={ANSWER_ICONS.payWhen}
                  label={copy.when}
                  onPick={pickWhen}
                  options={PAY_WHEN.map((id) => ({ id, text: copy.often[id] }))}
                  testId="pay-route-when"
                  value={when}
               />
               {want > 0 ? (
                  <div
                     aria-label={want === 2 ? copy.days : copy.day}
                     className="flex flex-col gap-2"
                     data-testid="pay-route-days"
                     role="group"
                  >
                     <Label text={want === 2 ? copy.days : copy.day} />
                     <div className="grid grid-cols-7 gap-1.5">
                        {DAYS.map((d) => (
                           <button
                              aria-label={copy.dayLabel(d)}
                              aria-pressed={days.includes(d)}
                              className={`${chip(days.includes(d))} !min-h-[44px] !px-0`}
                              key={d}
                              onClick={() => tapDay(d)}
                              type="button"
                           >
                              {d}
                           </button>
                        ))}
                        <button
                           aria-pressed={days.includes(31)}
                           className={`col-span-5 ${chip(days.includes(31))} !min-h-[44px] !px-1`}
                           onClick={() => tapDay(31)}
                           type="button"
                        >
                           {copy.lastDay}
                        </button>
                     </div>
                  </div>
               ) : null}
               {when ? (
                  <div className="flex flex-col gap-3" ref={amountBox}>
                     <Peso
                        currency={currency}
                        hint={again && (when === 'twice' || when === 'weekly') ? copy.amountOne : copy.amountHint}
                        label={when === 'changes' ? copy.amountMonth : copy.amount}
                        // The box shows what will be saved.
                        onChange={(v) => {
                           typedYet.current = true;
                           setTyped(v === '' ? '' : String(Math.min(Number(v), most)));
                        }}
                        prefilled={typed === null && amountText !== ''}
                        testId="pay-route-amount"
                        value={amountText}
                     />
                     {offered ? (
                        <CurrencySwitch
                           inPesos={pesos}
                           lang={reads}
                           offered={offered}
                           onSwitch={() => {
                              setPesosPicked(!pesos);
                              // A number typed as yen is not that many pesos.
                              setTyped(null);
                              track('currency_switched', { to: pesos ? offered : 'PHP' });
                           }}
                        />
                     ) : null}
                  </div>
               ) : null}
            </>
         ) : null}

         {step === 2 ? (
            <>
               <ChoiceChips
                  icons={ANSWER_ICONS.payWho}
                  label={where === 'cash' ? copy.whoCash : copy.who}
                  onPick={(w) => {
                     // A company's name is not a family member's.
                     if (w !== who) setFrom('');
                     setWho(w);
                     setTried(false);
                  }}
                  options={PAY_WHO.map((id) => ({ id, text: copy.people[id] }))}
                  testId="pay-route-who"
                  value={who}
               />
               {who === 'employer' || who === 'family' ? (
                  <NameBox
                     bad={tried && nameBad ? copy.nameBad : null}
                     hint={where === 'cash' ? undefined : copy.nameHint}
                     label={copy.name}
                     maxLength={60}
                     onChange={(v) => {
                        setFrom(v);
                        setTried(false);
                     }}
                     testId="pay-route-name"
                     value={from}
                  />
               ) : null}
            </>
         ) : null}

         {error ? (
            <p className="text-center text-[14px] font-semibold text-[#c2410c]" role="alert">
               {error}
            </p>
         ) : null}

         <PrimaryButton busy={busy} disabled={!ready || busy} onClick={() => void finish()}>
            {busy ? <Loader2 className="mx-auto size-5 animate-spin" /> : copy.next}
         </PrimaryButton>
         {step > 0 ? (
            <button
               className="-mt-2 min-h-[44px] text-center text-[14px] font-bold text-[#7b6b8c] disabled:opacity-40"
               disabled={busy}
               onClick={() => go(step - 1)}
               type="button"
            >
               {copy.back}
            </button>
         ) : null}
      </>,
      step
   );
}
