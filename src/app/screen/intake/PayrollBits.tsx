// SIGN-UP PAYROLL PATH (switch signup_payroll_path, people with a job): the cards' bodies. The rules live in
// src/lib/intake/cards.ts (PAYROLL_CARDS) and the pay card's checks in src/lib/intake/payroll.ts (the loan form's
// "How do you get paid?" checks, the same file on the server). The pay card reuses the loan form card's parts
// (PayPlacePicker, moneyParts); who sends it is their employer, by the company they named on the job card.
import { type ReactNode, useRef, useState } from 'react';

import { chip, ChoiceChips, Label, NameBox, Peso } from '@/components/aboutYou/moneyParts';
import { NO_PLACE, type PayPlace, PayPlacePicker, placeAccount, placeBad, placeReady } from '@/components/aboutYou/PayPlacePicker';

import { PAYROLL, UI } from '@/app/screen/intake/copy';
import { OptionList, PesoBox } from '@/app/screen/intake/IntakeInputs';
import { type AbroadRoute, type AbroadVia, famnameOk, type IntakeAnswers, type Lang, MAX_FILES, OPTIONS, validAbroad } from '@/lib/intake/cards';
import {
   accountName,
   daysWanted,
   hasLinkText,
   hasNameLeft,
   isPayerName,
   nameText,
   PAY_BANKS,
   PAY_MAX_PESOS,
   PAY_WHEN,
   PAY_WHERE,
   type PayRoute,
   payRouteMonth,
   type PayWhen,
   tapPayday,
   validPayRoute
} from '@/lib/intake/payroll';
import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
const DAYS = Array.from({ length: 30 }, (_, i) => i + 1);
/** The history card's file types (IntakeCard's DOC_ACCEPT). */
const DOC_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

/** The picker's value for a saved answer (a bank not on the list is "another one", typed). Pure. */
const placeOf = (r: Pick<PayRoute, 'where' | 'account'> | null | undefined): PayPlace => {
   if (!r) return NO_PLACE;
   if (r.where !== 'bank') return { where: r.where, bank: null, bankText: '' };
   const known = PAY_BANKS.find((b) => b.toLowerCase() === (r.account ?? '').toLowerCase());
   return known ? { where: 'bank', bank: known, bankText: '' } : { where: 'bank', bank: 'other', bankText: r.account ?? '' };
};

/** "What kind of job?": a tap, then the company's name (refused like the pay card's payer name). */
// Never recorded: their employer, pay, bank and who pays them (ph-no-capture: PostHog, data-clarity-mask: Clarity), as
// the loan form's pay card (PayRouteStep). `contents` keeps the card's own layout.
export function JobKindCard({
   value,
   guess,
   lang,
   onCommit
}: {
   value: IntakeAnswers['jobkind'] | undefined;
   /** What they typed at "What is your job?" (jobkindGuess): asked back as one tap when the kind and company are known. */
   guess?: { v: 'bpo' | 'va' | 'other' | null; company: string | null } | null;
   lang: Lang;
   onCommit: (v: NonNullable<IntakeAnswers['jobkind']>) => void;
}) {
   const start = value ?? (guess?.v ? { v: guess.v, company: guess.company ?? '' } : null);
   const [kind, setKind] = useState<'bpo' | 'va' | 'other' | null>(start?.v ?? null);
   const [company, setCompany] = useState(start?.company ?? '');
   const [tried, setTried] = useState(false);
   // The job asked once: kind and company already said (and nothing answered here yet) → "… at {company}. Right?".
   const [confirm, setConfirm] = useState(!value && Boolean(guess?.v && guess.company));
   const name = nameText(company);
   // Review P9: a link is refused here as the server refuses it (one rule: hasLinkText), with its own line.
   const link = hasLinkText(name);
   // Review A8 / B1: something left after the legal-form words ("Inc", "Philippines Inc", "A" are refused; "J&T", "3M",
   // "Global Services", "株式会社" are names), one rule with the server (hasNameLeft / app_private.intake_name_left_ok).
   const general = !link && name.length >= 2 && !hasNameLeft(name);
   const bad = link || general || !isPayerName(name) || name.length < 2 || name.length > 60;
   if (confirm && guess?.v && guess.company) {
      const label = OPTIONS.jobkind.find((o) => o.id === guess.v)?.label ?? { en: guess.v, fil: guess.v };
      const kindWords = guess.v === 'other' ? { en: 'A job', fil: 'Trabaho' } : label; // FIL: NEEDS A NATIVE SPEAKER CHECK
      return (
         <div className="ph-no-capture contents" data-clarity-mask="true">
            <p className="text-[17px] font-semibold leading-snug text-[#3b2f4a]" data-testid="intake-job-confirm">
               {PAYROLL.jobRight(kindWords, guess.company)[lang]}
            </p>
            <PrimaryButton onClick={() => onCommit({ v: guess.v as 'bpo' | 'va' | 'other', company: guess.company as string })}>{PAYROLL.yes[lang]}</PrimaryButton>
            <button className="min-h-[44px] text-center text-[14px] font-semibold text-[#7661f9] underline" onClick={() => setConfirm(false)} type="button">
               {PAYROLL.change[lang]}
            </button>
         </div>
      );
   }
   return (
      <div className="ph-no-capture contents" data-clarity-mask="true">
         <OptionList lang={lang} onPick={(id) => setKind(id as 'bpo' | 'va' | 'other')} options={OPTIONS.jobkind} value={kind} />
         {kind ? (
            <NameBox
               bad={tried && bad ? (link ? PAYROLL.companyLink : general && isPayerName(name) ? PAYROLL.companyGeneral : PAYROLL.companyBad)[lang] : null}
               hint={PAYROLL.companyHint[lang]}
               label={PAYROLL.company[lang]}
               maxLength={60}
               onChange={(v) => {
                  setCompany(v);
                  setTried(false);
               }}
               testId="intake-company"
               value={company}
            />
         ) : null}
         <PrimaryButton
            disabled={!kind || !name}
            onClick={() => {
               if (!kind) return;
               if (bad) return setTried(true);
               onCommit({ v: kind, company: name });
            }}
         >
            {UI.next[lang]}
         </PrimaryButton>
      </div>
   );
}

