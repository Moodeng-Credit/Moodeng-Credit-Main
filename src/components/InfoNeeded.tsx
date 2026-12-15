import { type FormEvent, useCallback, useEffect, useState } from 'react';

import { sendIncomeDocPassword } from '@/app/documents/incomeDocUpload';
import { fetchInfoNeeded, INFO_NEEDED_COPY, type InfoNeeded, infoNeededCount, type InfoNeededLanguage } from '@/lib/infoNeeded';

// "We need 2 things from you": each thing we still wait for, by name, with the button or box that sends it. The same
// block on their parked request (ParkedForInfo), the home screen and the /proof link (George, 2026-12-15).

/** undefined = still asking; null = signed out or couldn't tell. */
export function useInfoNeeded(enabled = true, preview?: InfoNeeded) {
   const [info, setInfo] = useState<InfoNeeded | null | undefined>(preview);
   const refresh = useCallback(async () => {
      if (!preview) setInfo(await fetchInfoNeeded());
   }, [preview]);
   useEffect(() => {
      if (!enabled || preview) return;
      let live = true;
      const load = () =>
         void fetchInfoNeeded().then((value) => {
            if (live) setInfo(value);
         });
      load();
      // Back from sending it in another tab or app: the card catches up.
      const onShow = () => {
         if (document.visibilityState === 'visible') load();
      };
      document.addEventListener('visibilitychange', onShow);
      return () => {
         live = false;
         document.removeEventListener('visibilitychange', onShow);
      };
   }, [enabled, preview]);
   return { info, refresh };
}

const rowClass = 'flex flex-col gap-3 rounded-[16px] bg-[#f8f1ff] px-4 py-3.5 dark:bg-[#221a31]';
const labelClass = 'text-[16px] font-bold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]';
const hintClass = 'mt-0.5 break-words text-[14px] leading-[19px] text-[#6b5c7c] dark:text-[#b9abcc]';
const buttonClass =
   'flex min-h-[46px] items-center justify-center rounded-[14px] bg-[#6b55f7] px-4 text-[16px] font-bold text-white transition-transform duration-150 active:scale-[0.98] disabled:opacity-50';

/** The locked PDF's password box. The password goes only to the opener: never stored, never shown to the team. */
export function LockedPdfBox({
   locked,
   language = 'en',
   onDone
}: {
   locked: NonNullable<InfoNeeded['locked']>;
   language?: InfoNeededLanguage;
   onDone?: () => void;
}) {
   const copy = INFO_NEEDED_COPY[language] ?? INFO_NEEDED_COPY.en;
   const [password, setPassword] = useState('');
   const [busy, setBusy] = useState(false);
   const [opened, setOpened] = useState(false);
   const [note, setNote] = useState<string | null>(null);
   const submit = async (event: FormEvent) => {
      event.preventDefault();
      const typed = password.trim();
      if (!typed || busy) return;
      setBusy(true);
      setNote(null);
      const reply = await sendIncomeDocPassword(locked.doc, typed);
      setBusy(false);
      if ('opened' in reply && reply.opened) {
         setPassword('');
         setOpened(true);
      } else if ('opened' in reply) {
         setPassword('');
         setNote(copy.wrong(reply.left));
      } else if (reply.gone) onDone?.();
      else setNote(copy.failed);
   };
   if (opened) {
      return (
         <p className={`${rowClass} text-[15px] font-semibold text-[#2f8a3c] dark:text-[#8fd39b]`} role="status">
            ✓ {copy.opened}
         </p>
      );
   }
   return (
      <form className={rowClass} data-testid="locked-pdf-box" onSubmit={(e) => void submit(e)}>
         <div className="min-w-0">
            <p className={labelClass}>🔒 {copy.locked}</p>
            <p className={hintClass}>{copy.lockedHint(locked.files.length === 1 ? locked.files[0] : null)}</p>
         </div>
         <input
            aria-label={copy.placeholder}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            className="min-h-[46px] w-full rounded-[14px] border-2 border-[#e2dcee] bg-white px-3 text-[16px] text-[#3b2f4a] outline-none focus:border-[#6b55f7] dark:border-[#3a2d4f] dark:bg-[#1a1426] dark:text-[#f5f0ff]"
            data-lpignore="true"
            name="income-file-code"
            onChange={(e) => setPassword(e.target.value)}
            placeholder={copy.placeholder}
            spellCheck={false}
            type="text"
            value={password}
         />
         {note ? (
            <p className="text-[14px] font-semibold text-[#c0392b] dark:text-[#f2a39b]" role="alert">
               {note}
            </p>
         ) : (
            <p className="text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#b9abcc]">{copy.privacy}</p>
         )}
         <button className={buttonClass} disabled={!password.trim() || busy} type="submit">
            {busy ? copy.opening : copy.open}
         </button>
         <a className="text-center text-[14px] font-semibold text-[#6b55f7] underline dark:text-[#b4a6ff]" href="/documents?again=1&send=bank_statement">
            {copy.instead}
         </a>
      </form>
   );
}

/** Every thing still needed, one row each. */
export function InfoNeededRows({
   info,
   language = 'en',
   onDone
}: {
   info: InfoNeeded;
   language?: InfoNeededLanguage;
   onDone?: () => void;
}) {
   const copy = INFO_NEEDED_COPY[language] ?? INFO_NEEDED_COPY.en;
   return (
      <div className="flex flex-col gap-3">
         {info.items.length ? (
            <div className={rowClass}>
               {info.items.map((item) => (
                  <div className="min-w-0" key={item.label}>
                     <p className={labelClass}>📎 {item.label}</p>
                     {item.hint ? <p className={hintClass}>{item.hint}</p> : null}
                  </div>
               ))}
               <a className={buttonClass} href={`/proof/${info.token}`}>
                  {copy.send}
               </a>
            </div>
         ) : null}
         {info.locked ? <LockedPdfBox key={info.locked.doc} language={language} locked={info.locked} onDone={onDone} /> : null}
      </div>
   );
}

/** The home screen's card. Renders nothing when we need nothing. */
export default function InfoNeededCard({ language = 'en', preview }: { language?: InfoNeededLanguage; preview?: InfoNeeded }) {
   const { info, refresh } = useInfoNeeded(true, preview);
   const count = infoNeededCount(info);
   if (!info || !count) return null;
   const copy = INFO_NEEDED_COPY[language] ?? INFO_NEEDED_COPY.en;
   return (
      <section
         aria-label={copy.title(count)}
         className="mx-5 flex flex-col gap-3 rounded-[20px] bg-white px-4 py-4 shadow-[var(--dv2-shadow)] dark:bg-dv2-card"
         data-testid="info-needed-card"
      >
         <div>
            <p className="text-[19px] font-semibold leading-[24px] text-[#040033] dark:text-[#F0EAFF]">{copy.title(count)}</p>
            {info.amount ? <p className="mt-0.5 text-[14px] text-[#70617F] dark:text-[#A89BB8]">{copy.waiting(info.amount)}</p> : null}
         </div>
         <InfoNeededRows info={info} language={language} onDone={() => void refresh()} />
      </section>
   );
}
