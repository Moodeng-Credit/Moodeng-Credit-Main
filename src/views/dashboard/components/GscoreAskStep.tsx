import { useEffect, useRef, useState } from 'react';

import { Check, Loader2, X } from 'lucide-react';
import posthog from 'posthog-js';

import { isFailedTry, readSendFile, SEND_ACCEPT, SEND_COPY, uploadSendFile } from '@/lib/evidence/cardSend';
import { answerGscoreAsk, GSCORE_ASK_COPY, gscoreAskLetsThrough, gscoreAskView } from '@/lib/evidence/gscoreAsk';
import type { HelpLanguage } from '@/lib/evidence/helpCards';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

// The loan form's GScore question (switch gscore_ask; who is asked: @/lib/evidence/gscoreAsk). It must be answered
// before the request goes out: a screenshot of the GScore page, or "I don't have a GScore". Never stuck: after three
// screenshots that could not be read they go on (the call sheet then lists "Show GScore in the call"), and a reply
// they can do nothing about (today's reads used up, the switch off) lets them through too.
// The server reads the screenshot; this screen never learns or shows the number.

const track = (event: string, props: Record<string, unknown> = {}) => {
   try {
      posthog.capture(event, { place: 'loan_request', ...props });
   } catch {
      // Analytics unavailable: the step still works.
   }
};

const Mark = ({ n }: { n: number }) => (
   <span className="grid size-[22px] shrink-0 place-items-center rounded-full bg-[#6b55f7] text-[13px] font-bold leading-none text-white">{n}</span>
);

/** A drawn look-alike of the GScore page (sample number), with the common wrong screenshot under it. */
export function GscoreExample({ language }: { language: HelpLanguage }) {
   return (
      <div className="flex flex-col gap-2.5" data-testid="gscore-example">
         <figure className="relative flex flex-col items-center gap-1 rounded-[16px] border-2 border-b-4 border-[#4aa256] bg-white px-3.5 pb-3 pt-4 dark:bg-[#1b1526]">
            <figcaption className="absolute -top-3 left-3 flex items-center gap-1 rounded-full bg-[#4aa256] px-2.5 py-0.5 text-[13px] font-bold text-white">
               <Check aria-hidden="true" className="size-3.5" strokeWidth={4} />
               Like this
            </figcaption>
            <span className="flex items-center gap-2 self-start text-[13px] font-bold uppercase tracking-[0.05em] text-[#7b6b8c] dark:text-[#b9abcc]">
               <Mark n={1} />
               GScore
            </span>
            <span className="flex items-center gap-2">
               <span className="text-[40px] font-extrabold leading-[44px] text-[#3b2f4a] dark:text-[#f5f0ff]">612</span>
               <Mark n={2} />
            </span>
            <span className="h-2 w-full max-w-[220px] overflow-hidden rounded-full bg-[#ece6f6] dark:bg-[#2a2235]">
               <span className="block h-full w-[61%] rounded-full bg-[#6b55f7]" />
            </span>
            <span className="text-[11px] text-[#a49cb5]">Sample only</span>
         </figure>
         <ul className="flex flex-wrap gap-x-3 gap-y-1.5">
            {GSCORE_ASK_COPY.mustShow.map((text, i) => (
               <li key={text.en} className="flex items-center gap-1.5 text-[14px] font-semibold leading-[18px] text-[#3b2f4a] dark:text-[#f5f0ff]">
                  <Mark n={i + 1} />
                  {text[language]}
               </li>
            ))}
         </ul>
         <div className="flex items-center gap-3 rounded-[14px] border-2 border-dashed border-[#e0a19c] bg-[#fff7f6] px-3 py-2 dark:bg-[#2a1716]">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#c0392b] text-white">
               <X aria-hidden="true" className="size-4" strokeWidth={3.5} />
            </span>
            <span className="min-w-0 flex-1 text-[14px] font-bold leading-[18px] text-[#c0392b] dark:text-[#f2a39b]">
               {GSCORE_ASK_COPY.wrong[language]}
            </span>
            <span className="flex shrink-0 flex-col items-end leading-tight">
               <span className="text-[15px] font-extrabold text-[#8d7f9c] dark:text-[#b9abcc]">₱1,250.00</span>
               <span className="text-[11px] text-[#a49cb5]">Available balance</span>
            </span>
         </div>
      </div>
   );
}