/**
 * "How do you get paid?": where it arrives, how often, the paydays and how much each time, on one card. Paid twice a
 * month or every week: asked back as a month ("₱9,000 each time = ₱18,000 a month. Right?"). Sent by their employer.
 */
export function PayRouteCard({
   value,
   company,
   lang,
   onCommit,
   top,
   topReady = true,
   sender,
   pesos = false,
   placeAsk,
   topOk
}: {
   value: Pick<PayRoute, 'where' | 'account' | 'when' | 'days' | 'amount'> | undefined;
   company: string;
   lang: Lang;
   onCommit: (v: PayRoute) => void;
   /** A CLIENT ABROAD: their own questions above the pay card's (how it reaches them, the client), and whether they are done. */
   top?: ReactNode;
   topReady?: boolean;
   /** Who sends it (default: their employer, by the company on the job card). */
   sender?: Pick<PayRoute, 'who' | 'from'>;
   /** The amount asked in pesos ("About how much lands each time, in pesos?"). */
   pesos?: boolean;
   /** Another question above the places (a client abroad: "Where do you take it out?"). */
   placeAsk?: { label: string; hint: string };
   /**
    * The questions above (`top`) checked first, on this view (review A6): false = stop here, before the month is asked
    * back, so their own line under the field is seen and the card stays.
    */
   topOk?: () => boolean;
}) {
   const [place, setPlace] = useState<PayPlace>(placeOf(value));
   const [when, setWhen] = useState<PayWhen | null>(value?.when ?? null);
   const [days, setDays] = useState<number[]>(value?.days ?? []);
   const [amountText, setAmountText] = useState(value?.amount ? String(value.amount) : '');
   const [tried, setTried] = useState(false);
   const [askMonth, setAskMonth] = useState(false);
   const [again, setAgain] = useState(false);
   // Review P9: a bank typed as a link ("bit.ly/…") is refused here as the server refuses it, with its own line.
   const [linkBad, setLinkBad] = useState(false);
   const want = daysWanted(when);
   const amount = amountText === '' ? 0 : Math.min(Number(amountText), PAY_MAX_PESOS);
   const route: Partial<PayRoute> = {
      where: place.where ?? undefined,
      account: placeAccount(place),
      when: when ?? undefined,
      days,
      amount,
      who: sender?.who ?? 'employer',
      from: sender ? sender.from : company
   };
   const ready = topReady && placeReady(place) && when != null && days.length === want && amount > 0;
   const save = () => {
      if (!ready) return;
      if (topOk && !topOk()) return;
      if (placeBad(place)) return setTried(true);
      if (hasLinkText(route.account)) return setLinkBad(true);
      if (!validPayRoute(route)) return setTried(true);
      if ((when === 'twice' || when === 'weekly') && !askMonth) return setAskMonth(true);
      onCommit(route as PayRoute);
   };
   if (askMonth && (when === 'twice' || when === 'weekly')) {
      const month = payRouteMonth({ when, amount });
      return (
         <div className="ph-no-capture contents" data-clarity-mask="true">
            <p className="text-center text-[20px] font-bold text-[#2d2438] dark:text-white" data-testid="intake-pay-month" role="status">
               {(when === 'twice' ? PAYROLL.monthTwice : PAYROLL.monthWeekly)(peso(amount), peso(month))[lang]}
            </p>
            <PrimaryButton onClick={() => onCommit(route as PayRoute)}>{PAYROLL.monthYes[lang]}</PrimaryButton>
            <GhostButton
               onClick={() => {
                  setAmountText('');
                  setAgain(true);
                  setAskMonth(false);
               }}
            >
               {PAYROLL.monthNo[lang]}
            </GhostButton>
         </div>
      );
   }
   return (
      <div className="ph-no-capture contents" data-clarity-mask="true">
         {top}
         {topReady ? (
            <PayPlacePicker
               ask={placeAsk}
               lang={lang}
               onChange={(next) => {
                  setPlace(next);
                  setTried(false);
                  setLinkBad(false);
               }}
               options={PAY_WHERE}
               tried={tried}
               value={place}
            />
         ) : null}
         {linkBad ? (
            <span className="text-[13px] font-semibold text-[#c2410c]" data-testid="intake-pay-link" role="alert">
               {PAYROLL.nameLink[lang]}
            </span>
         ) : null}
         {topReady && placeReady(place) ? (
            <ChoiceChips
               label={PAYROLL.when[lang]}
               onPick={(w) => {
                  if (w !== when) {
                     setAmountText('');
                     setAgain(false);
                  }
                  setWhen(w);
                  setDays((now) => (now.length === daysWanted(w) ? now : []));
               }}
               options={PAY_WHEN.map((id) => ({ id, text: PAYROLL.often[id][lang] }))}
               testId="intake-pay-when"
               value={when}
            />
         ) : null}
         {want > 0 ? (
            <div aria-label={(want === 2 ? PAYROLL.days : PAYROLL.day)[lang]} className="flex flex-col gap-2" data-testid="intake-pay-days" role="group">
               <Label text={(want === 2 ? PAYROLL.days : PAYROLL.day)[lang]} />
               <div className="grid grid-cols-7 gap-1.5">
                  {DAYS.map((d) => (
                     <button
                        aria-pressed={days.includes(d)}
                        className={`${chip(days.includes(d))} !min-h-[44px] !px-0`}
                        key={d}
                        onClick={() => setDays((now) => tapPayday(now, d, want))}
                        type="button"
                     >
                        {d}
                     </button>
                  ))}
                  <button
                     aria-pressed={days.includes(31)}
                     className={`col-span-5 ${chip(days.includes(31))} !min-h-[44px] !px-1`}
                     onClick={() => setDays((now) => tapPayday(now, 31, want))}
                     type="button"
                  >
                     {PAYROLL.lastDay[lang]}
                  </button>
               </div>
            </div>
         ) : null}
         {when && days.length === want ? (
            <Peso
               hint={(again ? PAYROLL.amountOne : PAYROLL.amountHint)[lang]}
               label={
                  (when === 'changes' ? (pesos ? PAYROLL.pesosMonth : PAYROLL.amountMonth) : pesos ? PAYROLL.pesosEach : PAYROLL.amount)[
                     lang
                  ]
               }
               onChange={(v) => setAmountText(v === '' ? '' : String(Math.min(Number(v), PAY_MAX_PESOS)))}
               testId="intake-pay-amount"
               value={amountText}
            />
         ) : null}
         <PrimaryButton disabled={!ready} onClick={save}>
            {UI.next[lang]}
         </PrimaryButton>
      </div>
   );
}

