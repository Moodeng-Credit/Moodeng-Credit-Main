import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from 'react';

import { sendIncomeDocPassword, sendProofPdfPassword } from '@/app/documents/incomeDocUpload';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import {
   afterRead,
   fetchInfoNeeded,
   incomeDays,
   INFO_NEEDED_COPY,
   type InfoNeeded,
   infoNeededCount,
   type InfoNeededLanguage,
   type InfoNeededState,
   isWorkPaper,
   type LockedLink,
   type PaperTitle,
   sendLinkScreenshots
} from '@/lib/infoNeeded';
import { loadWithRetry } from '@/lib/lazyPage';
import { otherLanguage } from '@/lib/otherLanguages';
import { type MyPapers, paperText } from '@/lib/papersStep';

// "We need 2 things from you": each thing we still wait for, by name, with the button or box that sends it. The same
// block on their parked request (ParkedForInfo), the home screen and the /proof link (George, 2026-12-15).

// After a password opens their PDF it is read again (about a minute). Another locked PDF in the same send, with its own
// password, is asked for then, so keep looking for a while.
const REREAD_EVERY_MS = 10_000;
const REREAD_TIMES = 18;

/** What we need from the signed-in borrower, kept fresh while the screen is open. */
export function useInfoNeeded(enabled = true, preview?: InfoNeeded) {
   const [state, setState] = useState<InfoNeededState>({ info: preview, user: null, pdfOpened: false });
   // Only the newest read counts: a slow older one must not bring back a box they already answered.
   const turn = useRef(0);
   const refresh = useCallback(async () => {
      if (preview) return;
      const mine = ++turn.current;
      const read = await fetchInfoNeeded();
      if (mine === turn.current) setState((before) => afterRead(before, read));
   }, [preview]);
   const onOpened = useCallback((which: 'doc' | 'link') => {
      turn.current++;
      setState((before) => ({
         ...before,
         info: before.info ? { ...before.info, [which === 'doc' ? 'locked' : 'lockedLink']: null } : before.info,
         pdfOpened: which
      }));
   }, []);
   useEffect(() => {
      if (!enabled || preview) return;
      void refresh();
      // Back from sending it in another tab or app: the card catches up.
      const onShow = () => {
         if (document.visibilityState === 'visible') void refresh();
      };
      document.addEventListener('visibilitychange', onShow);
      return () => {
         turn.current++;
         document.removeEventListener('visibilitychange', onShow);
      };
   }, [enabled, preview, refresh]);
   const { pdfOpened } = state;
   useEffect(() => {
      if (!pdfOpened || preview) return;
      let times = 0;
      const timer = window.setInterval(() => {
         if (++times >= REREAD_TIMES) window.clearInterval(timer);
         void refresh();
      }, REREAD_EVERY_MS);
      return () => window.clearInterval(timer);
   }, [pdfOpened, preview, refresh]);
   return { ...state, refresh, onOpened };
}

type HomeFaults = typeof import('@/components/papersGuide/HomeFaults').default;

const rowClass = 'flex flex-col gap-3 rounded-[16px] bg-[#f8f1ff] px-4 py-3.5 dark:bg-[#221a31]';
const labelClass = 'text-[16px] font-bold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]';
const hintClass = 'mt-0.5 break-words text-[14px] leading-[19px] text-[#6b5c7c] dark:text-[#b9abcc]';
const buttonClass =
   'flex min-h-[46px] items-center justify-center rounded-[14px] bg-[#6b55f7] px-4 text-[16px] font-bold text-white transition-transform duration-150 active:scale-[0.98] disabled:opacity-50 aria-busy:!opacity-100';

/** Straight to the upload screen (a plain ?again=1 lands on the password card again). */
const SCREENSHOTS_HREF = '/documents?again=1&send=bank_statement';

export function PdfOpenedLine({ language = 'en' }: { language?: InfoNeededLanguage }) {
   const copy = INFO_NEEDED_COPY[language] ?? INFO_NEEDED_COPY.en;
   return (
      <p className={`${rowClass} text-[15px] font-semibold text-[#2f8a3c] dark:text-[#8fd39b]`} role="status">
         ✓ {copy.opened}
      </p>
   );
}

/** "Password for" + " your latest payslip": two texts side by side, so the page translation knows each (whatever paper it is). */
function PaperTitleText({ title }: { title: PaperTitle }) {
   return (
      <>
         {title.words}
         {title.paper ? ` ${title.paper}` : null}
      </>
   );
}

