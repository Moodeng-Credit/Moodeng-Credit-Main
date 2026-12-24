import { useRef, useState } from 'react';

import { Check, Loader2 } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';

import {
   jobLabel,
   manilaToday,
   type MyRecord,
   RECORD_COPY,
   RECORD_JOBS,
   recordLink,
   recordLinkText,
   type RecordShare,
   recordSummaryLine,
   saveShareSwitches,
   type ShareSwitches,
   toSharedRecord,
   turnSharingOff,
   turnSharingOn
} from '@/lib/creditRecord';
import { saveRecordPdf } from '@/lib/creditRecordPdf';

// "Share my record" (docs/CREDIT_RECORD.md, screen 2; loaded only when the button is tapped, so with the switch
// off this file is never fetched).
//
// Two stages. Before sharing: what the page shows, the two switches, and one button. Tapping it is her consent:
// she turns sharing on herself after reading what shows (public.credit_record_share_on saves when, and which
// wording she saw). After: the link, Copy link, Save as PDF, and Turn this link off, which always works.
// Sharing is not a money action, so the buttons are purple (gold is kept for money).

const purple =
   'flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#6b55f7] px-4 text-[16px] font-semibold text-white shadow-[0_4px_0_#4a35c9] transition-transform duration-150 active:scale-[0.97] disabled:opacity-60 disabled:active:scale-100';
const outline =
   'flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-[1.5px] border-[#e7d8ff] bg-transparent px-4 text-[16px] font-semibold text-[#040033] transition-transform duration-150 active:scale-[0.97] disabled:opacity-60 dark:border-[#3a2d4f] dark:text-[#f5f0ff]';

type Busy = 'on' | 'off' | 'pdf' | null;
type Note = 'copied' | 'failed' | 'tooMany' | null;

function Switch({ on }: { on: boolean }) {
   return (
      <span
         aria-hidden="true"
         className={`relative h-[26px] w-[44px] flex-none rounded-full transition-colors duration-150 ${on ? 'bg-[#6b55f7]' : 'bg-[#d9cfe6] dark:bg-[#3a2d4f]'}`}
      >
         <span
            className={`absolute top-[3px] h-5 w-5 rounded-full bg-white transition-[left] duration-150 ${on ? 'left-[21px]' : 'left-[3px]'}`}
         />
      </span>
   );
}

const copyText = async (text: string): Promise<boolean> => {
   if (navigator.clipboard?.writeText) {
      const done = await navigator.clipboard.writeText(text).then(
         () => true,
         () => false
      );
      if (done) return true;
   }
   // In-app browsers without the clipboard API: the old way.
   const field = document.createElement('textarea');
   field.value = text;
   field.setAttribute('readonly', '');
   field.style.position = 'fixed';
   field.style.opacity = '0';
   document.body.appendChild(field);
   field.select();
   const done = document.execCommand('copy');
   field.remove();
   return done;
};

export type ShareRecordSheetProps = {
   mine: MyRecord;
   /** Sample screens: nothing is sent, the sheet only changes what it shows. */
   preview?: boolean;
   onClose: () => void;
   /** Her link changed (made, switches changed, turned off): the card keeps the new one. */
   onShare: (share: RecordShare | null) => void;
};

