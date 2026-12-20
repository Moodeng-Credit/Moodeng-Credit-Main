import { useEffect, useRef, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { ChevronDown, ChevronLeft, Facebook, MessageCircle, Phone, RefreshCw } from 'lucide-react';
import { useSelector } from 'react-redux';
import { Link, useSearchParams } from 'react-router-dom';

import {
   addDays,
   applyLocalContact,
   applyLocalResult,
   callLines,
   callLink,
   contactLine,
   doneCountsLine,
   fetchFollowUpBoard,
   FOLLOW_UP_RESULTS,
   FOLLOW_UP_SAMPLE,
   type FollowUpBoard,
   type FollowUpChannel,
   followUpErrorKind,
   type FollowUpKind,
   type FollowUpLogEntry,
   followUpMessages,
   type FollowUpPayMonth,
   type FollowUpResult,
   type FollowUpRow,
   leftInAll,
   logFollowUpContact,
   logWhen,
   manilaDay,
   markWrongNumber,
   payLines,
   prettyPhone,
   resultWords,
   rowFact,
   saveFollowUpResult,
   splitRows,
   summaryLines,
   whatsAppLink,
   whatsAppTextLink
} from '@/lib/followUpBoard';
import type { RootState } from '@/store/store';

/**
 * /follow-up: one phone-first page for a team helper (not an admin) who follows up with borrowers by phone,
 * WhatsApp and Facebook. Tabs Overdue / Soon / New with contacts, and Log with her own contacts. Tapping a contact
 * button logs a contact (without holding the link back) and asks "What happened?" on the card.
 * /follow-up?as=<username> (admins): a helper's board, read-only. /follow-up-preview (dev only): made-up people,
 * taps change local state only.
 */

type Tab = FollowUpKind | 'log';

const TABS: { kind: Tab; label: string; empty: string }[] = [
   { kind: 'overdue', label: 'Overdue', empty: 'Nobody is overdue' },
   { kind: 'soon', label: 'Soon', empty: 'Nobody is due in the next 10 days' },
   { kind: 'new', label: 'New', empty: 'No new borrowers waiting to cash out' },
   { kind: 'log', label: 'Log', empty: 'No contacts yet' }
];

const isTab = (v: string | null): v is Tab => v === 'overdue' || v === 'soon' || v === 'new' || v === 'log';

const MUTED = 'text-[#7b6b8c] dark:text-[#a99cba]';
const WARN = 'text-[#c2410c] dark:text-[#fb923c]';

function rowsOf(board: FollowUpBoard, kind: FollowUpKind): FollowUpRow[] {
   if (kind === 'overdue') return board.overdue;
   if (kind === 'soon') return board.due_soon;
   return board.new_funded;
}

/** The "What happened?" picker open on one card. getId logs the contact once (or reuses a known id). */
interface Picker {
   key: string;
   getId: () => Promise<number>;
   /** Sample mode: the tap, applied to the local board only when the picker closes (so the card stays put). */
   applyLocal?: (b: FollowUpBoard) => FollowUpBoard;
}

interface Actions {
   readOnly: boolean;
   picker: Picker | null;
   /** A contact button was tapped (the link opens by itself), or "Log a contact". */
   onContact: (row: FollowUpRow, kind: FollowUpKind, channel: FollowUpChannel) => void;
   /** "Add what happened" for her last contact. */
   onAddResult: (row: FollowUpRow) => void;
   onSave: (id: number, result: FollowUpResult, promiseDate: string | null, note: string | null) => Promise<void>;
   onClose: () => void;
}

function Shell({ children, onRefresh, refreshing }: { children: React.ReactNode; onRefresh?: () => void; refreshing?: boolean }) {
   return (
      // Other people's names, numbers and debts: never in session replays or tap tracking
      // (ph-no-capture: PostHog, data-clarity-mask: Clarity). The RPC bodies are dropped in replayMasking.
      <div className="ph-no-capture min-h-screen overflow-x-hidden bg-dv2-page" data-clarity-mask="true">
         <div className="mx-auto max-w-[480px] px-4 pb-16">
            <header className="relative flex h-16 items-end justify-center pb-1">
               <Link
                  to="/"
                  className="absolute bottom-0 left-0 flex h-11 w-11 items-center text-[#594d65] dark:text-[#d9cfe6]"
                  aria-label="Home"
               >
                  <ChevronLeft className="h-6 w-6" strokeWidth={2} />
               </Link>
               <h1 className="text-[24px] font-semibold leading-[1.1] tracking-[-0.48px] text-[#594d65] dark:text-[#e6def2]">Follow-ups</h1>
               {onRefresh ? (
                  <button
                     type="button"
                     onClick={onRefresh}
                     disabled={refreshing}
                     className="absolute bottom-0 right-0 flex h-11 w-11 items-center justify-end text-[#594d65] disabled:opacity-50 dark:text-[#d9cfe6]"
                     aria-label="Refresh"
                  >
                     <RefreshCw className={clsx('h-5 w-5', refreshing && 'animate-spin')} strokeWidth={2} />
                  </button>
               ) : null}
            </header>
            {children}
         </div>
      </div>
   );
}

const BUTTON =
   'inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[12px] px-3 text-[15px] font-semibold text-white active:opacity-80';

const TEXT_BUTTON =
   'inline-flex min-h-[44px] items-center text-left text-[14px] font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#b3a6ff]';

/**
 * Copies text: the clipboard API first, then a hidden textarea (in-app browsers such as Messenger often block the
 * API). False when both fail.
 */
/** The old way to copy (a hidden text box). It must run inside the tap itself, so it is tried first. */
function copyWithTextBox(text: string): boolean {
   try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      // Outside the page wrapper: mask it for session replays too.
      area.className = 'ph-no-capture';
      area.setAttribute('data-clarity-mask', 'true');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.focus();
      area.select();
      // iOS often selects nothing with select() alone.
      area.setSelectionRange(0, text.length);
      const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
      area.remove();
      return ok;
   } catch {
      return false;
   }
}