/** The locked PDF's password box. The password goes only to the opener: never stored, never shown to the team. */
export function LockedPdfBox({
   locked,
   language = 'en',
   onDone,
   onOpened,
   onShots
}: {
   /** Their newest proof of income (doc), or a PDF sent through a proof link (token). */
   locked: NonNullable<InfoNeeded['locked']> | LockedLink;
   language?: InfoNeededLanguage;
   onDone?: () => void;
   onOpened?: (which: 'doc' | 'link') => void;
   /** Screenshots went out through the link (default: onDone). */
   onShots?: () => void;
}) {
   const copy = INFO_NEEDED_COPY[language] ?? INFO_NEEDED_COPY.en;
   const [left, setLeft] = useState(locked.triesLeft);
   const link = 'token' in locked ? locked : null;
   const file = locked.files.length === 1 ? locked.files[0] : null;
   const work = isWorkPaper(file);
   const fieldName = work ? copy.workPlaceholder : copy.placeholder;
   const [sending, setSending] = useState(false);
   const [shotsFailed, setShotsFailed] = useState(false);
   const sendShots = async (event: ChangeEvent<HTMLInputElement>) => {
      const shots = Array.from(event.target.files ?? []);
      event.target.value = '';
      if (!link || !shots.length || sending) return;
      setSending(true);
      setShotsFailed(false);
      const sent = await sendLinkScreenshots(link.token, shots);
      setSending(false);
      if (sent) (onShots ?? onDone)?.();
      else setShotsFailed(true);
   };
   /** A link's screenshots go through the link itself, right here; the other PDF's go to /documents. */
   const shotsButton = (className: string, label: string) =>
      link ? (
         <>
            <label className={`${className} cursor-pointer`}>
               {sending ? copy.sendingShots : label}
               <input accept="image/*" className="sr-only" disabled={sending} multiple onChange={(e) => void sendShots(e)} type="file" />
            </label>
            {shotsFailed ? (
               <p className="text-[14px] font-semibold text-[#c0392b] dark:text-[#f2a39b]" role="alert">
                  {copy.shotsFailed}
               </p>
            ) : null}
         </>
      ) : (
         <a className={className} href={SCREENSHOTS_HREF}>
            {label}
         </a>
      );
   const [password, setPassword] = useState('');
   const [busy, setBusy] = useState(false);
   const [note, setNote] = useState<string | null>(null);
   const submit = async (event: FormEvent) => {
      event.preventDefault();
      const typed = password.trim();
      if (!typed || busy) return;
      setBusy(true);
      setNote(null);
      const reply = await ('token' in locked ? sendProofPdfPassword(locked.token, typed) : sendIncomeDocPassword(locked.doc, typed));
      setBusy(false);
      if ('opened' in reply && reply.opened) {
         setPassword('');
         onOpened?.(link ? 'link' : 'doc');
      } else if ('opened' in reply) {
         setPassword('');
         setLeft(reply.left);
         setNote(copy.wrong(reply.left));
      } else if (reply.gone) onDone?.();
      else setNote(copy.failed);
   };
   // Every try used up: the PDF still can't be read, so screenshots are the way.
   if (left <= 0 || locked.triesLeft <= 0) {
      return (
         <div className={rowClass} data-testid="locked-pdf-screenshots">
            <div className="min-w-0">
               <p className={`break-words ${labelClass}`}>
                  📱 {link ? <PaperTitleText title={copy.linkShots(file ? paperText(file, language) : null)} /> : copy.shots}
               </p>
               <p className={hintClass}>{link ? copy.linkShotsHint : copy.shotsHint}</p>
            </div>
            {shotsButton(buttonClass, copy.sendShots)}
         </div>
      );
   }
   return (
      // Never recorded: the password is typed in plain sight (ph-no-capture: PostHog, data-clarity-mask: Clarity).
      <form className={`ph-no-capture ${rowClass}`} data-clarity-mask="true" data-testid="locked-pdf-box" onSubmit={(e) => void submit(e)}>
         <div className="min-w-0">
            <p className={`break-words ${labelClass}`}>
               🔒 <PaperTitleText title={copy.locked(file ? paperText(file, language) : null)} />
            </p>
            <p className={hintClass}>{work ? copy.workHint : copy.lockedHint}</p>
         </div>
         <input
            aria-label={fieldName}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            className="min-h-[46px] w-full rounded-[14px] border-2 border-[#e2dcee] bg-white px-3 text-[16px] text-[#3b2f4a] outline-none focus:border-[#6b55f7] dark:border-[#3a2d4f] dark:bg-[#1a1426] dark:text-[#f5f0ff]"
            data-lpignore="true"
            name="income-file-code"
            onChange={(e) => setPassword(e.target.value)}
            placeholder={fieldName}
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
         <button aria-busy={busy || undefined} className={buttonClass} disabled={!password.trim() || busy} type="submit">
            {busy ? copy.opening : copy.open}
         </button>
         {shotsButton(
            '-my-1.5 flex min-h-[44px] items-center justify-center text-[14px] font-semibold text-[#6b55f7] underline dark:text-[#b4a6ff]',
            copy.instead
         )}
      </form>
   );
}

