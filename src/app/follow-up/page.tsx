import { useEffect, useRef, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
   Check,
   ChevronDown,
   ChevronLeft,
   Clock,
   Copy,
   Facebook,
   MessageCircle,
   MessagesSquare,
   Pencil,
   Phone,
   RefreshCw
} from 'lucide-react';
import { useSelector } from 'react-redux';
import { Link, useSearchParams } from 'react-router-dom';

import { loadTeamFonts } from '@/app/admin/adminLook';
import CallTodaySection from '@/app/admin/CallTodaySection';
import '@/app/follow-up/followUp.css';
import MahjidCalls from '@/app/follow-up/MahjidCalls';
import { AnswerTiles, Clay, Fold, Ring, SavedCard, useGlide, useSavedNote } from '@/app/follow-up/parts';
import { filmFor, getFilmReady } from '@/app/follow-up/savedFilms';
import { previewHelperCallRows } from '@/lib/callQueue';
import {
   addDays,
   applyLocalContact,
   applyLocalResult,
   applyLocalSignature,
   badCallTime,
   callLines,
   callLink,
   canWait,
   contactBy,
   contactLine,
   type ContractBlock,
   contractBlocks,
   dayTotals,
   doneCountsLine,
   extendChoices,
   extendDetails,
   fetchFollowUpBoard,
   findRows,
   FOLLOW_UP_RESULTS,
   FOLLOW_UP_SAMPLE,
   FOLLOW_UP_SAMPLE_CONTRACT,
   type FollowUpBoard,
   type FollowUpChannel,
   type FollowUpContract,
   followUpErrorKind,
   type FollowUpKind,
   type FollowUpLogEntry,
   followUpMessages,
   type FollowUpPayMonth,
   type FollowUpResult,
   type FollowUpRow,
   isEveningCallTime,
   leftInAll,
   logFollowUpContact,
   logWhen,
   mahjidLabel,
   manilaDay,
   markWrongNumber,
   missedCallComesBack,
   noteLine,
   payLines,
   prettyPhone,
   quickPayDays,
   resultWords,
   rowParts,
   saidLine,
   saveFollowUpResult,
   shortDay,
   signedWhen,
   signErrorKind,
   signFollowUpContract,
   signNameProblem,
   SOON_CONTACT_DAYS,
   splitRows,
   summaryFacts,
   tidyName,
   todayCounts,
   whatsAppLink,
   whatsAppTextLink
} from '@/lib/followUpBoard';
import type { RootState } from '@/store/store';

/**
 * /follow-up: one phone-first page for a team helper (not an admin) who follows up with borrowers by phone,
 * WhatsApp and Facebook. Tabs Overdue / Soon / New with contacts, and Log with her own contacts. Tapping a contact
 * button logs a contact (without holding the link back) and asks "What happened?" on the card.
 * When a contract is published, she signs it first (tick + typed full name) and the server sends no lists until
 * then; afterwards it stays readable in the Contract tab. /follow-up-preview?contract=sign shows that first screen.
 * An admin's own page shows everyone's contacts with who made each one.
 * /follow-up?as=<username> (admins): a helper's board, read-only. /follow-up-preview (dev only): made-up people,
 * taps change local state only.
 *
 * The look (ChatGPT's design, George 2026-12-29): the people come first. A short header, today's ring with her pay
 * behind a tap, then one card per person with the long details folded away. Each thing she saves has its own small
 * Moodeng film (savedFilms.ts).
 */

type Tab = FollowUpKind | 'mahjid' | 'calls' | 'log' | 'contract';

const TABS: { kind: Tab; label: string; title: string; empty: string; icon: string }[] = [
   { kind: 'overdue', label: 'Overdue', title: 'Overdue', empty: 'Nobody is overdue', icon: 'clock' },
   { kind: 'soon', label: 'Soon', title: 'Due in the next 10 days', empty: 'Nobody is due in the next 10 days', icon: 'calendar' },
   { kind: 'new', label: 'New', title: 'New, not cashed out yet', empty: 'No new borrowers waiting to cash out', icon: 'newperson' },
   // The team's "Call today" list (switch call_queue): her own page only, never the admin's read-only view.
   { kind: 'calls', label: 'Calls', title: 'Call today', empty: '', icon: 'phone' },
   { kind: 'log', label: 'Log', title: 'Your contacts', empty: 'No contacts yet', icon: 'ledger' },
   // Only shown when there is a contract for this person.
   { kind: 'contract', label: 'Contract', title: 'Your contract', empty: '', icon: 'papers' }
];

const TAB_NAME: Record<FollowUpKind, string> = { overdue: 'Overdue', soon: 'Due soon', new: 'New' };
const LISTS: readonly FollowUpKind[] = ['overdue', 'soon', 'new'];

const isTab = (v: string | null): v is Tab =>
   v === 'mahjid' || v === 'overdue' || v === 'soon' || v === 'new' || v === 'calls' || v === 'log' || v === 'contract';

const MUTED = 'text-[#7b6b8c] dark:text-[#a99cba]';
const WARN = 'text-[#c2410c] dark:text-[#fb923c]';

const INK = 'text-[#271d40] dark:text-[#efe8fa]';
/** White cards with air between them: one per person. */
const CARD = 'rounded-[20px] bg-dv2-card shadow-[var(--dv2-shadow)]';
const PURPLE = 'bg-[#613def] dark:bg-[#6f4df5]';
const SECTION_TITLE = 'fu-title text-[21px] leading-6 text-[#271d40] dark:text-[#efe8fa]';
const ROW_LINE = 'border-t border-[#ece9f1] dark:border-[#2c2439]';
const PILL = 'inline-block rounded-full px-3 py-1 text-[13px] font-semibold leading-4';
const PILL_TONE = {
   late: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
   soon: 'bg-[#ece9ff] text-[#6b55f7] dark:bg-[#2a2448] dark:text-[#b3a6ff]',
   quiet: 'bg-[#f1eff4] text-[#7b6b8c] dark:bg-[#2a2235] dark:text-[#cfc4dd]',
   good: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
} as const;
const SOFT_PANEL = 'rounded-[14px] bg-[#f6f3ff] p-3 dark:bg-[#241e33]';
const TAG = 'inline-block rounded-full bg-[#e6dcff] px-2.5 py-0.5 text-[13px] font-bold text-[#5126cb]';
const TICKET = 'rounded-[16px] bg-[#f4efff] dark:bg-[#2a2146]';

/** One clear line on a card with its little clock: what they said about paying, or what is wrong. */
const BAND = 'mt-3 flex items-start gap-2 rounded-[12px] px-3 py-2 text-[15px] font-semibold leading-5';
const BAND_WARN = 'bg-[#fff0cc] text-[#8a3307] dark:bg-[#3d2a14] dark:text-[#ffc58a]';
const BAND_CALM = 'bg-[#f1ecff] text-[#4b3a78] dark:bg-[#2a2146] dark:text-[#d9cfff]';

/** The colour of the round first letter. Only to tell the cards apart, it says nothing about the person. */
const FACE = ['bg-[#ffd3e0] text-[#8a2f50]', 'bg-[#ddd0ff] text-[#4a2aa8]', 'bg-[#cfe5ff] text-[#1f4f86]'] as const;
const faceOf = (key: string) => FACE[Array.from(key).reduce((n, c) => n + (c.codePointAt(0) ?? 0), 0) % FACE.length];

