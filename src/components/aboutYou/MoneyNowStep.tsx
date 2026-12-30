import { useEffect, useRef, useState } from 'react';

import { Loader2 } from 'lucide-react';
import posthog from 'posthog-js';

import {
   appWhyChips,
   chipsOf,
   HOME_LINE,
   linePieces,
   MONEY_NOW_COPY,
   type MoneyNowCopy,
   recheckLines
} from '@/components/aboutYou/moneyNowCopy';
import { answersFrom, changeDraft, draftFrom, type MoneyNowDraft, screenReady } from '@/components/aboutYou/moneyNowDraft';
import { chip, ChipText, ChoiceChips, Label, Peso } from '@/components/aboutYou/moneyParts';
import RentHow from '@/components/aboutYou/RentHow';
import { useRentHow } from '@/components/aboutYou/useRentHow';

import { useLocalization } from '@/i18n/LocalizationProvider';
import { isRentHome, OPTIONS, RENT_HOMES } from '@/lib/intake/cards';
import { ANSWER_ICONS, type AnswerIcons, BACKUP_ICONS, paybackIcons } from '@/lib/intake/icons';
import {
   CHECKIN_HOURS,
   type CheckinAnswers,
   checkinBackupOptions,
   checkinPaybackOptions,
   type CheckinState,
   loanCheckinState,
   owesApp,
   saveLoanCheckin,
   validCheckin
} from '@/lib/loanCheckin';
import { ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';

const track = (action: 'shown' | 'answered' | 'save_failed', extra?: Record<string, unknown>) => {
   try {
      posthog.capture('money_now_step', { action, ...extra });
   } catch {
      // Analytics must never block the step.
   }
};

/**
 * Should the "Your money now" card show for this signed-in borrower (switch returning_card, default off)? Asked once
 * when the board loads. mode null = not known yet; 'none' = no card.
 */
export function useMoneyNowCard(enabled: boolean): { mode: CheckinState['mode'] | null; known: Partial<CheckinAnswers>; done: () => void } {
   const [state, setState] = useState<CheckinState | null>(null);
   useEffect(() => {
      if (!enabled) return;
      let live = true;
      void loanCheckinState().then((s) => {
         if (live) setState(s);
      });
      return () => {
         live = false;
      };
   }, [enabled]);
   return {
      mode: enabled ? (state?.mode ?? null) : 'none',
      known: state?.known ?? {},
      done: () => setState({ mode: 'none', known: {} })
   };
}

/** Multi-pick chips: tap to add, tap again to take away. */
function MultiChips({
   label,
   hint,
   options,
   value,
   onChange,
   testId,
   icons
}: {
   label: string;
   hint?: string;
   /** A picture before each answer, by its id. */
   icons?: AnswerIcons;
   options: ReadonlyArray<{ id: string; text: string }>;
   value: string[];
   onChange: (v: string[]) => void;
   testId: string;
}) {
   return (
      <div className="flex flex-col gap-2" data-testid={testId}>
         <Label hint={hint} text={label} />
         <div className="grid grid-cols-2 gap-2">
            {options.map((o, i) => (
               <button
                  aria-pressed={value.includes(o.id)}
                  className={`${chip(value.includes(o.id))} ${options.length % 2 === 1 && i === options.length - 1 ? 'col-span-2' : ''}`}
                  key={o.id}
                  onClick={() => onChange(value.includes(o.id) ? value.filter((x) => x !== o.id) : [...value, o.id])}
                  type="button"
               >
                  <ChipText picture={icons?.[o.id]} text={o.text} />
               </button>
            ))}
         </div>
      </div>
   );
}

/** GScore: a number box (0-1,000) or "I don't know". */
function GScoreBox({ copy, d, set }: { copy: MoneyNowCopy; d: MoneyNowDraft; set: (p: Partial<MoneyNowDraft>) => void }) {
   const high = d.gscore !== '' && Number(d.gscore) > 1000;
   return (
      <div className="flex flex-col gap-2" data-testid="money-gscore">
         <Label hint={copy.gscoreHint} text={copy.gscore} />
         <div className="grid grid-cols-2 gap-2">
            <input
               aria-invalid={high}
               aria-label={copy.gscore}
               className={`min-h-12 w-full min-w-0 rounded-[14px] border-2 bg-white px-4 text-[20px] font-extrabold text-[#3b2f4a] outline-none placeholder:text-[#c9bef9] focus:border-[#7661f9] dark:bg-[#1b1526] dark:text-[#f5f0ff] ${
                  high ? 'border-[#c2410c]' : 'border-[#e2dcee] dark:border-[#3a2d4f]'
               }`}
               enterKeyHint="done"
               inputMode="numeric"
               onChange={(e) => set({ gscore: e.target.value.replace(/\D/g, '').slice(0, 4), gscoreDunno: false })}
               onFocus={(event) => {
                  const el = event.currentTarget;
                  setTimeout(() => el.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 300);
               }}
               placeholder="0"
               value={d.gscore}
            />
            <button
               aria-pressed={d.gscoreDunno}
               className={chip(d.gscoreDunno)}
               onClick={() => set({ gscoreDunno: !d.gscoreDunno, gscore: '' })}
               type="button"
            >
               {copy.gscoreDunno}
            </button>
         </div>
      </div>
   );
}

/**
 * "Your money now" — five short screens over the loan request form for a returning borrower (switch returning_card):
 * work, home costs, extra income, what they owe (and lending apps, GScore), and how they'll repay this loan. Pre-filled
 * with what we know. After a later loan only "Still the same?" (five lines) and then the last screen. A failed save
 * shows one retry, then lets them go on (the card comes back next time).
 */
export default function MoneyNowStep({
   mode,
   known,
   onDone,
   onClose
}: {
   mode: 'full' | 'recheck';
   known: Partial<CheckinAnswers>;
   /** `saved` is false when the save failed twice and they went on anyway (the card comes back next time). */
   onDone: (saved: boolean) => void;
   /** Opened from the dashboard (not over the loan form): a small "Later" on the first screen closes it unsaved. */
   onClose?: () => void;
}) {
   const { locale } = useLocalization();
   const lang = locale === 'fil' ? 'fil' : 'en';
   const copy: MoneyNowCopy = MONEY_NOW_COPY[lang];
   const canRecheck = mode === 'recheck' && validCheckin(known);
   /** -1 = "Still the same?"; 0-4 = the five screens. */
   const [step, setStep] = useState(canRecheck ? -1 : 0);
   const [same, setSame] = useState(false);
   const [d, setD] = useState<MoneyNowDraft>(() => draftFrom(known));
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [failedOnce, setFailedOnce] = useState(false);
   const scroller = useRef<HTMLDivElement | null>(null);

   useEffect(() => track('shown', { mode: canRecheck ? 'recheck' : 'full' }), [canRecheck]);
   // Each screen starts at its top (the overlay scrolls, not the page).
   useEffect(() => {
      scroller.current?.scrollTo?.({ top: 0 });
   }, [step]);

   const set = (patch: Partial<MoneyNowDraft>) => {
      setError('');
      setD((now) => changeDraft(now, patch));
   };
   const a = answersFrom(d);
   const ready = step >= 0 && screenReady(d, step);
   // "How do you pay it?" under the rent: asked when this card opens, so the answer is here before the home costs screen.
   const paysRent = d.rentMode === 'pay' || d.rentMode === 'share';
   const rentHow = useRentHow(step >= 0, step === 1 && paysRent);

   const finish = async () => {
      if (!ready || busy) return;
      if (step < 4) return setStep(step + 1);
      if (!validCheckin(a)) return setError(copy.error);
      setBusy(true);
      const ok = await saveLoanCheckin(a, same);
      setBusy(false);
      if (!ok && !failedOnce) {
         setFailedOnce(true);
         setError(copy.error);
         track('save_failed');
         return;
      }
      if (ok) track('answered', { same, work: a.work, debts: a.debts.has, app: a.app.used, gscore: a.app.gscore != null });
      onDone(ok);
   };

   const back = () => {
      setError('');
      // From the last screen after "Still the same", or the first after "Something changed": back to the five lines.
      if ((step === 4 && same) || (step === 0 && canRecheck)) return setStep(-1);
      setStep(step - 1);
   };

   const subtitle = step < 0 ? copy.recheckStep : `${step + 1}/5 · ${copy.steps[step]}`;
   const owes = owesApp(a);

   return (
      <div className="fixed inset-0 z-[1000] overflow-y-auto bg-dv2-page" data-step={step} data-testid="money-now-step" ref={scroller}>
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            {/* overflow-clip, not hidden: the button row below must stay sticky above the phone's keyboard. */}
            <div className="flex flex-col gap-5 overflow-clip rounded-[20px] bg-white px-5 pt-5 dark:bg-dv2-card">
               <ConnectHero image="/hippos/about-you/money-now.webp" subtitle={subtitle} title={copy.title} />

               {step === -1 ? (
                  <ul className="flex flex-col gap-2" data-testid="money-recheck">
                     {recheckLines(known as CheckinAnswers, lang).map((l) => (
                        <li
                           className="rounded-[14px] border-2 border-[#e2dcee] px-4 py-2.5 dark:border-[#3a2d4f]"
                           data-line={l.key}
                           key={l.key}
                        >
                           <span
                              className="block text-[12px] font-bold uppercase tracking-wide text-[#8c7fa3]"
                              data-i18n-skip={l.key === 'home' ? true : undefined}
                           >
                              {l.key === 'home' ? (HOME_LINE[locale] ?? l.label) : l.label}
                           </span>
                           <span className="block text-[15px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">{linePieces(l.text)}</span>
                        </li>
                     ))}
                  </ul>
               ) : null}

               {step === 0 ? (
                  <>
                     <ChoiceChips
                        icons={ANSWER_ICONS.work}
                        label={copy.work}
                        onPick={(work) => set({ work })}
                        options={(['job', 'sell', 'family', 'none'] as const).map((id) => ({ id, text: copy.workOpt[id] }))}
                        testId="money-work"
                        value={d.work}
                     />
                     {d.work === 'job' || d.work === 'sell' ? (
                        <ChoiceChips
                           icons={ANSWER_ICONS.jobstart}
                           label={d.work === 'job' ? copy.jobHowLong : copy.sellHowLong}
                           onPick={(jobstart) => set({ jobstart })}
                           options={chipsOf(OPTIONS.jobstart, lang)}
                           testId="money-jobstart"
                           value={d.jobstart}
                        />
                     ) : null}
                     {d.work === 'job' ? (
                        <>
                           <ChoiceChips
                              cols={3}
                              icons={ANSWER_ICONS.worktime}
                              label={copy.jobType}
                              onPick={(wtype) => set({ wtype })}
                              options={chipsOf(OPTIONS.worktime, lang)}
                              testId="money-worktype"
                              value={d.wtype}
                           />
                           <ChoiceChips
                              cols={7}
                              label={copy.days}
                              onPick={(days) => set({ days })}
                              options={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: n, text: String(n) }))}
                              testId="money-days"
                              value={d.days}
                           />
                           <ChoiceChips
                              cols={3}
                              label={copy.hours}
                              onPick={(hours) => set({ hours })}
                              options={CHECKIN_HOURS.map((n) => ({
                                 id: n,
                                 text: n === 4 ? copy.hoursLow : n === 12 ? copy.hoursHigh : String(n)
                              }))}
                              testId="money-hours"
                              value={d.hours}
                           />
                        </>
                     ) : null}
                  </>
               ) : null}

               {step === 1 ? (
                  <>
                     <ChoiceChips
                        label={copy.rent}
                        onPick={(id) =>
                           set(isRentHome(id) ? { rentMode: 'none', rentHome: id, rentAmt: '' } : { rentMode: id, rentHome: null })
                        }
                        options={(['pay', 'share', ...RENT_HOMES] as const).map((id) => ({ id, text: copy.rentOpt[id] }))}
                        testId="money-rent"
                        value={d.rentMode === 'none' ? d.rentHome : d.rentMode}
                     />
                     {paysRent ? (
                        <Peso
                           hint={copy.guess}
                           label={d.rentMode === 'share' ? copy.shareAmount : copy.rentAmount}
                           onChange={(rentAmt) => set({ rentAmt })}
                           testId="money-rent-amount"
                           value={d.rentAmt}
                        />
                     ) : null}
                     {paysRent ? <RentHow lang={lang} look="card" rent={rentHow} /> : null}
                     <div className="flex flex-col gap-2">
                        <Peso
                           disabled={d.billsNone === true}
                           hint={copy.guess}
                           label={copy.bills}
                           onChange={(billsAmt) => set({ billsAmt, billsNone: billsAmt === '' ? null : false })}
                           testId="money-bills"
                           value={d.billsAmt}
                        />
                        <button
                           aria-pressed={d.billsNone === true}
                           className={chip(d.billsNone === true)}
                           data-testid="money-bills-none"
                           onClick={() => set({ billsNone: d.billsNone === true ? null : true, billsAmt: '' })}
                           type="button"
                        >
                           {copy.billsNone}
                        </button>
                     </div>
                  </>
               ) : null}

               {step === 2 ? (
                  <>
                     <ChoiceChips
                        label={copy.side}
                        onPick={(sideHas) => set({ sideHas, ...(sideHas === 'no' ? { sideFrom: [], sideAmt: '' } : {}) })}
                        options={[
                           { id: 'no' as const, text: copy.no },
                           { id: 'yes' as const, text: copy.yes }
                        ]}
                        testId="money-side"
                        value={d.sideHas}
                     />
                     {d.sideHas === 'yes' ? (
                        <>
                           <MultiChips
                              hint={copy.tapAll}
                              icons={ANSWER_ICONS.sidefrom}
                              label={copy.sideFrom}
                              onChange={(sideFrom) => set({ sideFrom })}
                              options={chipsOf(OPTIONS.sidefrom, lang)}
                              testId="money-side-from"
                              value={d.sideFrom}
                           />
                           <Peso
                              hint={copy.guess}
                              label={copy.aMonth}
                              onChange={(sideAmt) => set({ sideAmt })}
                              testId="money-side-amount"
                              value={d.sideAmt}
                           />
                        </>
                     ) : null}
                  </>
               ) : null}

               {step === 3 ? (
                  <>
                     <ChoiceChips
                        hint={copy.oweHint}
                        label={copy.owe}
                        onPick={(debtsHas) => set({ debtsHas, ...(debtsHas === 'no' ? { debtsWho: [], debtsAmt: '', late: null } : {}) })}
                        options={[
                           { id: 'no' as const, text: copy.no },
                           { id: 'yes' as const, text: copy.yes }
                        ]}
                        testId="money-owe"
                        value={d.debtsHas}
                     />
                     {d.debtsHas === 'yes' ? (
                        <>
                           <MultiChips
                              hint={copy.tapAll}
                              icons={ANSWER_ICONS.owe}
                              label={copy.oweWho}
                              onChange={(debtsWho) => set({ debtsWho })}
                              options={chipsOf(OPTIONS.owe, lang)}
                              testId="money-owe-who"
                              value={d.debtsWho}
                           />
                           <Peso
                              hint={copy.guess}
                              label={copy.oweMonth}
                              onChange={(debtsAmt) => set({ debtsAmt })}
                              testId="money-owe-amount"
                              value={d.debtsAmt}
                           />
                           <ChoiceChips
                              label={copy.late}
                              onPick={(late) => set({ late })}
                              options={[
                                 { id: 'no' as const, text: copy.onTime },
                                 { id: 'yes' as const, text: copy.isLate }
                              ]}
                              testId="money-late"
                              value={d.late}
                           />
                        </>
                     ) : null}
                     {d.debtsHas != null ? (
                        owes ? (
                           <p className="-mb-2 text-[14px] font-black text-[#594d65] dark:text-[#d9cfe8]">{copy.appAbout}</p>
                        ) : (
                           <ChoiceChips
                              label={copy.appUsed}
                              onPick={(appUsed) =>
                                 set({
                                    appUsed,
                                    ...(appUsed === 'no' ? { appTotal: '', appWhy: null, gscore: '', gscoreDunno: false } : {})
                                 })
                              }
                              options={[
                                 { id: 'no' as const, text: copy.neverApp },
                                 { id: 'yes' as const, text: copy.usedApp }
                              ]}
                              testId="money-app"
                              value={d.appUsed}
                           />
                        )
                     ) : null}
                     {d.debtsHas != null && (owes || d.appUsed === 'yes') ? (
                        <>
                           <Peso
                              hint={owes ? undefined : copy.appTotalHint}
                              label={copy.appTotal}
                              onChange={(appTotal) => set({ appTotal })}
                              testId="money-app-total"
                              value={d.appTotal}
                           />
                           <ChoiceChips
                              label={copy.appWhy}
                              onPick={(appWhy) => set({ appWhy })}
                              options={appWhyChips(copy)}
                              testId="money-app-why"
                              value={d.appWhy}
                           />
                           <GScoreBox copy={copy} d={d} set={set} />
                        </>
                     ) : null}
                  </>
               ) : null}

               {step === 4 ? (
                  <>
                     <ChoiceChips
                        icons={paybackIcons(d.work)}
                        label={copy.payback}
                        onPick={(payback) => set({ payback })}
                        options={chipsOf(checkinPaybackOptions(a), lang)}
                        testId="money-payback"
                        value={d.payback}
                     />
                     <ChoiceChips
                        icons={BACKUP_ICONS}
                        label={copy.backup}
                        onPick={(backup) => set({ backup })}
                        options={chipsOf(checkinBackupOptions(a), lang)}
                        testId="money-backup"
                        value={d.backup}
                     />
                  </>
               ) : null}

               <div className="sticky bottom-0 -mx-5 flex flex-col gap-2 bg-white px-5 pb-5 pt-2 dark:bg-dv2-card">
                  {error ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{error}</p> : null}
                  {step === -1 ? (
                     <>
                        <PrimaryButton
                           data-testid="money-same"
                           onClick={() => {
                              setSame(true);
                              setD(draftFrom(known));
                              setStep(4);
                           }}
                        >
                           {copy.same}
                        </PrimaryButton>
                        <button
                           className="min-h-11 text-center text-[15px] font-bold text-[#6b55f7] underline underline-offset-4"
                           data-testid="money-changed"
                           onClick={() => {
                              setSame(false);
                              setStep(0);
                           }}
                           type="button"
                        >
                           {copy.changed}
                        </button>
                     </>
                  ) : (
                     <>
                        <PrimaryButton busy={busy} data-testid="money-next" disabled={!ready || busy} onClick={() => void finish()}>
                           {busy ? <Loader2 className="mx-auto size-5 animate-spin" /> : copy.next}
                        </PrimaryButton>
                        {step > 0 || canRecheck ? (
                           <button className="min-h-10 text-center text-[14px] font-bold text-[#7b6b8c]" onClick={back} type="button">
                              {copy.back}
                           </button>
                        ) : onClose ? (
                           <button
                              className="min-h-10 text-center text-[14px] font-bold text-[#7b6b8c]"
                              data-testid="money-close"
                              onClick={onClose}
                              type="button"
                           >
                              {copy.later}
                           </button>
                        ) : null}
                     </>
                  )}
               </div>
            </div>
         </div>
      </div>
   );
}