/** Every thing still needed, one row each. */
export function InfoNeededRows({
   info,
   language = 'en',
   onDone,
   onOpened,
   gold = false,
   onSend,
   papers
}: {
   info: InfoNeeded;
   language?: InfoNeededLanguage;
   onDone?: () => void;
   onOpened?: (which: 'doc' | 'link') => void;
   /** The one main button of the screen (after the interview): gold, like the "next step" card's. */
   gold?: boolean;
   /** They tapped Send / Answer. */
   onSend?: () => void;
   /** Preview: their list. */
   papers?: MyPapers;
}) {
   const copy = INFO_NEEDED_COPY[language] ?? INFO_NEEDED_COPY.en;
   const locale = useOptionalLocalization()?.locale;
   // What was wrong with the paper they sent, where their list has it (@/lib/doorFault); else its name. Its words are English and Filipino.
   const asksPapers = Boolean(info.token) && info.items.some((item) => item.kind !== 'question') && !otherLanguage(locale);
   // Until its file is here, or when the connection fails on it: the plain lines, as before.
   const [faults, setFaults] = useState<HomeFaults | null>(null);
   const Faults = faults;
   useEffect(() => {
      if (!asksPapers) return undefined;
      let alive = true;
      void loadWithRetry(() => import('@/components/papersGuide/HomeFaults')).then(
         (file) => alive && setFaults(() => file.default),
         () => undefined
      );
      return () => {
         alive = false;
      };
   }, [asksPapers]);
   const plain = (item: InfoNeeded['items'][number]) => (
      <div className="min-w-0" key={item.label}>
         <p className={labelClass}>
            {item.kind === 'question' ? '💬' : '📎'} {paperText(item.label, language, locale)}
         </p>
         {item.hint ? <p className={hintClass}>{paperText(item.hint, language, locale)}</p> : null}
      </div>
   );
   const send = () => {
      onSend?.();
      window.location.assign(`/proof/${info.token}`);
   };
   return (
      <div className="flex flex-col gap-3">
         {info.items.length ? (
            <div className={rowClass}>
               {asksPapers && Faults ? (
                  <Faults info={info} language={language === 'fil' ? 'fil' : 'en'} onSend={send} papers={papers} plain={plain} />
               ) : (
                  info.items.map(plain)
               )}
               {/* A button, not a link: Clarity records where every link on the page goes, and this one is the key to their page. */}
               <button className={gold ? 'ns-btn' : buttonClass} onClick={send} type="button">
                  {info.items.every((item) => item.kind === 'question') ? copy.answer : copy.send}
               </button>
            </div>
         ) : null}
         {info.income ? (
            <div className={rowClass} data-testid="income-again">
               <div className="min-w-0">
                  <p className={labelClass}>{copy.income}</p>
                  <p className={hintClass}>{copy.incomeWhy[info.income.why]}</p>
                  <p className={`${hintClass} !mt-2`}>{copy.incomeSend}</p>
                  <p className="mt-1 text-[15px] font-semibold leading-[20px] tabular-nums text-[#3b2f4a] dark:text-[#f5f0ff]">
                     {incomeDays(info.income.days)}
                  </p>
               </div>
               <a
                  className={gold ? 'ns-btn' : buttonClass}
                  href={`/documents?again=1${info.amount ? `&amount=${info.amount}` : ''}`}
                  onClick={onSend}
               >
                  {copy.send}
               </a>
            </div>
         ) : null}
         {info.locked ? (
            <LockedPdfBox key={info.locked.doc} language={language} locked={info.locked} onDone={onDone} onOpened={onOpened} />
         ) : null}
         {info.lockedLink ? (
            <LockedPdfBox
               key={`${info.lockedLink.token}-${info.lockedLink.files.join()}`}
               language={language}
               locked={info.lockedLink}
               onDone={onDone}
               onOpened={onOpened}
            />
         ) : null}
      </div>
   );
}

/** The home screen's card. Renders nothing when we need nothing. */
export default function InfoNeededCard({
   language = 'en',
   preview,
   papers
}: {
   language?: InfoNeededLanguage;
   preview?: InfoNeeded;
   papers?: MyPapers;
}) {
   const { info, refresh, pdfOpened, onOpened } = useInfoNeeded(true, preview);
   const count = infoNeededCount(info);
   if (!info || !count) {
      return pdfOpened ? (
         <section className="mx-5">
            <PdfOpenedLine language={language} />
         </section>
      ) : null;
   }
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
         {pdfOpened ? <PdfOpenedLine language={language} /> : null}
         <InfoNeededRows info={info} language={language} onDone={() => void refresh()} onOpened={onOpened} papers={papers} />
      </section>
   );
}