/** The answers of "What happened?", each with its picture. */
const ANSWER_ICON: Record<FollowUpResult, string> = {
   no_answer: 'phone-clock',
   will_pay: 'payday',
   cant_pay: 'hourglass',
   wrong_number: 'no',
   talked: 'chat'
};
const ANSWERS = FOLLOW_UP_RESULTS.map((r) => ({ ...r, icon: ANSWER_ICON[r.value] }));

function rowsOf(board: FollowUpBoard, kind: FollowUpKind): FollowUpRow[] {
   if (kind === 'overdue') return board.overdue;
   if (kind === 'soon') return board.due_soon;
   return board.new_funded;
}

const isList = (tab: Tab): tab is FollowUpKind => tab === 'overdue' || tab === 'soon' || tab === 'new';

/** Who sits in which section, in order: changes only when a card really moves. */
const sectionOrder = (rows: FollowUpRow[]): string =>
   Object.entries(splitRows(rows))
      .map(([section, list]) => `${section}:${list.map((r) => r.key).join(',')}`)
      .join(';');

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
   /** The card she just saved: it glows green for a moment. */
   justSaved: string | null;
}

function Shell({
   children,
   banner,
   onRefresh,
   refreshing
}: {
   children: React.ReactNode;
   banner?: React.ReactNode;
   onRefresh?: () => void;
   refreshing?: boolean;
}) {
   useEffect(loadTeamFonts, []);
   return (
      // Other people's names, numbers and debts: never in session replays or tap tracking
      // (ph-no-capture: PostHog, data-clarity-mask: Clarity). The RPC bodies are dropped in replayMasking.
      <div className="fu ph-no-capture min-h-screen overflow-x-hidden bg-dv2-page" data-clarity-mask="true">
         <div className="mx-auto max-w-[440px] px-4 pb-20">
            {banner}
            <header className="relative -mx-4 h-[112px] overflow-hidden rounded-b-[28px] bg-gradient-to-r from-[#5a34e8] to-[#7a56fa] text-white">
               <Link
                  to="/"
                  className="absolute left-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center"
                  aria-label="Home"
               >
                  <ChevronLeft className="h-7 w-7" strokeWidth={2.4} />
               </Link>
               <div className="absolute left-12 top-1/2 z-10 -translate-y-1/2">
                  <h1 className="fu-title text-[31px] leading-8">Follow-ups</h1>
                  <p className="mt-0.5 text-[14px] font-semibold leading-5 text-white/90">Help people pay on time</p>
               </div>
               {/* Decorative, so no words for screen readers. */}
               <img
                  src="/hippos/hippo-headset.webp"
                  alt=""
                  width={150}
                  height={96}
                  className="fu-peek absolute -bottom-px right-9 w-[128px] max-[349px]:hidden min-[380px]:w-[150px]"
               />
               {onRefresh ? (
                  <button
                     type="button"
                     onClick={onRefresh}
                     disabled={refreshing}
                     className="absolute right-0.5 top-1 z-10 flex h-11 w-11 items-center justify-center disabled:opacity-60"
                     aria-label="Refresh"
                  >
                     <RefreshCw className={clsx('h-5 w-5', refreshing && 'animate-spin')} strokeWidth={2.4} />
                  </button>
               ) : null}
            </header>
            <div className="mt-3.5">{children}</div>
         </div>
      </div>
   );
}