/**
 * A CLIENT ABROAD, "How does your client pay you?" ("Your pay, not your loan."): the service (Wise, PayPal, Payoneer, Upwork, a remittance, a bank
 * transfer), the client's name (the job card's company to start with; refused like a company's name), then the pay
 * card's own questions: where they take it out ("Where do you take it out?"), how often, the days and about how much each time in pesos. Kept in the sign-up
 * answers only (never the profile's pay card).
 */
export function AbroadCard({
   value,
   company,
   lang,
   onCommit
}: {
   value: AbroadRoute | undefined;
   company: string;
   lang: Lang;
   onCommit: (v: AbroadRoute) => void;
}) {
   const [via, setVia] = useState<AbroadVia | null>(value?.via ?? null);
   const [client, setClient] = useState(value?.client ?? company);
   const [tried, setTried] = useState(false);
   const name = nameText(client);
   // Review A6: every refusal of the client's name has its own line under the field, and the card stays (as P9).
   const link = hasLinkText(name);
   const general = !link && name.length >= 2 && !hasNameLeft(name);
   const bad = link || general || !isPayerName(name) || name.length < 2 || name.length > 60;
   const top = (
      <>
         <OptionList lang={lang} onPick={(id) => setVia(id as AbroadVia)} options={OPTIONS.abroadvia} value={via} />
         {via ? (
            <NameBox
               bad={tried && bad ? (link ? PAYROLL.clientLink : general && isPayerName(name) ? PAYROLL.clientGeneral : PAYROLL.companyBad)[lang] : null}
               hint={PAYROLL.clientHint[lang]}
               label={PAYROLL.client[lang]}
               maxLength={60}
               onChange={(v) => {
                  setClient(v);
                  setTried(false);
               }}
               testId="intake-client"
               value={client}
            />
         ) : null}
      </>
   );
   return (
      <PayRouteCard
         company={name}
         lang={lang}
         onCommit={(r) => {
            if (!via) return;
            if (bad) return setTried(true);
            const out: AbroadRoute = {
               via,
               client: name,
               where: r.where,
               account: r.account,
               when: r.when,
               days: r.days,
               amount: r.amount
            };
            if (!validAbroad(out)) return setTried(true);
            onCommit(out);
         }}
         pesos
         placeAsk={{ label: PAYROLL.takeOut[lang], hint: PAYROLL.takeOutHint[lang] }}
         sender={{ who: 'customers', from: null }}
         top={top}
         topOk={() => {
            if (!bad) return true;
            setTried(true);
            return false;
         }}
         topReady={via ? name.length >= 2 : false}
         value={value}
      />
   );
}