export default function ShareRecordSheet({ mine, preview = false, onClose, onShare }: ShareRecordSheetProps) {
   const [share, setShare] = useState<RecordShare | null>(mine.share);
   const [switches, setSwitches] = useState<ShareSwitches>({
      showFullName: mine.share?.showFullName ?? false,
      showJob: mine.share?.showJob ?? false,
      job: mine.share?.job ?? null
   });
   const [busy, setBusy] = useState<Busy>(null);
   const [note, setNote] = useState<Note>(null);
   const [askOff, setAskOff] = useState(false);
   const qrRef = useRef<HTMLCanvasElement>(null);

   const keep = (next: RecordShare | null) => {
      setShare(next);
      onShare(next);
   };
   const asShare = (code: string, s: ShareSwitches, createdOn: string): RecordShare => ({
      code,
      showFullName: s.showFullName,
      showJob: s.showJob && s.job !== null,
      job: s.job,
      createdOn
   });

   /** A switch moved. With a live link the page changes at once; before that it is only her choice so far. */
   const change = async (next: ShareSwitches) => {
      const before = switches;
      setSwitches(next);
      setNote(null);
      if (!share) return;
      // "Show my job" on, no job picked yet: nothing to save until she picks one.
      if (next.showJob && next.job === null) return;
      if (preview) {
         keep(asShare(share.code, next, share.createdOn));
         return;
      }
      const reply = await saveShareSwitches(next);
      if (reply.ok) keep(reply.share);
      else {
         setSwitches(before);
         setNote('failed');
      }
   };

   const turnOn = async () => {
      setBusy('on');
      setNote(null);
      if (preview) {
         keep(asShare('7KQ2-M4XD', switches, manilaToday()));
      } else {
         const reply = await turnSharingOn(switches, mine.consentVersion);
         if (reply.ok) keep(reply.share);
         else setNote(reply.reason === 'too_many' ? 'tooMany' : 'failed');
      }
      setBusy(null);
   };

   const turnOff = async () => {
      setBusy('off');
      setNote(null);
      const done = preview ? true : await turnSharingOff();
      if (done) {
         keep(null);
         setAskOff(false);
      } else setNote('failed');
      setBusy(null);
   };

   const copy = async () => {
      if (!share) return;
      setNote((await copyText(recordLink(share.code))) ? 'copied' : 'failed');
   };

   const pdf = async () => {
      if (!share) return;
      setBusy('pdf');
      setNote(null);
      const record = toSharedRecord({ ...mine, share }, manilaToday());
      const done = record ? await saveRecordPdf(record, { qr: qrRef.current, sample: preview }) : false;
      if (!done) setNote('failed');
      setBusy(null);
   };

   const name = switches.showFullName && mine.nameFull ? mine.nameFull : mine.nameShort;
   const job = switches.showJob ? jobLabel(switches.job) : null;
   const waiting = busy !== null;

   return (
      <div
         className="fixed inset-0 z-50 flex items-end justify-center bg-[#1b1430]/40"
         onClick={waiting ? undefined : onClose}
         data-i18n-skip
         data-testid="share-record-sheet"
      >
         <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-record-title"
            className="max-h-[92dvh] w-full max-w-[440px] overflow-y-auto rounded-t-[24px] bg-white px-5 pb-8 pt-3 text-[#040033] shadow-[0_-6px_30px_rgba(59,47,74,0.18)] dark:bg-dv2-card dark:text-[#f5f0ff]"
            onClick={(e) => e.stopPropagation()}
            data-testid={share ? 'share-record-link' : 'share-record-consent'}
         >
            <button
               type="button"
               onClick={onClose}
               disabled={waiting}
               aria-label={RECORD_COPY.close}
               className="mx-auto mb-2 flex h-6 w-16 items-center justify-center"
            >
               <span className="h-1 w-10 rounded-full bg-[#e7d8ff] dark:bg-[#3a2d4f]" />
            </button>
            <h2 id="share-record-title" className="text-[20px] font-bold leading-6">
               {RECORD_COPY.share}
            </h2>
            <p className="mt-1 text-[14px] leading-5 text-[#4d4359] dark:text-[#cfc6e0]">{RECORD_COPY.shareBody}</p>

            {!share ? (
               <div className="mt-3 rounded-[16px] bg-[#f4f1fb] px-4 py-3 dark:bg-[#221a31]" data-testid="share-record-shows">
                  <p className="text-[13px] font-bold text-[#70617f] dark:text-[#cfc6e0]">{RECORD_COPY.pageShows}</p>
                  <ul className="mt-1.5 flex flex-col gap-1 text-[15px] leading-[21px]">
                     <li>
                        <b className="font-bold">{name}</b>
                        {' · '}
                        {RECORD_COPY.idVerified}
                        {job ? ` · ${job}` : ''}
                     </li>
                     <li>{recordSummaryLine(mine.record)}</li>
                     <li>{RECORD_COPY.stampEach}</li>
                  </ul>
               </div>
            ) : null}

            <div className="mt-3 border-t border-[#e7d8ff] dark:border-[#3a2d4f]">
               <button
                  type="button"
                  role="switch"
                  aria-checked={switches.showFullName}
                  onClick={() => void change({ ...switches, showFullName: !switches.showFullName })}
                  disabled={waiting}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-2 text-left"
                  data-testid="share-record-full-name"
               >
                  <span className="text-[15px] font-semibold leading-5">
                     {RECORD_COPY.showFullName}
                     <small className="block text-[12.5px] font-medium text-[#70617f] dark:text-[#cfc6e0]">
                        Off: it says “{mine.nameShort}”
                     </small>
                  </span>
                  <Switch on={switches.showFullName} />
               </button>
               <div className="border-t border-[#e7d8ff] dark:border-[#3a2d4f]">
                  <button
                     type="button"
                     role="switch"
                     aria-checked={switches.showJob}
                     onClick={() => void change({ ...switches, showJob: !switches.showJob })}
                     disabled={waiting}
                     className="flex min-h-[56px] w-full items-center justify-between gap-3 py-2 text-left"
                     data-testid="share-record-job"
                  >
                     <span className="text-[15px] font-semibold leading-5">
                        {RECORD_COPY.showJob}
                        {switches.showJob ? (
                           <small className="block text-[12.5px] font-medium text-[#70617f] dark:text-[#cfc6e0]">
                              {job ? `“${job}”` : RECORD_COPY.pickJob}
                           </small>
                        ) : null}
                     </span>
                     <Switch on={switches.showJob} />
                  </button>
                  {switches.showJob ? (
                     <div className="flex flex-wrap gap-2 pb-3" role="radiogroup" aria-label={RECORD_COPY.pickJob}>
                        {RECORD_JOBS.map((option) => {
                           const picked = switches.job === option.key;
                           return (
                              <button
                                 key={option.key}
                                 type="button"
                                 role="radio"
                                 aria-checked={picked}
                                 onClick={() => void change({ ...switches, job: option.key })}
                                 disabled={waiting}
                                 className={`min-h-[40px] rounded-full border-[1.5px] px-3.5 text-[14px] font-semibold ${
                                    picked
                                       ? 'border-[#6b55f7] bg-[#f3ecff] text-[#4a35c9] dark:bg-[#2a2140] dark:text-[#b4a6ff]'
                                       : 'border-[#e7d8ff] text-[#4d4359] dark:border-[#3a2d4f] dark:text-[#d9cfe8]'
                                 }`}
                              >
                                 {option.label}
                              </button>
                           );
                        })}
                     </div>
                  ) : null}
               </div>
            </div>

            {share ? (
               <>
                  <p
                     className="mt-1 rounded-[12px] bg-[#f4f1fb] px-3 py-3 text-[14px] font-bold dark:bg-[#221a31]"
                     data-testid="share-record-url"
                  >
                     {recordLinkText(share.code)}
                  </p>
                  <div className="mt-4 flex flex-col gap-2">
                     <button
                        type="button"
                        className={purple}
                        onClick={() => void copy()}
                        disabled={waiting}
                        data-testid="share-record-copy"
                     >
                        {note === 'copied' ? <Check className="h-5 w-5" aria-hidden="true" /> : null}
                        {note === 'copied' ? RECORD_COPY.copied : RECORD_COPY.copyLink}
                     </button>
                     <button type="button" className={outline} onClick={() => void pdf()} disabled={waiting} data-testid="share-record-pdf">
                        {busy === 'pdf' ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : null}
                        {RECORD_COPY.savePdf}
                     </button>
                  </div>
                  {askOff ? (
                     <div className="mt-4 rounded-[16px] bg-[#fff0ec] px-4 py-3 dark:bg-[#3a1610]" data-testid="share-record-off-ask">
                        <p className="text-[14px] font-semibold leading-5 text-[#7a2a1a] dark:text-[#f3c9bf]">{RECORD_COPY.offAsk}</p>
                        <div className="mt-3 flex gap-2">
                           <button
                              type="button"
                              onClick={() => void turnOff()}
                              disabled={waiting}
                              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#b60413] py-1 leading-tight text-[15px] font-semibold text-white disabled:opacity-60"
                              data-testid="share-record-off-yes"
                           >
                              {busy === 'off' ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : null}
                              {RECORD_COPY.offYes}
                           </button>
                           <button
                              type="button"
                              onClick={() => setAskOff(false)}
                              disabled={waiting}
                              className="min-h-[44px] flex-1 rounded-2xl border-[1.5px] border-[#f3b4a8] py-1 leading-tight text-[15px] font-semibold text-[#7a2a1a] dark:border-[#6b2a1e] dark:text-[#f3c9bf]"
                           >
                              {RECORD_COPY.offNo}
                           </button>
                        </div>
                     </div>
                  ) : (
                     <button
                        type="button"
                        onClick={() => setAskOff(true)}
                        disabled={waiting}
                        className="mx-auto mt-2 flex min-h-[44px] items-center px-4 text-[14px] font-bold text-[#b60413] dark:text-[#ff9c94]"
                        data-testid="share-record-off"
                     >
                        {RECORD_COPY.turnOff}
                     </button>
                  )}
                  {/* For the PDF only: the QR code as pixels. */}
                  <QRCodeCanvas
                     ref={qrRef}
                     value={recordLink(share.code)}
                     size={600}
                     level="M"
                     marginSize={0}
                     style={{ display: 'none' }}
                  />
               </>
            ) : (
               <button
                  type="button"
                  className={`${purple} mt-4`}
                  onClick={() => void turnOn()}
                  disabled={waiting || (switches.showJob && switches.job === null)}
                  data-testid="share-record-on"
               >
                  {busy === 'on' ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : null}
                  {RECORD_COPY.turnOn}
               </button>
            )}

            {note === 'failed' || note === 'tooMany' ? (
               <p role="alert" className="mt-3 text-center text-[14px] font-semibold text-[#b60413] dark:text-[#ff9c94]">
                  {note === 'tooMany' ? RECORD_COPY.tooMany : RECORD_COPY.failed}
               </p>
            ) : null}
         </div>
      </div>
   );
}