async function copyText(text: string): Promise<boolean> {
   // In-app browsers (Messenger, Facebook) often refuse the clipboard API, and by the time it refuses the tap
   // no longer counts. So the text-box way goes first, while the tap is still live.
   if (copyWithTextBox(text)) return true;
   try {
      if (navigator.clipboard?.writeText) {
         await navigator.clipboard.writeText(text);
         return true;
      }
   } catch {
      // Both ways failed: the caller tells her to press and hold the text.
   }
   return false;
}

function CopyButton({ copied, onCopy }: { copied: boolean; onCopy: () => void }) {
   return (
      <button
         type="button"
         onClick={onCopy}
         className="min-h-[44px] min-w-[72px] rounded-[10px] border border-[#d8cfe6] px-3 text-[14px] font-semibold text-[#594d65] dark:border-[#4a3f5a] dark:text-[#d9cfe6]"
      >
         {copied ? 'Copied' : 'Copy'}
      </button>
   );
}

/** "Messages": ready texts to copy or send on WhatsApp, what to say on a call, and the number to copy. */
function MessagesPanel({
   row,
   kind,
   readOnly,
   onWhatsApp
}: {
   row: FollowUpRow;
   kind: FollowUpKind;
   /** The admin's read-only view has no "Log a contact" button, so it gets no hint to tap it. */
   readOnly: boolean;
   /** A WhatsApp tap inside the panel: logs like the main WhatsApp button (never in the read-only view). */
   onWhatsApp: () => void;
}) {
   const [copied, setCopied] = useState<string | null>(null);
   const [failed, setFailed] = useState(false);
   const [copiedMessage, setCopiedMessage] = useState(false);
   const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
   useEffect(
      () => () => {
         if (timer.current) clearTimeout(timer.current);
      },
      []
   );
   const messages = followUpMessages(row, kind);
   const lines = callLines(row, kind);
   const phone = row.phone ?? row.whatsapp;

   const copy = async (id: string, text: string, isMessage: boolean) => {
      const ok = await copyText(text);
      if (timer.current) clearTimeout(timer.current);
      if (!ok) {
         setCopied(null);
         setFailed(true);
         return;
      }
      setFailed(false);
      setCopied(id);
      if (isMessage) setCopiedMessage(true);
      timer.current = setTimeout(() => setCopied(null), 2000);
   };

   return (
      <div className="mt-2 flex flex-col gap-3 rounded-[12px] border border-[#e4ddef] p-3 dark:border-[#3a3048]" aria-label="Messages">
         {messages.map((m) => {
            const link = whatsAppTextLink(row, m.text);
            return (
               <div key={m.id} className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#2f2540] dark:text-[#f3edf9]">{m.label}</p>
                  <p className="select-text whitespace-pre-wrap break-words text-[14px] leading-5 text-[#45556c] dark:text-[#b9adc9]">
                     {m.text}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-2">
                     <CopyButton copied={copied === m.id} onCopy={() => void copy(m.id, m.text, true)} />
                     {link ? (
                        <a
                           href={link}
                           target="_blank"
                           rel="noopener noreferrer"
                           onClick={onWhatsApp}
                           className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[#128c7e] px-3 text-[14px] font-semibold text-white active:opacity-80"
                        >
                           <MessageCircle className="h-4 w-4 shrink-0" aria-hidden />
                           WhatsApp
                        </a>
                     ) : null}
                  </div>
               </div>
            );
         })}
         {copiedMessage && !readOnly ? (
            <p className={clsx('text-[13px] leading-[18px]', MUTED)}>After you send it, tap &quot;Log a contact&quot;.</p>
         ) : null}
         {lines ? (
            <div className="min-w-0">
               <p className="text-[14px] font-semibold text-[#2f2540] dark:text-[#f3edf9]">On a call</p>
               <p className={clsx('text-[13px] leading-[18px]', MUTED)}>Check it is them before you talk about the loan.</p>
               <ul className="mt-1 flex select-text flex-col gap-1 text-[14px] leading-5 text-[#45556c] dark:text-[#b9adc9]">
                  {lines.map((l) => (
                     <li key={l} className="break-words">
                        {l}
                     </li>
                  ))}
               </ul>
            </div>
         ) : null}
         {phone ? (
            <div className="flex flex-wrap items-center gap-2">
               <p className="select-text text-[14px] text-[#45556c] dark:text-[#b9adc9]">
                  Number: <span className="font-semibold tabular-nums">{prettyPhone(phone)}</span>
               </p>
               <CopyButton copied={copied === 'number'} onCopy={() => void copy('number', `+${phone}`, false)} />
            </div>
         ) : null}
         {failed ? <p className={clsx('text-[13px]', WARN)}>Could not copy. Press and hold the text to copy it.</p> : null}
      </div>
   );
}

function ContactButtons({ row, kind, actions }: { row: FollowUpRow; kind: FollowUpKind; actions: Actions }) {
   const [showMessages, setShowMessages] = useState(false);
   const wa = whatsAppLink(row, kind);
   const tel = callLink(row);
   const fbText = !row.facebook_url && row.facebook_name ? row.facebook_name : null;
   // Fire and forget: the link must open whatever happens to the log call.
   const tap = (channel: FollowUpChannel) => () => {
      if (!actions.readOnly) actions.onContact(row, kind, channel);
   };
   return (
      <div className="mt-3 flex flex-wrap items-center gap-2">
         {!wa && !tel && !row.facebook_url && !fbText ? <p className={clsx('basis-full text-[14px]', MUTED)}>No contact saved</p> : null}
         {wa ? (
            <a href={wa} target="_blank" rel="noopener noreferrer" onClick={tap('whatsapp')} className={clsx(BUTTON, 'bg-[#128c7e]')}>
               <MessageCircle className="h-5 w-5 shrink-0" aria-hidden />
               WhatsApp
            </a>
         ) : null}
         {tel ? (
            <a href={tel} onClick={tap('call')} className={clsx(BUTTON, 'bg-[#6b55f7]')}>
               <Phone className="h-5 w-5 shrink-0" aria-hidden />
               Call
            </a>
         ) : null}
         {row.facebook_url ? (
            <a
               href={row.facebook_url}
               target="_blank"
               rel="noopener noreferrer"
               onClick={tap('facebook')}
               className={clsx(BUTTON, 'bg-[#1877f2]')}
            >
               <Facebook className="h-5 w-5 shrink-0" aria-hidden />
               Facebook
            </a>
         ) : null}
         {wa && !row.whatsapp_verified ? (
            <p className={clsx('basis-full text-[13px] leading-[18px]', MUTED)}>
               Number not confirmed. Check it is them before you talk about the loan.
            </p>
         ) : null}
         {fbText ? (
            <p className="flex min-w-0 basis-full items-center gap-1.5 text-[14px] text-[#45556c] dark:text-[#b9adc9]">
               <Facebook className="h-4 w-4 shrink-0 text-[#1877f2]" aria-hidden />
               <span className="min-w-0 break-words">
                  Facebook: <span className="font-semibold">{fbText}</span>
               </span>
            </p>
         ) : null}
         <div className="flex basis-full flex-wrap gap-x-6">
            {!actions.readOnly ? (
               <button type="button" onClick={tap('logged')} className={TEXT_BUTTON}>
                  Log a contact
               </button>
            ) : null}
            <button type="button" aria-expanded={showMessages} onClick={() => setShowMessages((v) => !v)} className={TEXT_BUTTON}>
               Messages
            </button>
         </div>
         {showMessages ? (
            <div className="min-w-0 basis-full">
               <MessagesPanel row={row} kind={kind} readOnly={actions.readOnly} onWhatsApp={tap('whatsapp')} />
            </div>
         ) : null}
      </div>
   );
}

const NOT_SAVED = 'This contact is not saved yet. Check your internet, then tap Save. Or close without saving.';

function ResultPicker({ picker, actions }: { picker: Picker; actions: Actions }) {
   const today = manilaDay();
   const [result, setResult] = useState<FollowUpResult | null>(null);
   const [day, setDay] = useState(addDays(today, 1));
   const [note, setNote] = useState('');
   const [saving, setSaving] = useState(false);
   const [error, setError] = useState<string | null>(null);
   // Whether the tap itself reached the server: 'gone' = they are no longer on her lists, 'failed' = not saved.
   const [logged, setLogged] = useState<'wait' | 'ok' | 'gone' | 'failed'>('wait');

   // The phone app or WhatsApp can put this page in the background before the tap is saved. Try again when
   // she comes back, and tell her if it still is not saved, so a contact is never lost without a word.
   useEffect(() => {
      let alive = true;
      const tryLog = () => {
         picker
            .getId()
            .then(() => alive && setLogged('ok'))
            .catch((e: unknown) => alive && setLogged(followUpErrorKind(e) === 'gone' ? 'gone' : 'failed'));
      };
      tryLog();
      const onVisible = () => {
         if (document.visibilityState === 'visible') tryLog();
      };
      document.addEventListener('visibilitychange', onVisible);
      return () => {
         alive = false;
         document.removeEventListener('visibilitychange', onVisible);
      };
   }, [picker]);

   const GONE = 'They are not on your list any more. They may have paid. Tap Skip.';

   const save = async () => {
      if (logged === 'gone') {
         setError(GONE);
         return;
      }
      if (!result) {
         setError('Pick what happened first.');
         return;
      }
      if (result === 'will_pay' && day && (day < today || day > addDays(today, 60))) {
         setError('Pick a day from today to 60 days ahead.');
         return;
      }
      setSaving(true);
      setError(null);
      try {
         const id = await picker.getId();
         await actions.onSave(id, result, result === 'will_pay' && day ? day : null, note);
         setLogged('ok');
      } catch (e) {
         if (followUpErrorKind(e) === 'gone') {
            setLogged('gone');
            setError(GONE);
         } else setError('Could not save. Check your internet and try again.');
         setSaving(false);
      }
   };

   // Skip must not drop the contact: try once more to save the tap, and say so when it cannot be saved.
   const skip = async () => {
      if (logged === 'ok' || logged === 'gone' || error === NOT_SAVED) {
         actions.onClose();
         return;
      }
      setSaving(true);
      try {
         await picker.getId();
         actions.onClose();
      } catch (e) {
         if (followUpErrorKind(e) === 'gone') actions.onClose();
         else {
            setLogged('failed');
            setError(NOT_SAVED);
            setSaving(false);
         }
      }
   };

   return (
      <div className="mt-3 rounded-[12px] border border-[#e4ddef] p-3 dark:border-[#3a3048]">
         <p className="text-[15px] font-semibold text-[#2f2540] dark:text-[#f3edf9]">What happened?</p>
         <div className="mt-2 flex flex-wrap gap-2">
            {FOLLOW_UP_RESULTS.map((r) => (
               <button
                  key={r.value}
                  type="button"
                  aria-pressed={result === r.value}
                  onClick={() => setResult(r.value)}
                  className={clsx(
                     'min-h-[44px] rounded-full border px-4 text-[15px] font-semibold',
                     result === r.value
                        ? 'border-[#6b55f7] bg-[#6b55f7] text-white'
                        : 'border-[#d8cfe6] text-[#594d65] dark:border-[#4a3f5a] dark:text-[#d9cfe6]'
                  )}
               >
                  {r.label}
               </button>
            ))}
         </div>
         {result === 'will_pay' ? (
            <label className="mt-3 block text-[14px] text-[#45556c] dark:text-[#b9adc9]">
               Which day?
               <input
                  type="date"
                  value={day}
                  min={today}
                  max={addDays(today, 60)}
                  onChange={(e) => setDay(e.target.value)}
                  className="mt-1 block min-h-[44px] w-full rounded-[10px] border border-[#d8cfe6] bg-transparent px-3 text-[16px] dark:border-[#4a3f5a]"
               />
            </label>
         ) : null}
         <label className="mt-3 block text-[14px] text-[#45556c] dark:text-[#b9adc9]">
            Note (optional)
            <textarea
               value={note}
               maxLength={500}
               rows={2}
               onChange={(e) => setNote(e.target.value)}
               className="mt-1 block w-full rounded-[10px] border border-[#d8cfe6] bg-transparent px-3 py-2 text-[16px] dark:border-[#4a3f5a]"
            />
         </label>
         {error ? (
            <p className={clsx('mt-2 text-[14px]', WARN)}>{error}</p>
         ) : logged === 'gone' ? (
            <p className={clsx('mt-2 text-[14px]', WARN)}>{GONE}</p>
         ) : logged === 'failed' ? (
            <p className={clsx('mt-2 text-[14px]', WARN)}>This contact is not saved yet. Check your internet, then tap Save.</p>
         ) : null}
         <div className="mt-3 flex gap-2">
            <button
               type="button"
               onClick={() => void save()}
               disabled={saving}
               className="min-h-[44px] flex-1 rounded-[12px] bg-[#6b55f7] px-4 text-[15px] font-semibold text-white disabled:opacity-60"
            >
               {saving ? 'Saving…' : 'Save'}
            </button>
            <button
               type="button"
               onClick={() => void skip()}
               disabled={saving}
               className="min-h-[44px] flex-1 rounded-[12px] border border-[#d8cfe6] px-4 text-[15px] font-semibold text-[#594d65] dark:border-[#4a3f5a] dark:text-[#d9cfe6]"
            >
               {error === NOT_SAVED ? 'Close without saving' : 'Skip'}
            </button>
         </div>
      </div>
   );
}

function RowCard({ row, kind, actions, dim }: { row: FollowUpRow; kind: FollowUpKind; actions: Actions; dim?: boolean }) {
   const line = contactLine(row);
   const open = actions.picker?.key === row.key ? actions.picker : null;
   return (
      <li className={clsx('rounded-[14px] bg-dv2-card p-4', dim && !open && 'opacity-70')}>
         <p className="break-words text-[17px] font-semibold leading-6 text-[#2f2540] dark:text-[#f3edf9]">
            {row.full_name || row.first_name}
         </p>
         {row.username ? <p className={clsx('break-all text-[13px] leading-4', MUTED)}>@{row.username}</p> : null}
         <p className={clsx('mt-2 text-[15px] font-semibold leading-5', kind === 'overdue' ? WARN : 'text-[#6b55f7] dark:text-[#b3a6ff]')}>
            {rowFact(row, kind)}
         </p>
         {kind !== 'new' && leftInAll(row) ? <p className={clsx('text-[13px]', MUTED)}>{leftInAll(row)}</p> : null}
         {row.loans > 1 ? <p className={clsx('text-[13px]', MUTED)}>{row.loans} loans</p> : null}
         {summaryLines(row, kind).map((l) => (
            <p key={l} className={clsx('break-words text-[13px] leading-[18px]', MUTED)}>
               {l}
            </p>
         ))}
         {line ? (
            <div className="mt-2 text-[14px] leading-5">
               <p className={clsx('font-semibold', line.warn ? WARN : 'text-[#45556c] dark:text-[#b9adc9]')}>
                  {line.text}
                  {line.needsResult && line.canAddResult && !actions.readOnly && !open ? (
                     <>
                        {' · '}
                        <button
                           type="button"
                           onClick={() => actions.onAddResult(row)}
                           className="inline-flex min-h-[44px] items-center font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#b3a6ff]"
                        >
                           Add what happened
                        </button>
                     </>
                  ) : null}
               </p>
               {line.hint ? <p className={clsx('text-[13px]', MUTED)}>{line.hint}</p> : null}
            </div>
         ) : null}
         <ContactButtons row={row} kind={kind} actions={actions} />
         {open && !actions.readOnly ? <ResultPicker key={row.key} picker={open} actions={actions} /> : null}
      </li>
   );
}

function Divider({ label }: { label: string }) {
   return (
      <li className={clsx('flex items-center gap-2 pt-2 text-[13px] font-semibold', MUTED)}>
         <span className="h-px flex-1 bg-[#e4ddef] dark:bg-[#3a3048]" />
         {label}
         <span className="h-px flex-1 bg-[#e4ddef] dark:bg-[#3a3048]" />
      </li>
   );
}

function PayBreakdown({ month, finished }: { month: FollowUpPayMonth; finished?: boolean }) {
   const { lines } = payLines(month, finished);
   return (
      <ul className="mt-1 flex flex-col gap-0.5 text-[13px] leading-[18px] text-[#45556c] dark:text-[#b9adc9]">
         {lines.map((l) => (
            <li key={l}>{l}</li>
         ))}
      </ul>
   );
}

function PayBox({ board }: { board: FollowUpBoard }) {
   const [showLast, setShowLast] = useState(false);
   const pay = board.pay;
   if (pay?.enabled) {
      const now = payLines(pay.this_month);
      const last = payLines(pay.last_month, true);
      return (
         <section className="mt-3 rounded-[14px] bg-dv2-card p-4" aria-label="Your pay">
            <p className="text-[18px] font-semibold leading-6 text-[#2f2540] dark:text-[#f3edf9]">{now.headline}</p>
            <PayBreakdown month={pay.this_month} />
            <button
               type="button"
               aria-expanded={showLast}
               onClick={() => setShowLast((v) => !v)}
               className={clsx('mt-1 flex min-h-[44px] items-center gap-1 text-[14px] font-semibold', MUTED)}
            >
               {last.headline}
               <ChevronDown className={clsx('h-4 w-4 transition-transform', showLast && 'rotate-180')} aria-hidden />
            </button>
            {showLast ? <PayBreakdown month={pay.last_month} finished /> : null}
         </section>
      );
   }
   if (!board.done) return null;
   return <p className="mt-3 text-[13px] leading-[18px] text-[#45556c] dark:text-[#b9adc9]">{doneCountsLine(board.done.this_month)}</p>;
}

function LogList({ log }: { log: FollowUpLogEntry[] }) {
   return (
      <ul className="mt-4 flex flex-col gap-2">
         {log.map((e) => (
            <li key={e.id} className="rounded-[14px] bg-dv2-card p-3">
               <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 break-words text-[16px] font-semibold text-[#2f2540] dark:text-[#f3edf9]">{e.name}</p>
                  {e.repaid_after ? (
                     <span className="shrink-0 rounded-full bg-[#dcfce7] px-2 py-0.5 text-[12px] font-semibold text-[#166534] dark:bg-[#14532d] dark:text-[#bbf7d0]">
                        Repaid after
                     </span>
                  ) : null}
               </div>
               <p className={clsx('text-[13px]', MUTED)}>{logWhen(e)}</p>
               <p className="text-[14px] text-[#45556c] dark:text-[#b9adc9]">
                  {e.result ? resultWords(e.result, e.promise_date) : 'No result saved'}
               </p>
               {e.note ? (
                  <p className="mt-1 whitespace-pre-wrap break-words text-[14px] text-[#45556c] dark:text-[#b9adc9]">{e.note}</p>
               ) : null}
            </li>
         ))}
      </ul>
   );
}

export default function FollowUpPage({ sample = false }: { sample?: boolean }) {
   const [searchParams, setSearchParams] = useSearchParams();
   const tabParam = searchParams.get('tab');
   const tab: Tab = isTab(tabParam) ? tabParam : 'overdue';
   const who = sample ? null : searchParams.get('as')?.trim() || null;
   const userId = useSelector((state: RootState) => state.auth?.user?.id);
   const [picker, setPicker] = useState<Picker | null>(null);
   const [localBoard, setLocalBoard] = useState<FollowUpBoard>(FOLLOW_UP_SAMPLE);
   const localId = useRef(10_000);
   const queryClient = useQueryClient();
   // Per account (and per viewed helper), so the next person to sign in on this phone never sees a cached board.
   const queryKey = ['follow-up-board', userId ?? 'none', who ?? ''];
   const query = useQuery({
      queryKey,
      queryFn: () => fetchFollowUpBoard(who),
      staleTime: 30_000,
      enabled: !sample,
      // Coming back from the phone / WhatsApp app with the picker open: don't move the card under her.
      refetchOnWindowFocus: !picker
   });
   const board: FollowUpBoard | undefined = sample ? localBoard : query.data;
   const readOnly = !!board?.viewing;

   const setTab = (kind: Tab) => {
      const next = new URLSearchParams(searchParams);
      next.set('tab', kind);
      setSearchParams(next, { replace: true });
   };

   const actions: Actions = {
      readOnly,
      picker,
      onContact: (row, kind, channel) => {
         if (readOnly) return;
         if (sample) {
            const id = ++localId.current;
            setPicker({
               key: row.key,
               getId: () => Promise.resolve(id),
               applyLocal: (b) => applyLocalContact(b, row.key, channel, kind, id)
            });
            return;
         }
         let pending: Promise<number> | null = null;
         const getId = () => {
            if (!pending) {
               pending = logFollowUpContact(row.key, channel, kind);
               // A failed log can be tried again by pressing Save.
               pending.catch(() => {
                  pending = null;
               });
            }
            return pending;
         };
         void getId().catch(() => undefined);
         setPicker({ key: row.key, getId });
      },
      onAddResult: (row) => {
         if (readOnly || row.last_contact_id === null) return;
         const id = row.last_contact_id;
         setPicker({ key: row.key, getId: () => Promise.resolve(id) });
      },
      onSave: async (id, result, promiseDate, note) => {
         if (sample) {
            const apply = picker?.applyLocal;
            setLocalBoard((b) => applyLocalResult(apply ? apply(b) : b, id, result, promiseDate, note));
         } else {
            await saveFollowUpResult(id, result, promiseDate, note);
            // A wrong number takes effect on the card at once, not only when the fresh list arrives.
            const key = picker?.key;
            if (result === 'wrong_number' && key) {
               queryClient.setQueryData<FollowUpBoard>(queryKey, (b) => (b ? markWrongNumber(b, key) : b));
            }
            void query.refetch();
         }
         setPicker(null);
      },
      onClose: () => {
         const apply = picker?.applyLocal;
         if (apply) setLocalBoard(apply);
         setPicker(null);
         if (!sample) void query.refetch();
      }
   };

   if (!sample && query.isLoading) {
      return (
         <Shell>
            <div className="mt-6 flex flex-col gap-3" aria-busy="true" aria-label="Loading follow-ups">
               {['l1', 'l2', 'l3'].map((id) => (
                  <div key={id} className="h-[120px] animate-pulse rounded-[14px] bg-[#ece9f1] dark:bg-dv2-card" />
               ))}
            </div>
         </Shell>
      );
   }

   if (!sample && query.error) {
      return (
         <Shell onRefresh={() => void query.refetch()} refreshing={query.isFetching}>
            <div className="mt-8 rounded-[14px] bg-dv2-card p-5 text-center">
               <p className="text-[17px] font-semibold text-[#594d65] dark:text-[#e6def2]">Could not load the list</p>
               <button
                  type="button"
                  onClick={() => void query.refetch()}
                  className="mt-4 min-h-[44px] rounded-[12px] bg-[#6b55f7] px-5 text-[15px] font-semibold text-white"
               >
                  Try again
               </button>
            </div>
         </Shell>
      );
   }

   if (!board || !board.allowed) {
      return (
         <Shell>
            <div className="mt-8 rounded-[14px] bg-dv2-card p-5 text-center">
               <p className="text-[18px] font-semibold text-[#594d65] dark:text-[#e6def2]">This page is for the Moodeng team</p>
               <Link
                  to="/"
                  className="mt-4 inline-flex min-h-[44px] items-center font-semibold text-[#6b55f7] underline underline-offset-2"
               >
                  Go home
               </Link>
            </div>
         </Shell>
      );
   }

   const current = TABS.find((t) => t.kind === tab) ?? TABS[0];
   const split = tab === 'log' ? null : splitRows(rowsOf(board, tab));
   const isEmpty = tab === 'log' ? board.log.length === 0 : rowsOf(board, tab).length === 0;

   return (
      <Shell onRefresh={sample ? undefined : () => void query.refetch()} refreshing={sample ? false : query.isFetching}>
         {board.viewing ? (
            <p className="mt-2 rounded-[10px] bg-[#fef3c7] px-3 py-2 text-[13px] font-semibold text-[#92400e] dark:bg-[#451a03] dark:text-[#fde68a]">
               Viewing {board.viewing}
            </p>
         ) : null}
         <PayBox board={board} />
         <div role="tablist" aria-label="Follow-up lists" className="mt-4 grid grid-cols-4 gap-1 rounded-[14px] bg-dv2-card p-1">
            {TABS.map((t) => {
               const active = t.kind === tab;
               return (
                  <button
                     key={t.kind}
                     type="button"
                     role="tab"
                     aria-selected={active}
                     onClick={() => setTab(t.kind)}
                     className={clsx(
                        'flex min-h-[44px] min-w-0 flex-col items-center justify-center rounded-[10px] px-0.5 text-[14px] font-semibold leading-4',
                        active ? 'bg-[#6b55f7] text-white' : 'text-[#594d65] dark:text-[#d9cfe6]'
                     )}
                  >
                     <span className="max-w-full truncate">{t.label}</span>
                     {t.kind !== 'log' ? (
                        <span className={clsx('text-[12px] tabular-nums', active ? 'text-white/85' : MUTED)}>
                           {rowsOf(board, t.kind).length}
                        </span>
                     ) : null}
                  </button>
               );
            })}
         </div>
         <div role="tabpanel" aria-label={current.label}>
            {isEmpty ? (
               <p className="mt-8 text-center text-[16px] text-[#594d65] dark:text-[#d9cfe6]">{current.empty}</p>
            ) : tab === 'log' ? (
               <LogList log={board.log} />
            ) : split ? (
               <ul className="mt-4 flex flex-col gap-3">
                  {split.top.map((row) => (
                     <RowCard key={row.key} row={row} kind={tab} actions={actions} />
                  ))}
                  {split.waiting.length ? <Divider label="Waiting for their pay day" /> : null}
                  {split.waiting.map((row) => (
                     <RowCard key={row.key} row={row} kind={tab} actions={actions} />
                  ))}
                  {split.doneToday.length ? <Divider label="Done today" /> : null}
                  {split.doneToday.map((row) => (
                     <RowCard key={row.key} row={row} kind={tab} actions={actions} dim />
                  ))}
               </ul>
            ) : null}
         </div>
         <p className={clsx('mt-6 text-[13px] leading-[18px]', MUTED)}>
            Be kind and short. Never share anyone&apos;s number or what they owe with anyone else.
         </p>
      </Shell>
   );
}