/**
 * "Your pay", after their history is read. Found: the title, "Thank you.", Continue (no lines: the team sees them).
 * Not seen here: "Add another screenshot" (read again with the first), then two links: change the account their pay
 * lands in (then that account's history is asked), or go on anyway (the team then checks it by hand).
 */
export function PayMatchCard({
   view,
   route,
   path,
   lang,
   busy = false,
   error = null,
   onCommit,
   onChangeAccount,
   onAddShot
}: {
   /** cards.ts payMatchView: found / not_seen / ask_period / neutral. */
   view: 'found' | 'not_seen' | 'ask_period' | 'neutral';
   route: PayRoute;
   path: string;
   lang: Lang;
   /** A screenshot being sent or read now. */
   busy?: boolean;
   error?: string | null;
   onCommit: (v: NonNullable<IntakeAnswers['paymatch']>) => void;
   onChangeAccount: (place: Pick<PayRoute, 'where' | 'account'>) => void;
   /** One more screenshot of the same history (read again together with the first). */
   onAddShot?: (files: File[]) => void;
}) {
   const fileRef = useRef<HTMLInputElement>(null);
   const [changing, setChanging] = useState(false);
   const [place, setPlace] = useState<PayPlace>(NO_PLACE);
   const [tried, setTried] = useState(false);
   const account = accountName(route) ?? '';
   if (changing)
      return (
         <div className="ph-no-capture contents" data-clarity-mask="true">
            <PayPlacePicker
               lang={lang}
               notBank={route.where === 'bank' ? (route.account ?? undefined) : undefined}
               onChange={(next) => {
                  setPlace(next);
                  setTried(false);
               }}
               options={PAY_WHERE.filter((w) => w !== 'cash')}
               tried={tried}
               value={place}
            />
            <PrimaryButton
               disabled={!placeReady(place)}
               onClick={() => {
                  if (placeBad(place) || !place.where) return setTried(true);
                  onChangeAccount({ where: place.where, account: placeAccount(place) });
               }}
            >
               {PAYROLL.save[lang]}
            </PrimaryButton>
            <GhostButton onClick={() => setChanging(false)}>{UI.back[lang]}</GhostButton>
         </div>
      );
   // Found, or anything that waits for a person: Continue, and nothing said about it.
   if (view === 'found' || view === 'neutral')
      return <PrimaryButton onClick={() => onCommit({ v: 'ok', path })}>{PAYROLL.continue[lang]}</PrimaryButton>;
   // The payslip's payday is not on the history: one ask for it (asked once), or go on.
   const link = 'min-h-[44px] text-center text-[14px] font-semibold text-[#7661f9] underline disabled:opacity-50';
   return (
      <div className="ph-no-capture contents" data-clarity-mask="true">
         <input
            accept={DOC_ACCEPT}
            className="hidden"
            data-testid="intake-paymatch-file"
            multiple
            onChange={(e) => {
               const files = e.target.files ? Array.from(e.target.files).slice(0, MAX_FILES.gcash) : [];
               if (fileRef.current) fileRef.current.value = '';
               if (files.length && onAddShot) onAddShot(files);
            }}
            ref={fileRef}
            type="file"
         />
         {error ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{error}</p> : null}
         <div className="flex flex-col gap-1.5">
            <PrimaryButton disabled={busy || !onAddShot} onClick={() => fileRef.current?.click()}>
               {busy ? UI.checking[lang] : PAYROLL.addShot[lang]}
            </PrimaryButton>
            {view === 'not_seen' ? <p className="text-center text-[14px] text-[#594d65] dark:text-[#d9cfe8]">{PAYROLL.addShotSub[lang]}</p> : null}
         </div>
         <div className="flex flex-col">
            {view === 'not_seen' ? (
               <button className={link} disabled={busy} onClick={() => setChanging(true)} type="button">
                  {PAYROLL.notAccount(account)[lang]}
               </button>
            ) : null}
            <button className={link} disabled={busy} onClick={() => onCommit({ v: 'anyway', path })} type="button">
               {PAYROLL.anyway[lang]}
            </button>
         </div>
      </div>
   );
}