export default function GscoreAskStep({
   language,
   old = false,
   onDone,
   startTries = 0
}: {
   language: HelpLanguage;
   /** Their last answer is more than 180 days old: "Send your latest GScore". */
   old?: boolean;
   /** Answered (or let through): the form sends the request. */
   onDone: () => void;
   /** For previews and tests only. */
   startTries?: number;
}) {
   const fileRef = useRef<HTMLInputElement>(null);
   const [tries, setTries] = useState(startTries);
   const [busy, setBusy] = useState<'sending' | 'reading' | 'saving' | null>(null);
   const [error, setError] = useState<string | null>(null);
   const view = gscoreAskView(tries, language);

   useEffect(() => {
      track('gscore_ask_shown', { old });
   }, [old]);

   const send = async (file: File) => {
      setError(null);
      setBusy('sending');
      const path = await uploadSendFile('gscore', file);
      const reply = path ? (setBusy('reading'), await readSendFile('gscore', path)) : null;
      setBusy(null);
      track('gscore_ask_send', { status: reply?.reason ?? 'upload_failed' });
      if (reply?.readable || (reply && gscoreAskLetsThrough(reply.reason))) return onDone();
      if (!reply || isFailedTry(reply)) setTries((n) => n + 1);
   };

   const sayNone = async () => {
      setError(null);
      setBusy('saving');
      const ok = await answerGscoreAsk('none');
      setBusy(null);
      track('gscore_ask_none', { ok });
      if (ok) onDone();
      else setError(GSCORE_ASK_COPY.noneFailed[language]);
   };

   // Three screenshots that could not be read: noted for the call, and the request goes on.
   const goOn = async () => {
      setBusy('saving');
      await answerGscoreAsk('cant');
      setBusy(null);
      track('gscore_ask_cant');
      onDone();
   };

   return (
      <div
         className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-5 text-md-b2 text-md-heading"
         data-testid={`gscore-ask-${view.stage}`}
      >
         <ConnectHero
            image={CONNECT_HIPPOS.hello}
            title={old ? GSCORE_ASK_COPY.titleOld[language] : GSCORE_ASK_COPY.title[language]}
            subtitle={GSCORE_ASK_COPY.body[language]}
         />
         <ol className="flex flex-col gap-2">
            {SEND_COPY.gscoreSteps.map((s, i) => (
               <li key={s.en} className="flex items-start gap-3 text-[15px] text-[#594d65] dark:text-[#d9cfe8]">
                  <Mark n={i + 1} />
                  <span className="pt-0.5">{s[language]}</span>
               </li>
            ))}
         </ol>
         <GscoreExample language={language} />
         <input
            ref={fileRef}
            accept={SEND_ACCEPT.gscore}
            className="hidden"
            data-testid="gscore-ask-input"
            onChange={(e) => {
               const file = e.target.files?.[0];
               if (fileRef.current) fileRef.current.value = '';
               if (file) void send(file);
            }}
            type="file"
         />
         {view.line ? (
            <p
               className="rounded-[16px] bg-[#f4f1fb] px-4 py-3 text-[15px] leading-[21px] text-[#3b2f4a] dark:bg-[#221a31] dark:text-[#f5f0ff]"
               role="status"
            >
               {view.line}
            </p>
         ) : null}
         {error ? <p className="text-[14px] font-semibold text-[#c0392b]">{error}</p> : null}
         <div className="mt-auto flex flex-col gap-1 pt-1">
            {busy ? (
               <div
                  aria-live="polite"
                  className="flex min-h-[54px] items-center justify-center gap-2 rounded-[16px] bg-[#f4f1fb] text-[15px] font-semibold text-[#594d65] dark:bg-[#221a31] dark:text-[#d9cfe8]"
                  role="status"
               >
                  <Loader2 aria-hidden className="size-5 animate-spin text-[#7661f9]" />
                  {busy === 'reading' ? SEND_COPY.reading[language] : SEND_COPY.sending[language]}
               </div>
            ) : view.stage === 'stuck' ? (
               <PrimaryButton onClick={() => void goOn()}>{GSCORE_ASK_COPY.goOn[language]}</PrimaryButton>
            ) : (
               <PrimaryButton onClick={() => fileRef.current?.click()}>{GSCORE_ASK_COPY.send[language]}</PrimaryButton>
            )}
            {busy ? null : <GhostButton onClick={() => void sayNone()}>{GSCORE_ASK_COPY.none[language]}</GhostButton>}
         </div>
      </div>
   );
}
