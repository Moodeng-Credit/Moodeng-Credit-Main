import { useEffect, useState } from 'react';

import { Loader2 } from 'lucide-react';
import posthog from 'posthog-js';

import { labelClass } from '@/components/aboutYou/familyParts';
import { chip, ChipText, CurrencySwitch, Peso, YesAmount, type YesAmountValue } from '@/components/aboutYou/moneyParts';

import { useLocalization } from '@/i18n/LocalizationProvider';
import { ANSWER_ICONS } from '@/lib/intake/icons';
import {
   answersIn,
   MONTHS_LEFT,
   type MonthsLeft,
   PAY_LOANS,
   type PayAnswers,
   payCardState,
   type PayLoan,
   savePayAnswers,
   validPayAnswers
} from '@/lib/payAnswers';
import { maxTyped } from '@/lib/payCurrency';
import { ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';

// English and Filipino only (the loans named are Philippine ones); other languages read the English.
// FIL: NEEDS A NATIVE SPEAKER CHECK.
const COPY = {
   en: {
      title: 'Your pay',
      steps: ['What you earn in a month.', 'Loans taken from your pay.', 'Other money that leaves each month.'],
      gross: 'Your pay in a month',
      grossHint: 'Before anything is taken off.',
      net: 'What you actually receive',
      netHint: 'After tax, SSS, loans and anything else.',
      netHigh: 'This can’t be more than your pay.',
      loans: 'Is a loan taken from your pay?',
      loansHint: 'Tap all that apply.',
      none: 'No loan',
      loan: { sss: 'SSS loan', pagibig: 'Pag-IBIG loan', company: 'Company loan', coop: 'Co-op loan' },
      loanMonth: 'How much do they take in a month?',
      left: 'How long until they are paid off?',
      months: { lt4: 'Under 4 months', '4to12': '4 to 12 months', gt12: 'Over a year', unsure: 'Not sure' },
      advance: 'Cash advance from your employer this month?',
      paluwagan: 'Do you pay into a paluwagan?',
      remit: 'Do you send money to family?',
      remitHint: 'In the province or abroad.',
      no: 'No',
      yes: 'Yes',
      /** The chips under "Do you …?" (Filipino answers those with Hindi / Oo, not Wala / Meron). */
      doYou: { no: 'No', yes: 'Yes' },
      aMonth: 'How much in a month?',
      howMuch: 'How much?',
      next: 'Continue',
      back: 'Back',
      error: 'Couldn’t save. Try again.'
   },
   fil: {
      title: 'Ang sweldo mo',
      steps: ['Ang kinikita mo sa isang buwan.', 'Mga utang na kinakaltas sa sweldo.', 'Iba pang perang lumalabas kada buwan.'],
      gross: 'Sweldo mo sa isang buwan',
      grossHint: 'Bago ang anumang kaltas.',
      net: 'Ang talagang natatanggap mo',
      netHint: 'Pagkatapos ng tax, SSS, utang at iba pa.',
      netHigh: 'Hindi ito puwedeng mas malaki sa sweldo mo.',
      loans: 'May utang bang kinakaltas sa sweldo mo?',
      loansHint: 'Piliin lahat ng tugma.',
      none: 'Walang utang',
      loan: { sss: 'SSS loan', pagibig: 'Pag-IBIG loan', company: 'Utang sa kumpanya', coop: 'Utang sa co-op' },
      loanMonth: 'Magkano ang kaltas sa isang buwan?',
      left: 'Gaano katagal bago ito matapos?',
      months: { lt4: 'Wala pang 4 na buwan', '4to12': '4 hanggang 12 buwan', gt12: 'Higit isang taon', unsure: 'Hindi sigurado' },
      advance: 'May cash advance ka ba sa amo ngayong buwan?',
      paluwagan: 'Naghuhulog ka ba sa paluwagan?',
      remit: 'Nagpapadala ka ba ng pera sa pamilya?',
      remitHint: 'Sa probinsya o sa abroad.',
      no: 'Wala',
      yes: 'Meron',
      doYou: { no: 'Hindi', yes: 'Oo' },
      aMonth: 'Magkano sa isang buwan?',
      howMuch: 'Magkano?',
      next: 'Tuloy',
      back: 'Bumalik',
      error: 'Hindi na-save. Subukan ulit.'
   }
};
type Copy = (typeof COPY)['en'];

const track = (action: 'shown' | 'answered' | 'save_failed' | 'currency_switched', extra?: Record<string, unknown>) => {
   try {
      posthog.capture('pay_step', { action, ...extra });
   } catch {
      // Analytics must never block the step.
   }
};

/** Should the pay card show for this signed-in borrower? (switch pay_card, default off; once per person.) null = not known yet. */
export function usePayCard(enabled: boolean): { show: boolean | null; currency: string | null; done: () => void } {
   const [show, setShow] = useState<boolean | null>(null);
   const [currency, setCurrency] = useState<string | null>(null);
   useEffect(() => {
      if (!enabled) return;
      let live = true;
      void payCardState().then((s) => {
         if (!live) return;
         setCurrency(s.currency);
         setShow(s.show);
      });
      return () => {
         live = false;
      };
   }, [enabled]);
   return { show: enabled ? show : false, currency, done: () => setShow(false) };
}

/** The number in a box, in the currency it was typed in. */
const numberIn = (text: string, currency: string | null): number | null =>
   text === '' ? null : Math.min(Number(text), maxTyped(currency));

const amountOf = (v: YesAmountValue, currency: string | null): number | null =>
   v.yes === false ? 0 : v.yes && Number(v.text) > 0 ? numberIn(v.text, currency) : null;

/**
 * "Your pay" — three short screens over the loan request form, once per person: pay and what lands; loans taken
 * from pay; cash advance, paluwagan and money sent to family. A failed save shows one retry, then lets them go on
 * (the card comes back next time). `offered` = the currency of the country they are in: every box is in it, unless they
 * say they are paid in pesos. `familyPhp` = what they just said they send to family ("Your family"): then it is not asked again.
 */
export default function PayStep({
   onDone,
   offered = null,
   familyPhp = null
}: {
   onDone: () => void;
   offered?: string | null;
   familyPhp?: number | null;
}) {
   const { locale } = useLocalization();
   const lang = locale === 'fil' ? 'fil' : 'en';
   const copy: Copy = COPY[lang];
   const [pesos, setPesos] = useState(false);
   const currency = pesos ? null : offered;
   const [step, setStep] = useState(0);
   const [gross, setGross] = useState('');
   const [net, setNet] = useState('');
   const [noLoan, setNoLoan] = useState(false);
   const [loans, setLoans] = useState<PayLoan[]>([]);
   const [loanMonth, setLoanMonth] = useState('');
   const [monthsLeft, setMonthsLeft] = useState<MonthsLeft | null>(null);
   const [advance, setAdvance] = useState<{ yes: boolean | null; text: string }>({ yes: null, text: '' });
   const [paluwagan, setPaluwagan] = useState<{ yes: boolean | null; text: string }>({ yes: null, text: '' });
   const [remit, setRemit] = useState<{ yes: boolean | null; text: string }>({ yes: null, text: '' });
   // Offered another currency, this card is not in pesos and the family one is: then it asks as before.
   const sentKnown = offered ? null : familyPhp;
   const sent = sentKnown ?? amountOf(remit, currency);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [failedOnce, setFailedOnce] = useState(false);

   useEffect(() => track('shown'), []);

   const g = numberIn(gross, currency);
   const n = numberIn(net, currency);
   const netHigh = g != null && n != null && n > g;
   const lm = numberIn(loanMonth, currency);
   const ready = [
      g != null && g > 0 && n != null && n > 0 && !netHigh,
      noLoan || (loans.length > 0 && lm != null && lm > 0 && g != null && lm <= g && monthsLeft != null),
      amountOf(advance, currency) != null && amountOf(paluwagan, currency) != null && sent != null
   ][step];

   const toggleLoan = (l: PayLoan) => {
      setNoLoan(false);
      setLoans((now) => (now.includes(l) ? now.filter((x) => x !== l) : [...now, l]));
   };

   /** A number typed as yen is not that many pesos: every box starts again. */
   const switchCurrency = () => {
      setPesos(!pesos);
      setGross('');
      setNet('');
      setLoanMonth('');
      const again = (v: YesAmountValue): YesAmountValue => ({ ...v, text: '' });
      setAdvance(again);
      setPaluwagan(again);
      setRemit(again);
      track('currency_switched', { to: pesos ? offered : 'PHP' });
   };

   const finish = async () => {
      if (!ready || busy) return;
      if (step < 2) return setStep(step + 1);
      const typed: PayAnswers = {
         gross: g ?? 0,
         net: n ?? 0,
         loans: noLoan ? [] : PAY_LOANS.filter((l) => loans.includes(l)),
         loan_month: noLoan ? 0 : (lm ?? 0),
         months_left: noLoan ? null : monthsLeft,
         advance: amountOf(advance, currency) ?? 0,
         paluwagan: amountOf(paluwagan, currency) ?? 0,
         remit: sent ?? 0
      };
      const answers: PayAnswers = offered && pesos ? { ...typed, currency: 'PHP' } : answersIn(typed, currency);
      if (!validPayAnswers(answers)) return setError(copy.error);
      setBusy(true);
      const ok = await savePayAnswers(answers);
      setBusy(false);
      if (!ok && !failedOnce) {
         setFailedOnce(true);
         setError(copy.error);
         track('save_failed');
         return;
      }
      if (ok)
         track('answered', {
            loans: answers.loans.length,
            advance: answers.advance > 0,
            paluwagan: answers.paluwagan > 0,
            remit: answers.remit > 0,
            currency: currency ?? 'PHP'
         });
      onDone();
   };

   return (
      <div className="fixed inset-0 z-[1000] overflow-y-auto bg-dv2-page" data-step={step} data-testid="pay-step">
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            <div className="flex flex-col gap-5 overflow-hidden rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
               <ConnectHero image="/hippos/about-you/your-pay.webp" subtitle={`${step + 1}/3 · ${copy.steps[step]}`} title={copy.title} />

               {step === 0 ? (
                  <>
                     <Peso
                        currency={currency}
                        hint={copy.grossHint}
                        label={copy.gross}
                        onChange={setGross}
                        testId="pay-gross"
                        value={gross}
                     />
                     {offered ? <CurrencySwitch inPesos={pesos} lang={locale} offered={offered} onSwitch={switchCurrency} /> : null}
                     <Peso
                        currency={currency}
                        hint={copy.netHint}
                        invalid={netHigh}
                        label={copy.net}
                        onChange={setNet}
                        testId="pay-net"
                        value={net}
                     />
                     {netHigh ? <p className="-mt-3 text-[13px] font-semibold text-[#c2410c]">{copy.netHigh}</p> : null}
                  </>
               ) : null}

               {step === 1 ? (
                  <>
                     <div className="flex flex-col gap-2" data-testid="pay-loans">
                        <span className={labelClass}>
                           {copy.loans}
                           <span className="block text-[12px] font-semibold text-[#8c7fa3]">{copy.loansHint}</span>
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                           {PAY_LOANS.map((l) => (
                              <button
                                 aria-pressed={loans.includes(l)}
                                 className={chip(loans.includes(l))}
                                 key={l}
                                 onClick={() => toggleLoan(l)}
                                 type="button"
                              >
                                 <ChipText picture={ANSWER_ICONS.payLoans[l]} text={copy.loan[l]} />
                              </button>
                           ))}
                           <button
                              aria-pressed={noLoan}
                              className={`col-span-2 ${chip(noLoan)}`}
                              onClick={() => {
                                 setNoLoan(true);
                                 setLoans([]);
                                 setLoanMonth('');
                                 setMonthsLeft(null);
                              }}
                              type="button"
                           >
                              <ChipText picture={ANSWER_ICONS.payLoans.none} text={copy.none} />
                           </button>
                        </div>
                     </div>
                     {loans.length ? (
                        <>
                           <Peso
                              currency={currency}
                              invalid={lm != null && g != null && lm > g}
                              label={copy.loanMonth}
                              onChange={setLoanMonth}
                              testId="pay-loan-month"
                              value={loanMonth}
                           />
                           <div className="flex flex-col gap-2" data-testid="pay-months-left">
                              <span className={labelClass}>{copy.left}</span>
                              <div aria-label={copy.left} className="grid grid-cols-2 gap-2" role="radiogroup">
                                 {MONTHS_LEFT.map((m) => (
                                    <button
                                       aria-checked={monthsLeft === m}
                                       className={chip(monthsLeft === m)}
                                       key={m}
                                       onClick={() => setMonthsLeft(m)}
                                       role="radio"
                                       type="button"
                                    >
                                       {copy.months[m]}
                                    </button>
                                 ))}
                              </div>
                           </div>
                        </>
                     ) : null}
                  </>
               ) : null}

               {step === 2 ? (
                  <>
                     <YesAmount
                        ask={copy.howMuch}
                        currency={currency}
                        words={copy}
                        label={copy.advance}
                        onChange={setAdvance}
                        picture="cash"
                        testId="pay-advance"
                        value={advance}
                     />
                     <YesAmount
                        ask={copy.aMonth}
                        currency={currency}
                        words={copy.doYou}
                        label={copy.paluwagan}
                        onChange={setPaluwagan}
                        picture="co-op"
                        testId="pay-paluwagan"
                        value={paluwagan}
                     />
                     {sentKnown == null ? (
                        <YesAmount
                           ask={copy.aMonth}
                           currency={currency}
                           words={copy.doYou}
                           hint={copy.remitHint}
                           label={copy.remit}
                           onChange={setRemit}
                           picture="send"
                           testId="pay-remit"
                           value={remit}
                        />
                     ) : null}
                  </>
               ) : null}

               {error ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{error}</p> : null}

               <PrimaryButton busy={busy} disabled={!ready || busy} onClick={() => void finish()}>
                  {busy ? <Loader2 className="mx-auto size-5 animate-spin" /> : copy.next}
               </PrimaryButton>
               {step > 0 ? (
                  <button
                     className="-mt-2 text-center text-[14px] font-bold text-[#7b6b8c]"
                     onClick={() => setStep(step - 1)}
                     type="button"
                  >
                     {copy.back}
                  </button>
               ) : null}
            </div>
         </div>
      </div>
   );
}
