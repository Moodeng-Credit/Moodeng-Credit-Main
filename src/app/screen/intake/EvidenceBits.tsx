// EVIDENCE sign-up cards (switch evidence_signup): the small pieces the new cards are drawn with, in the income
// questions' own styling (no statement-page CSS). Pure props: no Supabase, no switch reads, so they can be shown alone.
import { Fragment, type ReactNode, useEffect, useRef, useState } from 'react';

import { Banknote, Check, Landmark, Loader2 } from 'lucide-react';

import { datesText, EVIDENCE, pesoText, UI } from '@/app/screen/intake/copy';
import type { UploadState } from '@/app/screen/intake/IntakeCard';
import { OptionList, PesoBox, ShortText } from '@/app/screen/intake/IntakeInputs';
import type { Lang } from '@/lib/intake/cards';
import { AUTO_ADVANCE_MS } from '@/lib/intake/ui';
import { ANSWER_TEXT_MAX, answerOk, type Followup, lumpNeedsAmount, SOMETHING_ELSE } from '@/lib/intake/followups';
import type { SeenFacts } from '@/lib/intake/evidence';
import type { HowToStep } from '@/lib/statement/howto';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

/** "When did you **start** this job?" → the starred words bold. A string with no stars comes back unchanged. */
export const boldText = (text: string): ReactNode => {
   if (!text.includes('**')) return text;
   return text.split('**').map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>));
};

const linkClass = 'text-center text-[14px] font-semibold text-[#7661f9] underline';
const lineClass = 'rounded-[16px] bg-[#f4f1fb] px-4 py-3 text-[15px] text-[#3b2f4a] dark:bg-[#221a31] dark:text-[#f5f0ff]';

/** Where pay lands: logos before the options. */
const logo = (src: string) => <img alt="" className="size-7 rounded-[8px] object-contain" height={28} src={src} width={28} />;
const glyph = (icon: ReactNode) => (
   <span className="flex size-7 items-center justify-center rounded-[8px] bg-[#f3ecff] text-[#6b55f7] dark:bg-[#2a1740]">{icon}</span>
);
export const LANDS_ICONS: Record<string, ReactNode> = {
   gcash: logo('/bank-logos/gcash.webp'),
   maya: logo('/bank-logos/maya.webp'),
   bank: glyph(<Landmark aria-hidden className="size-4" />),
   cash: glyph(<Banknote aria-hidden className="size-4" />)
};

/** The how-to steps under an upload card (data from src/lib/statement/howto.ts), numbered. */
export function HowToSteps({ steps, lang }: { steps: readonly HowToStep[]; lang: Lang }) {
   if (!steps.length) return null;
   return (
      <ol className="flex flex-col gap-2" data-testid="evidence-howto">
         {steps.map((s, i) => (
            <li className="flex items-start gap-3 text-[15px] text-[#594d65] dark:text-[#d9cfe8]" key={s.en}>
               <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#6b55f7] text-[13px] font-bold text-white">
                  {i + 1}
               </span>
               <span className="pt-0.5">{s[lang]}</span>
            </li>
         ))}
      </ol>
   );
}

/** The ticks of "Here is what I see" (at most three), from the read the phone already has. */
export const seenTicks = (f: SeenFacts, lang: Lang): string[] =>
   [
      f.kind ? (EVIDENCE.kinds[f.kind]?.[lang] ?? null) : null,
      f.from && f.to ? datesText(f.from, f.to, lang) : null,
      f.moneyIn != null ? EVIDENCE.moneyIn(pesoText(f.moneyIn))[lang] : f.pay != null ? EVIDENCE.payIs(pesoText(f.pay))[lang] : null
   ]
      .filter((x): x is string => Boolean(x))
      .slice(0, 3);

/** R-SEEN: "Got it. Here is what I see." · ticks · Continue · "This is wrong". */
export function SeenRecap({ facts, lang, onContinue, onWrong }: { facts: SeenFacts; lang: Lang; onContinue: () => void; onWrong: () => void }) {
   const ticks = seenTicks(facts, lang);
   return (
      <div className="flex flex-col gap-3" data-testid="evidence-seen">
         <p className="text-[17px] text-[#3b2f4a] dark:text-[#f5f0ff]">{boldText(EVIDENCE.seenTitle[lang])}</p>
         <ul className="flex flex-col gap-2">
            {ticks.map((t) => (
               <li className={`${lineClass} flex items-center gap-2 font-semibold`} key={t}>
                  <Check aria-hidden className="size-5 shrink-0 text-[#2f7a3a] dark:text-[#8fe0a0]" />
                  {t}
               </li>
            ))}
         </ul>
         <PrimaryButton onClick={onContinue}>{UI.continue[lang]}</PrimaryButton>
         <button className={linkClass} onClick={onWrong} type="button">
            {EVIDENCE.seenWrong[lang]}
         </button>
      </div>
   );
}

const busyOf = (s: UploadState) => s === 'uploading' || s === 'checking';
function Busy({ state, lang }: { state: UploadState; lang: Lang }) {
   return (
      <div
         aria-live="polite"
         className="flex items-center justify-center gap-2 rounded-[16px] bg-[#f4f1fb] px-4 py-4 text-[15px] font-semibold text-[#594d65] dark:bg-[#221a31] dark:text-[#d9cfe8]"
         role="status"
      >
         <Loader2 aria-hidden className="size-5 animate-spin text-[#7661f9]" />
         {state === 'uploading' ? UI.uploading[lang] : UI.checking[lang]}
      </div>
   );
}

const SHOT_ACCEPT = 'image/jpeg,image/png,image/webp';
/**
 * S-GSCORE: "Send screenshot", link "I can't" → a photo of the screen → "Show it to us in your call". Never stuck:
 * the flow moves on by itself after 3 reads that fail (IntakeFlow), and "Okay, in the call" always moves on.
 */