const BUTTON = 'fu-press inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full px-4 text-[16px] font-bold';
/** The first contact button on a card is purple. The others are quiet. */
const BUTTON_MAIN = `text-white ${PURPLE}`;
const BUTTON_QUIET = 'bg-[#ece4ff] text-[#5126cb] dark:bg-[#33295a] dark:text-[#cbbcff]';
/** Smaller things to do on a card. */
const BUTTON_LINE =
   'fu-press inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full whitespace-nowrap border-2 border-[#e2d7ff] px-2.5 text-[14px] font-bold text-[#4b3a78] dark:border-[#443768] dark:text-[#d9cfff]';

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
         className="inline-flex min-h-[44px] min-w-[84px] items-center justify-center gap-1.5 rounded-full bg-white px-4 text-[14px] font-extrabold text-[#6b55f7] shadow-[0_2px_0_rgba(107,85,247,0.18)] active:scale-[0.98] dark:bg-[#2a2448] dark:text-[#b3a6ff]"
      >
         {copied ? (
            <Check className="fu-tick h-4 w-4 shrink-0" strokeWidth={3} aria-hidden />
         ) : (
            <Copy className="h-4 w-4 shrink-0" aria-hidden />
         )}
         <span>{copied ? 'Copied' : 'Copy'}</span>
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
      <div className={clsx('mt-2 flex flex-col gap-4', SOFT_PANEL)} aria-label="Messages">
         {messages.map((m) => {
            const link = whatsAppTextLink(row, m.text);
            return (
               <div key={m.id} className="min-w-0">
                  <p className={TAG}>{m.label}</p>
                  <p className="mt-1.5 select-text whitespace-pre-wrap break-words text-[14px] leading-5 text-[#2f2540] dark:text-[#e6def2]">
                     {m.text}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                     <CopyButton copied={copied === m.id} onCopy={() => void copy(m.id, m.text, true)} />
                     {link ? (
                        <a
                           href={link}
                           target="_blank"
                           rel="noopener noreferrer"
                           onClick={onWhatsApp}
                           className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[14px] font-extrabold text-white active:scale-[0.98] bg-[#613def]"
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
               <p className={TAG}>On a call</p>
               <p className={clsx('mt-1.5 text-[13px] leading-[18px]', MUTED)}>Check it is them before you talk about the loan.</p>
               <ul className="mt-1 flex select-text flex-col gap-1 text-[14px] leading-5 text-[#2f2540] dark:text-[#e6def2]">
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
               <p className="select-text text-[14px] text-[#2f2540] dark:text-[#e6def2]">
                  Number: <span className="font-semibold tabular-nums">{prettyPhone(phone)}</span>
               </p>
               <CopyButton copied={copied === 'number'} onCopy={() => void copy('number', `+${phone}`, false)} />
            </div>
         ) : null}
         {failed ? <p className={clsx('text-[13px]', WARN)}>Could not copy. Press and hold the text to copy it.</p> : null}
      </div>
   );
}

function ContactButtons({
   row,
   kind,
   actions,
   quiet
}: {
   row: FollowUpRow;
   kind: FollowUpKind;
   actions: Actions;
   /** No purple button here: the card already has one. */
   quiet?: boolean;
}) {
   const [showMessages, setShowMessages] = useState(false);
   const wa = whatsAppLink(row, kind);
   const tel = callLink(row);
   const fbText = !row.facebook_url && row.facebook_name ? row.facebook_name : null;
   // Fire and forget: the link must open whatever happens to the log call.
   const tap = (channel: FollowUpChannel) => () => {
      if (!actions.readOnly) actions.onContact(row, kind, channel);
   };
   // One purple button per card (the first way to reach them); the others are quiet.
   const main = quiet ? null : wa ? 'whatsapp' : tel ? 'call' : 'facebook';
   const look = (channel: 'whatsapp' | 'call' | 'facebook') => ({
      className: clsx(BUTTON, channel === main ? BUTTON_MAIN : BUTTON_QUIET)
   });
   return (
      <div className="mt-3 flex flex-wrap items-center gap-2">
         {!wa && !tel && !row.facebook_url && !fbText ? <p className={clsx('basis-full text-[14px]', MUTED)}>No contact saved</p> : null}
         {wa ? (
            <a href={wa} target="_blank" rel="noopener noreferrer" onClick={tap('whatsapp')} {...look('whatsapp')}>
               <MessageCircle className="h-5 w-5 shrink-0" aria-hidden />
               WhatsApp
            </a>
         ) : null}
         {tel ? (
            <a href={tel} onClick={tap('call')} {...look('call')}>
               <Phone className="fu-shake h-5 w-5 shrink-0" aria-hidden />
               Call
            </a>
         ) : null}
         {row.facebook_url ? (
            <a href={row.facebook_url} target="_blank" rel="noopener noreferrer" onClick={tap('facebook')} {...look('facebook')}>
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
         <div className="flex basis-full gap-2">
            {!actions.readOnly ? (
               <button type="button" onClick={tap('logged')} className={BUTTON_LINE}>
                  <Pencil className="h-4 w-4 shrink-0" aria-hidden />
                  Log a contact
               </button>
            ) : null}
            <button type="button" aria-expanded={showMessages} onClick={() => setShowMessages((v) => !v)} className={BUTTON_LINE}>
               <MessagesSquare className="h-4 w-4 shrink-0" aria-hidden />
               Messages
            </button>
         </div>
         {showMessages ? (
            <div className="fu-in min-w-0 basis-full">
               <MessagesPanel row={row} kind={kind} readOnly={actions.readOnly} onWhatsApp={tap('whatsapp')} />
            </div>
         ) : null}
      </div>
   );
}

/** One tap instead of typing the same note again and again. */
const NO_ANSWER_NOTES = ['Cannot be reached', 'Rang, no answer'] as const;

const NOT_SAVED = 'This contact is not saved yet. Check your internet, then tap Save. Or close without saving.';

function ResultPicker({ picker, actions, extend }: { picker: Picker; actions: Actions; extend: string | null }) {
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

   // A one-tap "No answer" note must not stay on another answer.
   const pick = (r: FollowUpResult) => {
      setResult(r);
      if (r !== 'no_answer' && NO_ANSWER_NOTES.some((n) => n === note)) setNote('');
   };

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
      <div className={clsx('fu-in mt-3', SOFT_PANEL)}>
         <p className={clsx('fu-title text-[20px] leading-6', INK)}>What happened?</p>
         <AnswerTiles options={ANSWERS} value={result} onPick={pick} />
         {result === 'no_answer' ? (
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="What did you hear?">
               {NO_ANSWER_NOTES.map((n) => (
                  <button
                     key={n}
                     type="button"
                     aria-pressed={note === n}
                     onClick={() => setNote(note === n ? '' : n)}
                     className={clsx(
                        'min-h-[44px] rounded-full border-2 px-4 text-[14px] font-semibold text-[#6b55f7] dark:text-[#b3a6ff]',
                        note === n ? 'border-[#6b55f7] bg-[#ece9ff] dark:bg-[#2a2448]' : 'border-[#d9d0ff] dark:border-[#4a3f5a]'
                     )}
                  >
                     {n}
                  </button>
               ))}
            </div>
         ) : null}
         {result === 'cant_pay' && extend ? (
            <p className="mt-3 text-[14px] leading-5 text-[#45556c] dark:text-[#b9adc9]" data-testid="follow-up-tell-extend">
               Did you tell them they can extend? <span className="font-semibold">{extend}</span>, in the app.
            </p>
         ) : null}
         {result === 'will_pay' ? (
            <div className="fu-in mt-3">
               <div className="flex flex-wrap gap-1.5" role="group" aria-label="Which day?">
                  {quickPayDays(today).map((d) => (
                     <button
                        key={d.day}
                        type="button"
                        aria-pressed={day === d.day}
                        onClick={() => setDay(d.day)}
                        className={clsx(
                           'fu-press min-h-[44px] flex-auto rounded-full px-2.5 text-[14px] font-bold transition-colors',
                           day === d.day ? BUTTON_MAIN : 'bg-white text-[#4b3a78] dark:bg-[#2a2235] dark:text-[#d9cfff]'
                        )}
                     >
                        {d.label}
                     </button>
                  ))}
               </div>
               <label className="mt-2.5 block text-[14px] text-[#45556c] dark:text-[#b9adc9]">
                  Or pick a day
                  <input
                     type="date"
                     value={day}
                     min={today}
                     max={addDays(today, 60)}
                     onChange={(e) => setDay(e.target.value)}
                     className="mt-1 block min-h-[46px] w-full rounded-[12px] border border-[#d9d0ff] bg-white px-3 text-[16px] text-[#2f2540] dark:border-[#4a3f5a] dark:bg-[#1c1727] dark:text-[#e6def2]"
                  />
               </label>
            </div>
         ) : null}
         <label className="mt-3 block text-[14px] text-[#45556c] dark:text-[#b9adc9]">
            Note (optional)
            <textarea
               value={note}
               maxLength={500}
               rows={2}
               onChange={(e) => setNote(e.target.value)}
               className="mt-1 block w-full rounded-[12px] border border-[#d9d0ff] bg-white px-3 py-2 text-[16px] text-[#2f2540] dark:border-[#4a3f5a] dark:bg-[#1c1727] dark:text-[#e6def2]"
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
               className={clsx(BUTTON, BUTTON_MAIN, 'disabled:opacity-60')}
            >
               {saving ? 'Saving…' : 'Save'}
            </button>
            <button
               type="button"
               onClick={() => void skip()}
               disabled={saving}
               className={clsx(BUTTON, 'bg-white text-[#5126cb] dark:bg-[#33295a] dark:text-[#cbbcff]')}
            >
               {error === NOT_SAVED ? 'Close without saving' : 'Skip'}
            </button>
         </div>
      </div>
   );
}

function RowCard({
   row,
   kind,
   actions,
   done,
   unsaved
}: {
   row: FollowUpRow;
   kind: FollowUpKind;
   actions: Actions;
   /** Contacted today: a calm green card, its buttons behind "More". */
   done?: boolean;
   /** Called today, no result saved yet: one big button to add it. */
   unsaved?: boolean;
}) {
   const line = contactLine(row);
   const by = contactBy(row);
   const said = saidLine(row);
   const open = actions.picker?.key === row.key ? actions.picker : null;
   const parts = rowParts(row, kind);
   const canExtend = kind === 'soon' ? extendDetails(row) : [];
   const resultId = row.open_call_id ?? row.last_contact_id;
   const mahjid = mahjidLabel(row.by_mahjid);
   const under = [parts.sub, kind !== 'new' ? leftInAll(row) : null, row.loans > 1 ? `${row.loans} loans` : null]
      .filter(Boolean)
      .join(' · ');
   const name = row.full_name || row.first_name;
   const note = noteLine(row);
   const facts = summaryFacts(row, kind);
   const buttons = <ContactButtons row={row} kind={kind} actions={actions} quiet={unsaved} />;
   return (
      <li
         data-glide={row.key}
         className={clsx(
            CARD,
            'px-4 py-3.5',
            done && !open && 'bg-[#eefaf2] dark:bg-[#16281f]',
            actions.justSaved === row.key && 'fu-just'
         )}
      >
         <div className="flex items-start gap-3">
            <span
               className={clsx(
                  'fu-title flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[20px]',
                  done ? 'bg-[#3bb273] text-white' : faceOf(row.key)
               )}
               aria-hidden
            >
               {done ? <Check className="h-6 w-6" strokeWidth={3} /> : <Initial name={name} />}
            </span>
            <div className="min-w-0 flex-1">
               <p className={clsx('fu-title break-words text-[18px] leading-[22px]', INK)}>{name}</p>
               {under ? <p className={clsx('mt-0.5 break-words text-[14px] leading-[18px]', MUTED)}>{under}</p> : null}
            </div>
            <div className="shrink-0 text-right">
               <p className={clsx('fu-title text-[18px] leading-[22px] tabular-nums', INK)}>{parts.amount}</p>
               <span className={clsx('mt-1', PILL, PILL_TONE[kind === 'overdue' ? 'late' : kind === 'soon' ? 'soon' : 'quiet'])}>
                  {parts.when}
               </span>
            </div>
         </div>
         {mahjid ? (
            <span className={clsx('mt-2.5', PILL, PILL_TONE[row.by_mahjid ? 'late' : 'quiet'])} data-testid="follow-up-mahjid">
               {mahjid}
            </span>
         ) : null}
         {row.team_note ? (
            <p
               className="mt-2.5 break-words rounded-[12px] bg-amber-50 px-3 py-2 text-[14px] leading-[19px] text-amber-900 dark:bg-amber-900/20 dark:text-amber-200"
               data-testid="follow-up-team-note"
            >
               <span className="font-semibold">Team note:</span> {row.team_note}
            </p>
         ) : null}
         {said ? (
            <p className={clsx(BAND, said.warn ? BAND_WARN : BAND_CALM)} data-testid="follow-up-said">
               <Clock className="mt-px h-[18px] w-[18px] shrink-0" strokeWidth={2.4} aria-hidden />
               <span className="min-w-0">{said.text}</span>
            </p>
         ) : null}
         {line ? (
            <div className={clsx(line.warn && !unsaved ? clsx(BAND, BAND_WARN) : 'mt-2.5 text-[14px] leading-5')}>
               {line.warn && !unsaved ? <Clock className="mt-px h-[18px] w-[18px] shrink-0" strokeWidth={2.4} aria-hidden /> : null}
               <div className="min-w-0">
                  <p className={clsx('font-semibold', !line.warn && 'text-[#45556c] dark:text-[#b9adc9]')}>
                     {unsaved ? 'Called today · nothing saved yet' : line.text}
                     {by && !unsaved ? ` · ${by}` : ''}
                     {line.needsResult && line.canAddResult && resultId !== null && !unsaved && !actions.readOnly && !open ? (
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
                  {line.hint ? <p className={clsx('text-[14px]', MUTED)}>{line.hint}</p> : null}
               </div>
            </div>
         ) : null}
         {note ? <p className="mt-2 break-words text-[14px] leading-[19px] text-[#45556c] dark:text-[#b9adc9]">{note}</p> : null}
         {canExtend.length ? (
            <div className="mt-2.5 text-[14px] leading-[19px] text-[#45556c] dark:text-[#b9adc9]" data-testid="follow-up-extend">
               <p className="font-semibold">Can extend in the app until {shortDay(row.due_date)}</p>
               {canExtend.map((l) => (
                  <p key={l} className="tabular-nums">
                     {l}
                  </p>
               ))}
            </div>
         ) : null}
         {unsaved && !open && !actions.readOnly ? (
            <button type="button" onClick={() => actions.onAddResult(row)} className={clsx(BUTTON, BUTTON_MAIN, 'mt-3 w-full')}>
               Add what happened
            </button>
         ) : null}
         {done ? null : buttons}
         {open && !actions.readOnly ? <ResultPicker key={row.key} picker={open} actions={actions} extend={extendChoices(row)} /> : null}
         {done || facts || row.username ? (
            <details className="fu-more -mb-2">
               <summary
                  className={clsx('flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 text-[14px] font-semibold', MUTED)}
               >
                  {done ? 'Contact again' : 'More about them'}
                  <ChevronDown className="fu-chevron h-4 w-4 shrink-0" aria-hidden />
               </summary>
               <div className="pb-1">
                  {facts ? <p className={clsx('break-words text-[14px] leading-[19px]', MUTED)}>{facts}</p> : null}
                  {row.username ? <p className={clsx('break-all text-[14px] leading-[19px]', MUTED)}>@{row.username}</p> : null}
                  {done ? buttons : null}
               </div>
            </details>
         ) : null}
      </li>
   );
}

/** The first letter, as one whole character (an emoji in a name is never split). */
function Initial({ name }: { name: string }) {
   return <>{(Array.from(name.trim())[0] ?? '?').toUpperCase()}</>;
}

/** One section of a list: a title and one card per person. */
function Group({
   title,
   rows,
   kind,
   actions,
   done,
   unsaved,
   hint
}: {
   title: string;
   /** A small line under the title. */
   hint?: string;
   rows: FollowUpRow[];
   kind: FollowUpKind;
   actions: Actions;
   done?: boolean;
   unsaved?: boolean;
}) {
   if (!rows.length) return null;
   return (
      <section className="mt-6">
         <h2 className={SECTION_TITLE}>{title}</h2>
         {hint ? <p className={clsx('mt-1 text-[14px] leading-[18px]', MUTED)}>{hint}</p> : null}
         <ul className="mt-3 flex flex-col gap-3">
            {rows.map((row) => (
               <RowCard key={row.key} row={row} kind={kind} actions={actions} done={done} unsaved={unsaved} />
            ))}
         </ul>
      </section>
   );
}

const money2 = (n: number) => `$${n.toFixed(2)}`;
const moneyShort = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

function PayBreakdown({ month, finished }: { month: FollowUpPayMonth; finished?: boolean }) {
   const { lines } = payLines(month, finished);
   return (
      <ul className="flex flex-col gap-1 text-[14px] leading-[19px] text-[#45556c] dark:text-[#b9adc9]">
         {lines.map((l) => (
            <li key={l}>{l}</li>
         ))}
      </ul>
   );
}

/** Today's ring, and her pay behind a tap. */
function TodayBox({ board }: { board: FollowUpBoard }) {
   const [open, setOpen] = useState(false);
   const [showLast, setShowLast] = useState(false);
   const { left, done } = dayTotals(board);
   const total = left + done;
   const pay = board.pay?.enabled ? board.pay : null;
   const month = pay?.this_month;
   const last = pay ? payLines(pay.last_month, true) : null;
   const doneWords = total === 0 ? 'Nobody to contact' : left === 0 ? 'All done' : `${done} of ${total} done`;
   return (
      <section className={clsx(CARD, 'px-4 py-3')} aria-label="Today">
         <div className="flex items-center gap-3">
            <Ring done={done} total={total} />
            <div className="min-w-0 flex-1" data-testid="follow-up-day">
               <p className={clsx('fu-title text-[20px] leading-6', INK)}>Today</p>
               <p className={clsx('text-[15px] font-semibold leading-5 tabular-nums', MUTED)}>
                  <span key={doneWords} className="fu-count">
                     {doneWords}
                  </span>
               </p>
            </div>
            {month ? (
               <button
                  type="button"
                  aria-expanded={open}
                  aria-controls="follow-up-pay"
                  onClick={() => setOpen((v) => !v)}
                  className="fu-press flex min-h-[52px] shrink-0 items-center gap-2.5 border-l-2 border-[#ece5fb] pl-4 text-left dark:border-[#33294f]"
               >
                  <span>
                     <span className={clsx('block text-[14px] font-semibold leading-[18px]', MUTED)}>My pay</span>
                     <span className={clsx('fu-title block text-[20px] leading-6 tabular-nums', INK)}>{money2(month.payable)}</span>
                  </span>
                  <ChevronDown
                     className={clsx('fu-chevron h-5 w-5 shrink-0 text-[#613def] dark:text-[#b3a6ff]', open && 'rotate-180')}
                     aria-hidden
                  />
               </button>
            ) : null}
         </div>
         {pay && month && last ? (
            <Fold open={open} id="follow-up-pay">
               <div className="pb-1 pt-3" aria-label="Your pay" role="group">
                  <div className="flex gap-2.5">
                     <div className={clsx('min-w-0 flex-1 px-3.5 py-2.5', TICKET)}>
                        <p className={clsx('text-[14px] font-semibold leading-[18px]', MUTED)}>This month so far</p>
                        <p className="fu-title mt-0.5 text-[28px] leading-8 tabular-nums text-[#5126cb] dark:text-[#cbbcff]">
                           {money2(month.payable)}
                        </p>
                     </div>
                     {month.cap > 0 ? (
                        <div className={clsx('flex w-[104px] shrink-0 flex-col items-center justify-center px-2 py-2 text-center', TICKET)}>
                           <p className={clsx('fu-title text-[22px] leading-6', INK)}>{moneyShort(month.cap)}</p>
                           <p className={clsx('mt-0.5 text-[13px] font-semibold leading-4', MUTED)}>most in a month</p>
                        </div>
                     ) : null}
                  </div>
                  <div className="mt-3">
                     <PayBreakdown month={month} />
                  </div>
                  <button
                     type="button"
                     aria-expanded={showLast}
                     onClick={() => setShowLast((v) => !v)}
                     className={clsx('mt-1 flex min-h-[44px] w-full items-center justify-between text-[15px] font-bold', INK)}
                  >
                     {last.headline}
                     <ChevronDown className={clsx('fu-chevron h-4 w-4', showLast && 'rotate-180')} aria-hidden />
                  </button>
                  {showLast ? (
                     <div className="fu-in pb-2">
                        <PayBreakdown month={pay.last_month} finished />
                     </div>
                  ) : null}
               </div>
            </Fold>
         ) : !pay && board.done ? (
            <p className={clsx('mt-2 text-[14px] leading-[19px]', MUTED)}>{doneCountsLine(board.done.this_month)}</p>
         ) : null}
      </section>
   );
}

function LogList({ log, everyone }: { log: FollowUpLogEntry[]; everyone: boolean }) {
   return (
      <section className="mt-6">
         <h2 className={SECTION_TITLE}>{everyone ? "Everyone's contacts" : 'Your contacts'}</h2>
         <ul className={clsx('mt-3 overflow-hidden', CARD)}>
            {log.map((e, i) => {
               const words = e.result ? resultWords(e.result, e.promise_date) : 'No result saved';
               return (
                  <li
                     key={e.id}
                     className={clsx('px-4 py-3', i > 0 && ROW_LINE, e.repaid_after && 'bg-emerald-50/60 dark:bg-emerald-900/10')}
                  >
                     <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                           <p className={clsx('fu-title break-words text-[17px] leading-[21px]', INK)}>{e.name}</p>
                           <p className={clsx('text-[14px] leading-[18px]', MUTED)}>
                              {e.by ? <span className="font-semibold text-[#6b55f7] dark:text-[#b3a6ff]">{e.by}</span> : null}
                              {e.by ? ' · ' : ''}
                              {logWhen(e)}
                           </p>
                        </div>
                        <span className={clsx('shrink-0', PILL, PILL_TONE[e.repaid_after ? 'good' : e.result ? 'soon' : 'quiet'])}>
                           {e.repaid_after ? 'Repaid after' : words}
                        </span>
                     </div>
                     {e.repaid_after ? <p className="mt-1 text-[14px] text-[#45556c] dark:text-[#b9adc9]">{words}</p> : null}
                     {e.note ? (
                        <p className="mt-1 whitespace-pre-wrap break-words text-[14px] text-[#45556c] dark:text-[#b9adc9]">{e.note}</p>
                     ) : null}
                  </li>
               );
            })}
         </ul>
      </section>
   );
}

/** The contract text. Part titles, section titles, paragraphs and lists; never HTML from the text. */
function ContractText({ contract }: { contract: FollowUpContract }) {
   const blocks: { id: string; block: ContractBlock }[] = [];
   for (const block of contractBlocks(contract.body)) blocks.push({ id: `b${blocks.length}`, block });
   return (
      <div className="text-[15px] leading-[23px] text-[#3d3347] dark:text-[#e6def2]">
         {blocks.map(({ id, block }) => {
            if (block.kind === 'part') {
               return (
                  <h3 key={id} className="mt-6 fu-title text-[20px] leading-6 text-[#5126cb] dark:text-[#b3a6ff]">
                     {block.text}
                  </h3>
               );
            }
            if (block.kind === 'section') {
               return (
                  <h4 key={id} className="mt-5 text-[16px] font-extrabold leading-[22px] text-[#2f2540] dark:text-white">
                     {block.text}
                  </h4>
               );
            }
            if (block.kind === 'list') {
               const items: { id: string; text: string }[] = [];
               for (const text of block.items) items.push({ id: `${id}-${items.length}`, text });
               return (
                  <ul key={id} className="mt-2 list-disc space-y-2 pl-5">
                     {items.map((item) => (
                        <li key={item.id}>{item.text}</li>
                     ))}
                  </ul>
               );
            }
            return (
               <p key={id} className="mt-3">
                  {block.text}
               </p>
            );
         })}
      </div>
   );
}

const SIGN_FAILED = {
   changed: 'The contract changed. Read it again, then sign.',
   name: 'Type your first name and last name',
   other: 'Not saved. Check your internet and try again.'
} as const;

/**
 * First visit: the whole contract, then "I agree" + her typed full name. Nothing else on the page until she
 * signs (the server sends no lists before that).
 */
function ContractGate({
   contract,
   onSign,
   onChanged
}: {
   contract: FollowUpContract;
   onSign: (name: string) => Promise<void>;
   onChanged: () => void;
}) {
   const [agree, setAgree] = useState(false);
   const [name, setName] = useState('');
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);

   const submit = async () => {
      if (busy) return;
      if (!agree) {
         setError('Tick the box first');
         return;
      }
      const problem = signNameProblem(name);
      if (problem) {
         setError(problem);
         return;
      }
      setBusy(true);
      setError(null);
      try {
         await onSign(tidyName(name));
      } catch (e) {
         const kind = signErrorKind(e);
         setError(SIGN_FAILED[kind]);
         if (kind === 'changed') {
            setAgree(false);
            onChanged();
         }
      } finally {
         setBusy(false);
      }
   };

   return (
      <section className="rounded-[18px] bg-dv2-card p-5 shadow-[0_8px_24px_rgba(107,85,247,0.12)]" aria-label="Your contract">
         <span className={TAG}>Before you start</span>
         <h2 className="mt-2 fu-title text-[25px] leading-7 text-[#2f2540] dark:text-white">{contract.title}</h2>
         <p className={clsx('mt-1 text-[15px] leading-[21px]', MUTED)}>Read it all. Then sign at the bottom.</p>
         <ContractText contract={contract} />
         {contract.company_signer ? (
            <p className={clsx('mt-6 text-[14px] leading-5', MUTED)}>For Moodeng: {contract.company_signer}</p>
         ) : null}
         <form
            className={clsx(SOFT_PANEL, 'mt-5 p-4')}
            onSubmit={(e) => {
               e.preventDefault();
               void submit();
            }}
         >
            <h3 className="fu-title text-[19px] leading-6 text-[#2f2540] dark:text-white">Sign</h3>
            <label className="mt-3 flex min-h-[44px] cursor-pointer items-start gap-3 text-[15px] font-semibold leading-[21px] text-[#3d3347] dark:text-[#e6def2]">
               <input
                  type="checkbox"
                  checked={agree}
                  onChange={(e) => {
                     setAgree(e.target.checked);
                     setError(null);
                  }}
                  className="mt-0.5 h-6 w-6 shrink-0 accent-[#6b55f7]"
               />
               <span>I have read this contract and I agree to it.</span>
            </label>
            <label className="mt-4 block text-[14px] font-bold text-[#594d65] dark:text-[#d9cfe6]" htmlFor="follow-up-sign-name">
               Type your full name to sign
            </label>
            <input
               id="follow-up-sign-name"
               type="text"
               value={name}
               onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
               }}
               maxLength={80}
               autoComplete="name"
               autoCapitalize="words"
               spellCheck={false}
               placeholder="First name and last name"
               className="mt-1.5 block min-h-[50px] w-full rounded-[12px] border border-[#d9d2ee] bg-white px-3.5 text-[18px] font-semibold italic text-[#2f2540] placeholder:font-normal placeholder:not-italic placeholder:text-[#a79bb8] focus:border-[#6b55f7] focus:outline-none dark:border-[#3a3150] dark:bg-[#1b1626] dark:text-white"
            />
            {error ? (
               <p role="alert" className={clsx('mt-2 text-[14px] font-semibold leading-5', WARN)}>
                  {error}
               </p>
            ) : null}
            <button type="submit" disabled={busy} className={clsx(BUTTON, BUTTON_MAIN, 'mt-4 w-full disabled:opacity-60')}>
               {busy ? 'Signing…' : 'Sign and start'}
            </button>
            <p className={clsx('mt-3 text-[13px] leading-[18px]', MUTED)}>
               We save your name, the date and this text. You can read it any time in the Contract tab.
            </p>
         </form>
      </section>
   );
}

/** The Contract tab: who signed and when, then the text she signed. */
function ContractPanel({ contract }: { contract: FollowUpContract }) {
   const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
   const signedLine =
      contract.signed && contract.signed_name && contract.signed_at
         ? `Signed by ${contract.signed_name} on ${signedWhen(contract.signed_at)} (Philippine time)`
         : null;
   const onCopy = () => {
      const parts = [contract.title, contract.body];
      if (contract.company_signer) parts.push(`For Moodeng: ${contract.company_signer}`);
      if (signedLine) parts.push(signedLine);
      void copyText(parts.join('\n\n')).then((ok) => setCopied(ok ? 'yes' : 'failed'));
   };
   return (
      <section className="mt-5 rounded-[18px] bg-dv2-card p-5" aria-label="Your contract">
         {signedLine ? (
            <div className={clsx(SOFT_PANEL, 'flex items-start gap-2.5')}>
               <span
                  className={clsx('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white', PURPLE)}
                  aria-hidden
               >
                  <Check className="h-4 w-4" strokeWidth={3} />
               </span>
               <p className="text-[15px] font-semibold leading-[21px] text-[#3d3347] dark:text-[#e6def2]">
                  Signed by <span className="italic">{contract.signed_name}</span>
                  <span className={clsx('block text-[13px] font-normal', MUTED)}>
                     {signedWhen(contract.signed_at ?? '')} (Philippine time)
                  </span>
               </p>
            </div>
         ) : (
            <p className={clsx(SOFT_PANEL, 'text-[15px] font-semibold', WARN)}>Not signed yet</p>
         )}
         <h2 className="mt-4 fu-title text-[23px] leading-7 text-[#2f2540] dark:text-white">{contract.title}</h2>
         <ContractText contract={contract} />
         {contract.company_signer ? (
            <p className={clsx('mt-6 text-[14px] leading-5', MUTED)}>For Moodeng: {contract.company_signer}</p>
         ) : null}
         <div className="mt-4 flex items-center gap-3">
            <CopyButton copied={copied === 'yes'} onCopy={onCopy} />
            {copied === 'failed' ? (
               <p className={clsx('text-[13px] leading-[18px]', MUTED)}>Could not copy. Press and hold the text.</p>
            ) : null}
         </div>
      </section>
   );
}

/** /follow-up-preview?contract=sign: the made-up contract, not signed yet. */
const SAMPLE_TO_SIGN: FollowUpBoard = {
   ...FOLLOW_UP_SAMPLE,
   contract_needed: true,
   contract: { ...FOLLOW_UP_SAMPLE_CONTRACT, signed: false, signed_name: null, signed_at: null }
};

/** /follow-up-preview?team=all (dev only): an admin's page, with everyone's made-up contacts. */
const SAMPLE_TEAM: FollowUpBoard = {
   ...FOLLOW_UP_SAMPLE,
   contract: null,
   pay: null,
   done: null,
   team: 'all',
   overdue: FOLLOW_UP_SAMPLE.overdue.map((r, i) => ({ ...r, last_by: i % 2 ? 'You' : 'Hana', note_by: 'Hana' })),
   log: FOLLOW_UP_SAMPLE.log.map((e, i) => ({ ...e, by: i % 2 ? 'You' : 'Hana' }))
};

export default function FollowUpPage({ sample = false }: { sample?: boolean }) {
   const [searchParams, setSearchParams] = useSearchParams();
   const tabParam = searchParams.get('tab');
   const who = sample ? null : searchParams.get('as')?.trim() || null;
   // The page opens on the Mahjid call list (George 2026-12-22); a helper's board seen by an admin opens on Overdue.
   const askedTab: Tab = isTab(tabParam) ? tabParam : who ? 'overdue' : 'mahjid';
   const userId = useSelector((state: RootState) => state.auth?.user?.id);
   const [picker, setPicker] = useState<Picker | null>(null);
   const saved = useSavedNote();
   const [justSaved, setJustSaved] = useState<string | null>(null);
   // When she last saved something: "All done" may only follow a save of hers, never a plain reload.
   const savedAt = useRef(0);
   const leftBefore = useRef<number | null>(null);
   const listBox = useRef<HTMLDivElement>(null);
   const [localBoard, setLocalBoard] = useState<FollowUpBoard>(() =>
      sample && searchParams.get('contract') === 'sign'
         ? SAMPLE_TO_SIGN
         : sample && searchParams.get('team') === 'all'
           ? SAMPLE_TEAM
           : FOLLOW_UP_SAMPLE
   );
   const localId = useRef(10_000);
   const [search, setSearch] = useState('');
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
   // The Contract tab exists only when there is a contract; an old link to it falls back to Overdue.
   // The Calls tab is hers alone: the admin's read-only view has the admin "Call today" page.
   const tab: Tab =
      (askedTab === 'contract' && !board?.contract) || ((askedTab === 'calls' || askedTab === 'mahjid') && readOnly) ? 'overdue' : askedTab;
   const refresh = () => {
      void query.refetch();
      if (tab === 'mahjid') void queryClient.invalidateQueries({ queryKey: ['follow-up-mahjid'] });
   };

   const celebrate = (result: string, line: string) => {
      savedAt.current = Date.now();
      saved.show(filmFor(result), 'Saved', line);
   };
   // Nobody left today, right after she saved the last one: the big one.
   const leftToday = board && !readOnly ? dayTotals(board).left : null;
   const showNote = saved.show;
   useEffect(() => {
      const before = leftBefore.current;
      leftBefore.current = leftToday;
      if (leftToday === 1) getFilmReady('done');
      if (leftToday === 0 && before !== null && before > 0 && Date.now() - savedAt.current < 20_000) {
         showNote('done', 'All done for today', 'Nobody is left on your lists. Well done.');
      }
   }, [leftToday, showNote]);
   useEffect(() => {
      if (!justSaved) return undefined;
      const timer = setTimeout(() => setJustSaved(null), 2200);
      return () => clearTimeout(timer);
   }, [justSaved]);
   const order = board && isList(tab) ? sectionOrder(rowsOf(board, tab)) : '';
   useGlide(listBox, order, `${tab}|${search}`);

   const setTab = (kind: Tab) => {
      const next = new URLSearchParams(searchParams);
      next.set('tab', kind);
      setSearch('');
      setSearchParams(next, { replace: true });
      // Leaving Calls: her taps there are contacts now, so her lists, log and pay are read again.
      if (tab === 'calls' && kind !== 'calls' && !sample) void query.refetch();
   };

   const actions: Actions = {
      readOnly,
      justSaved,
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
         // Her call first: a message sent after it must not take the call's result.
         const id = row.open_call_id ?? row.last_contact_id;
         if (readOnly || id === null) return;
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
         setJustSaved(picker?.key ?? null);
         celebrate(result, resultWords(result, promiseDate));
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
                  <div key={id} className="h-[120px] animate-pulse rounded-[20px] bg-[#ece9f1] dark:bg-dv2-card" />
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
                  className="mt-4 min-h-[44px] rounded-full bg-[#613def] px-5 text-[15px] font-semibold text-white"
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

   if (board.contract_needed && !readOnly) {
      const contract = board.contract;
      // The server says a contract is waiting but its text did not arrive whole: never guess, ask to reload.
      if (!contract || contract.signed || !contract.sha256) {
         return (
            <Shell onRefresh={sample ? undefined : () => void query.refetch()} refreshing={sample ? false : query.isFetching}>
               <div className="mt-8 rounded-[14px] bg-dv2-card p-5 text-center">
                  <p className="text-[17px] font-semibold text-[#594d65] dark:text-[#e6def2]">Could not load your contract</p>
                  {sample ? null : (
                     <button
                        type="button"
                        onClick={() => void query.refetch()}
                        className="mt-4 min-h-[44px] rounded-full bg-[#613def] px-5 text-[15px] font-semibold text-white"
                     >
                        Try again
                     </button>
                  )}
               </div>
            </Shell>
         );
      }
      return (
         <Shell>
            <ContractGate
               // A changed text starts the form again (the tick is for the text she read).
               key={`${contract.version}-${contract.sha256}`}
               contract={contract}
               onSign={async (name) => {
                  if (sample) {
                     setLocalBoard((b) => applyLocalSignature(b, name));
                  } else {
                     await signFollowUpContract(contract, name);
                     // The lists come only now: load them before the sign screen goes away.
                     const fresh = await query.refetch();
                     if (fresh.error) throw fresh.error;
                  }
                  // She signed at the bottom of a long text: start the lists from the top.
                  window.scrollTo(0, 0);
               }}
               onChanged={() => {
                  if (!sample) void query.refetch();
               }}
            />
         </Shell>
      );
   }

   const tabs = TABS.filter((t) => (t.kind !== 'contract' || !!board.contract) && (t.kind !== 'calls' || !readOnly));
   const current = tabs.find((t) => t.kind === tab) ?? tabs[0];
   const listTab: FollowUpKind | null = tab === 'mahjid' || tab === 'log' || tab === 'contract' || tab === 'calls' ? null : tab;
   const split = listTab ? splitRows(rowsOf(board, listTab)) : null;
   // Missed earlier today. First on the page when it is time to call them (5 to 8 PM), else under the main list.
   const eveningFirst = isEveningCallTime();
   const badTime = readOnly ? null : badCallTime();
   // From 5 PM: people to call again who sit on the other tab, so none is forgotten.
   const otherTab = tab === 'overdue' ? 'soon' : tab === 'soon' ? 'overdue' : null;
   const eveningElsewhere = eveningFirst && otherTab ? splitRows(rowsOf(board, otherTab)).evening.length : 0;
   const evening =
      split && listTab ? (
         <Group
            title="Call again this evening"
            hint="No answer earlier. Call once more between 5 and 7 PM, never after 8 PM."
            rows={split.evening}
            kind={listTab}
            actions={actions}
         />
      ) : null;
   // Nobody could reach them. On the admin's page they come before the normal list; a helper leaves them for now.
   const everyone = board.team === 'all';
   const team =
      split && listTab ? (
         <Group
            title={everyone ? 'Your turn' : 'The team takes over'}
            hint={
               everyone
                  ? 'No answer on 3 days, or a wrong number. The helper is not calling them now.'
                  : 'No answer on 3 days, or a wrong number. No calls to them for now.'
            }
            rows={split.team}
            kind={listTab}
            actions={actions}
         />
      ) : null;
   const counts = listTab ? todayCounts(rowsOf(board, listTab), listTab) : null;
   // Someone calls her back: find them on any list.
   const searching = !!listTab && search.trim().length >= 2;
   const found = searching ? LISTS.map((kind) => ({ kind, rows: findRows(rowsOf(board, kind), search) })) : [];
   const canSearch = !!listTab && LISTS.some((kind) => rowsOf(board, kind).length > 0);
   const isEmpty =
      tab === 'mahjid' || tab === 'contract' || tab === 'calls'
         ? false
         : listTab
           ? rowsOf(board, listTab).length === 0
           : board.log.length === 0;

   return (
      <Shell
         banner={
            board.viewing ? (
               <p className="-mx-4 bg-[#2f2540] px-4 py-2.5 text-[14px] font-semibold text-white">Viewing {board.viewing}</p>
            ) : null
         }
         onRefresh={sample ? undefined : refresh}
         refreshing={sample ? false : query.isFetching}
      >
         <TodayBox board={board} />
         {readOnly ? null : (
            <button
               type="button"
               aria-pressed={tab === 'mahjid'}
               onClick={() => setTab('mahjid')}
               className={clsx(
                  'fu-press mt-3 flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left',
                  tab === 'mahjid' ? clsx('rounded-[20px] text-white', PURPLE) : clsx(CARD, INK)
               )}
            >
               <Clay name="contacts" size={38} className={clsx(tab === 'mahjid' && 'fu-hop')} />
               <span className="min-w-0">
                  <span className="fu-title block text-[18px] leading-6">Mahjid call list</span>
                  <span className={clsx('block text-[14px] leading-[18px]', tab === 'mahjid' ? 'text-white' : MUTED)}>
                     Call everyone who joined through Mahjid
                  </span>
               </span>
            </button>
         )}
         {board.team === 'failed' ? (
            <p className={clsx('mt-3 px-1 text-[14px] font-semibold', WARN)}>
               Could not load the team&apos;s updates. You see only your own. Tap refresh.
            </p>
         ) : null}
         <div
            role="tablist"
            aria-label="Follow-up lists"
            className={clsx(CARD, 'relative mt-3 grid px-1 pb-2 pt-2.5')}
            style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
         >
            {tabs.map((t) => {
               const active = t.kind === tab;
               const count = isList(t.kind) ? rowsOf(board, t.kind).length : null;
               return (
                  <button
                     key={t.kind}
                     type="button"
                     role="tab"
                     aria-selected={active}
                     onClick={() => setTab(t.kind)}
                     className={clsx(
                        'fu-press relative flex min-h-[60px] min-w-0 flex-col items-center justify-start gap-1 px-0.5 font-bold leading-4',
                        // Six tabs on a small phone: a little smaller so "Contract" fits whole.
                        tabs.length >= 6 ? 'text-[13px] max-[389px]:text-[12px] max-[349px]:text-[10.5px]' : 'text-[14px]',
                        active ? INK : MUTED
                     )}
                  >
                     <Clay name={t.icon} size={32} className={clsx(active && 'fu-hop')} />
                     <span className="whitespace-nowrap">{t.label}</span>
                     {count === null ? null : (
                        <span
                           className={clsx(
                              'absolute left-1/2 top-[-4px] ml-1.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[12px] font-bold tabular-nums ring-2 ring-dv2-card',
                              count > 0 ? clsx('text-white', PURPLE) : 'bg-[#e8e2f3] text-[#6b5c80] dark:bg-[#33294f] dark:text-[#cfc4dd]'
                           )}
                        >
                           {count}
                        </span>
                     )}
                  </button>
               );
            })}
            {/* The line under the open tab slides over. On the Mahjid list no tab is open. */}
            <span
               aria-hidden
               className="fu-line pointer-events-none absolute bottom-1 left-1 h-1"
               style={{
                  width: `calc((100% - 8px) / ${tabs.length})`,
                  transform: `translateX(${
                     Math.max(
                        0,
                        tabs.findIndex((t) => t.kind === tab)
                     ) * 100
                  }%)`,
                  opacity: tab === 'mahjid' ? 0 : 1
               }}
            >
               <span className={clsx('mx-auto block h-1 w-9 rounded-full', PURPLE)} />
            </span>
         </div>
         <div key={tab} ref={listBox} className="fu-in" role="tabpanel" aria-label={tab === 'mahjid' ? 'Mahjid call list' : current.label}>
            {badTime && (listTab || tab === 'calls' || tab === 'mahjid') ? (
               <p className={clsx(BAND, BAND_WARN, 'mt-3')}>
                  <Clock className="mt-px h-[18px] w-[18px] shrink-0" strokeWidth={2.4} aria-hidden />
                  <span className="min-w-0">Too {badTime} to call now. Call between 10 AM and 8 PM, Philippine time.</span>
               </p>
            ) : null}
            {canSearch ? (
               <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Find a name or number"
                  aria-label="Find a name or number"
                  autoComplete="off"
                  className="mt-3 block min-h-[46px] w-full rounded-full border border-[#d9d0ff] bg-white px-5 text-[16px] text-[#2f2540] placeholder:text-[#8b7fa0] focus:border-[#6b55f7] focus:outline-none dark:border-[#4a3f5a] dark:bg-[#1c1727] dark:text-[#e6def2]"
               />
            ) : null}
            {counts && !searching && !isEmpty ? (
               <p className={clsx('mt-3 px-1 text-[14px] font-semibold tabular-nums', MUTED)} data-testid="follow-up-today">
                  {/* The ring on top counts all lists together, this line only the open one. */}
                  {counts.left > 0
                     ? `${counts.left} left on this list today`
                     : counts.done > 0
                       ? 'This list is done for today'
                       : 'Nobody left to contact today'}
               </p>
            ) : null}
            {eveningElsewhere > 0 && otherTab && !searching ? (
               <button type="button" onClick={() => setTab(otherTab)} className={clsx(TEXT_BUTTON, 'mt-3 px-1')}>
                  {eveningElsewhere} more to call again on {otherTab === 'soon' ? 'Soon' : 'Overdue'}
               </button>
            ) : null}
            {tab === 'mahjid' ? (
               <MahjidCalls sample={sample} userId={userId} onSaved={celebrate} />
            ) : tab === 'contract' && board.contract ? (
               <ContractPanel contract={board.contract} />
            ) : tab === 'calls' ? (
               // The team's call list, in this page's colours (.fu-calls); a tap there is also saved as one of her contacts.
               <div className="fu-calls mt-4 dark:rounded-[20px] dark:bg-[#0d0320] dark:p-4" data-testid="follow-up-calls">
                  <CallTodaySection
                     helper
                     onSaved={(outcome, day) =>
                        celebrate(
                           outcome,
                           outcome === 'reached'
                              ? `Reached${day ? ` · ${shortDay(day)}` : ''}`
                              : outcome === 'no_answer'
                                ? 'No answer'
                                : 'Wrong number'
                        )
                     }
                     preview={
                        sample
                           ? { state: { allowed: true, on: true, rows: previewHelperCallRows(new Date()) }, now: new Date() }
                           : undefined
                     }
                  />
               </div>
            ) : searching ? (
               found.some((f) => f.rows.length) ? (
                  found.map((f) => <Group key={f.kind} title={TAB_NAME[f.kind]} rows={f.rows} kind={f.kind} actions={actions} />)
               ) : (
                  <p className="mt-6 rounded-[14px] bg-dv2-card p-5 text-center text-[16px] text-[#594d65] dark:text-[#d9cfe6]">
                     Nobody on your lists with that name or number
                  </p>
               )
            ) : isEmpty ? (
               <div className={clsx(CARD, 'mt-4 flex flex-col items-center px-5 py-7 text-center')}>
                  <Clay name={current.icon} size={64} />
                  <p className={clsx('fu-title mt-3 text-[18px] leading-6', INK)}>{current.empty}</p>
               </div>
            ) : tab === 'log' ? (
               <LogList log={board.log} everyone={board.team === 'all'} />
            ) : split && listTab ? (
               <>
                  <Group
                     title="Save what happened"
                     hint={
                        missedCallComesBack()
                           ? 'You called them today. Save it, so a missed call comes back this evening.'
                           : 'You called them today. Tell us how it went.'
                     }
                     rows={split.unsaved}
                     kind={listTab}
                     actions={actions}
                     unsaved
                  />
                  {eveningFirst ? evening : null}
                  {everyone ? team : null}
                  <Group
                     title="Their pay day passed"
                     hint="They said they would pay, and did not. Call them first and ask for a new day."
                     rows={split.broken}
                     kind={listTab}
                     actions={actions}
                  />
                  {listTab === 'soon' ? (
                     <>
                        <Group
                           title={`Due today and in the next ${SOON_CONTACT_DAYS} days`}
                           rows={split.top.filter((r) => !canWait(r, listTab))}
                           kind={listTab}
                           actions={actions}
                        />
                        <Group
                           title={`Due in ${SOON_CONTACT_DAYS + 1} to 10 days`}
                           hint={`They can wait. Contact them from ${SOON_CONTACT_DAYS} days before.`}
                           rows={split.top.filter((r) => canWait(r, listTab))}
                           kind={listTab}
                           actions={actions}
                        />
                     </>
                  ) : (
                     <Group title={current.title} rows={split.top} kind={listTab} actions={actions} />
                  )}
                  {eveningFirst ? null : evening}
                  {everyone ? null : team}
                  <Group title="Waiting for their pay day" rows={split.waiting} kind={listTab} actions={actions} />
                  <Group title="Done today" rows={split.done_today} kind={listTab} actions={actions} done />
               </>
            ) : null}
         </div>
         <p className={clsx('mt-6 px-1 text-[13px] leading-[18px]', MUTED)}>
            Be kind and short. Never share anyone&apos;s number or what they owe with anyone else.
         </p>
         <SavedCard note={saved.note} />
      </Shell>
   );
}
