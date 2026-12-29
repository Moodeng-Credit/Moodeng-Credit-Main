import { type ReactNode, useRef, useState } from 'react';

import { usePreloadFilms } from '@/components/waiting/filmLoad';
import ReadingWait from '@/components/waiting/ReadingWait';
import { READING_FILMS } from '@/components/waiting/waitFilms';

import {
   isFailedTry,
   readSendFile,
   SEND_ACCEPT,
   SEND_COPY,
   sendGscoreCall,
   type SendReply,
   sendView,
   uploadSendFile
} from '@/lib/evidence/cardSend';
import { HELP_COPY, type HelpLanguage, type HelpSendCard } from '@/lib/evidence/helpCards';
import { waitEnded } from '@/lib/waiting/waitGame';

// "Help Moodeng say yes" send sheet (switch evidence_dashboard; loaded only when a bill or GScore card's button is
// tapped, so with the switch off this file is never even fetched). One action, few words, one purple button.

const purple =
   'flex h-12 w-full items-center justify-center rounded-2xl bg-[#6b55f7] px-4 text-[16px] font-semibold text-white shadow-[0_4px_0_#4a35c9] transition-transform duration-150 active:scale-[0.97]';
const lineClass = 'rounded-[16px] bg-[#f4f1fb] px-4 py-3 text-[15px] leading-[21px] text-[#3b2f4a] dark:bg-[#221a31] dark:text-[#f5f0ff]';

export type HelpSendSheetProps = {
   card: HelpSendCard;
   /** The card's own title (with **bold**), picture and button words. */
   title: ReactNode;
   hippo: string;
   button: string;
   language: HelpLanguage;
   onClose: () => void;
   /** The server read it: the card becomes a "Got it" row. */
   onDone: () => void;
   /** Bill, after 3 tries: hide the card for 7 days. */
   onNotNow: () => void;
   /** GScore, after 3 tries: "Okay, in the call" was noted. */
   onCall: () => void;
   onEvent?: (event: string, props?: Record<string, unknown>) => void;
   /** For the preview harness only. */
   start?: { tries: number; last: SendReply | null };
};

const bold = (text: string): ReactNode =>
   text.includes('**') ? text.split('**').map((part, i) => (i % 2 === 1 ? <strong key={`b${part}`}>{part}</strong> : part)) : text;

export default function HelpSendSheet({
   card,
   title,
   hippo,
   button,
   language,
   onClose,
   onDone,
   onNotNow,
   onCall,
   onEvent,
   start
}: HelpSendSheetProps) {
   const fileRef = useRef<HTMLInputElement>(null);
   const [tries, setTries] = useState(start?.tries ?? 0);
   const [last, setLast] = useState<SendReply | null>(start?.last ?? null);
   const [busy, setBusy] = useState<'sending' | 'reading' | null>(null);
   const view = sendView(card, tries, last, language, busy !== null);
   usePreloadFilms(READING_FILMS, busy === null);

   // This card asks for the electric bill, so it counts on the loan form's electric row too.
   const purpose = card === 'bill' ? { purpose: 'electric' as const } : {};
   // One file at a time, from the tap itself.
   const sendingNow = useRef(false);
   const send = async (file: File) => {
      if (sendingNow.current) return;
      sendingNow.current = true;
      setBusy('sending');
      const path = await uploadSendFile(card, file, purpose);
      let reply: SendReply = { ok: false, readable: false, reason: 'failed' };
      if (path) {
         setBusy('reading');
         reply = await readSendFile(card, path, purpose);
      }
      sendingNow.current = false;
      setBusy(null);
      waitEnded(reply.readable);
      onEvent?.('help_card_send', { card, status: reply.reason });
      if (reply.readable) {
         onDone();
         return;
      }
      setLast(reply);
      if (isFailedTry(reply)) setTries((n) => n + 1);
   };

   const act = async () => {
      if (view.action === 'pick') fileRef.current?.click();
      else if (view.action === 'not_now') onNotNow();
      else if (view.action === 'close') onClose();
      else if (view.action === 'call') {
         setBusy('sending');
         const ok = await sendGscoreCall();
         setBusy(null);
         onEvent?.('help_card_call', { card, ok });
         // Not noted (offline, or the server said no): the sheet stays, so they can tap again.
         if (ok) onCall();
      }
   };

   const buttonText =
      view.action === 'not_now'
         ? HELP_COPY.notNow[language]
         : view.action === 'call'
           ? SEND_COPY.inTheCall[language]
           : view.action === 'close'
             ? HELP_COPY.close[language]
             : button;

   return (
      <div
         className="fixed inset-0 z-50 flex items-end justify-center bg-[#1b1430]/40"
         onClick={busy ? undefined : onClose}
         data-testid="help-send-sheet"
      >
         <div
            role="dialog"
            aria-modal="true"
            aria-label={button}
            className="w-full max-w-[440px] rounded-t-[24px] bg-white px-5 pb-8 pt-5 shadow-[0_-6px_30px_rgba(59,47,74,0.18)] dark:bg-dv2-card"
            onClick={(e) => e.stopPropagation()}
            data-testid={`help-send-${card}-${view.stage}`}
         >
            <input
               ref={fileRef}
               type="file"
               accept={SEND_ACCEPT[card]}
               className="hidden"
               data-testid="help-send-input"
               onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (fileRef.current) fileRef.current.value = '';
                  if (file) void send(file);
               }}
            />
            <div className="flex items-center gap-3">
               <img
                  alt=""
                  aria-hidden="true"
                  className="h-[64px] w-[56px] shrink-0 select-none object-contain"
                  draggable={false}
                  src={hippo}
               />
               <p className="min-w-0 flex-1 text-[18px] font-semibold leading-[23px] text-[#040033] dark:text-[#F0EAFF]">{title}</p>
            </div>
            {card === 'bill' ? (
               <p className="mt-3 text-[15px] leading-[21px] text-[#70617F] dark:text-[#A89BB8]">{SEND_COPY.billHint[language]}</p>
            ) : (
               <ol className="mt-3 flex flex-col gap-2" data-testid="help-send-steps">
                  {SEND_COPY.gscoreSteps.map((s, i) => (
                     <li key={s.en} className="flex items-start gap-3 text-[15px] text-[#594d65] dark:text-[#d9cfe8]">
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#6b55f7] text-[13px] font-bold text-white">
                           {i + 1}
                        </span>
                        <span className="pt-0.5">{s[language]}</span>
                     </li>
                  ))}
               </ol>
            )}
            {view.line ? (
               <p className={`${lineClass} mt-4`} role="status" data-testid="help-send-line">
                  {bold(view.line)}
               </p>
            ) : null}
            {view.stage === 'busy' ? (
               <div className="mt-4">
                  <ReadingWait lang={language} stage={busy === 'reading' ? 'reading' : 'sending'} />
               </div>
            ) : (
               <button type="button" onClick={() => void act()} className={`${purple} mt-4`}>
                  {buttonText}
               </button>
            )}
            <p className="mt-2.5 text-center text-[12.5px] font-semibold leading-[17px] text-[#70617F] dark:text-[#A89BB8]">
               <span aria-hidden="true">🔒 </span>
               {HELP_COPY.lock[language]}
            </p>
            {view.action !== 'close' && !busy ? (
               <div className="mt-1 flex justify-center">
                  <button type="button" onClick={onClose} className="h-9 text-[13px] font-semibold text-[#8a7c9c] dark:text-[#a99cbb]">
                     {HELP_COPY.close[language]}
                  </button>
               </div>
            ) : null}
         </div>
      </div>
   );
}