export function GscoreCard({
   lang,
   uploadState,
   uploadError,
   onFiles,
   onCall,
   startStep = 'ask'
}: {
   lang: Lang;
   uploadState: UploadState;
   uploadError: string | null;
   onFiles: (files: File[]) => void;
   onCall: () => void;
   /** For the preview harness only. */
   startStep?: 'ask' | 'photo' | 'call';
}) {
   const [step, setStep] = useState<'ask' | 'photo' | 'call'>(startStep);
   const fileRef = useRef<HTMLInputElement>(null);
   const busy = busyOf(uploadState);
   return (
      <div className="flex flex-col gap-4" data-testid={`evidence-gscore-${step}`}>
         <input
            accept={SHOT_ACCEPT}
            className="hidden"
            onChange={(e) => {
               const files = e.target.files ? Array.from(e.target.files).slice(0, 1) : [];
               if (fileRef.current) fileRef.current.value = '';
               if (files.length) onFiles(files);
            }}
            ref={fileRef}
            type="file"
         />
         {step === 'photo' ? <p className={lineClass}>{boldText(EVIDENCE.photoLine[lang])}</p> : null}
         {step === 'call' ? <p className={lineClass}>{boldText(EVIDENCE.callLine[lang])}</p> : null}
         {uploadError && step !== 'call' ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{uploadError}</p> : null}
         {busy ? (
            <Busy lang={lang} state={uploadState} />
         ) : step === 'call' ? (
            <PrimaryButton onClick={onCall}>{EVIDENCE.inTheCall[lang]}</PrimaryButton>
         ) : (
            <>
               <PrimaryButton onClick={() => fileRef.current?.click()}>
                  {step === 'photo' ? EVIDENCE.sendPhoto[lang] : EVIDENCE.sendScreenshot[lang]}
               </PrimaryButton>
               <button className={linkClass} onClick={() => setStep(step === 'ask' ? 'photo' : 'call')} type="button">
                  {EVIDENCE.cant[lang]}
               </button>
            </>
         )}
      </div>
   );
}

/**
 * A read-then-ask follow-up (src/lib/intake/followups.ts): the question is the card's title (IntakeFlow); here the tap
 * answers, a small "Something else" link that opens one short line (sender / cash in), and for a lump loan / advance
 * one peso box "How much goes to it each payday?" (or "Not sure"). Every path moves on: never stuck.
 */
export function FollowupCard({
   ask,
   lang,
   onAnswer,
   startStep = 'pick'
}: {
   ask: Followup;
   lang: Lang;
   onAnswer: (option: string, text: string | null, amount: number | null) => void;
   /** For the preview harness only. */
   startStep?: 'pick' | 'other' | 'amount';
}) {
   const [picked, setPicked] = useState<string | null>(startStep === 'amount' ? 'loan' : startStep === 'other' ? SOMETHING_ELSE.id : null);
   const [step, setStep] = useState<'pick' | 'other' | 'amount'>(startStep);
   const [text, setText] = useState('');
   const [amount, setAmount] = useState<number | null>(null);
   const sent = useRef(false);
   const timer = useRef<number | null>(null);
   useEffect(() => () => (timer.current ? window.clearTimeout(timer.current) : undefined), []);
   const send = (option: string, words: string | null, php: number | null) => {
      if (sent.current) return;
      sent.current = true;
      onAnswer(option, words, php);
   };
   if (step === 'other')
      return (
         <div className="flex flex-col gap-4" data-testid="evidence-followup-other">
            <ShortText
               id="evidence-followup-other"
               label={ask.kind === 'sender' ? EVIDENCE.askOtherWho : EVIDENCE.askOtherFrom}
               lang={lang}
               max={ANSWER_TEXT_MAX}
               onChange={setText}
               value={text}
            />
            <PrimaryButton disabled={!answerOk(ask.kind, SOMETHING_ELSE.id, text)} onClick={() => send(SOMETHING_ELSE.id, text.trim(), null)}>
               {UI.next[lang]}
            </PrimaryButton>
         </div>
      );
   if (step === 'amount' && picked)
      return (
         <div className="flex flex-col gap-4" data-testid="evidence-followup-amount">
            <PesoBox autoFocus id="evidence-followup-amount" label={EVIDENCE.askLumpAmount} lang={lang} onChange={setAmount} value={amount} />
            <PrimaryButton disabled={!(amount != null && answerOk(ask.kind, picked, null, amount))} onClick={() => send(picked, null, amount)}>
               {UI.next[lang]}
            </PrimaryButton>
            <button className={linkClass} onClick={() => send(picked, null, null)} type="button">
               {ask.options.find((x) => x.id === 'unsure')?.label[lang] ?? EVIDENCE.cant[lang]}
            </button>
         </div>
      );
   return (
      <div className="flex flex-col gap-4" data-testid={`evidence-followup-${ask.kind}`}>
         <OptionList
            lang={lang}
            onPick={(id) => {
               if (picked) return;
               setPicked(id);
               // A short highlight, then on (like the other one-tap cards); a lump loan / advance asks the amount first.
               timer.current = window.setTimeout(() => (lumpNeedsAmount(ask.kind, id) ? setStep('amount') : send(id, null, null)), AUTO_ADVANCE_MS);
            }}
            options={ask.options}
            value={picked}
         />
         {ask.other ? (
            <button className={linkClass} onClick={() => (setPicked(SOMETHING_ELSE.id), setStep('other'))} type="button">
               {SOMETHING_ELSE.label[lang]}
            </button>
         ) : null}
      </div>
   );
}
