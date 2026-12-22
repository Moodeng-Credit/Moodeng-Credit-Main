import { type FormEvent, useState } from 'react';

import { Loader2 } from 'lucide-react';
import posthog from 'posthog-js';

import {
   checkStaffCode,
   cleanStaffCode,
   type CodeCheck,
   joinCompany,
   leaveCompany,
   type MyAgency,
   showStaffCode,
   WORKER_COPY
} from '@/lib/agency/worker';
import { sampleCodeCheck } from '@/lib/agency/workerSample';

// The sheet behind "Pay from your pay" (loaded only when a button is tapped, so with the switch off this file
// is never fetched). Two jobs:
//   join   1. she types her company's staff code   2. she reads the exact words and taps "I agree".
//          That tap is her agreement: public.agency_join saves when, and which wording she read. Then her
//          company confirms she works there. No agreement, no pay-day repayment.
//   off    "Turn this off": always works; she pays every loan herself again.
// One button per step, purple (not a money action).

const purple =
   'mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#6b55f7] px-4 text-[16px] font-semibold text-white shadow-[0_4px_0_#4a35c9] transition-transform duration-150 active:scale-[0.97] disabled:opacity-60';
const plain =
   'mt-2 flex h-12 w-full items-center justify-center rounded-2xl px-4 text-[15px] font-semibold text-[#6010d2] disabled:opacity-60 dark:text-[#b4a6ff]';
const errorLine =
   'mt-3 rounded-[12px] bg-[#fff1f0] px-3 py-2 text-[13.5px] font-semibold text-[#a11d13] dark:bg-[#33181a] dark:text-[#ffb4ab]';

type Props = {
   mine: MyAgency;
   mode: 'join' | 'off';
   preview?: boolean;
   onClose: () => void;
   /** Finished: the card reads her state again (a preview gets the new state handed in). */
   onDone: (next?: Partial<MyAgency>) => void;
};

export default function PayFromPaySheet({ mine, mode, preview = false, onClose, onDone }: Props) {
   const [code, setCode] = useState('');
   const [found, setFound] = useState<Extract<CodeCheck, { ok: true }> | null>(null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);

   const guard = async (job: () => Promise<void>) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
         await job();
      } catch {
         setError(WORKER_COPY.failed);
      } finally {
         setBusy(false);
      }
   };

   const next = (event: FormEvent) => {
      event.preventDefault();
      if (code.length !== 8) return;
      void guard(async () => {
         const check = preview ? sampleCodeCheck(code) : await checkStaffCode(code);
         if (check.ok) setFound(check);
         else setError(check.off ? WORKER_COPY.notNow : WORKER_COPY.wrongCode);
      });
   };

   const agree = () =>
      guard(async () => {
         if (!found) return;
         if (preview) return onDone({ state: 'asked', company: found.company, askedOn: null });
         const reply = await joinCompany(code, found.version);
         if (reply.status === 'asked' || reply.status === 'already') {
            posthog.capture('agency_agreed', { version: found.version });
            onDone();
         } else if (reply.status === 'changed') {
            // The words changed while she was reading: show the new ones; she agrees to those or not at all.
            setFound({ ...found, wording: reply.wording, version: reply.version });
            setError('The words changed. Please read them again.');
         } else {
            setFound(null);
            setError(reply.status === 'off' ? WORKER_COPY.notNow : WORKER_COPY.wrongCode);
         }
      });

   const turnOff = () =>
      guard(async () => {
         if (preview) return onDone({ state: 'withdrawn', loans: [] });
         if (await leaveCompany()) {
            posthog.capture('agency_turned_off', { from: mine.state });
            onDone();
         } else setError(WORKER_COPY.failed);
      });

   const title = mode === 'off' ? WORKER_COPY.turnOffTitle : found ? found.company : WORKER_COPY.codeLabel;

   return (
      <div
         className="fixed inset-0 z-50 flex items-end justify-center bg-[#1b1430]/40"
         onClick={busy ? undefined : onClose}
         data-i18n-skip
         data-testid="pay-from-pay-sheet"
      >
         <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pay-from-pay-sheet-title"
            className="max-h-[92dvh] w-full max-w-[440px] overflow-y-auto rounded-t-[24px] bg-white px-5 pb-8 pt-3 text-[#040033] shadow-[0_-6px_30px_rgba(59,47,74,0.18)] dark:bg-dv2-card dark:text-[#f5f0ff]"
            onClick={(event) => event.stopPropagation()}
         >
            <button
               type="button"
               onClick={onClose}
               disabled={busy}
               aria-label={WORKER_COPY.close}
               className="mx-auto mb-2 flex h-6 w-16 items-center justify-center"
            >
               <span className="h-1 w-10 rounded-full bg-[#e7d8ff] dark:bg-[#3a2d4f]" />
            </button>
            <h2 id="pay-from-pay-sheet-title" className="text-[20px] font-bold leading-6">
               {title}
            </h2>

            {mode === 'off' ? (
               <>
                  <p className="mt-2 text-[15px] leading-[21px] text-[#4d4359] dark:text-[#cfc6e0]">{WORKER_COPY.turnOffBody}</p>
                  {error ? <p className={errorLine}>{error}</p> : null}
                  <button type="button" className={purple} disabled={busy} onClick={turnOff} data-testid="pay-from-pay-off-yes">
                     {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
                     {WORKER_COPY.turnOffYes}
                  </button>
                  <button type="button" className={plain} disabled={busy} onClick={onClose}>
                     {WORKER_COPY.keep}
                  </button>
               </>
            ) : found ? (
               <>
                  <p className="mt-3 text-[13px] font-bold text-[#70617f] dark:text-[#cfc6e0]">{WORKER_COPY.agreeTitle}</p>
                  <p
                     className="mt-1.5 rounded-[16px] bg-[#f4f1fb] px-4 py-3 text-[15px] leading-[22px] dark:bg-[#221a31]"
                     data-testid="pay-from-pay-wording"
                  >
                     {found.wording}
                  </p>
                  {error ? <p className={errorLine}>{error}</p> : null}
                  <button type="button" className={purple} disabled={busy} onClick={agree} data-testid="pay-from-pay-agree">
                     {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
                     {WORKER_COPY.agree}
                  </button>
               </>
            ) : (
               <form onSubmit={next}>
                  <label className="mt-3 block">
                     <span className="sr-only">{WORKER_COPY.codeLabel}</span>
                     <input
                        autoCapitalize="characters"
                        autoComplete="off"
                        autoCorrect="off"
                        className="h-14 w-full rounded-2xl border-2 border-[#e7d8ff] bg-white px-4 text-center text-[24px] font-bold uppercase tracking-[0.12em] text-[#040033] outline-none focus:border-[#6b55f7] dark:border-[#3a2d4f] dark:bg-[#1a1426] dark:text-[#f5f0ff]"
                        data-testid="pay-from-pay-code"
                        inputMode="text"
                        onChange={(event) => {
                           setCode(cleanStaffCode(event.target.value));
                           setError(null);
                        }}
                        placeholder="XXXX-XXXX"
                        spellCheck={false}
                        value={showStaffCode(code)}
                     />
                  </label>
                  <p className="mt-2 text-[14px] leading-5 text-[#4d4359] dark:text-[#cfc6e0]">{WORKER_COPY.codeHelp}</p>
                  {error ? <p className={errorLine}>{error}</p> : null}
                  <button type="submit" className={purple} disabled={busy || code.length !== 8} data-testid="pay-from-pay-next">
                     {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
                     {WORKER_COPY.next}
                  </button>
               </form>
            )}
         </div>
      </div>
   );
}