/** "Do you send money to family each month?": No (goes on), or Yes and about how much. */
export function FamSendCard({
   value,
   lang,
   onCommit
}: {
   value: IntakeAnswers['famsend'] | undefined;
   lang: Lang;
   onCommit: (v: NonNullable<IntakeAnswers['famsend']>, auto: boolean) => void;
}) {
   const [has, setHas] = useState<'yes' | 'no' | null>(value?.has ?? null);
   const [amount, setAmount] = useState<number | null>(value?.has === 'yes' ? value.amount : null);
   return (
      <div className="ph-no-capture contents" data-clarity-mask="true">
         <OptionList
            lang={lang}
            onPick={(id) => {
               if (id === 'no') {
                  setHas('no');
                  onCommit({ has: 'no', amount: null }, true);
               } else setHas('yes');
            }}
            options={[
               { id: 'no', label: PAYROLL.famNo },
               { id: 'yes', label: PAYROLL.famYes }
            ]}
            value={has}
         />
         {has === 'yes' ? (
            <>
               <PesoBox id="intake-famsend" label={PAYROLL.famAmount} lang={lang} onChange={setAmount} value={amount} />
               <PrimaryButton disabled={!amount || amount <= 0} onClick={() => amount && onCommit({ has: 'yes', amount }, false)}>
                  {UI.next[lang]}
               </PrimaryButton>
            </>
         ) : null}
      </div>
   );
}

/** FAMILY MONEY: the first name of who sends it (refused like the pay card's name: not "mama", "family", "ok"). */
export function FamNameCard({ value, lang, onCommit }: { value: string | undefined; lang: Lang; onCommit: (v: string) => void }) {
   const [name, setName] = useState(value ?? '');
   const [tried, setTried] = useState(false);
   const clean = nameText(name);
   const bad = !famnameOk(clean);
   return (
      <div className="ph-no-capture contents" data-clarity-mask="true">
         <NameBox
            bad={tried && bad ? (hasLinkText(clean) ? PAYROLL.nameLink : PAYROLL.famnameBad)[lang] : null}
            label={PAYROLL.famnameLabel[lang]}
            maxLength={40}
            onChange={(v) => {
               setName(v);
               setTried(false);
            }}
            testId="intake-famname"
            value={name}
         />
         <PrimaryButton
            disabled={!clean}
            onClick={() => {
               if (bad) return setTried(true);
               onCommit(clean);
            }}
         >
            {UI.next[lang]}
         </PrimaryButton>
      </div>
   );
}
